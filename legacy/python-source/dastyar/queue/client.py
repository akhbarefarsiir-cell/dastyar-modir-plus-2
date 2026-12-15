import asyncio
import logging
import time
from collections.abc import Awaitable, Callable

from arq import ArqRedis
from arq.connections import RedisSettings, create_pool
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.config import get_settings
from dastyar.models.queue import QueueJobRecord

logger = logging.getLogger(__name__)

_pool: ArqRedis | None = None
_DOWN_RECHECK_SECONDS = 15
_last_failure_at: float | None = None


def _redis_settings() -> RedisSettings:
    return RedisSettings.from_dsn(get_settings().redis_url)


async def get_redis_pool() -> ArqRedis | None:
    """Returns None instead of raising when Redis is unreachable — lets
    `enqueue_job` degrade gracefully (record kept, dispatch skipped) instead
    of taking down the Bot process for local/dev setups that don't have
    Redis running yet. A real deployment must have Redis reachable for
    background jobs to ever actually run.

    A failed attempt is itself cached for `_DOWN_RECHECK_SECONDS`: this
    runs on every single publish/transfer, each holding an open DB write
    transaction (the caller already flushed a QueueJobRecord insert before
    calling this) — without caching the failure, a Redis outage meant every
    one of those calls re-paid the full 2-second connect timeout *while
    holding that transaction open*, and a burst of near-simultaneous
    updates (an album posted to a channel, several users at once) could
    stack up enough overlapping locks to blow past SQLite's write-lock
    wait and fail with "database is locked" — not from writing too much,
    from each writer sitting there for 2 real seconds first.
    """
    global _pool, _last_failure_at
    if _pool is not None:
        return _pool
    if _last_failure_at is not None and (time.monotonic() - _last_failure_at) < _DOWN_RECHECK_SECONDS:
        return None
    try:
        _pool = await asyncio.wait_for(create_pool(_redis_settings()), timeout=2)
        _last_failure_at = None
        return _pool
    except Exception as exc:
        _last_failure_at = time.monotonic()
        logger.warning("Redis unreachable (%s) — queue jobs will be recorded but not dispatched", exc)
        return None


async def enqueue_job(
    session: AsyncSession,
    *,
    queue_name: str,
    job_type: str,
    payload: dict,
    workspace_id: str | None = None,
    max_attempts: int = 5,
    defer_until=None,
    inline_fallback: Callable[[AsyncSession], Awaitable[object | None]] | None = None,
) -> QueueJobRecord:
    """Every background job is pushed through here, never straight to arq —
    this is what lets the Monitoring dashboard (section 55) and Platform
    Audit trail show queue depth/dead-letters without reading Redis
    internals directly (mirrors `queue_jobs` in docs/DATABASE_SCHEMA.md).

    `inline_fallback`, when given, runs the job's own work right here (in
    the caller's session) instead of leaving the record permanently
    PENDING when Redis/arq isn't reachable — a local/dev setup with no
    Redis running would otherwise accept "publish now" and then silently
    never publish anything. A real deployment with a working worker never
    exercises this path since `pool` is never None there.
    """
    record = QueueJobRecord(
        queue_name=queue_name,
        job_type=job_type,
        payload=payload,
        workspace_id=workspace_id,
        max_attempts=max_attempts,
        run_at=defer_until,
    )
    session.add(record)
    await session.flush()

    pool = await get_redis_pool()
    if pool is None:
        logger.warning(
            "skipping dispatch for job_type=%s queue=%s (record %s) — Redis unavailable; "
            "row stays PENDING until a worker with Redis access re-enqueues it",
            job_type, queue_name, record.id,
        )
        if inline_fallback is not None:
            logger.info("running job_type=%s (record %s) inline instead — no Redis to dispatch it to", job_type, record.id)
            result = await inline_fallback(session)
            # Keep the durable bookkeeping row consistent with the inline
            # execution. A previous implementation left queue_jobs=PENDING
            # even when the publishing job had already succeeded.
            if isinstance(result, str):
                try:
                    from dastyar.models.enums import JobStatus
                    record.status = JobStatus(result)
                except ValueError:
                    logger.warning("inline job returned unknown status %r for record %s", result, record.id)
        return record

    await pool.enqueue_job(
        job_type,
        record.id,
        _queue_name=queue_name,
        _defer_until=defer_until,
        _job_try=1,
    )
    return record
