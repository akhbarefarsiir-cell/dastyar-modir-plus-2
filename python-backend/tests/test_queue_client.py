"""dastyar/queue/client.py::get_redis_pool caches a *failed* connection
attempt too, not just a successful one. Without this, every single
publish/transfer while Redis is down re-paid the full connect timeout —
while holding an open DB write transaction from the caller — and a burst
of near-simultaneous updates could stack up enough overlapping locks to
trip SQLite's "database is locked" (a real production report).
"""

from unittest.mock import AsyncMock

import pytest

import dastyar.queue.client as queue_client
from dastyar.queue.queues import PUBLISHING_QUEUE


@pytest.mark.asyncio
async def test_failed_redis_connection_is_cached_for_the_ttl(monkeypatch):
    monkeypatch.setattr(queue_client, "_pool", None)
    monkeypatch.setattr(queue_client, "_last_failure_at", None)

    attempts = 0

    async def fake_create_pool(*args, **kwargs):
        nonlocal attempts
        attempts += 1
        raise ConnectionError("no redis here")

    monkeypatch.setattr(queue_client, "create_pool", fake_create_pool)

    first = await queue_client.get_redis_pool()
    second = await queue_client.get_redis_pool()
    third = await queue_client.get_redis_pool()

    assert first is None
    assert second is None
    assert third is None
    assert attempts == 1  # only the first call actually touched the network


@pytest.mark.asyncio
async def test_redis_recheck_after_ttl_expires(monkeypatch):
    monkeypatch.setattr(queue_client, "_pool", None)
    monkeypatch.setattr(queue_client, "_last_failure_at", None)
    monkeypatch.setattr(queue_client, "_DOWN_RECHECK_SECONDS", 0)

    attempts = 0

    async def fake_create_pool(*args, **kwargs):
        nonlocal attempts
        attempts += 1
        raise ConnectionError("still down")

    monkeypatch.setattr(queue_client, "create_pool", fake_create_pool)

    await queue_client.get_redis_pool()
    await queue_client.get_redis_pool()

    assert attempts == 2  # TTL of 0 means every call re-attempts


@pytest.mark.asyncio
async def test_enqueue_job_dispatches_to_the_exact_queue_the_deployed_worker_polls(session, monkeypatch):
    """Regression: `dastyar-worker.service` (docs/DEPLOYMENT.md,
    help/INSTALLATION.md) runs the single, plain
    `dastyar.workers.settings.WorkerSettings` class. arq's `Worker` polls
    exactly ONE Redis queue key (`self.queue_name`) — never every queue
    despite an earlier docstring's claim. Before this test existed,
    `WorkerSettings` didn't set `queue_name` at all, so it silently
    defaulted to arq's own `'arq:queue'`, while every real
    `enqueue_job(...)` call in the app dispatches to `PUBLISHING_QUEUE`
    ("publishing") — a key that plain `WorkerSettings` never polled. Every
    PublishingJob enqueued through a reachable Redis sat PENDING forever;
    it only ever "worked" when Redis was unreachable and the inline
    fallback ran instead, which is why this went unnoticed until a real
    deployment had Redis actually running. This asserts the queue a real
    publish dispatches to is the exact queue the deployed worker polls.
    """
    from dastyar.workers.settings import PublishingWorkerSettings, WorkerSettings

    fake_pool = AsyncMock()
    monkeypatch.setattr(queue_client, "get_redis_pool", AsyncMock(return_value=fake_pool))

    record = await queue_client.enqueue_job(session, queue_name=PUBLISHING_QUEUE, job_type="process_publishing_job", payload={"job_id": "x"})

    dispatched_queue_name = fake_pool.enqueue_job.await_args.kwargs["_queue_name"]
    assert dispatched_queue_name == PUBLISHING_QUEUE
    # the single-process deployment (plain WorkerSettings) must poll this
    # exact queue, or the job it just recorded (`record`) is dispatched
    # into a void no running worker ever reads from
    assert WorkerSettings.queue_name == dispatched_queue_name
    assert PublishingWorkerSettings.queue_name == dispatched_queue_name
    assert record is not None
