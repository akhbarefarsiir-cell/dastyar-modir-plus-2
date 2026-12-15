"""Platform Dashboard aggregates (section 7). Every count supports an
optional `(since, until)` window on `created_at` so the dashboard can be
filtered by time range; omit both for all-time totals.
"""

import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.core.tenant import PlatformContext
from dastyar.models.audit import WorkspaceAuditLog
from dastyar.models.content import PublishingJob
from dastyar.models.enums import JobStatus, PaymentStatus, SubscriptionStatus, UserStatus
from dastyar.models.platform import User, Workspace
from dastyar.models.subscription import Payment, Subscription
from dastyar.models.workspace import Channel


def _window(stmt, model, since: datetime.datetime | None, until: datetime.datetime | None):
    if since:
        stmt = stmt.where(model.created_at >= since)
    if until:
        stmt = stmt.where(model.created_at <= until)
    return stmt


async def _count(session: AsyncSession, stmt) -> int:
    return (await session.execute(stmt.with_only_columns(func.count()).order_by(None))).scalar_one()


async def get_dashboard(session: AsyncSession, ctx: PlatformContext, *, since: datetime.datetime | None = None, until: datetime.datetime | None = None) -> dict:
    ctx.require_permission("monitoring.logs")
    now = datetime.datetime.now(datetime.timezone.utc)
    near_expiry_cutoff = now + datetime.timedelta(days=3)

    total_users = await _count(session, _window(select(User), User, since, until))
    active_users = await _count(session, _window(select(User).where(User.status == UserStatus.ACTIVE), User, since, until))
    inactive_users = await _count(session, _window(select(User).where(User.status == UserStatus.INACTIVE), User, since, until))
    suspended_users = await _count(session, _window(select(User).where(User.status == UserStatus.SUSPENDED), User, since, until))

    subscribed_users = await _count(session, select(Subscription).where(Subscription.status == SubscriptionStatus.ACTIVE))
    expired_subscriptions = await _count(session, select(Subscription).where(Subscription.status == SubscriptionStatus.EXPIRED))
    near_expiry_subscriptions = await _count(
        session,
        select(Subscription).where(
            Subscription.status == SubscriptionStatus.ACTIVE,
            Subscription.expires_at.is_not(None),
            Subscription.expires_at <= near_expiry_cutoff,
        ),
    )

    total_payments = await _count(session, _window(select(Payment), Payment, since, until))
    pending_payments = await _count(session, select(Payment).where(Payment.status == PaymentStatus.PENDING_REVIEW))

    total_workspaces = await _count(session, _window(select(Workspace), Workspace, since, until))
    total_channels = await _count(session, select(Channel).where(Channel.is_active.is_(True)))
    total_destinations = await _count(session, select(Channel))  # destinations table mirrors channels for direct publishing

    total_publications = await _count(session, _window(select(PublishingJob).where(PublishingJob.status == JobStatus.PUBLISHED), PublishingJob, since, until))
    recent_errors = await _count(session, _window(select(PublishingJob).where(PublishingJob.status == JobStatus.FAILED), PublishingJob, since, until))

    return {
        "users": {
            "total": total_users, "active": active_users, "inactive": inactive_users, "suspended": suspended_users,
            "subscribed": subscribed_users,
        },
        "subscriptions": {"expired": expired_subscriptions, "near_expiry": near_expiry_subscriptions},
        "payments": {"total": total_payments, "pending_review": pending_payments},
        "workspaces": {"total": total_workspaces, "channels": total_channels, "destinations": total_destinations},
        "activity": {"publications": total_publications, "recent_errors": recent_errors},
    }


async def get_user_activity_report(session: AsyncSession, ctx: PlatformContext) -> dict:
    """Section 55, "فعالیت کاربران": how many people/workspaces showed up
    recently, and — via `WorkspaceAuditLog`, the same append-only trail
    every workspace-scoped mutation already writes to — a real feed of
    what they actually did, not just aggregate counts.
    """
    ctx.require_permission("monitoring.logs")
    now = datetime.datetime.now(datetime.timezone.utc)
    last_24h = now - datetime.timedelta(hours=24)
    last_7d = now - datetime.timedelta(days=7)

    new_users_24h = await _count(session, select(User).where(User.created_at >= last_24h))
    new_users_7d = await _count(session, select(User).where(User.created_at >= last_7d))
    new_workspaces_24h = await _count(session, select(Workspace).where(Workspace.created_at >= last_24h))
    new_workspaces_7d = await _count(session, select(Workspace).where(Workspace.created_at >= last_7d))
    payments_24h = await _count(session, select(Payment).where(Payment.created_at >= last_24h))
    publications_24h = await _count(
        session, select(PublishingJob).where(PublishingJob.status == JobStatus.PUBLISHED, PublishingJob.created_at >= last_24h)
    )

    feed_stmt = (
        select(WorkspaceAuditLog, Workspace.name, User.username, User.telegram_user_id)
        .join(Workspace, Workspace.id == WorkspaceAuditLog.workspace_id)
        .join(User, User.id == WorkspaceAuditLog.actor_user_id)
        .order_by(WorkspaceAuditLog.created_at.desc())
        .limit(15)
    )
    feed_rows = (await session.execute(feed_stmt)).all()
    feed = [
        {
            "action": log.action, "workspace_name": ws_name, "actor": username or telegram_id, "created_at": log.created_at,
        }
        for log, ws_name, username, telegram_id in feed_rows
    ]

    return {
        "new_users": {"last_24h": new_users_24h, "last_7d": new_users_7d},
        "new_workspaces": {"last_24h": new_workspaces_24h, "last_7d": new_workspaces_7d},
        "payments_last_24h": payments_24h,
        "publications_last_24h": publications_24h,
        "recent_activity": feed,
    }
