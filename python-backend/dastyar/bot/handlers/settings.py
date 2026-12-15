from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, Message
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, ensure_user, reply, resolve_active_context
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.keyboards import language_picker
from dastyar.bot.states import RenameWorkspace
from dastyar.i18n import all_variants, t
from dastyar.services import workspace_service

router = Router(name="settings")


async def on_settings_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, event, state)
    rows = [
        [InlineKeyboardButton(text=t("settings.rename_workspace_button", ctx.language), callback_data="settings:rename_workspace")],
        [InlineKeyboardButton(text=t("menu.language", ctx.language), callback_data="settings:language")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="menu:home")],
    ]
    await reply(event, t("settings.title", ctx.language), reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))


router.callback_query(lambda c: c.data == "menu:settings")(on_settings_menu)
router.message(F.text.in_(all_variants("menu.settings")))(on_settings_menu)


@router.callback_query(lambda c: c.data == "settings:cancel_rename")
async def on_rename_workspace_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_settings_menu(callback, session, state)


@router.callback_query(lambda c: c.data == "settings:rename_workspace")
async def on_rename_workspace_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    await state.set_state(RenameWorkspace.waiting_name)
    kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="settings:cancel_rename")]])
    await callback.message.answer(t("settings.rename_workspace_prompt", ctx.language), reply_markup=kb)


@router.message(RenameWorkspace.waiting_name)
async def on_rename_workspace_name(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    workspace = await workspace_service.rename_workspace(session, ctx, name=message.text.strip()[:255])
    await state.set_state(None)
    await message.answer(t("settings.rename_workspace_done", ctx.language, name=workspace.name))
    await on_settings_menu(message, session, state)


@router.callback_query(lambda c: c.data == "settings:language")
async def on_language_menu(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    user = await ensure_user(session, callback)
    await callback.message.answer(t("settings.pick_language", user.language.value), reply_markup=language_picker(user.language.value))


@router.callback_query(lambda c: c.data.startswith("lang:set:"))
async def on_language_set(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    lang = callback.data.split(":", 2)[2]
    user = await ensure_user(session, callback)
    await workspace_service.set_user_language(session, user, lang)
    await callback.message.answer(t("settings.language_changed", lang))

    from dastyar.bot.handlers.start import show_main_menu

    await show_main_menu(callback, session, state)
