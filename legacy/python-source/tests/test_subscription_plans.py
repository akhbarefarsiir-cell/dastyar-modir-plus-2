import pytest

from dastyar.core.exceptions import PlanCapacityReached
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.enums import PaymentStatus
from dastyar.services import subscription_service
from tests.conftest import make_workspace_with_owner


@pytest.mark.asyncio
async def test_ensure_default_plans_is_idempotent(session):
    await subscription_service.ensure_default_plans(session)
    await subscription_service.ensure_default_plans(session)
    plans = await subscription_service.list_all_plans(session)
    assert sorted(p.key for p in plans) == ["basic", "business", "coordination", "free_trial", "pro"]

    free = await subscription_service.get_free_trial_plan(session)
    assert free.price == 0
    basic = next(p for p in plans if p.key == "basic")
    assert basic.price is None  # "TBD" until an admin sets it


@pytest.mark.asyncio
async def test_admin_can_set_plan_price(session):
    await subscription_service.ensure_default_plans(session)
    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")
    assert basic.price is None

    await subscription_service.update_plan_price(session, basic, 199000)
    assert basic.price == 199000


@pytest.mark.asyncio
async def test_card_to_card_request_activates_after_admin_approval(session):
    """The generic admin-approval path (approve_payment) still works end to
    end, independent of the free-trial's own instant path — exercised here
    via card-to-card since the self-service "manual request" payment
    method was removed from the purchase flow.
    """
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=7001, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    assert not await subscription_service.workspace_has_active_subscription(session, ctx.workspace_id)

    free_plan = await subscription_service.get_free_trial_plan(session)
    payment = await subscription_service.submit_card_to_card_payment(session, workspace_id=ctx.workspace_id, plan=free_plan, receipt_file_id="file123")
    assert payment.amount == 0

    await subscription_service.approve_payment(session, payment, platform_admin_id="fake-admin-id")
    assert await subscription_service.workspace_has_active_subscription(session, ctx.workspace_id)


@pytest.mark.asyncio
async def test_approving_a_nonzero_priced_payment_does_not_crash_on_audit_logging(session):
    """Regression: `approve_payment`'s audit log meta passed `payment.amount`
    (a Decimal, since Plan/Payment money columns are NUMERIC) straight into
    a JSON column — `json.dumps` can't serialize Decimal, so approving ANY
    real (non-zero) payment raised instead of activating the subscription.
    A zero-amount payment happened to dodge this by accident in the old
    manual-request path (`plan.price or 0` silently turned a zero Decimal
    into a plain int), which is why it went unnoticed until a real price
    was involved.
    """
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=7006, name="WS9")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")
    await subscription_service.update_plan_price(session, basic, 199000)

    payment = await subscription_service.submit_card_to_card_payment(session, workspace_id=ctx.workspace_id, plan=basic, receipt_file_id="file123")
    await subscription_service.approve_payment(session, payment, platform_admin_id="fake-admin-id")
    assert await subscription_service.workspace_has_active_subscription(session, ctx.workspace_id)


@pytest.mark.asyncio
async def test_gateway_payment_requires_price_to_be_set(session):
    await subscription_service.ensure_default_plans(session)
    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")
    with pytest.raises(ValueError):
        await subscription_service.start_gateway_payment(session, workspace_id="whatever", plan=basic)


@pytest.mark.asyncio
async def test_free_trial_activates_instantly_and_only_once(session):
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=7002, name="WS2")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    assert not await subscription_service.has_used_free_trial(session, ctx.workspace_id)
    subscription = await subscription_service.activate_free_trial(session, workspace_id=ctx.workspace_id, user_id=ctx.user_id)
    assert subscription.status.value == "ACTIVE"
    assert await subscription_service.workspace_has_active_subscription(session, ctx.workspace_id)

    duration = subscription.expires_at - subscription.started_at
    assert duration.days == 2  # 48 hours, not the old 14-day default

    with pytest.raises(ValueError):
        await subscription_service.activate_free_trial(session, workspace_id=ctx.workspace_id, user_id=ctx.user_id)


@pytest.mark.asyncio
async def test_free_trial_is_blocked_for_the_same_user_even_on_a_brand_new_workspace(session):
    """The one-time guard is tracked on the User (Platform-level), not the
    Workspace's own Subscription history — a user who already used their
    trial in one Workspace must not get a second one just by creating (or
    being invited into) a different Workspace.
    """
    await subscription_service.ensure_default_plans(session)
    workspace_a, owner = await make_workspace_with_owner(session, telegram_user_id=7005, name="WSA")
    ctx_a = await resolve_tenant_context(session, owner.telegram_user_id, workspace_a.id)
    await subscription_service.activate_free_trial(session, workspace_id=ctx_a.workspace_id, user_id=ctx_a.user_id)

    from dastyar.services import workspace_service
    workspace_b = await workspace_service.create_workspace_for_user(session, user=owner, name="WSB")
    ctx_b = await resolve_tenant_context(session, owner.telegram_user_id, workspace_b.id)

    assert not await subscription_service.has_used_free_trial(session, ctx_b.workspace_id)  # this Workspace itself never used it
    with pytest.raises(ValueError):
        await subscription_service.activate_free_trial(session, workspace_id=ctx_b.workspace_id, user_id=ctx_b.user_id)


@pytest.mark.asyncio
async def test_coordination_request_uses_admin_chosen_duration(session):
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=7003, name="WS3")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    assert not await subscription_service.has_pending_coordination_request(session, ctx.workspace_id)
    payment = await subscription_service.submit_coordination_request(session, workspace_id=ctx.workspace_id, details="نیاز به ۶ ماه دسترسی دارم")
    assert payment.notes == "نیاز به ۶ ماه دسترسی دارم"
    assert await subscription_service.has_pending_coordination_request(session, ctx.workspace_id)

    await subscription_service.approve_coordination_payment(session, payment, platform_admin_id="fake-admin-id", duration_days=180)
    subscription = await subscription_service.get_active_subscription(session, ctx.workspace_id)
    assert (subscription.expires_at - subscription.started_at).days == 180


@pytest.mark.asyncio
async def test_admin_can_cancel_a_subscription(session):
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=7004, name="WS4")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    subscription = await subscription_service.activate_free_trial(session, workspace_id=ctx.workspace_id, user_id=ctx.user_id)
    assert await subscription_service.workspace_has_active_subscription(session, ctx.workspace_id)

    await subscription_service.cancel_subscription(session, subscription, platform_admin_id="fake-admin-id")
    assert not await subscription_service.workspace_has_active_subscription(session, ctx.workspace_id)
    assert subscription.status.value == "CANCELLED"


# --- Plan.max_subscribers cap ---

@pytest.mark.asyncio
async def test_free_trial_activation_blocked_once_plan_capacity_is_full(session):
    await subscription_service.ensure_default_plans(session)
    free_plan = await subscription_service.get_free_trial_plan(session)
    await subscription_service.update_plan_max_subscribers(session, free_plan, 1)

    ws1, owner1 = await make_workspace_with_owner(session, telegram_user_id=7101, name="WS1")
    await subscription_service.activate_free_trial(session, workspace_id=ws1.id, user_id=owner1.id)
    assert await subscription_service.workspace_has_active_subscription(session, ws1.id)

    ws2, owner2 = await make_workspace_with_owner(session, telegram_user_id=7102, name="WS2")
    with pytest.raises(PlanCapacityReached):
        await subscription_service.activate_free_trial(session, workspace_id=ws2.id, user_id=owner2.id)
    assert not await subscription_service.workspace_has_active_subscription(session, ws2.id)


@pytest.mark.asyncio
async def test_plan_with_unlimited_capacity_by_default_never_blocks(session):
    await subscription_service.ensure_default_plans(session)
    free_plan = await subscription_service.get_free_trial_plan(session)
    assert free_plan.max_subscribers is None

    for i, telegram_id in enumerate((7103, 7104, 7105)):
        ws, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_id, name=f"WS{i}")
        await subscription_service.activate_free_trial(session, workspace_id=ws.id, user_id=owner.id)
        assert await subscription_service.workspace_has_active_subscription(session, ws.id)


@pytest.mark.asyncio
async def test_approve_payment_at_capacity_leaves_payment_pending_for_retry(session):
    """Unlike the gateway path (money already confirmed by the time capacity
    is checked), a manual approval hasn't committed anything external yet —
    the Payment must stay PENDING_REVIEW, not get stuck half-approved with
    no active subscription and no way to retry.
    """
    plan = await subscription_service.create_plan(session, key="custom_capped", name="محدود", price=0.0, duration_days=30, limits={}, max_subscribers=1)
    ws1, owner1 = await make_workspace_with_owner(session, telegram_user_id=7106, name="WS1")
    payment1 = await subscription_service.submit_card_to_card_payment(session, workspace_id=ws1.id, plan=plan, receipt_file_id="f1")
    await subscription_service.approve_payment(session, payment1, platform_admin_id="admin")

    ws2, owner2 = await make_workspace_with_owner(session, telegram_user_id=7107, name="WS2")
    payment2 = await subscription_service.submit_card_to_card_payment(session, workspace_id=ws2.id, plan=plan, receipt_file_id="f2")

    with pytest.raises(PlanCapacityReached):
        await subscription_service.approve_payment(session, payment2, platform_admin_id="admin")

    assert payment2.status == PaymentStatus.PENDING_REVIEW  # not silently flipped to APPROVED
    assert not await subscription_service.workspace_has_active_subscription(session, ws2.id)

    # Raise the cap and retry the exact same still-pending payment — no
    # need to recreate anything.
    await subscription_service.update_plan_max_subscribers(session, plan, 2)
    await subscription_service.approve_payment(session, payment2, platform_admin_id="admin")
    assert payment2.status == PaymentStatus.APPROVED
    assert await subscription_service.workspace_has_active_subscription(session, ws2.id)


@pytest.mark.asyncio
async def test_confirm_gateway_payment_at_capacity_keeps_payment_completed_but_leaves_subscription_pending(session):
    """The gateway already confirmed the transfer by this point (in tests,
    `MockGatewayAdapter.verify_payment` auto-succeeds for its own
    `mock://...` references, same as `start_gateway_payment` generates by
    default with no AbanGateway token configured) — the Payment reflects
    that fact (COMPLETED) regardless of plan capacity, but the Subscription
    itself is not activated when the plan is full.
    """
    plan = await subscription_service.create_plan(session, key="custom_capped2", name="محدود ۲", price=1000.0, duration_days=30, limits={}, max_subscribers=1)
    ws1, owner1 = await make_workspace_with_owner(session, telegram_user_id=7108, name="WS1")
    ws2, owner2 = await make_workspace_with_owner(session, telegram_user_id=7109, name="WS2")

    payment1, _url1 = await subscription_service.start_gateway_payment(session, workspace_id=ws1.id, plan=plan)
    assert await subscription_service.confirm_gateway_payment(session, payment1) is True

    payment2, _url2 = await subscription_service.start_gateway_payment(session, workspace_id=ws2.id, plan=plan)
    result = await subscription_service.confirm_gateway_payment(session, payment2)

    assert result is False
    assert payment2.status == PaymentStatus.COMPLETED  # the money was real
    assert not await subscription_service.workspace_has_active_subscription(session, ws2.id)
    subscription2 = (await subscription_service.get_active_subscription(session, ws2.id))
    assert subscription2 is None
