"""Ambient "just send it" publishing (redesign spec's closing requirement):
once a Workspace has an active Subscription and at least one active
Channel, any text/photo/video/voice/file sent OR forwarded directly to the
bot — no menu button, no destination picker — is treated as content and
routed to every active Channel using THAT channel's own default queue
mode (`Channel.default_schedule_mode` — فوری/زمان‌دار/دوره‌ای/پیش‌نویس,
configured under مدیریت کانال‌ها → صف انتشار) and its own settings
(caption rules, signature, watermark, Rubika relay — `workers/tasks.py`).

Registered LAST in `bot/main.py`'s router chain on purpose: every other
router (menu buttons, FSM wizards, Platform Admin) gets first refusal on a
message via aiogram's first-match-wins dispatch, so this only ever sees
whatever nothing else claimed — a workspace-naming prompt, an "add channel"
step, etc. keep working exactly as before.
"""

import datetime

from aiogram import Router
from aiogram.fsm.context import FSMContext
from aiogram.types import Message
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import resolve_active_context
from dastyar.core.exceptions import RateLimited
from dastyar.i18n import t
from dastyar.models.enums import ContentType, JobStatus, ScheduleMode
from dastyar.models.workspace import Channel
from dastyar.services import publishing_service, subscription_service, workspace_service
from dastyar.services.scheduling import compute_next_run

router = Router(name="auto_publish")

_IRAN_OFFSET = datetime.timedelta(hours=3, minutes=30)


def _content_from_message(message: Message) -> tuple[ContentType, dict] | None:
    """`caption_html`/`text_html` (via aiogram's `Message.html_text`, which
    covers both the `text` and `caption` case already) are captured
    ADDITIVELY alongside the existing plain `caption`/`text` — the plain
    fields keep driving the Telegram/Rubika publish path exactly as
    before; the HTML variant only feeds the Bale/Eitaa relay's formatting
    preservation (`workers/tasks.py`), so this changes nothing about
    existing behavior.
    """
    html_text = message.html_text or ""
    if message.photo:
        return ContentType.PHOTO, {"file_id": message.photo[-1].file_id, "caption": message.caption or "", "caption_html": html_text}
    if message.video:
        return ContentType.VIDEO, {"file_id": message.video.file_id, "caption": message.caption or "", "caption_html": html_text}
    if message.voice:
        return ContentType.VOICE, {"file_id": message.voice.file_id, "caption": message.caption or "", "caption_html": html_text}
    if message.document:
        return ContentType.FILE, {"file_id": message.document.file_id, "caption": message.caption or "", "caption_html": html_text}
    if message.text:
        return ContentType.TEXT, {"text": message.text, "text_html": html_text}
    return None


def _schedule_group_key(channel: Channel) -> tuple:
    """Channels sharing the exact same mode+config become one job — a
    dict isn't hashable, so the config is flattened into a sorted tuple.
    """
    config = channel.default_schedule_config or {}
    return channel.default_schedule_mode, tuple(sorted(config.items()))


def _run_at_for_scheduled_delay(delay_minutes: int) -> datetime.datetime:
    """"زمان‌دار" (SCHEDULED) means a fixed delay from the moment content
    arrives, not a fixed time of day: pick 2 minutes, send the bot
    something, it publishes 2 minutes later — every occurrence, not just
    the first."""
    return datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(minutes=delay_minutes)


async def _create_job_for_group(session, ctx, content_id: str, mode: ScheduleMode, config: dict, channel_ids: list[str]):
    if mode == ScheduleMode.SCHEDULED:
        run_at = _run_at_for_scheduled_delay(config.get("delay_minutes", 5))
        return await publishing_service.create_publishing_job(
            session, ctx, content_id=content_id, channel_ids=channel_ids, schedule_mode=mode, run_at=run_at,
        )
    if mode == ScheduleMode.RECURRING:
        return await publishing_service.create_publishing_job(
            session, ctx, content_id=content_id, channel_ids=channel_ids, schedule_mode=mode, recurrence=config,
        )
    if mode == ScheduleMode.MANUAL_APPROVAL:
        return await publishing_service.create_publishing_job(
            session, ctx, content_id=content_id, channel_ids=channel_ids, requires_approval=True,
        )
    return await publishing_service.create_publishing_job(
        session, ctx, content_id=content_id, channel_ids=channel_ids, schedule_mode=ScheduleMode.IMMEDIATE,
    )


def _status_message(job, lang: str) -> str:
    if job.status == JobStatus.PUBLISHED:
        return t("content.published_now", lang)
    if job.schedule_mode == ScheduleMode.MANUAL_APPROVAL:
        return t("content.saved_as_draft", lang, job_id=job.id[:8])
    if job.schedule_mode in (ScheduleMode.SCHEDULED, ScheduleMode.RECURRING) and job.next_run_at:
        local_time = job.next_run_at + _IRAN_OFFSET
        return t("content.scheduled", lang, date=local_time.strftime("%Y-%m-%d"), time=local_time.strftime("%H:%M"), job_id=job.id[:8])
    if job.status == JobStatus.PENDING:
        return t("content.queued", lang, job_id=job.id[:8])
    return t("content.publish_failed", lang, error=job.last_error or "-")


@router.message()
async def on_ambient_content(message: Message, session: AsyncSession, state: FSMContext) -> None:
    if message.text and message.text.startswith("/"):
        return  # an unrecognized slash command, not content to publish
    ctx = await resolve_active_context(session, message, state)
    if ctx is None:
        return  # no active Workspace selected yet — onboarding handles this, not us
    if not await subscription_service.workspace_has_active_subscription(session, ctx.workspace_id):
        return

    parsed = _content_from_message(message)
    if parsed is None:
        return
    content_type, raw_payload = parsed

    channels = [c for c in await workspace_service.list_channels(session, ctx, active_only=True) if c.is_default_destination]
    if not channels:
        await message.answer(t("content.no_channels", ctx.language))
        return

    content = await publishing_service.submit_direct_content(session, ctx, content_type=content_type, raw_payload=raw_payload)

    groups: dict[tuple, list[Channel]] = {}
    for channel in channels:
        groups.setdefault(_schedule_group_key(channel), []).append(channel)

    results = []
    for (mode, config_items), group_channels in groups.items():
        try:
            job = await _create_job_for_group(session, ctx, content.id, mode, dict(config_items), [c.id for c in group_channels])
        except RateLimited:
            await message.answer(t("security.rate_limited", ctx.language))
            return
        results.append(job)

    for job in results:
        await message.answer(_status_message(job, ctx.language))
