"""Post-expiry data lifecycle: once a Workspace's Subscription lapses with
nothing to replace it, it gets a 3-day grace period before its data is
permanently purged — unless it becomes exempt again (a new active
Subscription, or a pending/approved "coordinate with admin" request).

Driven entirely from `workers/tasks.py::scheduling_tick`, mirroring how
`publishing_service.due_jobs` / `expire_due_subscriptions` are polled —
nothing here runs on a request path.
"""

import datetime
import logging

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.models.audit import WorkspaceAuditLog
from dastyar.models.content import Content, FormattingRule, GeneratedContentFile, PublishedMessage, PublishingJob, Template
from dastyar.models.platform import Workspace
from dastyar.models.queue import QueueJobRecord
from dastyar.models.subscription import Payment, Subscription
from dastyar.models.telegram_rubika import RubikaDestination
from dastyar.models.workspace import Channel, MonitoringGroup, WorkspaceMember, WorkspaceSetting
from dastyar.services.subscription_service import has_pending_coordination_request, workspace_has_active_subscription

logger = logging.getLogger(__name__)

GRACE_PERIOD_DAYS = 3


async def _is_exempt(session: AsyncSession, workspace_id: str) -> bool:
    if await workspace_has_active_subscription(session, workspace_id):
        return True
    return await has_pending_coordination_request(session, workspace_id)


async def refresh_grace_period(session: AsyncSession, workspace_id: str) -> None:
    """Call right after a Subscription just expired for this workspace (or
    on any periodic sweep): starts the 3-day countdown if the workspace is
    now unexempt and doesn't have one running yet, or cancels an existing
    countdown the moment the workspace becomes exempt again.
    """
    workspace = (await session.execute(select(Workspace).where(Workspace.id == workspace_id))).scalar_one_or_none()
    if workspace is None:
        return

    if await _is_exempt(session, workspace_id):
        if workspace.grace_deadline is not None:
            workspace.grace_deadline = None
            await session.flush()
        return

    if workspace.grace_deadline is None:
        workspace.grace_deadline = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=GRACE_PERIOD_DAYS)
        await session.flush()
        logger.info("workspace %s entered post-expiry grace period, purge at %s", workspace_id, workspace.grace_deadline)


async def purge_workspace(session: AsyncSession, workspace_id: str) -> None:
    """Deletes every row this Workspace owns, then the Workspace itself.
    Ordered so a real (Postgres) foreign-key constraint never blocks a
    delete — children before the parent they reference.
    """
    # PublishedMessage/GeneratedContentFile/PublishingJob/FormattingRule all
    # reference Channel (directly or via Content/Template), and Channel
    # itself references Template (signature_template_id) and
    # RubikaDestination (rubika_destination_id), which in turn references
    # Template (template_id) — deleted in that dependency order so a real
    # (Postgres) FK constraint never blocks a later delete in this function.
    await session.execute(delete(PublishedMessage).where(PublishedMessage.workspace_id == workspace_id))
    await session.execute(delete(GeneratedContentFile).where(GeneratedContentFile.workspace_id == workspace_id))
    await session.execute(delete(PublishingJob).where(PublishingJob.workspace_id == workspace_id))
    await session.execute(delete(FormattingRule).where(FormattingRule.workspace_id == workspace_id))
    await session.execute(delete(Content).where(Content.workspace_id == workspace_id))
    await session.execute(delete(Channel).where(Channel.workspace_id == workspace_id))
    await session.execute(delete(RubikaDestination).where(RubikaDestination.workspace_id == workspace_id))
    await session.execute(delete(Template).where(Template.workspace_id == workspace_id))
    await session.execute(delete(Payment).where(Payment.workspace_id == workspace_id))
    await session.execute(delete(Subscription).where(Subscription.workspace_id == workspace_id))
    await session.execute(delete(MonitoringGroup).where(MonitoringGroup.workspace_id == workspace_id))
    await session.execute(delete(WorkspaceAuditLog).where(WorkspaceAuditLog.workspace_id == workspace_id))
    await session.execute(delete(WorkspaceSetting).where(WorkspaceSetting.workspace_id == workspace_id))
    await session.execute(delete(WorkspaceMember).where(WorkspaceMember.workspace_id == workspace_id))
    await session.execute(delete(QueueJobRecord).where(QueueJobRecord.workspace_id == workspace_id))

    from dastyar.models.module import WorkspaceModule
    await session.execute(delete(WorkspaceModule).where(WorkspaceModule.workspace_id == workspace_id))

    await session.execute(delete(Workspace).where(Workspace.id == workspace_id))
    await session.flush()
    logger.warning("purged workspace %s (grace period expired, unexempt)", workspace_id)


async def purge_overdue_workspaces(session: AsyncSession) -> list[str]:
    """Re-checks exemption right before deleting (a coordination request or
    a new subscription could have landed since the deadline was set) —
    never deletes a workspace that became exempt in the meantime.
    """
    now = datetime.datetime.now(datetime.timezone.utc)
    result = await session.execute(select(Workspace).where(Workspace.grace_deadline.is_not(None), Workspace.grace_deadline <= now))
    purged = []
    for workspace in result.scalars().all():
        if await _is_exempt(session, workspace.id):
            workspace.grace_deadline = None
            await session.flush()
            continue
        await purge_workspace(session, workspace.id)
        purged.append(workspace.id)
    return purged
