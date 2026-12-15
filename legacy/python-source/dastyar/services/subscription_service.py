"""Plan / Subscription / Payment lifecycle (sections 20-22).

All four payment paths (gateway, card-to-card, manual request, and the
"coordinate with admin" request) converge on the same activation path
(`_activate_subscription`) so a Subscription can never become ACTIVE except
through an audited, single code path.
"""

import datetime
import logging

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.core.exceptions import PlanCapacityReached, PlanDeletionNotAllowed
from dastyar.db.base import ensure_aware
from dastyar.models.enums import PaymentMethod, PaymentStatus, SubscriptionStatus
from dastyar.models.platform import User
from dastyar.models.subscription import Payment, Plan, Subscription
from dastyar.services import audit_service
from dastyar.services.payment_gateway import PaymentNotYetConfirmed, get_gateway

logger = logging.getLogger(__name__)

FREE_TRIAL_PLAN_KEY = "free_trial"
COORDINATION_PLAN_KEY = "coordination"


async def create_plan(session: AsyncSession, *, key: str, name: str, price: float | None, duration_days: int, limits: dict, max_subscribers: int | None = None) -> Plan:
    plan = Plan(key=key, name=name, price=price, duration_days=duration_days, limits=limits, max_subscribers=max_subscribers)
    session.add(plan)
    await session.flush()
    return plan


# Default plans (section 22) — seeded once so the Subscription menu is
# never empty. Prices are intentionally left as `None` ("TBD") for Platform
# Admin to fill in later; the free-trial plan grants 48h of full access
# (duration_days=2) via one-click self-serve activation
# (`activate_free_trial`), and the coordination plan never auto-activates —
# it always waits for an admin to approve with a hand-picked duration
# (`approve_coordination_payment`).
DEFAULT_PLANS: list[dict] = [
    {"key": FREE_TRIAL_PLAN_KEY, "name": "اشتراک رایگان ۳ روزه", "price": 0.0, "duration_days": 2, "limits": {"channels": 1, "destinations": 1, "workspace_admins": 1}},
    {"key": "basic", "name": "پایه", "price": None, "duration_days": 30, "limits": {"channels": 3, "destinations": 3, "workspace_admins": 2}},
    {"key": "pro", "name": "حرفه‌ای", "price": None, "duration_days": 30, "limits": {"channels": 10, "destinations": 10, "workspace_admins": 5}},
    {"key": "business", "name": "سازمانی", "price": None, "duration_days": 30, "limits": {"channels": 50, "destinations": 50, "workspace_admins": 20}},
    {"key": COORDINATION_PLAN_KEY, "name": "🤝 هماهنگی با مدیر", "price": None, "duration_days": 30, "limits": {}},
]

# System plans whose name/duration are owned by the platform, not the admin
# (unlike Basic/Pro/Business, where only `price` is admin-editable and never
# overwritten here) — kept in sync on every bootstrap in case an older
# deployment already seeded them with earlier wording/values.
_SYNCED_FIELDS = {FREE_TRIAL_PLAN_KEY: ("name", "duration_days"), COORDINATION_PLAN_KEY: ("name",)}


async def ensure_default_plans(session: AsyncSession) -> None:
    existing = {p.key: p for p in (await session.execute(select(Plan))).scalars().all()}
    for spec in DEFAULT_PLANS:
        if spec["key"] not in existing:
            session.add(Plan(**spec))
            continue
        plan = existing[spec["key"]]
        for field in _SYNCED_FIELDS.get(spec["key"], ()):
            setattr(plan, field, spec[field])
    await session.flush()


async def get_free_trial_plan(session: AsyncSession) -> Plan | None:
    return (await session.execute(select(Plan).where(Plan.key == FREE_TRIAL_PLAN_KEY, Plan.is_active.is_(True)))).scalar_one_or_none()


async def get_coordination_plan(session: AsyncSession) -> Plan | None:
    return (await session.execute(select(Plan).where(Plan.key == COORDINATION_PLAN_KEY, Plan.is_active.is_(True)))).scalar_one_or_none()


async def update_plan_price(session: AsyncSession, plan: Plan, price: float | None) -> Plan:
    plan.price = price
    await session.flush()
    return plan


async def update_plan_name(session: AsyncSession, plan: Plan, name: str) -> Plan:
    plan.name = name
    await session.flush()
    return plan


async def update_plan_max_subscribers(session: AsyncSession, plan: Plan, max_subscribers: int | None) -> Plan:
    plan.max_subscribers = max_subscribers
    await session.flush()
    return plan


async def set_plan_active(session: AsyncSession, plan: Plan, is_active: bool) -> Plan:
    """"Delete" a Plan really means deactivate — a hard delete would orphan
    every existing Subscription/Payment that references it (foreign key),
    permanently losing what that workspace actually bought. Deactivating
    just drops it from `list_active_plans` (the purchase menu) while
    anyone already on it keeps their Subscription untouched.
    """
    plan.is_active = is_active
    await session.flush()
    return plan


async def delete_plan(session: AsyncSession, plan: Plan) -> None:
    """A real hard delete — unlike `set_plan_active` above, this actually
    removes the row. Only ever safe for a custom plan (`key` starts with
    "custom_", i.e. never one of the 5 seeded `DEFAULT_PLANS` — those get
    silently re-created by `ensure_default_plans` on the next boot anyway,
    which would make a "delete" of one of them confusing rather than
    permanent) that has zero Subscriptions/Payments referencing it (a
    non-zero count means real purchase history would be orphaned/violate
    the foreign key — deactivate instead, via `set_plan_active`).
    """
    if not plan.key.startswith("custom_"):
        raise PlanDeletionNotAllowed(plan.id, "system plan — deactivate instead, it will be re-seeded on next boot regardless")

    has_subscription = (await session.execute(select(Subscription.id).where(Subscription.plan_id == plan.id).limit(1))).scalar_one_or_none()
    if has_subscription is not None:
        raise PlanDeletionNotAllowed(plan.id, "at least one Subscription references this plan")

    has_payment = (await session.execute(select(Payment.id).where(Payment.plan_id == plan.id).limit(1))).scalar_one_or_none()
    if has_payment is not None:
        raise PlanDeletionNotAllowed(plan.id, "at least one Payment references this plan")

    await session.delete(plan)
    await session.flush()


async def list_active_plans(session: AsyncSession) -> list[Plan]:
    result = await session.execute(select(Plan).where(Plan.is_active.is_(True)))
    return list(result.scalars().all())


async def list_all_plans(session: AsyncSession) -> list[Plan]:
    return list((await session.execute(select(Plan))).scalars().all())


async def workspace_has_active_subscription(session: AsyncSession, workspace_id: str) -> bool:
    return await get_active_subscription(session, workspace_id) is not None


async def get_active_subscription(session: AsyncSession, workspace_id: str) -> Subscription | None:
    result = await session.execute(
        select(Subscription)
        .where(Subscription.workspace_id == workspace_id, Subscription.status == SubscriptionStatus.ACTIVE)
        .order_by(Subscription.expires_at.desc())
    )
    return result.scalars().first()


async def has_pending_coordination_request(session: AsyncSession, workspace_id: str) -> bool:
    """A workspace with a coordination request awaiting or having received
    admin review is exempt from the post-expiry data purge — the user is
    actively arranging something outside the normal plan flow.
    """
    plan = await get_coordination_plan(session)
    if plan is None:
        return False
    result = await session.execute(
        select(Payment).where(
            Payment.workspace_id == workspace_id,
            Payment.plan_id == plan.id,
            Payment.status.in_([PaymentStatus.PENDING_REVIEW, PaymentStatus.APPROVED]),
        )
    )
    return result.scalars().first() is not None


async def _activate_subscription(
    session: AsyncSession, subscription: Subscription, plan: Plan, *,
    override_duration_days: int | None = None, override_expires_at: datetime.datetime | None = None,
) -> None:
    """Single choke point every activation path (free trial, gateway,
    card-to-card, coordination) goes through — the one place `Plan.
    max_subscribers` needs to be checked, rather than duplicating the check
    at each of the four call sites.
    """
    if plan.max_subscribers is not None and subscription.status != SubscriptionStatus.ACTIVE:
        active_count = (
            await session.execute(
                select(func.count(Subscription.id)).where(
                    Subscription.plan_id == plan.id, Subscription.status == SubscriptionStatus.ACTIVE,
                )
            )
        ).scalar_one()
        if active_count >= plan.max_subscribers:
            raise PlanCapacityReached(plan.id, plan.max_subscribers)

    now = datetime.datetime.now(datetime.timezone.utc)
    subscription.status = SubscriptionStatus.ACTIVE
    subscription.started_at = subscription.started_at or now
    if override_expires_at is not None:
        # An admin-picked exact calendar date (coordination approval) — used
        # as-is, not stacked on top of any existing remaining time, since the
        # admin already sees (and is setting) the actual end date they want.
        subscription.expires_at = override_expires_at
    else:
        current_expiry = ensure_aware(subscription.expires_at)
        base = current_expiry if (current_expiry and current_expiry > now) else now
        duration = override_duration_days if override_duration_days is not None else plan.duration_days
        subscription.expires_at = base + datetime.timedelta(days=duration)
    await session.flush()


async def has_used_free_trial(session: AsyncSession, workspace_id: str) -> bool:
    plan = await get_free_trial_plan(session)
    if plan is None:
        return False
    result = await session.execute(select(Subscription).where(Subscription.workspace_id == workspace_id, Subscription.plan_id == plan.id))
    return result.scalars().first() is not None


async def activate_free_trial(session: AsyncSession, *, workspace_id: str, user_id: str) -> Subscription:
    """One-click, no-approval-needed activation (section: free trial must be
    instant, not a request an admin has to review). Raises `ValueError` if
    this User has ever used their one-time free trial before.

    The one-time guard lives on `User.free_trial_used_at` — Platform-level,
    not on the Workspace's own Subscription history — because a Workspace's
    Subscriptions are permanently deleted by
    `workspace_lifecycle_service.purge_workspace` once its post-expiry grace
    period runs out. Checking only `has_used_free_trial(workspace_id)` would
    let the same person reset their trial for free by simply abandoning the
    purged workspace and creating a new one.
    """
    plan = await get_free_trial_plan(session)
    if plan is None:
        raise ValueError("free trial plan is not configured")
    user = (await session.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if user is None:
        raise ValueError("unknown user")
    if user.free_trial_used_at is not None or await has_used_free_trial(session, workspace_id):
        raise ValueError("free trial already used")

    subscription = Subscription(workspace_id=workspace_id, plan_id=plan.id, status=SubscriptionStatus.PENDING)
    session.add(subscription)
    await session.flush()
    await _activate_subscription(session, subscription, plan)

    session.add(Payment(
        workspace_id=workspace_id, subscription_id=subscription.id, plan_id=plan.id,
        method=PaymentMethod.MANUAL_REQUEST, amount=0, status=PaymentStatus.COMPLETED,
    ))
    user.free_trial_used_at = datetime.datetime.now(datetime.timezone.utc)
    await session.flush()
    return subscription


async def start_gateway_payment(session: AsyncSession, *, workspace_id: str, plan: Plan) -> tuple[Payment, str]:
    if plan.price is None:
        raise ValueError("plan price is not set yet — gateway/card payment requires a defined amount")

    subscription = Subscription(workspace_id=workspace_id, plan_id=plan.id, status=SubscriptionStatus.PENDING)
    session.add(subscription)
    await session.flush()

    payment = Payment(
        workspace_id=workspace_id,
        subscription_id=subscription.id,
        plan_id=plan.id,
        method=PaymentMethod.GATEWAY,
        amount=plan.price,
        status=PaymentStatus.PENDING_REVIEW,
    )
    session.add(payment)
    await session.flush()

    gateway = await get_gateway(session)
    redirect = await gateway.create_payment_request(session, plan.price, f"subscription:{subscription.id}")
    payment.gateway_reference = redirect
    await session.flush()
    return payment, redirect


async def confirm_gateway_payment(session: AsyncSession, payment: Payment) -> bool:
    """Called from both the gateway webhook (`api/payments_api.py`) and the
    polling cron fallback (`workers/tasks.py::check_pending_gateway_
    payments`) — must be safe to call repeatedly for the same Payment
    (a redelivered webhook, or overlapping poll ticks while a previous
    call is still in flight). Never trusts a callback body's own claimed
    status; always re-verifies with the gateway itself before activating.
    """
    if payment.status == PaymentStatus.COMPLETED:
        return True  # already processed by an earlier call — idempotent no-op

    try:
        gateway = await get_gateway(session)
        ok = await gateway.verify_payment(session, payment.gateway_reference or "")
    except PaymentNotYetConfirmed:
        # No transfer detected yet — leave PENDING_REVIEW, not REJECTED, so
        # the next poll tick (or a later webhook delivery) can still succeed.
        return False

    if not ok:
        payment.status = PaymentStatus.REJECTED
        await session.flush()
        return False

    payment.status = PaymentStatus.COMPLETED
    plan = (await session.execute(select(Plan).where(Plan.id == payment.plan_id))).scalar_one()
    subscription = (await session.execute(select(Subscription).where(Subscription.id == payment.subscription_id))).scalar_one()
    try:
        await _activate_subscription(session, subscription, plan)
    except PlanCapacityReached:
        # Money was actually received (the gateway confirmed it above) — the
        # Payment stays COMPLETED, that's a fact, not something to hide. But
        # the Subscription itself is left PENDING rather than activated, and
        # this poller/webhook path has no interactive user to show a message
        # to — log loudly (with the identifiers a Platform Admin needs) so
        # this doesn't silently strand a paying customer.
        logger.error(
            "Gateway payment completed but plan is at capacity — subscription left PENDING: "
            "payment_id=%s subscription_id=%s plan_id=%s max_subscribers=%s",
            payment.id, subscription.id, plan.id, plan.max_subscribers,
        )
        await session.flush()
        return False
    await session.flush()
    return True


async def submit_card_to_card_payment(session: AsyncSession, *, workspace_id: str, plan: Plan, receipt_file_id: str, requester_user_id: str | None = None) -> Payment:
    if plan.price is None:
        raise ValueError("plan price is not set yet — gateway/card payment requires a defined amount")

    subscription = Subscription(workspace_id=workspace_id, plan_id=plan.id, status=SubscriptionStatus.PENDING)
    session.add(subscription)
    await session.flush()

    payment = Payment(
        workspace_id=workspace_id,
        subscription_id=subscription.id,
        plan_id=plan.id,
        requester_user_id=requester_user_id,
        method=PaymentMethod.CARD_TO_CARD,
        amount=plan.price,
        status=PaymentStatus.PENDING_REVIEW,
        receipt_file_id=receipt_file_id,
    )
    session.add(payment)
    await session.flush()
    return payment


async def submit_coordination_request(session: AsyncSession, *, workspace_id: str, details: str, requester_user_id: str | None = None) -> Payment:
    """"🤝 هماهنگی با مدیر": user describes what they need in free text; an
    admin later reviews it and picks a duration when approving
    (`approve_coordination_payment`) — the coordination Plan's own
    `duration_days` is just a placeholder, never used directly.
    """
    plan = await get_coordination_plan(session)
    if plan is None:
        raise ValueError("coordination plan is not configured")

    subscription = Subscription(workspace_id=workspace_id, plan_id=plan.id, status=SubscriptionStatus.PENDING)
    session.add(subscription)
    await session.flush()

    payment = Payment(
        workspace_id=workspace_id,
        subscription_id=subscription.id,
        plan_id=plan.id,
        requester_user_id=requester_user_id,
        method=PaymentMethod.MANUAL_REQUEST,
        amount=0,
        status=PaymentStatus.PENDING_REVIEW,
        notes=details[:2000],
    )
    session.add(payment)
    await session.flush()
    return payment


async def approve_payment(session: AsyncSession, payment: Payment, *, platform_admin_id: str) -> None:
    """Requires `payments.approve` — enforced by the caller (bot handler /
    API endpoint) via `PlatformContext.require_permission`, not here, so this
    function stays a pure domain operation independent of the transport.

    Activation is attempted *before* the Payment is marked APPROVED — if
    `Plan.max_subscribers` is at capacity, `_activate_subscription` raises
    and nothing here has mutated yet, so the caller can show a rejection
    and the same still-PENDING_REVIEW Payment can be retried later (e.g.
    once the admin raises the cap or another subscription lapses) instead
    of being stuck in a half-approved state with no subscription active.
    """
    plan = (await session.execute(select(Plan).where(Plan.id == payment.plan_id))).scalar_one()
    subscription = (await session.execute(select(Subscription).where(Subscription.id == payment.subscription_id))).scalar_one()
    await _activate_subscription(session, subscription, plan)

    payment.status = PaymentStatus.APPROVED
    payment.reviewed_by = platform_admin_id
    payment.reviewed_at = datetime.datetime.now(datetime.timezone.utc)

    await audit_service.log_platform_action(
        session,
        platform_admin_id=platform_admin_id,
        action="payment.approve",
        target_type="Payment",
        target_id=payment.id,
        # `payment.amount` is a Decimal (NUMERIC column) — the JSON column's
        # serializer can't encode Decimal directly, so this always failed on
        # any real (non-zero) approval; float() here is only for the audit
        # log's own display, never for money math.
        meta={"workspace_id": payment.workspace_id, "amount": float(payment.amount)},
    )
    await session.flush()


async def approve_coordination_payment(
    session: AsyncSession, payment: Payment, *, platform_admin_id: str,
    duration_days: int | None = None, expires_at: datetime.datetime | None = None,
) -> None:
    """Coordination requests never use the plan's default `duration_days` —
    the reviewing admin picks the actual duration, either as a day count
    (section: "با تعیین زمان اشتراک ... تأیید کند") or as an exact Gregorian
    end date. Exactly one of `duration_days`/`expires_at` is given by the
    caller. Activation is attempted before the Payment is marked APPROVED —
    see `approve_payment`'s docstring for why.
    """
    plan = (await session.execute(select(Plan).where(Plan.id == payment.plan_id))).scalar_one()
    subscription = (await session.execute(select(Subscription).where(Subscription.id == payment.subscription_id))).scalar_one()
    await _activate_subscription(session, subscription, plan, override_duration_days=duration_days, override_expires_at=expires_at)

    payment.status = PaymentStatus.APPROVED
    payment.reviewed_by = platform_admin_id
    payment.reviewed_at = datetime.datetime.now(datetime.timezone.utc)

    await audit_service.log_platform_action(
        session,
        platform_admin_id=platform_admin_id,
        action="payment.approve_coordination",
        target_type="Payment",
        target_id=payment.id,
        meta={"workspace_id": payment.workspace_id, "duration_days": duration_days, "expires_at": expires_at.isoformat() if expires_at else None},
    )
    await session.flush()


async def reject_payment(session: AsyncSession, payment: Payment, *, platform_admin_id: str, reason: str | None = None) -> None:
    payment.status = PaymentStatus.REJECTED
    payment.reviewed_by = platform_admin_id
    payment.reviewed_at = datetime.datetime.now(datetime.timezone.utc)

    await audit_service.log_platform_action(
        session,
        platform_admin_id=platform_admin_id,
        action="payment.reject",
        target_type="Payment",
        target_id=payment.id,
        meta={"workspace_id": payment.workspace_id, "reason": reason},
    )
    await session.flush()


async def cancel_subscription(session: AsyncSession, subscription: Subscription, *, platform_admin_id: str) -> None:
    """Platform Admin can revoke a subscription they (or another admin)
    granted — e.g. after approving a coordination request, later deciding
    to end it early (section: "بعداً بتواند این اشتراک را لغو کند").
    """
    subscription.status = SubscriptionStatus.CANCELLED
    subscription.expires_at = datetime.datetime.now(datetime.timezone.utc)
    await session.flush()

    await audit_service.log_platform_action(
        session,
        platform_admin_id=platform_admin_id,
        action="subscription.cancel",
        target_type="Subscription",
        target_id=subscription.id,
        meta={"workspace_id": subscription.workspace_id},
    )


async def admin_activate_manually(session: AsyncSession, *, workspace_id: str, plan: Plan, platform_admin_id: str) -> Subscription:
    """Manual activation by a Platform Admin (section 8: "فعال‌سازی دستی
    اشتراک") — bypasses payment entirely, always audited.
    """
    subscription = Subscription(workspace_id=workspace_id, plan_id=plan.id, status=SubscriptionStatus.PENDING)
    session.add(subscription)
    await session.flush()
    await _activate_subscription(session, subscription, plan)

    await audit_service.log_platform_action(
        session,
        platform_admin_id=platform_admin_id,
        action="subscription.manual_activate",
        target_type="Subscription",
        target_id=subscription.id,
        meta={"workspace_id": workspace_id, "plan_key": plan.key},
    )
    return subscription


async def expire_due_subscriptions(session: AsyncSession) -> list[str]:
    """Called periodically by the scheduling worker tick. Returns the
    workspace_ids that just transitioned ACTIVE -> EXPIRED so the caller can
    start their post-expiry grace period (`workspace_lifecycle_service`).
    """
    now = datetime.datetime.now(datetime.timezone.utc)
    result = await session.execute(
        select(Subscription).where(Subscription.status == SubscriptionStatus.ACTIVE, Subscription.expires_at < now)
    )
    workspace_ids = []
    for sub in result.scalars().all():
        sub.status = SubscriptionStatus.EXPIRED
        workspace_ids.append(sub.workspace_id)
    await session.flush()
    return workspace_ids
