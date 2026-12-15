""""🎬 محتوای اینستاگرامی" — per-channel Instagram-style content
generation (section: reintroduced from an earlier/base bot, per-channel
this time). Three layers this module owns:

1. Per-channel background settings (`Channel.instagram_content_config`,
   one JSON column keyed by kind — same convention as the existing
   `watermark_config`): whether a channel removed its kind's default
   sample image, and/or set its own custom one.
2. Platform-wide default overrides (`GlobalSetting`, same DB-first
   pattern already used for `abangateway_api_token`): a Platform Admin
   can remove or replace any of the 5 shipped default sample images for
   *every* workspace at once — see پنل مدیریت → "تنظیمات پیش‌فرض
   کاربران".
3. `resolve_background_bytes`, which walks both layers plus the shipped
   static default (`content/story_render.load_default_background`) in
   priority order, so every render call site has exactly one function to
   call regardless of which layer is actually in effect.

4. "🕘 تولیدات اخیر" (`save_generation`/`mark_sent`/`list_active_drafts`/
   `get_draft`/`cleanup_expired_previews`): every generation is saved the
   moment its preview renders (`status="draft"`); sending it to a channel
   flips it to `status="sent"`; "✏️ ویرایش" updates the same row in place.
   All of it rides the same 24-hour clock as the base bot's "حذف فایل‌ها
   پس از ۲۴ ساعت" rule — see `GeneratedContentFile`'s own docstring for
   why that means deleting a Telegram message, not a local file, in this
   codebase.
"""

import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.content import story_render
from dastyar.integrations.telegram_api import TelegramAPIError, delete_message, download_file_bytes
from dastyar.models.content import GeneratedContentFile
from dastyar.models.workspace import Channel
from dastyar.services import global_settings_service

KINDS = ["story_single", "story_digest", "video_cover", "post_single", "post_multi"]

_PLATFORM_REMOVED_KEY = "instagram_default_bg_removed:{kind}"
_PLATFORM_CUSTOM_KEY = "instagram_default_bg_file:{kind}"


def _channel_kind_entry(channel: Channel, kind: str) -> dict:
    return (channel.instagram_content_config or {}).get(kind, {})


def channel_kind_status(channel: Channel, kind: str) -> str:
    """`"custom"` (channel uploaded its own image), `"removed"` (channel
    turned its default off and set nothing of its own), or `"default"`
    (using whatever `resolve_background_bytes` would fall through to).
    """
    entry = _channel_kind_entry(channel, kind)
    if entry.get("custom_background_file_id"):
        return "custom"
    if entry.get("default_removed"):
        return "removed"
    return "default"


async def set_default_removed(session: AsyncSession, channel: Channel, kind: str, removed: bool) -> None:
    config = dict(channel.instagram_content_config or {})
    entry = dict(config.get(kind, {}))
    entry["default_removed"] = removed
    config[kind] = entry
    channel.instagram_content_config = config
    await session.flush()


async def set_custom_background(session: AsyncSession, channel: Channel, kind: str, file_id: str | None) -> None:
    """`file_id=None` clears the channel's custom image, falling back to
    its default (unless that default was also removed) — the "🖼 تغییر
    تصویر و تنظیمات" button itself never disappears either way (section:
    "بعد از اینکه کاربر اعمال کرد باید دکمه ... نمایش داده بشه"), since the
    channel's kind screen always renders it regardless of this state.
    """
    config = dict(channel.instagram_content_config or {})
    entry = dict(config.get(kind, {}))
    entry["custom_background_file_id"] = file_id
    config[kind] = entry
    channel.instagram_content_config = config
    await session.flush()


async def get_platform_default_status(session: AsyncSession, kind: str) -> dict:
    removed = bool(await global_settings_service.get_setting(session, _PLATFORM_REMOVED_KEY.format(kind=kind)))
    custom_file_id = await global_settings_service.get_setting(session, _PLATFORM_CUSTOM_KEY.format(kind=kind))
    return {"removed": removed, "custom_file_id": custom_file_id or None}


async def set_platform_default_removed(session: AsyncSession, kind: str, removed: bool) -> None:
    await global_settings_service.set_setting(session, _PLATFORM_REMOVED_KEY.format(kind=kind), removed)


async def set_platform_default_custom(session: AsyncSession, kind: str, file_id: str | None) -> None:
    await global_settings_service.set_setting(session, _PLATFORM_CUSTOM_KEY.format(kind=kind), file_id)


async def resolve_background_bytes(session: AsyncSession, channel: Channel, kind: str) -> bytes | None:
    """`None` means "no background image — render on the plain gradient",
    exactly like `story_render`'s pre-existing behavior. Priority:
    channel's own custom upload > (channel default not removed) platform
    admin's custom replacement > platform admin's own removal choice >
    the shipped static default.
    """
    entry = _channel_kind_entry(channel, kind)
    custom_file_id = entry.get("custom_background_file_id")
    if custom_file_id:
        try:
            return await download_file_bytes(custom_file_id)
        except TelegramAPIError:
            pass  # fall through — a stale/revoked file_id shouldn't break generation

    if entry.get("default_removed"):
        return None

    platform = await get_platform_default_status(session, kind)
    if platform["custom_file_id"]:
        try:
            return await download_file_bytes(platform["custom_file_id"])
        except TelegramAPIError:
            pass

    if platform["removed"]:
        return None

    return story_render.load_default_background(kind)


async def save_generation(
    session: AsyncSession, *, existing: GeneratedContentFile | None, workspace_id: str, channel_id: str | None,
    kind: str, title: str, body: str | None, items: list[str] | None, chat_id: int | str,
    message_ids: list[int], file_ids: list[str],
) -> GeneratedContentFile:
    """Creates the draft row the moment a preview is first rendered, or —
    when `existing` is passed (the "✏️ ویرایش" path) — updates that same
    row's content/preview fields in place instead of creating a new one,
    so an edited generation keeps its original `id` and `created_at` (the
    24h window an edit is made within is never reset or extended by the
    edit itself).
    """
    if existing is not None:
        existing.title = title
        existing.body = body
        existing.items = items
        existing.chat_id = str(chat_id)
        existing.message_ids = message_ids
        existing.file_ids = file_ids
        await session.flush()
        return existing

    row = GeneratedContentFile(
        workspace_id=workspace_id, channel_id=channel_id, kind=kind, status="draft",
        title=title, body=body, items=items, chat_id=str(chat_id), message_ids=message_ids, file_ids=file_ids,
    )
    session.add(row)
    await session.flush()
    return row


async def mark_sent(session: AsyncSession, draft: GeneratedContentFile) -> None:
    """"📝 تعیین کپشن و ارسال در کانال": the generation has now been
    posted to its channel — it drops out of "🕘 تولیدات اخیر" (no longer
    a pending draft to edit), but the row survives until the normal 24h
    preview-message cleanup below.
    """
    draft.status = "sent"
    await session.flush()


async def get_draft(session: AsyncSession, draft_id: str) -> GeneratedContentFile | None:
    return (await session.execute(
        select(GeneratedContentFile).where(GeneratedContentFile.id == draft_id, GeneratedContentFile.status == "draft")
    )).scalar_one_or_none()


async def list_active_drafts(session: AsyncSession, channel_id: str) -> list[GeneratedContentFile]:
    """"🕘 تولیدات اخیر" for one channel — newest first."""
    return list((await session.execute(
        select(GeneratedContentFile)
        .where(GeneratedContentFile.channel_id == channel_id, GeneratedContentFile.status == "draft")
        .order_by(GeneratedContentFile.created_at.desc())
    )).scalars().all())


async def cleanup_expired_previews(session: AsyncSession, *, older_than_hours: int = 24) -> int:
    """Called by the hourly `cleanup_generated_content_previews` cron
    (`workers/tasks.py`). Deletes the Telegram preview message(s) for
    every row older than the retention window, then the row itself —
    always, even if a delete call failed (an already-gone message is the
    goal state anyway, not an error worth keeping the row around for).
    This is also what actually enforces "🕘 تولیدات اخیر"'s 24-hour edit
    window: once a draft row is gone, it simply no longer appears there.
    """
    cutoff = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=older_than_hours)
    rows = (await session.execute(select(GeneratedContentFile).where(GeneratedContentFile.created_at < cutoff))).scalars().all()
    for row in rows:
        for message_id in row.message_ids:
            await delete_message(row.chat_id, message_id)
        await session.delete(row)
    await session.flush()
    return len(rows)
