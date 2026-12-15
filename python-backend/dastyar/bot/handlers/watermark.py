"""Watermark/logo overlay settings (section 36) — the bot UI for
`services/watermark_service.py`. Configuring a logo here only ever
affects PHOTO content at publish time; nothing here touches text.
"""

from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import (
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
)
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import (
    BotEvent,
    png_document_file_id,
    reply,
    require_active_subscription,
    resolve_active_context,
    send_preview_document,
)
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.states import WatermarkSetup
from dastyar.i18n import all_variants, t
from dastyar.services import workspace_settings_service
from dastyar.services.watermark_service import DEFAULT_POSITION, SETTING_KEY

router = Router(name="watermark")

_POSITIONS = ["tl", "tr", "bl", "br", "center"]


def _keyboard(config: dict, lang: str) -> InlineKeyboardMarkup:
    has_logo = bool(config.get("logo_file_id"))
    current_position = config.get("position", DEFAULT_POSITION)
    enabled = bool(config.get("enabled"))

    rows = [[InlineKeyboardButton(text=t("wm.upload_button", lang), callback_data="wm:upload")]]
    if has_logo:
        pos_row_1 = [InlineKeyboardButton(text=t(f"wm.pos.{p}", lang) + (" ✅" if p == current_position else ""), callback_data=f"wm:pos:{p}") for p in _POSITIONS[:3]]
        pos_row_2 = [InlineKeyboardButton(text=t(f"wm.pos.{p}", lang) + (" ✅" if p == current_position else ""), callback_data=f"wm:pos:{p}") for p in _POSITIONS[3:]]
        rows.append(pos_row_1)
        rows.append(pos_row_2)
        rows.append([InlineKeyboardButton(text=t("wm.disable_button" if enabled else "wm.enable_button", lang), callback_data="wm:toggle")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="menu:home")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


def _status_text(config: dict, lang: str) -> str:
    if not config.get("logo_file_id"):
        return t("wm.no_logo", lang)
    state = t("common.active", lang) if config.get("enabled") else t("common.inactive", lang)
    position = t(f"wm.pos.{config.get('position', DEFAULT_POSITION)}", lang)
    return t("wm.status", lang, state=state, position=position)


async def on_watermark_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, event, state)
    if not await require_active_subscription(event, session, ctx, message_key="wm.need_subscription"):
        return
    config = await workspace_settings_service.get_setting(session, ctx.workspace_id, SETTING_KEY) or {}
    await reply(event, _status_text(config, ctx.language), reply_markup=_keyboard(config, ctx.language))


router.callback_query(lambda c: c.data == "menu:watermark")(on_watermark_menu)
router.message(F.text.in_(all_variants("menu.watermark")))(on_watermark_menu)


def _cancel_kb(lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", lang), callback_data="wm:cancelupload")]])


@router.callback_query(lambda c: c.data == "wm:cancelupload")
async def on_upload_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_watermark_menu(callback, session, state)


@router.callback_query(lambda c: c.data == "wm:upload")
async def on_upload_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    config = await workspace_settings_service.get_setting(session, ctx.workspace_id, SETTING_KEY) or {}
    await state.set_state(WatermarkSetup.waiting_logo)
    kb = _cancel_kb(ctx.language)
    # One message — current logo + the ask-for-a-new-one prompt + the
    # cancel button all together, not a preview followed moments later by
    # a second, separate message (no real chance to look at the current
    # logo before the next message landed right on top of it).
    sent_preview = False
    if config.get("logo_file_id"):
        caption = f"{t('wm.current_logo_caption', ctx.language)}\n\n{t('wm.ask_logo', ctx.language)}"
        sent_preview = await send_preview_document(callback.message, config["logo_file_id"], caption, reply_markup=kb)
    if not sent_preview:
        await callback.message.answer(t("wm.ask_logo", ctx.language), reply_markup=kb)


@router.message(WatermarkSetup.waiting_logo)
async def on_logo_received(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)

    file_id = png_document_file_id(message)
    if not file_id:
        await message.answer(t("wm.invalid_logo", ctx.language), reply_markup=_cancel_kb(ctx.language))
        return

    config = await workspace_settings_service.get_setting(session, ctx.workspace_id, SETTING_KEY) or {}
    config["logo_file_id"] = file_id
    config.setdefault("position", DEFAULT_POSITION)
    config["enabled"] = True
    await workspace_settings_service.set_setting(session, ctx.workspace_id, SETTING_KEY, config)

    await state.set_state(None)
    await message.answer(_status_text(config, ctx.language), reply_markup=_keyboard(config, ctx.language))


@router.callback_query(lambda c: c.data.startswith("wm:pos:"))
async def on_position(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    position = callback.data.split(":", 2)[2]

    config = await workspace_settings_service.get_setting(session, ctx.workspace_id, SETTING_KEY) or {}
    config["position"] = position
    await workspace_settings_service.set_setting(session, ctx.workspace_id, SETTING_KEY, config)
    await callback.message.answer(_status_text(config, ctx.language), reply_markup=_keyboard(config, ctx.language))


@router.callback_query(lambda c: c.data == "wm:toggle")
async def on_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)

    config = await workspace_settings_service.get_setting(session, ctx.workspace_id, SETTING_KEY) or {}
    config["enabled"] = not config.get("enabled", False)
    await workspace_settings_service.set_setting(session, ctx.workspace_id, SETTING_KEY, config)
    await callback.message.answer(_status_text(config, ctx.language), reply_markup=_keyboard(config, ctx.language))
