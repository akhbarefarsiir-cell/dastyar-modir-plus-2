import datetime

import pytest

from sqlalchemy import select

import dastyar.queue.client as queue_client
import dastyar.workers.tasks as worker_tasks
from dastyar.core.exceptions import RateLimited
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.content import PublishedMessage
from dastyar.models.enums import ContentType, JobStatus, ScheduleMode
from dastyar.services import publishing_service, workspace_service
from dastyar.services.scheduling import compute_next_run
from tests.conftest import make_workspace_with_owner


@pytest.mark.asyncio
async def test_immediate_job_is_due_right_away(session, no_redis):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6001, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100")

    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "hello"})
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    assert job.status == JobStatus.PENDING
    due = await publishing_service.due_jobs(session)
    assert job.id in [j.id for j in due]


@pytest.mark.asyncio
async def test_failed_job_retries_then_dead_letters(session, no_redis):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6002, name="WS2")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100")
    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "hello"})
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    for _ in range(publishing_service.DEFAULT_MAX_RETRIES):
        await publishing_service.mark_failed(session, job, "boom")
        assert job.status == JobStatus.RETRYING

    await publishing_service.mark_failed(session, job, "boom again")
    assert job.status == JobStatus.DEAD
    assert job.next_run_at is None


@pytest.mark.asyncio
async def test_create_publishing_job_enforces_the_publishing_rate_limit(session, no_redis, monkeypatch):
    """The "publishing" bucket in GlobalSetting.rate_limit_defaults was
    seeded from day one but nothing ever checked it — a workspace could
    hammer create_publishing_job without limit. This is now enforced,
    keyed by workspace_id, before anything else in the function runs.
    """
    async def _always_blocked(session, bucket, key, **kwargs):
        assert bucket == "publishing"
        raise RateLimited(bucket)

    monkeypatch.setattr(publishing_service.rate_limit_service, "enforce", _always_blocked)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6099, name="WSRateLimit")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100")
    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "hi"})

    with pytest.raises(RateLimited):
        await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])


@pytest.mark.asyncio
async def test_immediate_publish_runs_inline_when_redis_is_unreachable(session, monkeypatch):
    """The real bug a user hit: no Redis running (a local/dev setup) meant
    an "immediate publish" job was created PENDING and then nothing ever
    sent it — it just sat there forever. `enqueue_job`'s inline_fallback
    must actually deliver the content when there's no worker to dispatch to.
    """
    async def fake_no_pool():
        return None

    monkeypatch.setattr(queue_client, "get_redis_pool", fake_no_pool)

    sent = []

    async def fake_send_message(chat_id, text, reply_markup=None, parse_mode="HTML"):
        sent.append((chat_id, text))
        return {"message_id": 1}

    monkeypatch.setattr(worker_tasks, "send_message", fake_send_message)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6003, name="WS3")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100123")
    # Not testing the platform-wide default signature here — disable it so
    # the assertion below stays focused on the inline-fallback dispatch.
    await workspace_service.set_channel_signature_default_disabled(session, ctx, channel.id, True)
    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "hello world"})

    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    assert job.status == JobStatus.PUBLISHED
    assert sent == [("-100123", "hello world")]


@pytest.mark.asyncio
async def test_immediate_publish_records_a_published_message(session, monkeypatch):
    """`PublishingJob.channel_ids` only ever recorded target channels, never
    what was actually sent where — `_publish_job_content` must persist a
    `PublishedMessage` (workspace/channel/job/content_type/message_id/
    caption) for every successful per-channel send, the piece that backs
    "📊 گزارش‌ها → آخرین پیام‌های منتشرشده".
    """
    async def fake_no_pool():
        return None

    monkeypatch.setattr(queue_client, "get_redis_pool", fake_no_pool)

    async def fake_send_message(chat_id, text, reply_markup=None, parse_mode="HTML"):
        return {"message_id": 777}

    monkeypatch.setattr(worker_tasks, "send_message", fake_send_message)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6009, name="WS9")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100xyz")
    await workspace_service.set_channel_signature_default_disabled(session, ctx, channel.id, True)
    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "متن گزارش"})

    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])

    rows = (await session.execute(select(PublishedMessage))).scalars().all()
    assert len(rows) == 1
    row = rows[0]
    assert row.message_id == 777
    assert row.workspace_id == workspace.id
    assert row.channel_id == channel.id
    assert row.job_id == job.id
    assert row.content_type == ContentType.TEXT
    assert row.caption == "متن گزارش"
    assert row.sender_user_id == owner.id


def test_recurrence_respects_allowed_hours_and_days():
    after = datetime.datetime(2026, 1, 5, 23, 0, tzinfo=datetime.timezone.utc)  # a Monday
    recurrence = {"interval_minutes": 60, "days_of_week": [1, 2], "allowed_hours": [9]}
    next_run = compute_next_run(recurrence, after)
    assert next_run.hour == 9
    assert next_run.weekday() in (1, 2)


def test_recurrence_honors_the_configured_minute():
    """"در بخش محتوای تکرار شونده امکان تعیین دقیقه هم وجود داشته باشد" —
    besides the hour, the exact minute-of-hour is also configurable and
    stays pinned through the whole search, not left to whatever minute
    `after` happened to be at.
    """
    after = datetime.datetime(2026, 1, 5, 8, 50, tzinfo=datetime.timezone.utc)  # a Monday
    recurrence = {"interval_minutes": 60, "allowed_hours": [9], "minute": 15}
    next_run = compute_next_run(recurrence, after)
    assert next_run.hour == 9
    assert next_run.minute == 15
    assert next_run > after


def test_recurrence_default_minute_is_zero_for_backward_compatibility():
    after = datetime.datetime(2026, 1, 5, 8, 50, tzinfo=datetime.timezone.utc)
    recurrence = {"interval_minutes": 60, "allowed_hours": [9]}
    next_run = compute_next_run(recurrence, after)
    assert next_run.minute == 0


def test_recurrence_minute_snap_never_produces_a_time_at_or_before_after():
    """If snapping to the configured minute would land at/before `after`
    (here: after=10:50 + 5min interval=10:55, then snapping to :10 lands at
    10:10 — BEFORE after), the search must push forward an extra hour
    instead of ever returning a time at/before `after`.
    """
    after = datetime.datetime(2026, 1, 5, 10, 50, tzinfo=datetime.timezone.utc)
    recurrence = {"interval_minutes": 5, "minute": 10}
    next_run = compute_next_run(recurrence, after)
    assert next_run > after
    assert next_run.minute == 10


@pytest.mark.asyncio
async def test_recurring_job_gets_a_real_next_run_at(session, no_redis):
    """Regression: create_publishing_job left next_run_at as None for
    RECURRING mode whenever the caller didn't pass an explicit run_at (the
    bot UI never does — recurrence is day/hour rules, not a single time) —
    due_jobs() requires next_run_at IS NOT NULL, so the job silently never
    fired, ever."""
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6005, name="WS5")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100")
    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "recurring"})

    job = await publishing_service.create_publishing_job(
        session, ctx, content_id=content.id, channel_ids=[channel.id],
        schedule_mode=ScheduleMode.RECURRING, recurrence={"interval_minutes": 1440, "days_of_week": [], "allowed_hours": [9]},
    )

    assert job.next_run_at is not None
    assert job.next_run_at.hour == 9
    assert job.id in [j.id for j in await publishing_service.due_jobs(session, now=job.next_run_at)]


@pytest.mark.asyncio
async def test_get_and_update_content_text(session):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6006, name="WS6")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)

    text_content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "original"})
    updated = await publishing_service.update_content_text(session, ctx, text_content.id, text="edited")
    assert updated.raw_payload["text"] == "edited"

    photo_content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.PHOTO, raw_payload={"file_id": "f1", "caption": "old caption"})
    updated_photo = await publishing_service.update_content_text(session, ctx, photo_content.id, text="new caption")
    assert updated_photo.raw_payload["caption"] == "new caption"
    assert updated_photo.raw_payload["file_id"] == "f1"  # untouched


@pytest.mark.asyncio
async def test_claim_job_for_processing_is_a_one_time_atomic_claim(session, no_redis):
    """publishing_service.claim_job_for_processing is the compare-and-swap
    that stops the same PublishingJob from actually being sent twice when
    it's dispatched more than once (see the end-to-end regression right
    below for the real incident this fixes)."""
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6007, name="WS7")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100")
    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "x"})
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])
    job.status = JobStatus.PENDING  # create_publishing_job's own inline path may have already advanced it
    await session.flush()

    first = await publishing_service.claim_job_for_processing(session, job.id)
    assert first is not None
    assert first.status == JobStatus.PROCESSING

    second = await publishing_service.claim_job_for_processing(session, job.id)
    assert second is None  # already claimed — must not be handed out again

    assert await publishing_service.claim_job_for_processing(session, "does-not-exist") is None


@pytest.mark.asyncio
async def test_the_same_job_dispatched_four_times_only_sends_once(session, no_redis, monkeypatch):
    """Real production incident: a single message sent to the bot was
    posted to its channel 4 times. Root cause — scheduling_tick's minutely
    due_jobs() sweep kept re-enqueueing a PublishingJob that was still
    PENDING only because a worker backlog hadn't gotten to it yet, so 4
    separate arq dispatches existed for the same job_id, and
    process_publishing_job used to do a plain SELECT + unconditional
    mark_processing — every dispatch read status == PENDING and every one
    of them actually called _send_content. This reproduces exactly that
    shape (4 separate QueueJobRecords pointing at one PublishingJob.id, run
    one after another as arq would) and asserts the message goes out once.
    """
    import contextlib

    from dastyar.models.queue import QueueJobRecord

    sent = []

    async def fake_send_message(chat_id, text, reply_markup=None, parse_mode="HTML"):
        sent.append((chat_id, text))
        return {"message_id": 1}

    monkeypatch.setattr(worker_tasks, "send_message", fake_send_message)

    @contextlib.asynccontextmanager
    async def fake_session_scope():
        yield session

    monkeypatch.setattr(worker_tasks, "session_scope", fake_session_scope)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6008, name="WS8")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100dup")
    # Not testing the platform-wide default signature here — disable it so
    # the assertion below stays focused on the dedup behavior.
    await workspace_service.set_channel_signature_default_disabled(session, ctx, channel.id, True)
    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "فقط یک‌بار"})

    # no_redis stubs a real (non-None) pool whose own enqueue_job no-ops —
    # create_publishing_job takes the real dispatch path (not the inline
    # fallback) and the job stays PENDING, exactly the state it's really
    # in while sitting in Redis waiting for a worker to pick it up.
    job = await publishing_service.create_publishing_job(session, ctx, content_id=content.id, channel_ids=[channel.id])
    assert job.status == JobStatus.PENDING

    records = []
    for _ in range(4):
        record = QueueJobRecord(queue_name="publishing", job_type="process_publishing_job", payload={"job_id": job.id})
        session.add(record)
        await session.flush()
        records.append(record)

    for record in records:
        await worker_tasks.process_publishing_job(None, record.id)

    assert sent == [("-100dup", "فقط یک‌بار")]  # exactly once, not 4 times
    assert job.status == JobStatus.PUBLISHED


@pytest.mark.asyncio
async def test_scheduled_publish_does_not_send_immediately(session, no_redis):
    """SCHEDULED mode must not enqueue/dispatch at creation time — only a
    future `scheduling_tick` should ever pick it up (create_publishing_job
    only auto-enqueues for ScheduleMode.IMMEDIATE)."""
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6004, name="WS4")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100")
    content = await publishing_service.submit_direct_content(session, ctx, content_type=ContentType.TEXT, raw_payload={"text": "later"})

    run_at = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=3)
    job = await publishing_service.create_publishing_job(
        session, ctx, content_id=content.id, channel_ids=[channel.id], schedule_mode=ScheduleMode.SCHEDULED, run_at=run_at,
    )

    assert job.status == JobStatus.PENDING
    assert job.next_run_at == run_at
    assert job.id not in [j.id for j in await publishing_service.due_jobs(session)]
