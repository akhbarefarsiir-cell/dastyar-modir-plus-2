from arq import cron
from arq.connections import RedisSettings

from dastyar.config import get_settings
from dastyar.queue.queues import MEDIA_QUEUE, NOTIFICATIONS_QUEUE, PUBLISHING_QUEUE
from dastyar.workers.tasks import check_pending_gateway_payments, cleanup_generated_content_previews, process_publishing_job, scheduling_tick


class WorkerSettings:
    """Default worker process — the one `docs/DEPLOYMENT.md` and
    `help/INSTALLATION.md` set up as the single `dastyar-worker` systemd
    unit. arq's `Worker` only ever polls ONE Redis queue key
    (`self.queue_name`, a single string — there is no multi-queue
    listening despite what an earlier version of this docstring claimed);
    every `enqueue_job(...)` call in this codebase passes an explicit
    `_queue_name` (`PUBLISHING_QUEUE`, see `dastyar/queue/queues.py`),
    never arq's own default `'arq:queue'`. Not setting `queue_name` here
    left the base class polling `'arq:queue'` — a key nothing ever
    enqueues to — so this worker durably logged "healthy" while silently
    never running a single publishing job: every `PublishingJob` stayed
    PENDING forever once Redis was actually reachable (a workspace with
    Redis down before this was masked by `enqueue_job`'s inline fallback,
    which is why this went unnoticed until a real deployment). `queue_name`
    now matches `PUBLISHING_QUEUE` so this single worker actually does
    what its systemd unit promises: process every real publishing job.
    """

    functions = [process_publishing_job]
    cron_jobs = [
        cron(scheduling_tick, minute=set(range(60)), run_at_startup=True),
        cron(check_pending_gateway_payments, minute=set(range(60)), run_at_startup=True),
        # Hourly, not every-minute: this only ever deletes a preview once
        # it's already 24h+ old, so minute-level timing doesn't matter.
        cron(cleanup_generated_content_previews, minute=0, run_at_startup=True),
    ]
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
    queue_name = PUBLISHING_QUEUE
    max_jobs = 20
    job_timeout = 300


class PublishingWorkerSettings(WorkerSettings):
    queue_name = PUBLISHING_QUEUE
    functions = [process_publishing_job]
    cron_jobs = [
        cron(scheduling_tick, minute=set(range(60)), run_at_startup=True),
        cron(check_pending_gateway_payments, minute=set(range(60)), run_at_startup=True),
        # Hourly, not every-minute: this only ever deletes a preview once
        # it's already 24h+ old, so minute-level timing doesn't matter.
        cron(cleanup_generated_content_previews, minute=0, run_at_startup=True),
    ]


__all__ = ["WorkerSettings", "PublishingWorkerSettings", "MEDIA_QUEUE", "NOTIFICATIONS_QUEUE"]
