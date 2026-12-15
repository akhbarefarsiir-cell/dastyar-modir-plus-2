"""Shared helpers every handler module uses to go from a raw Telegram
update to an authenticated `TenantContext` for the user's *active*
workspace. A user can belong to more than one Workspace (owner of one,
member of another); the active selection lives in FSM storage data so it
survives across the conversation without touching the DB on every message.

Also home to the two cross-cutting UI concerns every section needs:
`reply()` (works for both a Message from the persistent Reply Keyboard and
a CallbackQuery from an inline button, section: main menu must be a bottom
keyboard, not inline) and `require_active_subscription()` (publish-related
sections are gated behind an active Subscription, not shown fully-unlocked
to a brand-new Workspace).
"""

import logging

from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, Message
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.core.tenant import TenantContext, resolve_tenant_context
from dastyar.i18n import t
from dastyar.models.platform import User
from dastyar.services import bot_status_service, subscription_service, workspace_service

BotEvent = Message | CallbackQuery

logger = logging.getLogger(__name__)


async def ensure_user(session: AsyncSession, event: BotEvent) -> User:
    tg_user = event.from_user
    return await workspace_service.get_or_create_user(
        session, telegram_user_id=tg_user.id, username=tg_user.username, full_name=tg_user.full_name
    )


async def get_active_workspace_id(state: FSMContext) -> str | None:
    data = await state.get_data()
    return data.get("workspace_id")


async def set_active_workspace_id(state: FSMContext, workspace_id: str) -> None:
    await state.update_data(workspace_id=workspace_id)


async def resolve_active_context(session: AsyncSession, event: BotEvent, state: FSMContext) -> TenantContext | None:
    """Returns None if the user has no active workspace selected yet — the
    caller should fall back to a workspace picker in that case.
    """
    user = await ensure_user(session, event)
    workspace_id = await get_active_workspace_id(state)
    if workspace_id is None:
        workspaces = await workspace_service.list_user_workspaces(session, user.id)
        if len(workspaces) == 1:
            workspace_id = workspaces[0].id
            await set_active_workspace_id(state, workspace_id)
        else:
            return None
    return await resolve_tenant_context(session, event.from_user.id, workspace_id)


async def reply(event: BotEvent, text: str, reply_markup=None, **kwargs):
    """Send a reply regardless of whether `event` is a Message (triggered by
    a persistent Reply Keyboard button) or a CallbackQuery (triggered by an
    inline button inside a sub-screen) — every menu-entry handler is
    registered for both trigger types and shouldn't need an `isinstance`
    check of its own.
    """
    target = event.message if isinstance(event, CallbackQuery) else event
    return await target.answer(text, reply_markup=reply_markup, **kwargs)


async def require_active_subscription(event: BotEvent, session: AsyncSession, ctx: TenantContext, *, message_key: str) -> bool:
    """Gate for publish-related sections (Channels, Direct Content,
    Templates, Telegram->Rubika, Queue/Reports): a brand-new Workspace sees
    these buttons on the main menu, but opening one before an active
    Subscription exists shows a translated "upgrade first" message instead
    of the real screen. Returns True if the caller may proceed.
    """
    if await subscription_service.workspace_has_active_subscription(session, ctx.workspace_id):
        return True
    await reply(event, t(message_key, ctx.language))
    return False


async def send_preview_document(target: Message, file_id: str, caption: str, *, reply_markup=None) -> bool:
    """Best-effort "show what's currently configured" preview (watermark
    logo, font sample, ...) before asking for a replacement — never blocks
    the actual replace flow if the old file_id can't be resent (e.g. a
    legacy upload that predates a stricter file-type requirement).

    `reply_markup` (optional) lets the caller attach the very next step's
    buttons (e.g. "cancel") to this SAME message instead of sending them
    as a separate message right after — two back-to-back messages gave no
    real chance to actually look at the preview before the next one
    landed on top of it. Returns whether the preview was actually sent,
    so a caller that passed `reply_markup` here can skip sending it again
    in a fallback message when this returns False.
    """
    try:
        await target.answer_document(file_id, caption=caption, reply_markup=reply_markup)
        return True
    except Exception:
        logger.warning("could not resend preview document file_id=%s", file_id, exc_info=True)
        return False


def png_document_file_id(message: Message) -> str | None:
    """Every watermark-logo upload (workspace default, per-channel, and the
    Platform Admin's platform-wide default) must be a PNG sent as a FILE —
    `message.photo` is rejected even though Telegram accepts it as an
    image, because Telegram re-compresses a "photo" upload to JPEG and
    flattens transparency, which silently ruins a logo meant to overlay
    with a transparent background. Only `message.document` with an actual
    PNG mime type/extension qualifies.
    """
    if not message.document:
        return None
    mime_type = (message.document.mime_type or "").lower()
    file_name = (message.document.file_name or "").lower()
    if mime_type == "image/png" or file_name.endswith(".png"):
        return message.document.file_id
    return None


async def require_section_enabled(event: BotEvent, session: AsyncSession, ctx: TenantContext, section_key: str) -> bool:
    """A Platform Admin can temporarily disable a whole user-facing section
    (پنل مدیریت → 🚦 وضعیت ربات → 🧩 غیرفعال‌سازی بخش‌ها), immediately or on
    a schedule — checked at each section's own entry point, same pattern
    as `require_active_subscription`. Returns True if the caller may
    proceed.
    """
    if not await bot_status_service.is_section_disabled(session, section_key):
        return True
    await reply(event, t("botstatus.section_disabled_message", ctx.language))
    return False
