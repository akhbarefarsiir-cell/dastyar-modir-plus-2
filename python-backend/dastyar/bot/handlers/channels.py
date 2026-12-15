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
    reply,
    require_active_subscription,
    require_section_enabled,
    resolve_active_context,
)
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.keyboards import back_button
from dastyar.bot.states import AddChannel
from dastyar.i18n import all_variants, t
from dastyar.integrations.telegram_api import bot_is_chat_admin
from dastyar.services import workspace_service

router = Router(name="channels")


def _channels_keyboard(channels, lang: str) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=f"{'✅' if c.is_active else '⛔️'} {c.name}", callback_data=f"channel:view:{c.id}")] for c in channels]
    rows.append([InlineKeyboardButton(text=t("channels.add_button", lang), callback_data="channel:add")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="menu:home")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def on_channels_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, event, state)
    if not await require_section_enabled(event, session, ctx, "channels"):
        return
    if not await require_active_subscription(event, session, ctx, message_key="channels.need_subscription"):
        return
    channels = await workspace_service.list_channels(session, ctx)
    text = f"{t('channels.list_title', ctx.language)}\n{t('channels.list_hint', ctx.language)}"
    await reply(event, text, reply_markup=_channels_keyboard(channels, ctx.language))


router.callback_query(lambda c: c.data == "menu:channels")(on_channels_menu)
router.message(F.text.in_(all_variants("menu.channels")))(on_channels_menu)


@router.callback_query(lambda c: c.data == "channel:addcancel")
async def on_add_channel_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_channels_menu(callback, session, state)


@router.callback_query(lambda c: c.data == "channel:add")
async def on_add_channel_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    await state.set_state(AddChannel.waiting_name)
    await callback.message.answer(t("channels.ask_name", ctx.language), reply_markup=back_button("channel:addcancel", ctx.language))


@router.message(AddChannel.waiting_name)
async def on_channel_name(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    await state.update_data(channel_name=message.text.strip()[:255])
    await state.set_state(AddChannel.waiting_chat_id)
    await message.answer(t("channels.ask_chat_id", ctx.language), reply_markup=back_button("channel:addcancel", ctx.language))


@router.message(AddChannel.waiting_chat_id)
async def on_channel_chat_id(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    data = await state.get_data()
    ctx = await resolve_active_context(session, message, state)
    chat_id = message.text.strip()

    if not await bot_is_chat_admin(chat_id):
        await message.answer(t("channels.bot_not_admin", ctx.language), reply_markup=back_button("channel:addcancel", ctx.language))
        return

    channel = await workspace_service.create_channel(session, ctx, name=data["channel_name"], chat_id=chat_id)
    await state.set_state(None)
    await message.answer(t("channels.added", ctx.language, name=channel.name), reply_markup=back_button("menu:channels", ctx.language))


@router.callback_query(lambda c: c.data.startswith("channel:view:"))
async def on_view_channel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    channels = await workspace_service.list_channels(session, ctx)
    channel = next((c for c in channels if c.id == channel_id), None)
    if not channel:
        await callback.answer(t("common.not_found", ctx.language), show_alert=True)
        return
    status = t("common.active", ctx.language) if channel.is_active else t("common.inactive", ctx.language)
    queue_mode_label = t(f"chq.mode.{channel.default_schedule_mode.value}", ctx.language)
    queue_button_text = f"{t('chsettings.queue_button', ctx.language)}: {queue_mode_label}"
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=queue_button_text, callback_data=f"chq:menu:{channel.id}")],
        [InlineKeyboardButton(text=t("chsettings.signature_button", ctx.language), callback_data=f"chsig:menu:{channel.id}")],
        [InlineKeyboardButton(text=t("chsettings.watermark_button", ctx.language), callback_data=f"chwm:menu:{channel.id}")],
        [InlineKeyboardButton(text=t("chsettings.formatting_button", ctx.language), callback_data=f"chfmt:menu:{channel.id}")],
        [InlineKeyboardButton(text=t("chsettings.cleanup_button", ctx.language), callback_data=f"chcleanup:menu:{channel.id}")],
        [InlineKeyboardButton(text=t("chsettings.rubika_button", ctx.language), callback_data=f"chrub:menu:{channel.id}")],
        [InlineKeyboardButton(text=t("chsettings.bale_button", ctx.language), callback_data=f"chbale:menu:{channel.id}")],
        [InlineKeyboardButton(text=t("chsettings.eitaa_button", ctx.language), callback_data=f"cheitaa:menu:{channel.id}")],
        [InlineKeyboardButton(text=t("chsettings.soroush_button", ctx.language), callback_data=f"chsoroush:menu:{channel.id}")],
        [InlineKeyboardButton(text=t("chsettings.igap_button", ctx.language), callback_data=f"chigap:menu:{channel.id}")],
        [InlineKeyboardButton(text=t("chsettings.transfer_button", ctx.language), callback_data=f"chtb:menu:{channel.id}")],
        [InlineKeyboardButton(text=t("chsettings.instagram_button", ctx.language), callback_data=f"ig:menu:{channel.id}")],
        [InlineKeyboardButton(text=t("chsettings.font_button", ctx.language), callback_data=f"chfont:menu:{channel.id}")],
        [InlineKeyboardButton(text=t("channels.remove_button", ctx.language), callback_data=f"channel:remove:{channel.id}")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="menu:channels")],
    ])
    await callback.message.answer(f"{channel.name}\nchat_id: <code>{channel.chat_id}</code>\n{status}", reply_markup=kb, parse_mode="HTML")


@router.callback_query(lambda c: c.data.startswith("channel:remove:"))
async def on_remove_channel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    await workspace_service.remove_channel(session, ctx, channel_id)
    await callback.answer(t("channels.removed", ctx.language))
    channels = await workspace_service.list_channels(session, ctx)
    await callback.message.answer(t("channels.list_title", ctx.language), reply_markup=_channels_keyboard(channels, ctx.language))


def _default_channels_keyboard(channels, lang: str) -> InlineKeyboardMarkup:
    rows = [
        [InlineKeyboardButton(text=f"{'✅' if c.is_default_destination else '⬜️'} {c.name}", callback_data=f"defaultch:toggle:{c.id}")]
        for c in channels
    ]
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="menu:home")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def on_default_channels_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, event, state)
    if not await require_active_subscription(event, session, ctx, message_key="channels.need_subscription"):
        return
    channels = await workspace_service.list_channels(session, ctx, active_only=True)
    if not channels:
        await reply(event, t("defaultch.no_channels", ctx.language), reply_markup=back_button("menu:home", ctx.language))
        return
    await reply(event, t("defaultch.title", ctx.language), reply_markup=_default_channels_keyboard(channels, ctx.language))


router.callback_query(lambda c: c.data == "menu:default_channels")(on_default_channels_menu)
router.message(F.text.in_(all_variants("menu.default_channels")))(on_default_channels_menu)


@router.callback_query(lambda c: c.data.startswith("defaultch:toggle:"))
async def on_toggle_default_channel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    channel_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    channel = await workspace_service.get_channel(session, ctx, channel_id)
    await workspace_service.set_channel_default_destination(session, ctx, channel_id, not channel.is_default_destination)
    channels = await workspace_service.list_channels(session, ctx, active_only=True)
    await callback.message.edit_reply_markup(reply_markup=_default_channels_keyboard(channels, ctx.language))
