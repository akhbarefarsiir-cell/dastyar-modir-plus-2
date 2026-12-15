"""🔌 Transfer bots (Transfer Protocol v1) — two screens:

- Workspace level, under "🔄 پیام‌رسان‌های داخلی": pair with a standalone
  transfer bot (its address + the one-time code from its own "🔌 ربات‌های
  متصل" menu), view it, remove it.
- Channel level, under a Channel's settings: which destinations on those
  transfer bots this channel's posts are also sent to — pick an existing
  one or create a new one on the transfer bot, tested before linking.

Channel, connection and destination ids live in FSM data wherever a full
UUID would push callback_data over Telegram's 64-byte limit.
"""

from __future__ import annotations

import html
import re

from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, Message
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, reply, require_active_subscription, resolve_active_context
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.states import ChannelTransferDestination, TransferPairing
from dastyar.i18n import t
from dastyar.integrations.transfer_client import TransferError
from dastyar.models.transfer import FEATURE_KEY
from dastyar.services import feature_flag_service, transfer_service, workspace_service

router = Router(name="transfer_bots")

PAIRING_CODE = re.compile(r"^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$")
SERVICE_NAME_KEYS = {"domestic-messenger-transfer": "tb.service.domestic", "whatsapp-transfer": "tb.service.whatsapp"}
MAX_LISTED_DESTINATIONS = 30


def _btn(text: str, data: str) -> InlineKeyboardButton:
    return InlineKeyboardButton(text=text, callback_data=data)


def _kb(rows) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=rows)


def service_title(service_kind: str, lang: str) -> str:
    key = SERVICE_NAME_KEYS.get(service_kind)
    return t(key, lang) if key else service_kind


def error_text(exc: TransferError, lang: str) -> str:
    known = {
        "invalid_pairing_code": "tb.err.invalid_code",
        "too_many_attempts": "tb.err.too_many_attempts",
        "unreachable": "tb.err.unreachable",
        "bad_response": "tb.err.bad_response",
        "unauthorized": "tb.err.unauthorized",
        "key_unreadable": "tb.err.unauthorized",
        "messenger_not_configured": "tb.err.messenger_not_configured",
        "invalid_destination": "tb.err.invalid_destination",
    }
    key = known.get(exc.code)
    if key is None:
        return t("tb.err.other", lang, error=html.escape(f"{exc.code}: {exc}"[:300]))
    if exc.code == "invalid_destination":
        return t(key, lang, error=html.escape(str(exc)[:300]))
    return t(key, lang)


# ===================================================== workspace connections

async def _feature_on(event: BotEvent, session: AsyncSession, lang: str) -> bool:
    if await feature_flag_service.is_feature_enabled(session, FEATURE_KEY):
        return True
    if isinstance(event, CallbackQuery):
        await event.answer(t("tb.feature_off", lang), show_alert=True)
    else:
        await reply(event, t("tb.feature_off", lang))
    return False


async def show_connections(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, event, state)
    if not await require_active_subscription(event, session, ctx, message_key="intmsg.need_subscription"):
        return
    if not await _feature_on(event, session, ctx.language):
        return
    connections = await transfer_service.list_connections(session, ctx)
    rows = [[_btn(f"{'⚠️' if c.last_error else '🔌'} {c.name}", f"tb:v:{c.id}")] for c in connections]
    rows.append([_btn(t("tb.add_button", ctx.language), "tb:add")])
    rows.append([_btn(t("common.back", ctx.language), "menu:internal_messengers")])
    text = f"{t('tb.title', ctx.language)}\n\n{t('tb.explainer', ctx.language)}"
    if not connections:
        text += f"\n\n{t('tb.empty', ctx.language)}"
    await reply(event, text, reply_markup=_kb(rows), parse_mode="HTML")


@router.callback_query(F.data == "tb:list")
async def on_list(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await callback.answer()
    await show_connections(callback, session, state)


@router.callback_query(F.data == "tb:add")
async def on_add(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    ctx.require_permission("workspace.settings")
    if not await _feature_on(callback, session, ctx.language):
        return
    await callback.answer()
    await state.set_state(TransferPairing.waiting_url)
    await callback.message.answer(t("tb.ask_url", ctx.language), reply_markup=_kb([[_btn(t("common.back", ctx.language), "tb:list")]]), parse_mode="HTML")


@router.message(TransferPairing.waiting_url)
async def on_url(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    back = _kb([[_btn(t("common.back", ctx.language), "tb:list")]])
    try:
        base_url = transfer_service.check_base_url(message.text or "")
    except ValueError as exc:
        await message.answer(t(f"tb.url_invalid.{exc}", ctx.language), reply_markup=back, parse_mode="HTML")
        return
    await state.update_data(tb_base_url=base_url)
    await state.set_state(TransferPairing.waiting_code)
    await message.answer(t("tb.ask_code", ctx.language), reply_markup=back, parse_mode="HTML")


@router.message(TransferPairing.waiting_code)
async def on_code(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    back = _kb([[_btn(t("common.back", ctx.language), "tb:list")]])
    code = (message.text or "").strip().upper()
    if not PAIRING_CODE.match(code):
        await message.answer(t("tb.code_invalid", ctx.language), reply_markup=back, parse_mode="HTML")
        return
    data = await state.get_data()
    await message.answer(t("tb.pairing", ctx.language))
    try:
        connection = await transfer_service.pair_connection(session, ctx, name="", base_url=data["tb_base_url"], code=code)
    except TransferError as exc:
        await message.answer(error_text(exc, ctx.language), reply_markup=back, parse_mode="HTML")
        return
    connection.name = service_title(connection.service_kind, ctx.language)
    await state.set_state(None)
    await message.answer(t("tb.paired", ctx.language, name=html.escape(connection.name)), parse_mode="HTML")
    await _show_connection(message, session, ctx, connection.id)


async def _show_connection(event: BotEvent, session: AsyncSession, ctx, connection_id: str) -> None:
    connection = await transfer_service.get_connection(session, ctx, connection_id)
    lines = [
        t("tb.detail", ctx.language, name=html.escape(connection.name), url=html.escape(connection.base_url)),
    ]
    try:
        caps = await transfer_service.client_for(connection).capabilities()
        messengers = [m for m in caps.get("messengers", []) if isinstance(m, dict)]
        listed = "، ".join(f"{'✅' if m.get('configured') else '⬜'} {html.escape(str(m.get('title', m.get('key'))))}" for m in messengers)
        lines.append(t("tb.messengers", ctx.language, list=listed or "—"))
        connection.last_error = None
    except TransferError as exc:
        lines.append(error_text(exc, ctx.language))
    if connection.last_error:
        lines.append(t("tb.last_error", ctx.language, error=html.escape(connection.last_error)))
    rows = [
        [_btn(t("tb.remove_button", ctx.language), f"tb:rm:{connection.id}")],
        [_btn(t("common.back", ctx.language), "tb:list")],
    ]
    await reply(event, "\n\n".join(lines), reply_markup=_kb(rows), parse_mode="HTML")


@router.callback_query(F.data.startswith("tb:v:"))
async def on_view(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    await callback.answer()
    await _show_connection(callback, session, ctx, callback.data.split(":", 2)[2])


@router.callback_query(F.data.startswith("tb:rm:"))
async def on_remove(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    connection = await transfer_service.get_connection(session, ctx, callback.data.split(":", 2)[2])
    await callback.answer()
    rows = [[_btn(t("tb.remove_confirm_button", ctx.language), f"tb:rmok:{connection.id}")], [_btn(t("common.back", ctx.language), f"tb:v:{connection.id}")]]
    await callback.message.answer(t("tb.remove_confirm", ctx.language, name=html.escape(connection.name)), reply_markup=_kb(rows), parse_mode="HTML")


@router.callback_query(F.data.startswith("tb:rmok:"))
async def on_remove_confirmed(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    await transfer_service.remove_connection(session, ctx, callback.data.split(":", 2)[2])
    await callback.answer(t("tb.removed", ctx.language), show_alert=True)
    await show_connections(callback, session, state)


# ======================================================== channel → links

async def _channel_menu(event: BotEvent, session: AsyncSession, state: FSMContext, channel_id: str) -> None:
    await state.update_data(chtb_channel_id=channel_id)
    ctx = await resolve_active_context(session, event, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    links = await transfer_service.list_channel_links(session, ctx, channel.id)
    text = t("chtb.title", ctx.language, channel=html.escape(channel.name))
    text += "\n\n" + (t("chtb.has_links", ctx.language) if links else t("chtb.empty", ctx.language))
    rows = [[_btn(f"🗑 {link.messenger} · {link.destination_name}", f"chtb:rm:{link.id}")] for link in links]
    rows.append([_btn(t("chtb.add_button", ctx.language), "chtb:add")])
    rows.append([_btn(t("common.back", ctx.language), f"channel:view:{channel.id}")])
    await reply(event, text, reply_markup=_kb(rows), parse_mode="HTML")


@router.callback_query(F.data.startswith("chtb:menu:"))
async def on_channel_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    if not await _feature_on(callback, session, ctx.language):
        return
    await state.set_state(None)
    await callback.answer()
    await _channel_menu(callback, session, state, callback.data.split(":", 2)[2])


async def _channel_id(callback: CallbackQuery, state: FSMContext, lang: str) -> str | None:
    channel_id = (await state.get_data()).get("chtb_channel_id")
    if channel_id is None:
        await callback.answer(t("chtb.expired", lang), show_alert=True)
    return channel_id


@router.callback_query(F.data.startswith("chtb:rm:"))
async def on_channel_unlink(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    link = await transfer_service.unlink(session, ctx, callback.data.split(":", 2)[2])
    await callback.answer(t("chtb.unlinked", ctx.language, name=link.destination_name))
    await _channel_menu(callback, session, state, link.channel_id)


@router.callback_query(F.data == "chtb:add")
async def on_channel_add(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    ctx.require_permission("workspace.channels")
    channel_id = await _channel_id(callback, state, ctx.language)
    if channel_id is None:
        return
    connections = await transfer_service.list_connections(session, ctx)
    if not connections:
        await callback.answer(t("chtb.no_connections", ctx.language), show_alert=True)
        return
    await callback.answer()
    if len(connections) == 1:
        await _pick_destination(callback, session, state, ctx, connections[0].id)
        return
    rows = [[_btn(f"🔌 {c.name}", f"chtb:c:{c.id}")] for c in connections]
    rows.append([_btn(t("common.back", ctx.language), f"chtb:menu:{channel_id}")])
    await callback.message.answer(t("chtb.pick_connection", ctx.language), reply_markup=_kb(rows))


@router.callback_query(F.data.startswith("chtb:c:"))
async def on_channel_pick_connection(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    await callback.answer()
    await _pick_destination(callback, session, state, ctx, callback.data.split(":", 2)[2])


async def _pick_destination(callback: CallbackQuery, session: AsyncSession, state: FSMContext, ctx, connection_id: str) -> None:
    connection = await transfer_service.get_connection(session, ctx, connection_id)
    channel_id = (await state.get_data()).get("chtb_channel_id")
    back = [_btn(t("common.back", ctx.language), f"chtb:menu:{channel_id}")]
    try:
        destinations = (await transfer_service.client_for(connection).list_destinations())[:MAX_LISTED_DESTINATIONS]
    except TransferError as exc:
        await callback.message.answer(error_text(exc, ctx.language), reply_markup=_kb([back]), parse_mode="HTML")
        return
    usable = [{"id": str(d.get("id")), "name": str(d.get("name", "")), "messenger": str(d.get("messenger", ""))} for d in destinations if d.get("enabled", True) and d.get("id")]
    await state.update_data(chtb_connection_id=connection.id, chtb_destinations=usable)
    rows = [[_btn(f"{d['messenger']} · {d['name']}", f"chtb:d:{i}")] for i, d in enumerate(usable)]
    rows.append([_btn(t("chtb.new_button", ctx.language), "chtb:new")])
    rows.append(back)
    text = t("chtb.pick_destination", ctx.language, name=html.escape(connection.name))
    if not usable:
        text += "\n\n" + t("chtb.no_destinations", ctx.language)
    await callback.message.answer(text, reply_markup=_kb(rows), parse_mode="HTML")


async def _link_and_return(event: BotEvent, session: AsyncSession, state: FSMContext, ctx, destination: dict) -> None:
    data = await state.get_data()
    await transfer_service.link_destination(session, ctx, channel_id=data["chtb_channel_id"], connection_id=data["chtb_connection_id"], destination=destination)
    await reply(event, t("chtb.linked", ctx.language, name=html.escape(destination["name"])), parse_mode="HTML")
    await _channel_menu(event, session, state, data["chtb_channel_id"])


@router.callback_query(F.data.startswith("chtb:d:"))
async def on_channel_pick_destination(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    index = callback.data.split(":", 2)[2]
    destinations = data.get("chtb_destinations") or []
    if not index.isdigit() or int(index) >= len(destinations) or "chtb_channel_id" not in data:
        await callback.answer(t("chtb.expired", ctx.language), show_alert=True)
        return
    await callback.answer()
    await _link_and_return(callback, session, state, ctx, destinations[int(index)])


@router.callback_query(F.data == "chtb:new")
async def on_channel_new_destination(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    if "chtb_connection_id" not in data or "chtb_channel_id" not in data:
        await callback.answer(t("chtb.expired", ctx.language), show_alert=True)
        return
    connection = await transfer_service.get_connection(session, ctx, data["chtb_connection_id"])
    back = [_btn(t("common.back", ctx.language), f"chtb:menu:{data['chtb_channel_id']}")]
    try:
        caps = await transfer_service.client_for(connection).capabilities()
    except TransferError as exc:
        await callback.answer()
        await callback.message.answer(error_text(exc, ctx.language), reply_markup=_kb([back]), parse_mode="HTML")
        return
    messengers = [m for m in caps.get("messengers", []) if isinstance(m, dict) and m.get("configured") and m.get("key")]
    await callback.answer()
    if not messengers:
        await callback.message.answer(t("chtb.no_messengers", ctx.language), reply_markup=_kb([back]))
        return
    await state.update_data(chtb_messengers={str(m["key"])[:20]: {"title": str(m.get("title", m["key"])), "hint": str(m.get("chat_id_hint", ""))} for m in messengers})
    rows = [[_btn(str(m.get("title", m["key"])), f"chtb:m:{str(m['key'])[:20]}")] for m in messengers]
    rows.append(back)
    await callback.message.answer(t("chtb.pick_messenger", ctx.language), reply_markup=_kb(rows))


@router.callback_query(F.data.startswith("chtb:m:"))
async def on_channel_pick_messenger(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    key = callback.data.split(":", 2)[2]
    if key not in ((await state.get_data()).get("chtb_messengers") or {}):
        await callback.answer(t("chtb.expired", ctx.language), show_alert=True)
        return
    await callback.answer()
    await state.update_data(chtb_messenger=key)
    await state.set_state(ChannelTransferDestination.waiting_name)
    await callback.message.answer(t("chtb.ask_name", ctx.language), reply_markup=_kb([[_btn(t("common.back", ctx.language), "chtb:cancel")]]))


@router.message(ChannelTransferDestination.waiting_name)
async def on_new_destination_name(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    name = (message.text or "").strip()
    cancel = _kb([[_btn(t("common.back", ctx.language), "chtb:cancel")]])
    if not name or len(name) > 100:
        await message.answer(t("chtb.ask_name", ctx.language), reply_markup=cancel)
        return
    data = await state.update_data(chtb_new_name=name)
    messenger = data["chtb_messengers"][data["chtb_messenger"]]
    await state.set_state(ChannelTransferDestination.waiting_chat_id)
    # The hint is the transfer bot's own Persian HTML help text.
    await message.answer(t("chtb.ask_chat_id", ctx.language, messenger=html.escape(messenger["title"]), hint=messenger["hint"]), reply_markup=cancel, parse_mode="HTML")


@router.message(ChannelTransferDestination.waiting_chat_id)
async def on_new_destination_chat_id(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    cancel = _kb([[_btn(t("common.back", ctx.language), "chtb:cancel")]])
    connection = await transfer_service.get_connection(session, ctx, data["chtb_connection_id"])
    client = transfer_service.client_for(connection)
    await message.answer(t("chtb.creating", ctx.language))
    try:
        created = await client.create_destination(data["chtb_messenger"], data["chtb_new_name"], (message.text or "").strip())
        destination = {"id": str(created["id"]), "name": str(created.get("name", data["chtb_new_name"])), "messenger": str(created.get("messenger", data["chtb_messenger"]))}
    except (TransferError, KeyError) as exc:
        text = error_text(exc, ctx.language) if isinstance(exc, TransferError) else t("tb.err.bad_response", ctx.language)
        await message.answer(text, reply_markup=cancel, parse_mode="HTML")
        return
    try:
        ok, error = await client.test_destination(destination["id"])
    except TransferError as exc:
        # It exists on the transfer bot now: let the admin keep or discard it.
        ok, error = False, f"{exc.code}: {exc}"
    await state.set_state(None)
    if ok:
        await _link_and_return(message, session, state, ctx, destination)
        return
    await state.update_data(chtb_pending=destination)
    rows = [[_btn(t("chtb.link_anyway_button", ctx.language), "chtb:force")], [_btn(t("chtb.discard_button", ctx.language), "chtb:discard")]]
    await message.answer(t("chtb.test_failed", ctx.language, error=html.escape(str(error or "?")[:300])), reply_markup=_kb(rows), parse_mode="HTML")


@router.callback_query(F.data == "chtb:force")
async def on_link_anyway(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    pending = (await state.get_data()).get("chtb_pending")
    if not pending:
        await callback.answer(t("chtb.expired", ctx.language), show_alert=True)
        return
    await callback.answer()
    await state.update_data(chtb_pending=None)
    await _link_and_return(callback, session, state, ctx, pending)


@router.callback_query(F.data == "chtb:discard")
async def on_discard(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    pending = data.get("chtb_pending")
    if pending and data.get("chtb_connection_id"):
        connection = await transfer_service.get_connection(session, ctx, data["chtb_connection_id"])
        try:
            await transfer_service.client_for(connection).delete_destination(pending["id"])
        except TransferError:
            pass  # stays on the transfer bot, unlinked; its admin can delete it there
    await state.update_data(chtb_pending=None)
    await callback.answer(t("chtb.discarded", ctx.language))
    if data.get("chtb_channel_id"):
        await _channel_menu(callback, session, state, data["chtb_channel_id"])


@router.callback_query(F.data == "chtb:cancel")
async def on_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    await state.set_state(None)
    channel_id = (await state.get_data()).get("chtb_channel_id")
    if channel_id is None:
        await callback.answer(t("chtb.expired", ctx.language), show_alert=True)
        return
    await callback.answer()
    await _channel_menu(callback, session, state, channel_id)
