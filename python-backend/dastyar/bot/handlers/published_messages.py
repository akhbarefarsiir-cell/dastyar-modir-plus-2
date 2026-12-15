""""📊 گزارش‌ها → 🗂 آخرین پیام‌های منتشرشده": list every message the
Publishing worker has actually posted to a channel (`PublishedMessage`,
`services/published_messages_service.py`), and let the workspace user
edit one in place or delete it — one at a time, or several at once via a
bulk ☑️/⬜️ selection (selection tracked in FSM state).

Also "🔎 گزارش پیشرفته": the same table filtered by a time-range preset
and/or which admin's content it was (`PublishedMessage.sender_user_id`),
combinable — a read-only report, no edit/delete controls of its own.
"""

import datetime

from aiogram import Router
from aiogram.exceptions import TelegramBadRequest
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, Message
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, require_active_subscription, require_section_enabled, reply, resolve_active_context
from dastyar.bot.keyboards import confirm_cancel
from dastyar.bot.states import PublishedMessagesManage
from dastyar.core.exceptions import NotFound
from dastyar.core.tenant import TenantContext
from dastyar.i18n import t
from dastyar.integrations.telegram_api import TelegramAPIError
from dastyar.models.content import PublishedMessage
from dastyar.models.enums import ContentType
from dastyar.models.platform import User
from dastyar.models.workspace import Channel
from dastyar.services import published_messages_service

router = Router(name="published_messages")

_CONTENT_TYPE_EMOJI = {
    ContentType.TEXT: "📝", ContentType.PHOTO: "🖼", ContentType.VIDEO: "🎬",
    ContentType.FILE: "📎", ContentType.VOICE: "🎙",
}

_IRAN_OFFSET = datetime.timedelta(hours=3, minutes=30)
_RANGE_KEYS = ("today", "yesterday", "last7", "last30", "all")


async def _safe_edit_text(message: Message, text: str, reply_markup: InlineKeyboardMarkup) -> None:
    """Real production bug: "♻️ پاک‌کردن فیلترها" on an already-default
    "🔎 گزارش پیشرفته" screen re-renders the exact same text+keyboard —
    Telegram rejects an `editMessageText` whose content is byte-for-byte
    identical to what's already there with `Bad Request: message is not
    modified`, which (unhandled) surfaced as the bot's generic error
    screen on a button that had nothing to actually change. Every screen
    in this module that re-renders in place after a no-op action
    (filters reset, a toggle back to the same view, ...) goes through
    this instead of calling `edit_text` directly.
    """
    try:
        await message.edit_text(text, reply_markup=reply_markup)
    except TelegramBadRequest as exc:
        if "message is not modified" not in str(exc):
            raise


async def _channel_names(session: AsyncSession, rows: list[PublishedMessage]) -> dict[str, str]:
    channel_ids = {r.channel_id for r in rows}
    if not channel_ids:
        return {}
    channels = (await session.execute(select(Channel).where(Channel.id.in_(channel_ids)))).scalars().all()
    return {c.id: c.name for c in channels}


def _row_label(row: PublishedMessage, channel_names: dict[str, str], lang: str) -> str:
    emoji = _CONTENT_TYPE_EMOJI.get(row.content_type, "📄")
    channel_name = channel_names.get(row.channel_id, "?")
    excerpt = row.caption.strip().splitlines()[0][:30] if row.caption and row.caption.strip() else t("pubmsg.no_text", lang)
    return f"{emoji} {channel_name} — {excerpt}"


def _list_keyboard(rows: list[PublishedMessage], channel_names: dict[str, str], selected: set[str], lang: str) -> InlineKeyboardMarkup:
    kb_rows: list[list[InlineKeyboardButton]] = []
    for row in rows:
        mark = "☑️" if row.id in selected else "⬜️"
        kb_rows.append([InlineKeyboardButton(text=f"{mark} {_row_label(row, channel_names, lang)}", callback_data=f"pubmsg:toggle:{row.id}")])
        kb_rows.append([
            InlineKeyboardButton(text=t("pubmsg.edit_button", lang), callback_data=f"pubmsg:edit_start:{row.id}"),
            InlineKeyboardButton(text=t("pubmsg.delete_button", lang), callback_data=f"pubmsg:delete_start:{row.id}"),
        ])
    if selected:
        kb_rows.append([InlineKeyboardButton(text=t("pubmsg.bulk_delete_button", lang).format(count=len(selected)), callback_data="pubmsg:bulk_delete_start")])
    kb_rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="menu:reports")])
    return InlineKeyboardMarkup(inline_keyboard=kb_rows)


async def _render_list(event: BotEvent, session: AsyncSession, ctx: TenantContext, state: FSMContext) -> None:
    rows = await published_messages_service.list_recent(session, ctx)
    if not rows:
        await reply(event, t("pubmsg.empty", ctx.language), reply_markup=InlineKeyboardMarkup(
            inline_keyboard=[[InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="menu:reports")]]
        ))
        return

    data = await state.get_data()
    visible_ids = {r.id for r in rows}
    selected = set(data.get("pubmsg_selected", [])) & visible_ids
    await state.update_data(pubmsg_selected=list(selected))

    channel_names = await _channel_names(session, rows)
    text = t("pubmsg.list_title", ctx.language)
    markup = _list_keyboard(rows, channel_names, selected, ctx.language)
    if isinstance(event, CallbackQuery):
        await _safe_edit_text(event.message, text, markup)
    else:
        await reply(event, text, reply_markup=markup)


async def on_pubmsg_list(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, event, state)
    if not await require_section_enabled(event, session, ctx, "queue_reports"):
        return
    if not await require_active_subscription(event, session, ctx, message_key="reports.need_subscription"):
        return
    await state.update_data(pubmsg_selected=[])
    await _render_list(event, session, ctx, state)


router.callback_query(lambda c: c.data == "pubmsg:list")(on_pubmsg_list)


@router.callback_query(lambda c: c.data.startswith("pubmsg:toggle:"))
async def on_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    row_id = callback.data.split(":", 2)[2]
    data = await state.get_data()
    selected = set(data.get("pubmsg_selected", []))
    selected.symmetric_difference_update({row_id})
    await state.update_data(pubmsg_selected=list(selected))

    ctx = await resolve_active_context(session, callback, state)
    await _render_list(callback, session, ctx, state)


@router.callback_query(lambda c: c.data.startswith("pubmsg:edit_start:"))
async def on_edit_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    row_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    try:
        row = await published_messages_service.get_message(session, ctx, row_id)
    except NotFound:
        await callback.answer(t("pubmsg.not_found", ctx.language), show_alert=True)
        return

    await state.update_data(pubmsg_edit_id=row.id)
    await state.set_state(PublishedMessagesManage.waiting_new_caption)
    await callback.message.answer(
        t("pubmsg.ask_new_text", ctx.language),
        reply_markup=InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.cancel", ctx.language), callback_data="pubmsg:edit_cancel")]]),
    )


@router.callback_query(lambda c: c.data == "pubmsg:edit_cancel")
async def on_edit_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    ctx = await resolve_active_context(session, callback, state)
    await _render_list(callback, session, ctx, state)


@router.message(PublishedMessagesManage.waiting_new_caption)
async def on_new_text_received(message: Message, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    row_id = data.get("pubmsg_edit_id")
    try:
        row = await published_messages_service.get_message(session, ctx, row_id)
    except NotFound:
        await state.set_state(None)
        await message.answer(t("pubmsg.not_found", ctx.language))
        return

    try:
        await published_messages_service.edit_message(session, row, message.text.strip())
    except TelegramAPIError as exc:
        await message.answer(t("pubmsg.edit_failed", ctx.language).format(error=str(exc)))
        return

    await state.set_state(None)
    await message.answer(t("pubmsg.edit_success", ctx.language))
    await _render_list(message, session, ctx, state)


@router.callback_query(lambda c: c.data.startswith("pubmsg:delete_start:"))
async def on_delete_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    row_id = callback.data.split(":", 2)[2]
    await state.update_data(pubmsg_delete_id=row_id)
    ctx = await resolve_active_context(session, callback, state)
    await callback.message.answer(
        t("pubmsg.confirm_delete_one", ctx.language),
        reply_markup=confirm_cancel("pubmsg:delete_confirm", "pubmsg:delete_cancel", ctx.language),
    )


@router.callback_query(lambda c: c.data == "pubmsg:delete_cancel")
async def on_delete_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    await _render_list(callback, session, ctx, state)


@router.callback_query(lambda c: c.data == "pubmsg:delete_confirm")
async def on_delete_confirm(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    data = await state.get_data()
    row_id = data.get("pubmsg_delete_id")
    ctx = await resolve_active_context(session, callback, state)
    try:
        row = await published_messages_service.get_message(session, ctx, row_id)
    except NotFound:
        await callback.answer(t("pubmsg.not_found", ctx.language), show_alert=True)
        await _render_list(callback, session, ctx, state)
        return

    ok = await published_messages_service.delete_published_message(session, row)
    await callback.answer(t("pubmsg.deleted_one" if ok else "pubmsg.deleted_one_partial", ctx.language), show_alert=True)
    await _render_list(callback, session, ctx, state)


@router.callback_query(lambda c: c.data == "pubmsg:bulk_delete_start")
async def on_bulk_delete_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    data = await state.get_data()
    selected = data.get("pubmsg_selected", [])
    ctx = await resolve_active_context(session, callback, state)
    if not selected:
        await callback.answer(t("pubmsg.nothing_selected", ctx.language), show_alert=True)
        return
    await callback.message.answer(
        t("pubmsg.confirm_delete_bulk", ctx.language).format(count=len(selected)),
        reply_markup=confirm_cancel("pubmsg:bulk_delete_confirm", "pubmsg:delete_cancel", ctx.language),
    )


@router.callback_query(lambda c: c.data == "pubmsg:bulk_delete_confirm")
async def on_bulk_delete_confirm(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    data = await state.get_data()
    selected: list[str] = data.get("pubmsg_selected", [])
    ctx = await resolve_active_context(session, callback, state)

    ok_count = 0
    for row_id in selected:
        try:
            row = await published_messages_service.get_message(session, ctx, row_id)
        except NotFound:
            continue
        if await published_messages_service.delete_published_message(session, row):
            ok_count += 1

    await state.update_data(pubmsg_selected=[])
    await callback.answer(t("pubmsg.bulk_deleted", ctx.language).format(ok=ok_count, total=len(selected)), show_alert=True)
    await _render_list(callback, session, ctx, state)


# --- "🔎 گزارش پیشرفته": time-range + per-admin filter (read-only) ---

def _range_bounds(key: str) -> tuple[datetime.datetime | None, datetime.datetime | None]:
    """Boundaries are computed in Iran local time (same `_IRAN_OFFSET`
    convention as `direct_content.py`'s schedule picker) so "امروز"/"دیروز"
    line up with the workspace user's own calendar day, not UTC's.
    """
    now = datetime.datetime.now(datetime.timezone.utc)
    if key == "last7":
        return now - datetime.timedelta(days=7), now
    if key == "last30":
        return now - datetime.timedelta(days=30), now
    if key in ("today", "yesterday"):
        now_iran = now + _IRAN_OFFSET
        today_start_iran = datetime.datetime.combine(now_iran.date(), datetime.time())
        today_start_utc = (today_start_iran - _IRAN_OFFSET).replace(tzinfo=datetime.timezone.utc)
        if key == "today":
            return today_start_utc, now
        return today_start_utc - datetime.timedelta(days=1), today_start_utc
    return None, None  # "all" or anything unrecognized


def _sender_label(user: User | None, lang: str) -> str:
    if user is None:
        return t("pubmsg.unknown_sender", lang)
    if user.username:
        return f"@{user.username}"
    return user.full_name or f"#{user.telegram_user_id}"


def _report_filters_keyboard(range_key: str, sender_label: str, lang: str) -> InlineKeyboardMarkup:
    range_label = t(f"pubmsg.range.{range_key}", lang)
    return InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("pubmsg.report_range_label", lang).format(value=range_label), callback_data="pubmsg:report_range_menu")],
        [InlineKeyboardButton(text=t("pubmsg.report_sender_label", lang).format(value=sender_label), callback_data="pubmsg:report_sender_menu")],
        [InlineKeyboardButton(text=t("pubmsg.report_show_button", lang), callback_data="pubmsg:report_show")],
        [InlineKeyboardButton(text=t("pubmsg.report_reset_button", lang), callback_data="pubmsg:report_reset")],
        [InlineKeyboardButton(text=t("common.back", lang), callback_data="menu:reports")],
    ])


async def _render_report_filters(event: BotEvent, session: AsyncSession, ctx: TenantContext, state: FSMContext) -> None:
    data = await state.get_data()
    range_key = data.get("report_range", "all")
    sender_id = data.get("report_sender_id")
    sender_label = t("pubmsg.sender_all", ctx.language)
    if sender_id:
        user = (await session.execute(select(User).where(User.id == sender_id))).scalar_one_or_none()
        sender_label = _sender_label(user, ctx.language)

    markup = _report_filters_keyboard(range_key, sender_label, ctx.language)
    text = t("pubmsg.report_title", ctx.language)
    if isinstance(event, CallbackQuery):
        await _safe_edit_text(event.message, text, markup)
    else:
        await reply(event, text, reply_markup=markup)


async def on_report_start(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, event, state)
    if not await require_section_enabled(event, session, ctx, "queue_reports"):
        return
    if not await require_active_subscription(event, session, ctx, message_key="reports.need_subscription"):
        return
    data = await state.get_data()
    if "report_range" not in data:
        await state.update_data(report_range="all", report_sender_id=None)
    await _render_report_filters(event, session, ctx, state)


router.callback_query(lambda c: c.data == "pubmsg:report_start")(on_report_start)


@router.callback_query(lambda c: c.data == "pubmsg:report_range_menu")
async def on_report_range_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    rows = [[InlineKeyboardButton(text=t(f"pubmsg.range.{key}", ctx.language), callback_data=f"pubmsg:report_range:{key}")] for key in _RANGE_KEYS]
    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="pubmsg:report_start")])
    await _safe_edit_text(callback.message, t("pubmsg.report_pick_range", ctx.language), InlineKeyboardMarkup(inline_keyboard=rows))


@router.callback_query(lambda c: c.data.startswith("pubmsg:report_range:"))
async def on_report_range_set(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    key = callback.data.split(":", 2)[2]
    await state.update_data(report_range=key)
    ctx = await resolve_active_context(session, callback, state)
    await _render_report_filters(callback, session, ctx, state)


@router.callback_query(lambda c: c.data == "pubmsg:report_sender_menu")
async def on_report_sender_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    senders = await published_messages_service.list_senders(session, ctx)
    rows = [[InlineKeyboardButton(text=t("pubmsg.sender_all", ctx.language), callback_data="pubmsg:report_sender:all")]]
    rows += [[InlineKeyboardButton(text=_sender_label(user, ctx.language), callback_data=f"pubmsg:report_sender:{user.id}")] for user in senders]
    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="pubmsg:report_start")])
    text = t("pubmsg.report_pick_sender", ctx.language) if senders else t("pubmsg.report_no_senders", ctx.language)
    await _safe_edit_text(callback.message, text, InlineKeyboardMarkup(inline_keyboard=rows))


@router.callback_query(lambda c: c.data.startswith("pubmsg:report_sender:"))
async def on_report_sender_set(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    value = callback.data.split(":", 2)[2]
    await state.update_data(report_sender_id=None if value == "all" else value)
    ctx = await resolve_active_context(session, callback, state)
    await _render_report_filters(callback, session, ctx, state)


@router.callback_query(lambda c: c.data == "pubmsg:report_reset")
async def on_report_reset(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.update_data(report_range="all", report_sender_id=None)
    ctx = await resolve_active_context(session, callback, state)
    await _render_report_filters(callback, session, ctx, state)


@router.callback_query(lambda c: c.data == "pubmsg:report_show")
async def on_report_show(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    since, until = _range_bounds(data.get("report_range", "all"))
    sender_id = data.get("report_sender_id")
    rows = await published_messages_service.list_recent(session, ctx, limit=50, since=since, until=until, sender_user_id=sender_id)

    back_kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("pubmsg.back_to_filters_button", ctx.language), callback_data="pubmsg:report_start")]])
    if not rows:
        await _safe_edit_text(callback.message, t("pubmsg.report_empty", ctx.language), back_kb)
        return

    channel_names = await _channel_names(session, rows)
    sender_ids = {r.sender_user_id for r in rows if r.sender_user_id}
    senders: dict[str, User] = {}
    if sender_ids:
        users = (await session.execute(select(User).where(User.id.in_(sender_ids)))).scalars().all()
        senders = {u.id: u for u in users}

    lines = []
    for row in rows:
        local_time = row.created_at + _IRAN_OFFSET
        emoji = _CONTENT_TYPE_EMOJI.get(row.content_type, "📄")
        channel_name = channel_names.get(row.channel_id, "?")
        sender_label = _sender_label(senders.get(row.sender_user_id), ctx.language)
        excerpt = row.caption.strip().splitlines()[0][:40] if row.caption and row.caption.strip() else t("pubmsg.no_text", ctx.language)
        lines.append(f"{emoji} {local_time.strftime('%Y-%m-%d %H:%M')} — {channel_name} — {sender_label}\n{excerpt}")

    text = t("pubmsg.report_result_title", ctx.language).format(count=len(rows)) + "\n\n" + "\n\n".join(lines)
    await _safe_edit_text(callback.message, text[:4000], back_kb)
