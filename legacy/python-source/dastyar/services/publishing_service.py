"""Publishing Engine (sections 33-34, 37-39): both intake paths (Direct
Content from the Bot, and transferred content from an optional module)
create a `Content` + one or more `PublishingJob`s here, and every job flows
through the same Queue -> Worker path regardless of where it came from.
"""

import datetime

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.core.exceptions import NotFound
from dastyar.core.tenant import TenantContext, assert_row_in_tenant, tenant_scoped
from dastyar.models.content import Content, PublishingJob
from dastyar.models.enums import ContentType, JobStatus, ScheduleMode
from dastyar.models.workspace import Channel
from dastyar.queue import PUBLISHING_QUEUE, enqueue_job
from dastyar.services import audit_service, rate_limit_service
from dastyar.services.scheduling import compute_next_run

DEFAULT_MAX_RETRIES = 3


async def submit_direct_content(session: AsyncSession, ctx: TenantContext, *, content_type: ContentType, raw_payload: dict) -> Content:
    """Section 33: user sends text/photo/video/file/album directly to the bot."""
    content = Content(workspace_id=ctx.workspace_id, created_by=ctx.user_id, content_type=content_type, raw_payload=raw_payload)
    session.add(content)
    await session.flush()
    return content


async def get_content(session: AsyncSession, ctx: TenantContext, content_id: str) -> Content:
    content = (await session.execute(tenant_scoped(select(Content).where(Content.id == content_id), Content, ctx))).scalar_one_or_none()
    if content is None:
        raise NotFound(f"content {content_id} not found in this workspace")
    assert_row_in_tenant(content, ctx)
    return content


async def update_content_text(session: AsyncSession, ctx: TenantContext, content_id: str, *, text: str) -> Content:
    """Lets the Bot's pre-publish preview screen edit the caption/text
    before anything is actually sent — `text` for TEXT content, `caption`
    for everything else (matches `Content.raw_payload`'s key convention).
    """
    content = await get_content(session, ctx, content_id)
    key = "text" if content.content_type == ContentType.TEXT else "caption"
    content.raw_payload = {**content.raw_payload, key: text}
    await session.flush()
    return content


async def _validate_channels(session: AsyncSession, ctx: TenantContext, channel_ids: list[str]) -> None:
    if not channel_ids:
        raise NotFound("no destination channel provided")
    rows = (await session.execute(tenant_scoped(select(Channel).where(Channel.id.in_(channel_ids)), Channel, ctx))).scalars().all()
    if len(rows) != len(set(channel_ids)):
        raise NotFound("one or more channels do not belong to this workspace")


async def create_publishing_job(
    session: AsyncSession,
    ctx: TenantContext,
    *,
    content_id: str,
    channel_ids: list[str],
    template_id: str | None = None,
    schedule_mode: ScheduleMode = ScheduleMode.IMMEDIATE,
    run_at: datetime.datetime | None = None,
    recurrence: dict | None = None,
    requires_approval: bool = False,
) -> PublishingJob:
    ctx.require_permission("workspace.publish")
    await rate_limit_service.enforce(session, "publishing", ctx.workspace_id)
    await _validate_channels(session, ctx, channel_ids)

    content = (await session.execute(tenant_scoped(select(Content).where(Content.id == content_id), Content, ctx))).scalar_one_or_none()
    if content is None:
        raise NotFound(f"content {content_id} not found in this workspace")
    assert_row_in_tenant(content, ctx)

    effective_mode = ScheduleMode.MANUAL_APPROVAL if requires_approval else schedule_mode
    next_run_at = None
    if effective_mode == ScheduleMode.IMMEDIATE:
        next_run_at = datetime.datetime.now(datetime.timezone.utc)
    elif effective_mode == ScheduleMode.SCHEDULED:
        next_run_at = run_at
    elif effective_mode == ScheduleMode.RECURRING:
        # A recurring job has no single `run_at` from the caller — its
        # first occurrence is the recurrence rule's next match from now,
        # same as every occurrence after it (mark_published recomputes the
        # same way). Without this, next_run_at stayed None forever and
        # due_jobs() (which requires next_run_at IS NOT NULL) never picked
        # the job up at all.
        next_run_at = run_at or compute_next_run(recurrence or {}, datetime.datetime.now(datetime.timezone.utc))

    job = PublishingJob(
        workspace_id=ctx.workspace_id,
        content_id=content_id,
        channel_ids=channel_ids,
        template_id=template_id,
        schedule_mode=effective_mode,
        run_at=run_at,
        recurrence=recurrence,
        next_run_at=next_run_at,
        status=JobStatus.PENDING,
    )
    session.add(job)
    await session.flush()

    if effective_mode == ScheduleMode.IMMEDIATE:
        await enqueue_job(
            session, queue_name=PUBLISHING_QUEUE, job_type="process_publishing_job", payload={"job_id": job.id},
            workspace_id=ctx.workspace_id, inline_fallback=lambda s: _run_inline(s, job),
        )

    await audit_service.log_workspace_action(
        session,
        workspace_id=ctx.workspace_id,
        actor_user_id=ctx.user_id,
        action="publishing_job.create",
        target_type="PublishingJob",
        target_id=job.id,
        meta={"schedule_mode": effective_mode.value, "channel_ids": channel_ids},
    )
    return job


async def approve_and_enqueue(session: AsyncSession, ctx: TenantContext, job_id: str) -> PublishingJob:
    """Section 33: content that "requires approval" is only enqueued here,
    by someone holding `workspace.publish`.
    """
    ctx.require_permission("workspace.publish")
    job = (await session.execute(tenant_scoped(select(PublishingJob).where(PublishingJob.id == job_id), PublishingJob, ctx))).scalar_one_or_none()
    if job is None:
        raise NotFound(f"publishing job {job_id} not found")
    assert_row_in_tenant(job, ctx)

    job.next_run_at = datetime.datetime.now(datetime.timezone.utc)
    await session.flush()
    await enqueue_job(
        session, queue_name=PUBLISHING_QUEUE, job_type="process_publishing_job", payload={"job_id": job.id},
        workspace_id=ctx.workspace_id, inline_fallback=lambda s: _run_inline(s, job),
    )
    await audit_service.log_workspace_action(
        session, workspace_id=ctx.workspace_id, actor_user_id=ctx.user_id,
        action="publishing_job.approve", target_type="PublishingJob", target_id=job.id,
    )
    return job


async def _run_inline(session: AsyncSession, job: PublishingJob) -> str:
    from dastyar.workers.tasks import run_publishing_job_inline

    await run_publishing_job_inline(session, job)
    return job.status.value


async def cancel_job(session: AsyncSession, ctx: TenantContext, job_id: str) -> None:
    ctx.require_permission("workspace.publish")
    job = (await session.execute(tenant_scoped(select(PublishingJob).where(PublishingJob.id == job_id), PublishingJob, ctx))).scalar_one_or_none()
    if job is None:
        raise NotFound(f"publishing job {job_id} not found")
    assert_row_in_tenant(job, ctx)
    job.status = JobStatus.DEAD
    job.next_run_at = None
    await session.flush()


async def list_jobs(session: AsyncSession, ctx: TenantContext, *, status: JobStatus | None = None) -> list[PublishingJob]:
    stmt = tenant_scoped(select(PublishingJob), PublishingJob, ctx).order_by(PublishingJob.created_at.desc())
    if status:
        stmt = stmt.where(PublishingJob.status == status)
    return list((await session.execute(stmt)).scalars().all())


# --- worker-side transitions (operate by raw id, no TenantContext: called from arq tasks) ---

async def mark_processing(session: AsyncSession, job: PublishingJob) -> None:
    job.status = JobStatus.PROCESSING
    await session.flush()


async def claim_job_for_processing(session: AsyncSession, job_id: str) -> PublishingJob | None:
    """Atomic PENDING/RETRYING -> PROCESSING compare-and-swap, guarding the
    real side effect (`_publish_job_content` actually sending to
    Telegram) against being run twice for the SAME PublishingJob.

    at-least-once delivery is the norm here, not a bug on its own
    (`scheduling_tick` re-enqueues any still-due job every minute, and a
    worker backlog after a restart can leave a job PENDING across several
    ticks before it's ever picked up) — a real incident: a Workspace's
    single message got sent to its channel 4 times because 4 separate arq
    dispatches for the same job_id all read `status == PENDING` and all
    proceeded to `_send_content`, none of them guarded by anything more
    than a plain (non-atomic) `SELECT` + unconditional `UPDATE`. A
    conditional `UPDATE ... WHERE status IN (...)` lets Postgres itself
    serialize concurrent claims — only one caller's UPDATE can match the
    row before another's; every other caller's `WHERE` no longer matches
    once the winner's row is visible, so it gets 0 rows and this returns
    None for them. Returns None if another caller already claimed it (or
    the job doesn't exist / isn't due) — the caller must then do nothing.
    """
    result = await session.execute(
        update(PublishingJob)
        .where(PublishingJob.id == job_id, PublishingJob.status.in_([JobStatus.PENDING, JobStatus.RETRYING]))
        .values(status=JobStatus.PROCESSING)
    )
    if result.rowcount == 0:
        return None
    await session.flush()
    return (await session.execute(select(PublishingJob).where(PublishingJob.id == job_id))).scalar_one()


async def mark_published(session: AsyncSession, job: PublishingJob) -> None:
    job.status = JobStatus.PUBLISHED
    job.last_error = None

    if job.schedule_mode == ScheduleMode.RECURRING and job.recurrence:
        job.status = JobStatus.PENDING
        job.next_run_at = compute_next_run(job.recurrence, datetime.datetime.now(datetime.timezone.utc))
    else:
        job.next_run_at = None
    await session.flush()


async def mark_failed(session: AsyncSession, job: PublishingJob, error: str) -> None:
    """Backoff-and-retry per section 32; exceeding `DEFAULT_MAX_RETRIES`
    dead-letters the job instead of retrying forever.
    """
    job.last_error = error[:2000]
    job.retry_count += 1
    if job.retry_count > DEFAULT_MAX_RETRIES:
        job.status = JobStatus.DEAD
        job.next_run_at = None
    else:
        job.status = JobStatus.RETRYING
        backoff_seconds = min(2 ** job.retry_count * 30, 3600)
        job.next_run_at = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(seconds=backoff_seconds)
    await session.flush()


async def due_jobs(session: AsyncSession, *, now: datetime.datetime | None = None, limit: int = 200) -> list[PublishingJob]:
    now = now or datetime.datetime.now(datetime.timezone.utc)
    result = await session.execute(
        select(PublishingJob)
        .where(
            PublishingJob.status.in_([JobStatus.PENDING, JobStatus.RETRYING]),
            PublishingJob.next_run_at.is_not(None),
            PublishingJob.next_run_at <= now,
        )
        .limit(limit)
    )
    return list(result.scalars().all())
