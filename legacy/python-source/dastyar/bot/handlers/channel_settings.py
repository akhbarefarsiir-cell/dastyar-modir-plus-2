"""The five per-channel settings screens (redesign spec, opened from a
[Channel] button under مدیریت کانال‌ها → `bot/handlers/channels.py`):
signature/content template, watermark/logo, caption cleanup (delegates to
`formatting_rules.py`'s shared, now channel-aware wizard), Rubika link,
and default publish queue mode. Every screen resolves its Channel through
`workspace_service.get_channel` (tenant-scoped), never a bare id.
"""

from aiogram import Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, Message
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.config import get_settings
from dastyar.bot.states import ChannelBaleSetup, ChannelEitaaSetup, ChannelIgapSetup, ChannelQueueDelaySetup, ChannelRubikaSetup, ChannelSignatureSetup, ChannelSoroushSetup, ChannelWatermarkSetup
from dastyar.i18n import t
from dastyar.bot.handlers.common import png_document_file_id, resolve_active_context, send_preview_document
from dastyar.models.enums import ScheduleMode
from dastyar.modules.telegram_bale import service as bale_service
from dastyar.modules.telegram_bale.bale_client import BaleAPIError, BaleClient, BaleTransportError
from dastyar.modules.telegram_eitaa import service as eitaa_service
from dastyar.modules.telegram_eitaa.eitaa_client import EitaaClient, EitaaTransportError
from dastyar.modules.telegram_igap import service as igap_service
from dastyar.modules.telegram_igap.igap_client import IgapAPIError, IgapClient, IgapTransportError
from dastyar.modules.telegram_rubika import service as rubika_service
from dastyar.modules.telegram_rubika.rubika_client import RubikaAPIError, RubikaClient, RubikaTransportError
from dastyar.modules.telegram_soroush import service as soroush_service
from dastyar.modules.telegram_soroush.soroush_client import SoroushAPIError, SoroushClient, SoroushTransportError
from dastyar.services import template_service, watermark_service, workspace_service
from dastyar.services.watermark_service import DEFAULT_POSITION

router = Router(name="channel_settings")

RUBIKA_API_BASE = "https://botapi.rubika.ir/v3"
# Display order only (Persian week: شنبه..جمعه) — the underlying values are
# still Python's datetime.weekday() convention (0=Monday..6=Sunday), which
# scheduling.py's compute_next_run matches against, so these numbers must
# never change, only the order buttons render in.
_WEEKDAY_KEYS = [5, 6, 0, 1, 2, 3, 4]


def _channel_back_kb(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel_id}")]])


# ============================= Signature =============================
# Plain text, set directly on the Channel (`signature_text`) — the old
# design only let you PICK one of the Workspace's existing Templates,
# which meant there was no way to add a signature at all until a Template
# already existed elsewhere. `channel_id` lives in FSM state, not
# callback_data, for the same 64-byte reason as everywhere else in this
# file.

async def _signature_menu(event, session: AsyncSession, state: FSMContext, channel_id: str) -> None:
    await state.update_data(chsig_channel_id=channel_id)
    ctx = await resolve_active_context(session, event, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)

    rows = []
    if channel.signature_text:
        status = t("chsig.current", ctx.language, text=channel.signature_text)
        rows.append([InlineKeyboardButton(text=t("chsig.change_button", ctx.language), callback_data=f"chsig:add:{channel_id}")])
        rows.append([InlineKeyboardButton(text=t("chsig.delete_button", ctx.language), callback_data=f"chsig:clear:{channel_id}")])
    elif not channel.signature_default_disabled and (default_signature := workspace_service.default_channel_signature()):
        status = t("chsig.current_default", ctx.language, text=default_signature)
        rows.append([InlineKeyboardButton(text=t("chsig.add_button", ctx.language), callback_data=f"chsig:add:{channel_id}")])
        rows.append([InlineKeyboardButton(text=t("chsig.disable_default_button", ctx.language), callback_data=f"chsig:toggledefault:{channel_id}")])
    else:
        status = t("chsig.current_none", ctx.language)
        rows.append([InlineKeyboardButton(text=t("chsig.add_button", ctx.language), callback_data=f"chsig:add:{channel_id}")])
        if workspace_service.default_channel_signature():
            rows.append([InlineKeyboardButton(text=t("chsig.enable_default_button", ctx.language), callback_data=f"chsig:toggledefault:{channel_id}")])
    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data=f"channel:view:{channel_id}")])

    target = event.message if isinstance(event, CallbackQuery) else event
    await target.answer(f"{t('chsig.title', ctx.language)}\n{status}", reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))


@router.callback_query(lambda c: c.data.startswith("chsig:toggledefault:"))
async def on_signature_toggle_default(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    await workspace_service.set_channel_signature_default_disabled(session, ctx, channel_id, not channel.signature_default_disabled)
    await callback.answer(t("chsig.set_done", ctx.language))
    await _signature_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chsig:menu:"))
async def on_signature_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await _signature_menu(callback, session, state, callback.data.split(":", 2)[2])


def _signature_cancel_kb(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", lang), callback_data=f"chsig:cancelset:{channel_id}")]])


@router.callback_query(lambda c: c.data.startswith("chsig:add:"))
async def on_signature_add_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    await state.update_data(chsig_channel_id=channel_id)
    await state.set_state(ChannelSignatureSetup.waiting_text)
    await callback.message.answer(t("chsig.ask_text", ctx.language), reply_markup=_signature_cancel_kb(channel_id, ctx.language))


@router.callback_query(lambda c: c.data.startswith("chsig:cancelset:"))
async def on_signature_cancel_setup(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    await state.set_state(None)
    await _signature_menu(callback, session, state, channel_id)


@router.message(ChannelSignatureSetup.waiting_text)
async def on_signature_text_received(message: Message, session: AsyncSession, state: FSMContext) -> None:
    """`message.html_text` (not `.text`) so bold/italic/etc formatting the
    user actually typed survives into the stored signature — every publish
    send already uses parse_mode="HTML", so this is a straight round-trip.
    It also HTML-escapes the plain-text case (a literal "<"/"&"/">" in a
    signature would otherwise break HTML parsing at publish time).
    """
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id = data["chsig_channel_id"]
    text = (message.html_text or "").strip()[:1000]
    if not text:
        await message.answer(t("chsig.invalid_text", ctx.language), reply_markup=_signature_cancel_kb(channel_id, ctx.language))
        return
    await workspace_service.set_channel_signature_text(session, ctx, channel_id, text)
    await state.set_state(None)
    await message.answer(t("chsig.set_done", ctx.language))
    await _signature_menu(message, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chsig:clear:"))
async def on_signature_clear(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    await workspace_service.set_channel_signature_text(session, ctx, channel_id, None)
    await callback.answer(t("chsig.cleared", ctx.language))
    await _signature_menu(callback, session, state, channel_id)


# ============================= Watermark =============================

_POSITIONS = ["tl", "tr", "bl", "br", "center"]


def _watermark_status_text(channel, lang: str) -> str:
    config = channel.watermark_config
    if config is None:
        return t("wm.no_logo_default", lang) if not channel.watermark_default_disabled else t("wm.no_logo", lang)
    if not config.get("logo_file_id"):
        return t("wm.no_logo", lang)
    state_label = t("common.active", lang) if config.get("enabled") else t("common.inactive", lang)
    position = t(f"wm.pos.{config.get('position', DEFAULT_POSITION)}", lang)
    return t("wm.status", lang, state=state_label, position=position)


def _watermark_keyboard(channel, channel_id: str, lang: str) -> InlineKeyboardMarkup:
    config = channel.watermark_config

    rows = [[InlineKeyboardButton(text=t("wm.upload_button", lang), callback_data=f"chwm:upload:{channel_id}")]]
    if config is None:
        toggle_label = t("wm.disable_default_button", lang) if not channel.watermark_default_disabled else t("wm.enable_default_button", lang)
        rows.append([InlineKeyboardButton(text=toggle_label, callback_data=f"chwm:toggledefault:{channel_id}")])
    else:
        has_logo = bool(config.get("logo_file_id"))
        current_position = config.get("position", DEFAULT_POSITION)
        enabled = bool(config.get("enabled"))
        if has_logo:
            rows.append([InlineKeyboardButton(text=t(f"wm.pos.{p}", lang) + (" ✅" if p == current_position else ""), callback_data=f"chwm:pos:{channel_id}:{p}") for p in _POSITIONS[:3]])
            rows.append([InlineKeyboardButton(text=t(f"wm.pos.{p}", lang) + (" ✅" if p == current_position else ""), callback_data=f"chwm:pos:{channel_id}:{p}") for p in _POSITIONS[3:]])
            rows.append([InlineKeyboardButton(text=t("wm.disable_button" if enabled else "wm.enable_button", lang), callback_data=f"chwm:toggle:{channel_id}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel_id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _watermark_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext, channel_id: str) -> None:
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    await callback.message.answer(f"{t('chwm.title', ctx.language)}\n{_watermark_status_text(channel, ctx.language)}", reply_markup=_watermark_keyboard(channel, channel_id, ctx.language))


@router.callback_query(lambda c: c.data.startswith("chwm:toggledefault:"))
async def on_watermark_toggle_default(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    await workspace_service.set_channel_watermark_default_disabled(session, ctx, channel_id, not channel.watermark_default_disabled)
    await callback.answer(t("wm.set_done", ctx.language))
    await _watermark_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chwm:menu:"))
async def on_watermark_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await _watermark_menu(callback, session, state, callback.data.split(":", 2)[2])


def _watermark_cancel_kb(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", lang), callback_data=f"chwm:cancelset:{channel_id}")]])


@router.callback_query(lambda c: c.data.startswith("chwm:cancelset:"))
async def on_watermark_cancel_setup(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    await state.set_state(None)
    await _watermark_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chwm:upload:"))
async def on_watermark_upload_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    current_logo = (channel.watermark_config or {}).get("logo_file_id")
    await state.update_data(wm_channel_id=channel_id)
    await state.set_state(ChannelWatermarkSetup.waiting_logo)
    kb = _watermark_cancel_kb(channel_id, ctx.language)
    # One message — current logo + the ask-for-a-new-one prompt + the
    # cancel button all together, not a preview followed moments later by
    # a second, separate message (no real chance to look at the current
    # logo before the next message landed right on top of it).
    sent_preview = False
    if current_logo:
        caption = f"{t('wm.current_logo_caption', ctx.language)}\n\n{t('wm.ask_logo', ctx.language)}"
        sent_preview = await send_preview_document(callback.message, current_logo, caption, reply_markup=kb)
    if not sent_preview:
        await callback.message.answer(t("wm.ask_logo", ctx.language), reply_markup=kb)


@router.message(ChannelWatermarkSetup.waiting_logo)
async def on_watermark_logo_received(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id = data["wm_channel_id"]

    file_id = png_document_file_id(message)
    if not file_id:
        await message.answer(t("wm.invalid_logo", ctx.language), reply_markup=_watermark_cancel_kb(channel_id, ctx.language))
        return

    channel = await workspace_service.get_channel(session, ctx, channel_id)
    config = dict(channel.watermark_config or {})
    config["logo_file_id"] = file_id
    config.setdefault("position", DEFAULT_POSITION)
    config["enabled"] = True
    channel = await workspace_service.set_channel_watermark_config(session, ctx, channel_id, config)

    await state.set_state(None)
    await message.answer(f"{_watermark_status_text(channel, ctx.language)}", reply_markup=_watermark_keyboard(channel, channel_id, ctx.language))


@router.callback_query(lambda c: c.data.startswith("chwm:pos:"))
async def on_watermark_position(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, position = callback.data.split(":")
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    config = dict(channel.watermark_config or {})
    config["position"] = position
    channel = await workspace_service.set_channel_watermark_config(session, ctx, channel_id, config)
    await callback.message.answer(_watermark_status_text(channel, ctx.language), reply_markup=_watermark_keyboard(channel, channel_id, ctx.language))


@router.callback_query(lambda c: c.data.startswith("chwm:toggle:"))
async def on_watermark_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    config = dict(channel.watermark_config or {})
    config["enabled"] = not config.get("enabled", False)
    channel = await workspace_service.set_channel_watermark_config(session, ctx, channel_id, config)
    await callback.message.answer(_watermark_status_text(channel, ctx.language), reply_markup=_watermark_keyboard(channel, channel_id, ctx.language))


# ========================= Caption cleanup ============================
# Delegates to formatting_rules.py's own (now channel-aware) list/CRUD —
# this is just the entry point that fetches this Channel's own rules.

@router.callback_query(lambda c: c.data.startswith("chfmt:menu:"))
async def on_channel_formatting_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    from dastyar.bot.handlers.formatting_rules import _rules_keyboard

    channel_id = callback.data.split(":", 2)[2]
    # `formatting_rules.py`'s shared view/toggle/delete/new handlers read
    # the channel context from FSM state, not from callback_data — this is
    # the entry point that must set it before that list ever renders.
    await state.update_data(fmtrule_channel_id=channel_id)
    ctx = await resolve_active_context(session, callback, state)
    rules = await template_service.list_formatting_rules(session, ctx, channel_id=channel_id, active_only=False)
    await callback.message.answer(t("chfmt.title", ctx.language), reply_markup=_rules_keyboard(rules, ctx.language, channel_id=channel_id))


# ============================= Rubika link =============================

def _rubika_menu_keyboard(destinations, channel, lang: str) -> InlineKeyboardMarkup:
    # See `_signature_menu`'s comment: `channel_id` lives in FSM state so
    # `chrub:pick:` only ever carries a single destination id — two 36-char
    # UUIDs together exceeded Telegram's 64-byte callback_data limit.
    rows = [[InlineKeyboardButton(text=d.name, callback_data=f"chrub:pick:{d.id}")] for d in destinations]
    rows.append([InlineKeyboardButton(text=t("chrub.new_button", lang), callback_data=f"chrub:new:{channel.id}")])
    if channel.rubika_destination_id:
        rows.append([InlineKeyboardButton(text=t("chrub.unlink_button", lang), callback_data=f"chrub:unlink:{channel.id}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel.id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _rubika_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext, channel_id: str) -> None:
    await state.update_data(chrub_channel_id=channel_id)
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    destinations = await rubika_service.list_destinations(session, ctx)
    status = (
        t("chrub.current", ctx.language, name=next((d.name for d in destinations if d.id == channel.rubika_destination_id), "?"))
        if channel.rubika_destination_id else t("chrub.current_none", ctx.language)
    )
    await callback.message.answer(f"{t('chrub.title', ctx.language)}\n{status}", reply_markup=_rubika_menu_keyboard(destinations, channel, ctx.language))


@router.callback_query(lambda c: c.data.startswith("chrub:menu:"))
async def on_rubika_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await _rubika_menu(callback, session, state, callback.data.split(":", 2)[2])


@router.callback_query(lambda c: c.data.startswith("chrub:pick:"))
async def on_rubika_pick(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    destination_id = callback.data.split(":", 2)[2]
    data = await state.get_data()
    channel_id = data["chrub_channel_id"]
    ctx = await resolve_active_context(session, callback, state)
    destination = await rubika_service.get_destination(session, ctx, destination_id)
    await workspace_service.set_channel_rubika_destination(session, ctx, channel_id, destination_id)
    await callback.answer(t("chrub.linked", ctx.language, name=destination.name))
    await _rubika_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chrub:unlink:"))
async def on_rubika_unlink(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    await workspace_service.set_channel_rubika_destination(session, ctx, channel_id, None)
    await callback.answer(t("chrub.unlinked", ctx.language))
    await _rubika_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chrub:new:"))
async def on_rubika_new_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    if not get_settings().rubika_bot_token:
        await callback.answer(t("chrub.not_configured", ctx.language), show_alert=True)
        return
    await state.update_data(rub_channel_id=channel_id)
    await state.set_state(ChannelRubikaSetup.waiting_name)
    await callback.message.answer(t("chrub.ask_dest_name", ctx.language), reply_markup=_rubika_setup_cancel_kb(channel_id, ctx.language))


def _rubika_setup_cancel_kb(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", lang), callback_data=f"chrub:cancelsetup:{channel_id}")]])


@router.message(ChannelRubikaSetup.waiting_name)
async def on_rubika_dest_name(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id = data["rub_channel_id"]
    await state.update_data(rub_dest_name=message.text.strip()[:255])
    await state.set_state(ChannelRubikaSetup.waiting_chat_id)
    bot_link = get_settings().rubika_bot_link or "ربات پلتفرم"
    await message.answer(t("chrub.ask_dest_chat_id", ctx.language, bot_link=bot_link), reply_markup=_rubika_setup_cancel_kb(channel_id, ctx.language))


def _rubika_retry_keyboard(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("chrub.retry_button", lang), callback_data=f"chrub:retry:{channel_id}")],
        [InlineKeyboardButton(text=t("chrub.cancel_button", lang), callback_data=f"chrub:cancelsetup:{channel_id}")],
    ])


async def _rubika_test_and_link(target: Message, session: AsyncSession, ctx, channel_id: str, dest_name: str, chat_id: str) -> None:
    """Tests the platform's own Rubika bot against this chat_id with a real
    sendMessage before creating anything — this IS the "did they actually
    make the bot admin" check: Rubika's Bot API exposes no separate
    getChatMember-style endpoint to ask that directly, but a bot that
    isn't an admin (or was never added) fails sendMessage the same way, so
    the failure path below is reached exactly when it should be.

    Regression this preserves: on failure this used to leave the FSM stuck
    in `waiting_token` forever if state wasn't cleared first — the caller
    now always clears/never re-enters a state before calling this, so
    "🔄 تلاش دوباره" (→ `on_rubika_retry`) just re-runs this same test
    against the already-known chat_id, a deliberate bounded re-entry, not
    something that can get silently stuck.
    """
    settings = get_settings()
    await target.answer(t("chrub.testing_connection", ctx.language))
    try:
        async with RubikaClient(settings.rubika_bot_token, RUBIKA_API_BASE) as client:
            await client.send_message(chat_id, t("rubika.wizard.test_message", ctx.language))
    except (RubikaTransportError, RubikaAPIError) as exc:
        await target.answer(t("chrub.connection_failed", ctx.language, error=exc), reply_markup=_rubika_retry_keyboard(channel_id, ctx.language))
        return

    destination = await rubika_service.create_destination(session, ctx, name=dest_name, rubika_chat_id=chat_id, bot_token_ref=settings.rubika_bot_token)
    await workspace_service.set_channel_rubika_destination(session, ctx, channel_id, destination.id)
    await target.answer(t("chrub.linked", ctx.language, name=destination.name), reply_markup=_channel_back_kb(channel_id, ctx.language))


@router.message(ChannelRubikaSetup.waiting_chat_id)
async def on_rubika_dest_chat_id(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id = data["rub_channel_id"]
    chat_id = message.text.strip()
    await state.update_data(rub_dest_chat_id=chat_id)
    await state.set_state(None)
    await _rubika_test_and_link(message, session, ctx, channel_id, data["rub_dest_name"], chat_id)


@router.callback_query(lambda c: c.data.startswith("chrub:retry:"))
async def on_rubika_retry(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    await _rubika_test_and_link(callback.message, session, ctx, channel_id, data["rub_dest_name"], data["rub_dest_chat_id"])


@router.callback_query(lambda c: c.data.startswith("chrub:cancelsetup:"))
async def on_rubika_cancel_setup(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    await state.set_state(None)
    await _rubika_menu(callback, session, state, channel_id)


# ============================== Bale link ===============================
# Same shape as the Rubika link above (pick an existing destination / add a
# new one via name+chat_id+token, tested with a live message before
# saving) — Bale's Bot API is Bot-API-compatible so the test message is
# sent with `parse_mode="HTML"`, same as every other Telegram-style send.

def _bale_menu_keyboard(destinations, channel, lang: str) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=d.name, callback_data=f"chbale:pick:{d.id}")] for d in destinations]
    rows.append([InlineKeyboardButton(text=t("chbale.new_button", lang), callback_data=f"chbale:new:{channel.id}")])
    if channel.bale_destination_id:
        rows.append([InlineKeyboardButton(text=t("chbale.unlink_button", lang), callback_data=f"chbale:unlink:{channel.id}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel.id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _bale_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext, channel_id: str) -> None:
    await state.update_data(chbale_channel_id=channel_id)
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    destinations = await bale_service.list_destinations(session, ctx)
    status = (
        t("chbale.current", ctx.language, name=next((d.name for d in destinations if d.id == channel.bale_destination_id), "?"))
        if channel.bale_destination_id else t("chbale.current_none", ctx.language)
    )
    await callback.message.answer(f"{t('chbale.title', ctx.language)}\n{status}", reply_markup=_bale_menu_keyboard(destinations, channel, ctx.language))


@router.callback_query(lambda c: c.data.startswith("chbale:menu:"))
async def on_bale_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await _bale_menu(callback, session, state, callback.data.split(":", 2)[2])


@router.callback_query(lambda c: c.data.startswith("chbale:pick:"))
async def on_bale_pick(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    destination_id = callback.data.split(":", 2)[2]
    data = await state.get_data()
    channel_id = data["chbale_channel_id"]
    ctx = await resolve_active_context(session, callback, state)
    destination = await bale_service.get_destination(session, ctx, destination_id)
    await workspace_service.set_channel_bale_destination(session, ctx, channel_id, destination_id)
    await callback.answer(t("chbale.linked", ctx.language, name=destination.name))
    await _bale_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chbale:unlink:"))
async def on_bale_unlink(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    await workspace_service.set_channel_bale_destination(session, ctx, channel_id, None)
    await callback.answer(t("chbale.unlinked", ctx.language))
    await _bale_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chbale:new:"))
async def on_bale_new_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    if not get_settings().bale_bot_token:
        await callback.answer(t("chbale.not_configured", ctx.language), show_alert=True)
        return
    await state.update_data(bale_channel_id=channel_id)
    await state.set_state(ChannelBaleSetup.waiting_name)
    await callback.message.answer(t("chbale.ask_dest_name", ctx.language), reply_markup=_bale_setup_cancel_kb(channel_id, ctx.language))


def _bale_setup_cancel_kb(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", lang), callback_data=f"chbale:cancelsetup:{channel_id}")]])


@router.message(ChannelBaleSetup.waiting_name)
async def on_bale_dest_name(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id = data["bale_channel_id"]
    await state.update_data(bale_dest_name=message.text.strip()[:255])
    await state.set_state(ChannelBaleSetup.waiting_chat_id)
    bot_link = get_settings().bale_bot_link or "ربات پلتفرم"
    await message.answer(t("chbale.ask_dest_chat_id", ctx.language, bot_link=bot_link), reply_markup=_bale_setup_cancel_kb(channel_id, ctx.language))


def _bale_retry_keyboard(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("chbale.retry_button", lang), callback_data=f"chbale:retry:{channel_id}")],
        [InlineKeyboardButton(text=t("chbale.cancel_button", lang), callback_data=f"chbale:cancelsetup:{channel_id}")],
    ])


async def _bale_test_and_link(target: Message, session: AsyncSession, ctx, channel_id: str, dest_name: str, chat_id: str) -> None:
    """Tests the platform's own Bale bot against this chat_id with a real
    sendMessage before creating anything — same reasoning (and the same
    "🔄 تلاش دوباره re-runs this same test" shape) as `_rubika_test_and_link`.
    """
    settings = get_settings()
    await target.answer(t("chbale.testing_connection", ctx.language))
    try:
        async with BaleClient(settings.bale_bot_token) as client:
            await client.send_message(chat_id, t("chbale.test_message", ctx.language))
    except (BaleTransportError, BaleAPIError) as exc:
        await target.answer(t("chbale.connection_failed", ctx.language, error=exc), reply_markup=_bale_retry_keyboard(channel_id, ctx.language))
        return

    destination = await bale_service.create_destination(session, ctx, name=dest_name, chat_id=chat_id, bot_token_ref=settings.bale_bot_token)
    await workspace_service.set_channel_bale_destination(session, ctx, channel_id, destination.id)
    await target.answer(t("chbale.linked", ctx.language, name=destination.name), reply_markup=_channel_back_kb(channel_id, ctx.language))


@router.message(ChannelBaleSetup.waiting_chat_id)
async def on_bale_dest_chat_id(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id = data["bale_channel_id"]
    chat_id = message.text.strip()
    await state.update_data(bale_dest_chat_id=chat_id)
    await state.set_state(None)
    await _bale_test_and_link(message, session, ctx, channel_id, data["bale_dest_name"], chat_id)


@router.callback_query(lambda c: c.data.startswith("chbale:retry:"))
async def on_bale_retry(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    await _bale_test_and_link(callback.message, session, ctx, channel_id, data["bale_dest_name"], data["bale_dest_chat_id"])


@router.callback_query(lambda c: c.data.startswith("chbale:cancelsetup:"))
async def on_bale_cancel_setup(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    await state.set_state(None)
    await _bale_menu(callback, session, state, channel_id)


# ============================== Eitaa link ===============================
# Same shape again, for Eitaa (via eitaayar.ir) — the test message is
# plain text (eitaayar has no confirmed `parse_mode`; formatting is only
# applied for real relay sends, see `content/messenger_formatting.py`).

def _eitaa_menu_keyboard(destinations, channel, lang: str) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=d.name, callback_data=f"cheitaa:pick:{d.id}")] for d in destinations]
    rows.append([InlineKeyboardButton(text=t("cheitaa.new_button", lang), callback_data=f"cheitaa:new:{channel.id}")])
    if channel.eitaa_destination_id:
        rows.append([InlineKeyboardButton(text=t("cheitaa.unlink_button", lang), callback_data=f"cheitaa:unlink:{channel.id}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel.id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _eitaa_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext, channel_id: str) -> None:
    await state.update_data(cheitaa_channel_id=channel_id)
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    destinations = await eitaa_service.list_destinations(session, ctx)
    status = (
        t("cheitaa.current", ctx.language, name=next((d.name for d in destinations if d.id == channel.eitaa_destination_id), "?"))
        if channel.eitaa_destination_id else t("cheitaa.current_none", ctx.language)
    )
    await callback.message.answer(f"{t('cheitaa.title', ctx.language)}\n{status}", reply_markup=_eitaa_menu_keyboard(destinations, channel, ctx.language))


@router.callback_query(lambda c: c.data.startswith("cheitaa:menu:"))
async def on_eitaa_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await _eitaa_menu(callback, session, state, callback.data.split(":", 2)[2])


@router.callback_query(lambda c: c.data.startswith("cheitaa:pick:"))
async def on_eitaa_pick(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    destination_id = callback.data.split(":", 2)[2]
    data = await state.get_data()
    channel_id = data["cheitaa_channel_id"]
    ctx = await resolve_active_context(session, callback, state)
    destination = await eitaa_service.get_destination(session, ctx, destination_id)
    await workspace_service.set_channel_eitaa_destination(session, ctx, channel_id, destination_id)
    await callback.answer(t("cheitaa.linked", ctx.language, name=destination.name))
    await _eitaa_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("cheitaa:unlink:"))
async def on_eitaa_unlink(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    await workspace_service.set_channel_eitaa_destination(session, ctx, channel_id, None)
    await callback.answer(t("cheitaa.unlinked", ctx.language))
    await _eitaa_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("cheitaa:new:"))
async def on_eitaa_new_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    if not get_settings().eitaa_bot_token:
        await callback.answer(t("cheitaa.not_configured", ctx.language), show_alert=True)
        return
    await state.update_data(eitaa_channel_id=channel_id)
    await state.set_state(ChannelEitaaSetup.waiting_name)
    await callback.message.answer(t("cheitaa.ask_dest_name", ctx.language), reply_markup=_eitaa_setup_cancel_kb(channel_id, ctx.language))


def _eitaa_setup_cancel_kb(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", lang), callback_data=f"cheitaa:cancelsetup:{channel_id}")]])


@router.message(ChannelEitaaSetup.waiting_name)
async def on_eitaa_dest_name(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id = data["eitaa_channel_id"]
    await state.update_data(eitaa_dest_name=message.text.strip()[:255])
    await state.set_state(ChannelEitaaSetup.waiting_chat_id)
    await message.answer(t("cheitaa.ask_dest_chat_id", ctx.language), reply_markup=_eitaa_setup_cancel_kb(channel_id, ctx.language))


def _eitaa_retry_keyboard(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("cheitaa.retry_button", lang), callback_data=f"cheitaa:retry:{channel_id}")],
        [InlineKeyboardButton(text=t("cheitaa.cancel_button", lang), callback_data=f"cheitaa:cancelsetup:{channel_id}")],
    ])


async def _eitaa_test_and_link(target: Message, session: AsyncSession, ctx, channel_id: str, dest_name: str, chat_id: str) -> None:
    """Tests the platform's own eitaayar.ir bot against this chat_id with a
    real sendMessage before creating anything — same reasoning (and the
    same "🔄 تلاش دوباره re-runs this same test" shape) as
    `_rubika_test_and_link`.
    """
    settings = get_settings()
    await target.answer(t("cheitaa.testing_connection", ctx.language))
    try:
        async with EitaaClient(settings.eitaa_bot_token) as client:
            await client.send_message(chat_id, t("cheitaa.test_message", ctx.language))
    except EitaaTransportError as exc:
        await target.answer(t("cheitaa.connection_failed", ctx.language, error=exc), reply_markup=_eitaa_retry_keyboard(channel_id, ctx.language))
        return

    destination = await eitaa_service.create_destination(session, ctx, name=dest_name, chat_id=chat_id, bot_token_ref=settings.eitaa_bot_token)
    await workspace_service.set_channel_eitaa_destination(session, ctx, channel_id, destination.id)
    await target.answer(t("cheitaa.linked", ctx.language, name=destination.name), reply_markup=_channel_back_kb(channel_id, ctx.language))


@router.message(ChannelEitaaSetup.waiting_chat_id)
async def on_eitaa_dest_chat_id(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id = data["eitaa_channel_id"]
    chat_id = message.text.strip()
    await state.update_data(eitaa_dest_chat_id=chat_id)
    await state.set_state(None)
    await _eitaa_test_and_link(message, session, ctx, channel_id, data["eitaa_dest_name"], chat_id)


@router.callback_query(lambda c: c.data.startswith("cheitaa:retry:"))
async def on_eitaa_retry(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    await _eitaa_test_and_link(callback.message, session, ctx, channel_id, data["eitaa_dest_name"], data["eitaa_dest_chat_id"])


@router.callback_query(lambda c: c.data.startswith("cheitaa:cancelsetup:"))
async def on_eitaa_cancel_setup(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    await state.set_state(None)
    await _eitaa_menu(callback, session, state, channel_id)


# =========================== Soroush Plus link ============================
# Same shape again, for Soroush Plus (api.splus.ir) — its Bot API is
# Bot-API-compatible (confirmed via the `aiosplus` SDK's source; see the
# client's own module docstring), so the test message uses the same
# `parse_mode="HTML"` this codebase already sends Bale with.

def _soroush_menu_keyboard(destinations, channel, lang: str) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=d.name, callback_data=f"chsoroush:pick:{d.id}")] for d in destinations]
    rows.append([InlineKeyboardButton(text=t("chsoroush.new_button", lang), callback_data=f"chsoroush:new:{channel.id}")])
    if channel.soroush_destination_id:
        rows.append([InlineKeyboardButton(text=t("chsoroush.unlink_button", lang), callback_data=f"chsoroush:unlink:{channel.id}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel.id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _soroush_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext, channel_id: str) -> None:
    await state.update_data(chsoroush_channel_id=channel_id)
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    destinations = await soroush_service.list_destinations(session, ctx)
    status = (
        t("chsoroush.current", ctx.language, name=next((d.name for d in destinations if d.id == channel.soroush_destination_id), "?"))
        if channel.soroush_destination_id else t("chsoroush.current_none", ctx.language)
    )
    await callback.message.answer(f"{t('chsoroush.title', ctx.language)}\n{status}", reply_markup=_soroush_menu_keyboard(destinations, channel, ctx.language))


@router.callback_query(lambda c: c.data.startswith("chsoroush:menu:"))
async def on_soroush_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await _soroush_menu(callback, session, state, callback.data.split(":", 2)[2])


@router.callback_query(lambda c: c.data.startswith("chsoroush:pick:"))
async def on_soroush_pick(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    destination_id = callback.data.split(":", 2)[2]
    data = await state.get_data()
    channel_id = data["chsoroush_channel_id"]
    ctx = await resolve_active_context(session, callback, state)
    destination = await soroush_service.get_destination(session, ctx, destination_id)
    await workspace_service.set_channel_soroush_destination(session, ctx, channel_id, destination_id)
    await callback.answer(t("chsoroush.linked", ctx.language, name=destination.name))
    await _soroush_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chsoroush:unlink:"))
async def on_soroush_unlink(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    await workspace_service.set_channel_soroush_destination(session, ctx, channel_id, None)
    await callback.answer(t("chsoroush.unlinked", ctx.language))
    await _soroush_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chsoroush:new:"))
async def on_soroush_new_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    if not get_settings().soroush_bot_token:
        await callback.answer(t("chsoroush.not_configured", ctx.language), show_alert=True)
        return
    await state.update_data(soroush_channel_id=channel_id)
    await state.set_state(ChannelSoroushSetup.waiting_name)
    await callback.message.answer(t("chsoroush.ask_dest_name", ctx.language), reply_markup=_soroush_setup_cancel_kb(channel_id, ctx.language))


def _soroush_setup_cancel_kb(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", lang), callback_data=f"chsoroush:cancelsetup:{channel_id}")]])


@router.message(ChannelSoroushSetup.waiting_name)
async def on_soroush_dest_name(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id = data["soroush_channel_id"]
    await state.update_data(soroush_dest_name=message.text.strip()[:255])
    await state.set_state(ChannelSoroushSetup.waiting_chat_id)
    bot_link = get_settings().soroush_bot_link or "ربات پلتفرم"
    await message.answer(t("chsoroush.ask_dest_chat_id", ctx.language, bot_link=bot_link), reply_markup=_soroush_setup_cancel_kb(channel_id, ctx.language))


def _soroush_retry_keyboard(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("chsoroush.retry_button", lang), callback_data=f"chsoroush:retry:{channel_id}")],
        [InlineKeyboardButton(text=t("chsoroush.cancel_button", lang), callback_data=f"chsoroush:cancelsetup:{channel_id}")],
    ])


async def _soroush_test_and_link(target: Message, session: AsyncSession, ctx, channel_id: str, dest_name: str, chat_id: str) -> None:
    """Tests the platform's own Soroush Plus bot against this chat_id with a
    real sendMessage before creating anything — same reasoning (and the
    same "🔄 تلاش دوباره re-runs this same test" shape) as
    `_rubika_test_and_link`.
    """
    settings = get_settings()
    await target.answer(t("chsoroush.testing_connection", ctx.language))
    try:
        async with SoroushClient(settings.soroush_bot_token) as client:
            await client.send_message(chat_id, t("chsoroush.test_message", ctx.language))
    except (SoroushAPIError, SoroushTransportError) as exc:
        await target.answer(t("chsoroush.connection_failed", ctx.language, error=exc), reply_markup=_soroush_retry_keyboard(channel_id, ctx.language))
        return

    destination = await soroush_service.create_destination(session, ctx, name=dest_name, chat_id=chat_id, bot_token_ref=settings.soroush_bot_token)
    await workspace_service.set_channel_soroush_destination(session, ctx, channel_id, destination.id)
    await target.answer(t("chsoroush.linked", ctx.language, name=destination.name), reply_markup=_channel_back_kb(channel_id, ctx.language))


@router.message(ChannelSoroushSetup.waiting_chat_id)
async def on_soroush_dest_chat_id(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id = data["soroush_channel_id"]
    chat_id = message.text.strip()
    await state.update_data(soroush_dest_chat_id=chat_id)
    await state.set_state(None)
    await _soroush_test_and_link(message, session, ctx, channel_id, data["soroush_dest_name"], chat_id)


@router.callback_query(lambda c: c.data.startswith("chsoroush:retry:"))
async def on_soroush_retry(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    await _soroush_test_and_link(callback.message, session, ctx, channel_id, data["soroush_dest_name"], data["soroush_dest_chat_id"])


@router.callback_query(lambda c: c.data.startswith("chsoroush:cancelsetup:"))
async def on_soroush_cancel_setup(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    await state.set_state(None)
    await _soroush_menu(callback, session, state, channel_id)


# ============================== iGap link =================================
# Different shape from the other three: iGap's Bot API is NOT JSON, it's a
# binary Protocol Buffers message posted to one fixed endpoint (see
# `igap_client.py`'s own module docstring) — only Channel destinations
# (`ChannelSendMessage`, not chat/group) are supported, and the "chat_id"
# here is iGap's own numeric room_id, not a free-form string.

def _igap_menu_keyboard(destinations, channel, lang: str) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=d.name, callback_data=f"chigap:pick:{d.id}")] for d in destinations]
    rows.append([InlineKeyboardButton(text=t("chigap.new_button", lang), callback_data=f"chigap:new:{channel.id}")])
    if channel.igap_destination_id:
        rows.append([InlineKeyboardButton(text=t("chigap.unlink_button", lang), callback_data=f"chigap:unlink:{channel.id}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel.id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _igap_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext, channel_id: str) -> None:
    await state.update_data(chigap_channel_id=channel_id)
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    destinations = await igap_service.list_destinations(session, ctx)
    status = (
        t("chigap.current", ctx.language, name=next((d.name for d in destinations if d.id == channel.igap_destination_id), "?"))
        if channel.igap_destination_id else t("chigap.current_none", ctx.language)
    )
    await callback.message.answer(f"{t('chigap.title', ctx.language)}\n{status}", reply_markup=_igap_menu_keyboard(destinations, channel, ctx.language))


@router.callback_query(lambda c: c.data.startswith("chigap:menu:"))
async def on_igap_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await _igap_menu(callback, session, state, callback.data.split(":", 2)[2])


@router.callback_query(lambda c: c.data.startswith("chigap:pick:"))
async def on_igap_pick(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    destination_id = callback.data.split(":", 2)[2]
    data = await state.get_data()
    channel_id = data["chigap_channel_id"]
    ctx = await resolve_active_context(session, callback, state)
    destination = await igap_service.get_destination(session, ctx, destination_id)
    await workspace_service.set_channel_igap_destination(session, ctx, channel_id, destination_id)
    await callback.answer(t("chigap.linked", ctx.language, name=destination.name))
    await _igap_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chigap:unlink:"))
async def on_igap_unlink(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    await workspace_service.set_channel_igap_destination(session, ctx, channel_id, None)
    await callback.answer(t("chigap.unlinked", ctx.language))
    await _igap_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chigap:new:"))
async def on_igap_new_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    if not get_settings().igap_bot_token:
        await callback.answer(t("chigap.not_configured", ctx.language), show_alert=True)
        return
    await state.update_data(igap_channel_id=channel_id)
    await state.set_state(ChannelIgapSetup.waiting_name)
    await callback.message.answer(t("chigap.ask_dest_name", ctx.language), reply_markup=_igap_setup_cancel_kb(channel_id, ctx.language))


def _igap_setup_cancel_kb(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", lang), callback_data=f"chigap:cancelsetup:{channel_id}")]])


@router.message(ChannelIgapSetup.waiting_name)
async def on_igap_dest_name(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id = data["igap_channel_id"]
    await state.update_data(igap_dest_name=message.text.strip()[:255])
    await state.set_state(ChannelIgapSetup.waiting_chat_id)
    bot_link = get_settings().igap_bot_link or "ربات پلتفرم"
    await message.answer(t("chigap.ask_dest_chat_id", ctx.language, bot_link=bot_link), reply_markup=_igap_setup_cancel_kb(channel_id, ctx.language))


def _igap_retry_keyboard(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("chigap.retry_button", lang), callback_data=f"chigap:retry:{channel_id}")],
        [InlineKeyboardButton(text=t("chigap.cancel_button", lang), callback_data=f"chigap:cancelsetup:{channel_id}")],
    ])


async def _igap_test_and_link(target: Message, session: AsyncSession, ctx, channel_id: str, dest_name: str, room_id: str) -> None:
    """Tests the platform's own iGap bot against this room_id with a real
    ChannelSendMessage before creating anything — same reasoning (and the
    same "🔄 تلاش دوباره re-runs this same test" shape) as
    `_rubika_test_and_link`. A non-numeric room_id fails this same test
    (`IgapAPIError`) rather than crashing, since iGap's room_id is a
    protobuf uint64, not a free-form string like the other three platforms.
    """
    settings = get_settings()
    await target.answer(t("chigap.testing_connection", ctx.language))
    try:
        async with IgapClient(settings.igap_bot_token) as client:
            await client.send_channel_message(room_id, t("chigap.test_message", ctx.language))
    except (IgapAPIError, IgapTransportError) as exc:
        await target.answer(t("chigap.connection_failed", ctx.language, error=exc), reply_markup=_igap_retry_keyboard(channel_id, ctx.language))
        return

    destination = await igap_service.create_destination(session, ctx, name=dest_name, room_id=room_id, bot_token_ref=settings.igap_bot_token)
    await workspace_service.set_channel_igap_destination(session, ctx, channel_id, destination.id)
    await target.answer(t("chigap.linked", ctx.language, name=destination.name), reply_markup=_channel_back_kb(channel_id, ctx.language))


@router.message(ChannelIgapSetup.waiting_chat_id)
async def on_igap_dest_chat_id(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id = data["igap_channel_id"]
    room_id = message.text.strip()
    await state.update_data(igap_dest_chat_id=room_id)
    await state.set_state(None)
    await _igap_test_and_link(message, session, ctx, channel_id, data["igap_dest_name"], room_id)


@router.callback_query(lambda c: c.data.startswith("chigap:retry:"))
async def on_igap_retry(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    await _igap_test_and_link(callback.message, session, ctx, channel_id, data["igap_dest_name"], data["igap_dest_chat_id"])


@router.callback_query(lambda c: c.data.startswith("chigap:cancelsetup:"))
async def on_igap_cancel_setup(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    await state.set_state(None)
    await _igap_menu(callback, session, state, channel_id)


# ======================= Default publish queue mode =====================

_MODES = [ScheduleMode.IMMEDIATE, ScheduleMode.SCHEDULED, ScheduleMode.RECURRING, ScheduleMode.MANUAL_APPROVAL]


def _queue_menu_keyboard(channel, lang: str) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=("✅ " if m == channel.default_schedule_mode else "") + t(f"chq.mode.{m.value}", lang), callback_data=f"chq:mode:{channel.id}:{m.value}")] for m in _MODES]
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel.id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _queue_menu(event, session: AsyncSession, state: FSMContext, channel_id: str) -> None:
    ctx = await resolve_active_context(session, event, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    status = t("chq.current", ctx.language, mode=t(f"chq.mode.{channel.default_schedule_mode.value}", ctx.language))
    if channel.default_schedule_mode == ScheduleMode.SCHEDULED and channel.default_schedule_config:
        delay = channel.default_schedule_config.get("delay_minutes")
        if delay:
            status += "\n" + t("chq.current_delay", ctx.language, minutes=_fa_digits(str(delay)))
    target = event.message if isinstance(event, CallbackQuery) else event
    await target.answer(f"{t('chq.title', ctx.language)}\n{status}", reply_markup=_queue_menu_keyboard(channel, ctx.language))


@router.callback_query(lambda c: c.data.startswith("chq:menu:"))
async def on_queue_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await _queue_menu(callback, session, state, callback.data.split(":", 2)[2])


def _fa_digits(text: str) -> str:
    return text.translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))


_DELAY_PRESETS_MINUTES = [1, 2, 5, 10, 15, 30, 60]


def _delay_keyboard(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    """"زمان‌دار" (SCHEDULED): a fixed delay from the moment content
    arrives (پیام را با N دقیقه تاخیر در کانال ارسال کن), not a fixed time
    of day — a few common presets, plus a "custom number" escape hatch for
    anything else.
    """
    rows = [
        [InlineKeyboardButton(text=t("chq.delay_preset_button", lang, minutes=_fa_digits(str(m))), callback_data=f"chq:delay:{channel_id}:{m}")]
        for m in _DELAY_PRESETS_MINUTES
    ]
    rows.append([InlineKeyboardButton(text=t("chq.delay_custom_button", lang), callback_data=f"chq:delaycustom:{channel_id}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel_id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


@router.callback_query(lambda c: c.data.startswith("chq:mode:"))
async def on_queue_mode_selected(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, mode_value = callback.data.split(":")
    ctx = await resolve_active_context(session, callback, state)
    mode = ScheduleMode(mode_value)

    if mode == ScheduleMode.SCHEDULED:
        await callback.message.answer(t("chq.ask_delay", ctx.language), reply_markup=_delay_keyboard(channel_id, ctx.language))
        return
    if mode == ScheduleMode.RECURRING:
        await state.update_data(chq_channel_id=channel_id, chq_recur_days=[], chq_recur_hours=[])
        await callback.message.answer(t("content.recur_pick_days", ctx.language), reply_markup=_recur_days_keyboard(channel_id, set(), ctx.language))
        return

    await workspace_service.set_channel_schedule(session, ctx, channel_id, mode, None)
    await callback.answer(t("chq.set_done", ctx.language))
    await _queue_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chq:delay:"))
async def on_queue_scheduled_delay(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, minutes = callback.data.split(":")
    ctx = await resolve_active_context(session, callback, state)
    await workspace_service.set_channel_schedule(session, ctx, channel_id, ScheduleMode.SCHEDULED, {"delay_minutes": int(minutes)})
    await callback.answer(t("chq.set_done", ctx.language))
    await _queue_menu(callback, session, state, channel_id)


def _queue_delay_cancel_kb(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", lang), callback_data=f"chq:cancelset:{channel_id}")]])


@router.callback_query(lambda c: c.data.startswith("chq:cancelset:"))
async def on_queue_delay_cancel_setup(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    await state.set_state(None)
    await _queue_menu(callback, session, state, channel_id)


@router.callback_query(lambda c: c.data.startswith("chq:delaycustom:"))
async def on_queue_delay_custom_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    await state.update_data(chq_channel_id=channel_id)
    await state.set_state(ChannelQueueDelaySetup.waiting_minutes)
    await callback.message.answer(t("chq.ask_custom_delay", ctx.language), reply_markup=_queue_delay_cancel_kb(channel_id, ctx.language))


@router.message(ChannelQueueDelaySetup.waiting_minutes)
async def on_queue_delay_custom_received(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    data = await state.get_data()
    channel_id = data["chq_channel_id"]
    text = message.text.strip()
    if not text.isdigit() or int(text) <= 0:
        await message.answer(t("chq.invalid_delay", ctx.language), reply_markup=_queue_delay_cancel_kb(channel_id, ctx.language))
        return
    await workspace_service.set_channel_schedule(session, ctx, channel_id, ScheduleMode.SCHEDULED, {"delay_minutes": int(text)})
    await state.set_state(None)
    await message.answer(t("chq.set_done", ctx.language))
    await _queue_menu(message, session, state, channel_id)


def _recur_days_keyboard(channel_id: str, selected_days: set[int], lang: str) -> InlineKeyboardMarkup:
    rows = [
        [InlineKeyboardButton(text=("☑️ " if d in selected_days else "⬜️ ") + t(f"content.recur_day.{d}", lang), callback_data=f"chq:recurday:{channel_id}:{d}")]
        for d in _WEEKDAY_KEYS
    ]
    rows.append([InlineKeyboardButton(text=t("content.recur_days_done_button", lang), callback_data=f"chq:recurdaysdone:{channel_id}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel_id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


def _recur_hours_keyboard(channel_id: str, selected_hours: set[int], lang: str) -> InlineKeyboardMarkup:
    hours = list(range(24))
    rows = [
        [InlineKeyboardButton(text=("☑️" if h in selected_hours else "") + _fa_digits(f"{h:02d}"), callback_data=f"chq:recurhour:{channel_id}:{h}") for h in hours[i:i + 6]]
        for i in range(0, 24, 6)
    ]
    rows.append([InlineKeyboardButton(text=t("content.recur_confirm_button", lang), callback_data=f"chq:recurconfirm:{channel_id}")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel_id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


def _recur_minute_keyboard(channel_id: str, lang: str) -> InlineKeyboardMarkup:
    minutes = list(range(0, 60, 5))
    rows = [
        [InlineKeyboardButton(text=_fa_digits(f"{m:02d}"), callback_data=f"chq:recurminute:{channel_id}:{m}") for m in minutes[i:i + 6]]
        for i in range(0, len(minutes), 6)
    ]
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data=f"channel:view:{channel_id}")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


@router.callback_query(lambda c: c.data.startswith("chq:recurday:"))
async def on_queue_recur_day_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, day = callback.data.split(":")
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    days = set(data.get("chq_recur_days", []))
    days.symmetric_difference_update({int(day)})
    await state.update_data(chq_recur_days=list(days))
    await callback.message.edit_reply_markup(reply_markup=_recur_days_keyboard(channel_id, days, ctx.language))


@router.callback_query(lambda c: c.data.startswith("chq:recurdaysdone:"))
async def on_queue_recur_days_done(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    await callback.message.answer(t("content.recur_pick_hours", ctx.language), reply_markup=_recur_hours_keyboard(channel_id, set(), ctx.language))


@router.callback_query(lambda c: c.data.startswith("chq:recurhour:"))
async def on_queue_recur_hour_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, hour = callback.data.split(":")
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    hours = set(data.get("chq_recur_hours", []))
    hours.symmetric_difference_update({int(hour)})
    await state.update_data(chq_recur_hours=list(hours))
    await callback.message.edit_reply_markup(reply_markup=_recur_hours_keyboard(channel_id, hours, ctx.language))


@router.callback_query(lambda c: c.data.startswith("chq:recurconfirm:"))
async def on_queue_recur_confirm(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    """Days and hours are picked; one more step (minute-of-hour, applies to
    every selected hour) before this actually saves — see on_queue_recur_
    minute_selected for the save itself."""
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    await callback.message.answer(t("content.recur_pick_minute", ctx.language), reply_markup=_recur_minute_keyboard(channel_id, ctx.language))


@router.callback_query(lambda c: c.data.startswith("chq:recurminute:"))
async def on_queue_recur_minute_selected(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    _, _, channel_id, minute = callback.data.split(":")
    ctx = await resolve_active_context(session, callback, state)
    data = await state.get_data()
    recurrence = {
        "interval_minutes": 1440,
        "days_of_week": data.get("chq_recur_days", []),
        "allowed_hours": data.get("chq_recur_hours", []),
        "minute": int(minute),
    }
    await workspace_service.set_channel_schedule(session, ctx, channel_id, ScheduleMode.RECURRING, recurrence)
    await state.set_state(None)
    await callback.answer(t("chq.set_done", ctx.language))
    await _queue_menu(callback, session, state, channel_id)
