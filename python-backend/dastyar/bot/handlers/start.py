from aiogram import F, Router
from aiogram.filters import Command, CommandStart
from aiogram.fsm.context import FSMContext
from aiogram.types import (
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
)
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import (
    ensure_user,
    get_active_workspace_id,
    resolve_active_context,
    set_active_workspace_id,
)
from dastyar.bot.handlers.force_subscription import enforce
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.handlers.platform_admin.common import is_platform_admin, open_admin_panel
from dastyar.bot.keyboards import post_subscription_keyboard, pre_subscription_keyboard
from dastyar.bot.states import CreateWorkspace
from dastyar.config import get_settings
from dastyar.i18n import all_variants, t
from dastyar.services import subscription_service, workspace_service


router = Router(name="start")


def _workspace_picker(workspaces, lang: str = "fa", *, show_back: bool = False) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=w.name, callback_data=f"ws:select:{w.id}")] for w in workspaces]
    rows.append([InlineKeyboardButton(text="➕ Workspace جدید", callback_data="ws:new")])
    # `show_back` is only meaningful when this picker is reached from an
    # *already active* Workspace (the /switch_workspace command) — the
    # very first onboarding picker (show_main_menu with no active
    # Workspace yet) has no parent screen to return to.
    if show_back:
        rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="menu:home")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def show_main_menu(event: Message | CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    user = await ensure_user(session, event)
    workspace_id = await get_active_workspace_id(state)
    lang = user.language.value
    target = event.message if isinstance(event, CallbackQuery) else event
    is_admin = await is_platform_admin(session, event.from_user.id)

    if workspace_id is None:
        workspaces = await workspace_service.list_user_workspaces(session, user.id)
        if not workspaces:
            if is_admin:
                # A recognized Platform Admin gets a one-tap path into
                # /admin on every single /start, independent of whether
                # they've ever created a Workspace — the Platform panel and
                # the Workspace onboarding flow below are unrelated, and an
                # admin who never bothers making a test Workspace must
                # never be left with only a typed "/admin" as their way in.
                # Reuses open_admin_panel itself (not a hand-rolled
                # shortcut) so the 2FA gate still applies exactly as it
                # would from typing /admin.
                await target.answer(t("menu.platform_admin_hint", lang))
                await open_admin_panel(event, session, state)
            await state.set_state(CreateWorkspace.waiting_name)
            await target.answer(t("start.welcome_no_workspace", lang))
            return
        if len(workspaces) > 1:
            await target.answer(t("start.pick_workspace", lang), reply_markup=_workspace_picker(workspaces, lang))
            return
        workspace_id = workspaces[0].id
        await set_active_workspace_id(state, workspace_id)

    ctx = await resolve_active_context(session, event, state)
    has_subscription = await subscription_service.workspace_has_active_subscription(session, ctx.workspace_id)
    if has_subscription:
        keyboard = post_subscription_keyboard(ctx.language, is_platform_admin=is_admin)
    else:
        keyboard = pre_subscription_keyboard(ctx.language, is_platform_admin=is_admin)
    await target.answer(t("menu.title", ctx.language), reply_markup=keyboard)


@router.message(CommandStart())
async def cmd_start(message: Message, session: AsyncSession, state: FSMContext) -> None:
    if not await enforce(session, message):
        return
    await show_main_menu(message, session, state)


@router.message(CreateWorkspace.waiting_name)
async def on_workspace_name(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    user = await ensure_user(session, message)
    workspace = await workspace_service.create_workspace_for_user(session, user=user, name=message.text.strip()[:255])
    await set_active_workspace_id(state, workspace.id)
    await state.set_state(None)
    await message.answer(t("start.workspace_created", user.language.value, name=workspace.name))
    await show_main_menu(message, session, state)


@router.callback_query(lambda c: c.data == "ws:cancelnew")
async def on_new_workspace_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await show_main_menu(callback, session, state)


@router.callback_query(lambda c: c.data == "ws:new")
async def on_new_workspace(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    user = await ensure_user(session, callback)
    await state.set_state(CreateWorkspace.waiting_name)
    kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=t("common.back", user.language.value), callback_data="ws:cancelnew")]])
    await callback.message.answer(t("start.new_workspace_prompt", user.language.value), reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("ws:select:"))
async def on_select_workspace(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    workspace_id = callback.data.split(":", 2)[2]
    await set_active_workspace_id(state, workspace_id)
    await show_main_menu(callback, session, state)


@router.callback_query(lambda c: c.data == "menu:home")
async def on_menu_home(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await show_main_menu(callback, session, state)


@router.message(Command("switch_workspace"))
async def cmd_switch_workspace(message: Message, session: AsyncSession, state: FSMContext) -> None:
    user = await ensure_user(session, message)
    workspaces = await workspace_service.list_user_workspaces(session, user.id)
    await message.answer(t("start.pick_workspace", user.language.value), reply_markup=_workspace_picker(workspaces, user.language.value, show_back=True))


@router.message(F.text.in_(all_variants("padmin.menu.exit")))
async def on_exit_admin_panel(message: Message, session: AsyncSession, state: FSMContext) -> None:
    """Only ever reachable while the Platform Admin Reply Keyboard
    (`keyboards.py::platform_admin_menu`) is showing — sends the Workspace
    one back, same as `/start` would.
    """
    await show_main_menu(message, session, state)


@router.message(F.text.in_(all_variants("menu.support")))
async def on_support(message: Message, session: AsyncSession) -> None:
    """Always reachable from the main menu, regardless of Workspace/
    Subscription state — a URL button (not a Reply Keyboard button, which
    can't open a link) that opens a direct chat with support.
    """
    user = await ensure_user(session, message)
    await _answer_with_link(message, user.language.value, get_settings().support_username, "support")


@router.message(F.text.in_(all_variants("menu.channel")))
async def on_announcement_channel(message: Message, session: AsyncSession) -> None:
    """Always reachable from the main menu, same as on_support — a URL
    button opening the bot's own announcement channel.
    """
    user = await ensure_user(session, message)
    await _answer_with_link(message, user.language.value, get_settings().announcement_channel_username, "channel")


async def _answer_with_link(message: Message, lang: str, username: str, key: str) -> None:
    """URL button to `t.me/<username>` (from .env), or a plain "not set up
    yet" note when the platform left that username empty."""
    username = username.strip().lstrip("@")
    back = [InlineKeyboardButton(text=t("common.back", lang), callback_data="menu:home")]
    if not username:
        await message.answer(t(f"{key}.not_configured", lang), reply_markup=InlineKeyboardMarkup(inline_keyboard=[back]))
        return
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t(f"{key}.contact_button", lang), url=f"https://t.me/{username}")],
        back,
    ])
    await message.answer(t(f"{key}.prompt", lang), reply_markup=kb)
