from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import (
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
)
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, reply, resolve_active_context
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.keyboards import back_button
from dastyar.bot.states import InviteMember
from dastyar.core.rbac_seed import WORKSPACE_ROLES
from dastyar.i18n import all_variants, t
from dastyar.services import workspace_service

router = Router(name="admins")


async def on_admins_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, event, state)
    members = await workspace_service.list_members(session, ctx)
    lines = [f"• {m.role.key} — user:{m.user_id[:8]} {'✅' if m.is_active else '⛔️'}" for m in members]
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("admins.add_button", ctx.language), callback_data="admin:invite")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="menu:home")],
    ])
    await reply(event, t("admins.list_title", ctx.language) + "\n\n" + "\n".join(lines), reply_markup=kb)


router.callback_query(lambda c: c.data == "menu:admins")(on_admins_menu)
router.message(F.text.in_(all_variants("menu.admins")))(on_admins_menu)


@router.callback_query(lambda c: c.data == "admin:invite")
async def on_invite_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    await state.set_state(InviteMember.waiting_username)
    await callback.message.answer(t("admins.ask_username", ctx.language), reply_markup=back_button("admin:cancel", ctx.language))


@router.callback_query(lambda c: c.data == "admin:cancel")
async def on_invite_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_admins_menu(callback, session, state)


@router.message(InviteMember.waiting_username)
async def on_invite_username(message: Message, session: AsyncSession, state: FSMContext) -> None:
    """Username, not a raw numeric telegram_user_id — much easier for
    someone to hand over than looking up their own numeric id. This can
    only ever find someone already known to US (a `User` row from a prior
    /start with THIS bot) — Telegram's Bot API has no way to resolve an
    arbitrary @username to a user_id otherwise, so a not-yet-known user
    gets a clear "they need to /start the bot first" message instead of
    silently failing later.
    """
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    username = message.text.strip()
    target_user = await workspace_service.get_user_by_username(session, username)
    if target_user is None:
        await message.answer(
            t("admins.username_not_found", ctx.language, username=username.lstrip("@")),
            reply_markup=back_button("admin:cancel", ctx.language),
        )
        return
    await state.update_data(target_user_id=target_user.id)
    await state.set_state(InviteMember.waiting_role)
    role_keys = list(WORKSPACE_ROLES.keys())
    kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=k, callback_data=f"admin:role:{k}")] for k in role_keys] + [[InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="admin:cancel")]])
    await message.answer(t("admins.pick_role", ctx.language), reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("admin:role:"))
async def on_invite_role(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    role_key = callback.data.split(":", 2)[2]
    data = await state.get_data()
    ctx = await resolve_active_context(session, callback, state)

    target_user = await workspace_service.get_user_by_id(session, data["target_user_id"])
    await workspace_service.invite_member(session, ctx, target_user=target_user, role_key=role_key)
    await state.set_state(None)
    await callback.message.answer(t("admins.added", ctx.language, role=role_key), reply_markup=back_button(lang=ctx.language))
