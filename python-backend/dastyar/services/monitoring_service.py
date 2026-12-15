"""Central Monitoring (section 55): a cheap, synchronous health snapshot of
every moving part — used by the Platform Dashboard and by `worker_api`
health endpoints. Each check is best-effort and never raises; a failed
check just reports `False`/an error string instead of taking the dashboard
down with it.
"""

import datetime

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.models.audit import ErrorLog
from dastyar.models.content import PublishingJob
from dastyar.models.enums import JobStatus
from dastyar.models.queue import QueueJobRecord
from dastyar.queue.client import get_redis_pool


async def check_database(session: AsyncSession) -> dict:
    try:
        await session.execute(text("SELECT 1"))
        return {"status": "UP"}
    except Exception as exc:  # pragma: no cover - defensive
        return {"status": "DOWN", "error": str(exc)}


async def check_redis() -> dict:
    try:
        pool = await get_redis_pool()
        await pool.ping()
        return {"status": "UP"}
    except Exception as exc:  # pragma: no cover - defensive
        return {"status": "DOWN", "error": str(exc)}


async def queue_depth(session: AsyncSession) -> dict:
    result = await session.execute(
        select(QueueJobRecord.queue_name, QueueJobRecord.status, func.count()).group_by(QueueJobRecord.queue_name, QueueJobRecord.status)
    )
    depth: dict[str, dict[str, int]] = {}
    for queue_name, status, count in result.all():
        depth.setdefault(queue_name, {})[status.value if isinstance(status, JobStatus) else status] = count
    return depth


async def get_monitoring_snapshot(session: AsyncSession) -> dict:
    return {
        "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "database": await check_database(session),
        "redis": await check_redis(),
        "queues": await queue_depth(session),
    }


async def recent_error_logs(session: AsyncSession, *, limit: int = 5) -> list[ErrorLog]:
    stmt = select(ErrorLog).order_by(ErrorLog.created_at.desc()).limit(limit)
    return list((await session.execute(stmt)).scalars().all())


async def recent_failed_publishing_jobs(session: AsyncSession, *, limit: int = 5) -> list[PublishingJob]:
    stmt = select(PublishingJob).where(PublishingJob.status == JobStatus.FAILED).order_by(PublishingJob.created_at.desc()).limit(limit)
    return list((await session.execute(stmt)).scalars().all())


async def get_bot_status_report(session: AsyncSession, *, sample_limit: int = 5) -> dict:
    """Everything an admin needs to answer "is the bot actually healthy
    right now?" in one screen: live DB/Redis checks, queue depths, and
    real samples of what's been failing — not just counts.
    """
    snapshot = await get_monitoring_snapshot(session)
    snapshot["recent_errors"] = await recent_error_logs(session, limit=sample_limit)
    snapshot["recent_failed_jobs"] = await recent_failed_publishing_jobs(session, limit=sample_limit)
    return snapshot
