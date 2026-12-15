"""Multiple Platform Administrators (section 10-11). An admin can be added
either by their numeric Telegram id (auto-creates a `User` row if needed)
or by @username (only finds someone who has already started the bot —
Telegram gives bots no way to resolve an arbitrary username otherwise).

Removing/reactivating an admin's access is deliberately restricted to the
platform's one root admin account (`_ROOT_ADMIN_USERNAME`), regardless of
what `platform.admins` permission anyone else's role carries — this is a
narrower, explicit trust boundary on top of the regular RBAC system, not a
replacement for it.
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

from dastyar.bot.handlers.common import BotEvent, reply
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.handlers.platform_admin.common import resolve_platform_ctx
from dastyar.bot.keyboards import back_button
from dastyar.bot.states import AddPlatformAdmin
from dastyar.core.rbac_seed import PLATFORM_ROLES
from dastyar.i18n import all_variants, t
from dastyar.services import platform_admin_service, workspace_service

router = Router(name="platform_admin_admins")

_ROOT_ADMIN_USERNAME = "Mohamadafsahi"


def _is_root_admin(username: str | None) -> bool:
    return (username or "").lstrip("@").strip().lower() == _ROOT_ADMIN_USERNAME.lower()


def _admin_label(admin) -> str:
    user = admin.user
    return f"{'✅' if admin.is_active else '⛔️'} {user.username and f'@{user.username}' or user.full_name or user.telegram_user_id}"


async def on_admins_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    admins = await platform_admin_service.list_platform_admins(session, ctx)
    rows = [[InlineKeyboardButton(text=f"{_admin_label(a)} — {a.role.key}", callback_data=f"padmin:admin_detail:{a.id}")] for a in admins]
    rows.append([InlineKeyboardButton(text=t("padmin.add_admin_button", ctx.language), callback_data="padmin:admin_add")])
    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:home")])
    await reply(event, t("padmin.admins_title", ctx.language), reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))


router.callback_query(lambda c: c.data == "padmin:admins")(on_admins_menu)
router.message(F.text.in_(all_variants("padmin.menu.admins")))(on_admins_menu)


@router.callback_query(lambda c: c.data.startswith("padmin:admin_detail:"))
async def on_admin_detail(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    admin_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    admins = await platform_admin_service.list_platform_admins(session, ctx)
    admin = next((a for a in admins if a.id == admin_id), None)
    if admin is None:
        from dastyar.core.exceptions import NotFound

        raise NotFound(f"platform admin {admin_id} not found")

    kb_rows = []
    if _is_root_admin(callback.from_user.username):
        toggle_label = t("padmin.admin_deactivate_button", ctx.language) if admin.is_active else t("padmin.admin_reactivate_button", ctx.language)
        kb_rows.append([InlineKeyboardButton(text=toggle_label, callback_data=f"padmin:admin_toggle:{admin.id}")])
    kb_rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:admins")])

    user = admin.user
    text = t(
        "padmin.admin_detail", ctx.language,
        name=user.username and f"@{user.username}" or user.full_name or user.telegram_user_id, role=admin.role.key,
        status=t("common.active", ctx.language) if admin.is_active else t("common.inactive", ctx.language),
        telegram_id=user.telegram_user_id,
    )
    await callback.message.answer(text, parse_mode="HTML", reply_markup=InlineKeyboardMarkup(inline_keyboard=kb_rows))


@router.callback_query(lambda c: c.data.startswith("padmin:admin_toggle:"))
async def on_admin_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    admin_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)

    # Defense in depth: the toggle button is already hidden for anyone but
    # the root admin, but a stale/cached keyboard must never let someone
    # else revoke another admin's access.
    if not _is_root_admin(callback.from_user.username):
        await callback.answer(t("padmin.root_admin_only", ctx.language), show_alert=True)
        return

    admins = await platform_admin_service.list_platform_admins(session, ctx)
    admin = next((a for a in admins if a.id == admin_id), None)
    if admin is None:
        from dastyar.core.exceptions import NotFound

        raise NotFound(f"platform admin {admin_id} not found")

    if admin.is_active:
        kb = InlineKeyboardMarkup(inline_keyboard=[
            # "padmin:admin_deact_ok:" (not the longer "padmin:admin_
            # deactivate_confirm:") is deliberate: with a full 36-char
            # admin id, the longer prefix pushed this callback_data to 68
            # bytes — past Telegram's 64-byte hard limit, so this exact
            # confirm screen has always silently failed to send since it
            # was introduced (BUTTON_DATA_INVALID).
            [InlineKeyboardButton(text=t("padmin.admin_deactivate_confirm_button", ctx.language), callback_data=f"padmin:admin_deact_ok:{admin.id}")],
            [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data=f"padmin:admin_detail:{admin.id}")],
        ])
        name = admin.user.username and f"@{admin.user.username}" or admin.user.full_name or admin.user.telegram_user_id
        await callback.message.answer(t("padmin.admin_deactivate_confirm", ctx.language, name=name), reply_markup=kb)
        return

    await platform_admin_service.set_platform_admin_active(session, ctx, admin.id, True)
    await callback.message.answer(t("padmin.admin_reactivated_msg", ctx.language), reply_markup=back_button("padmin:admins", ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:admin_deact_ok:"))
async def on_admin_deactivate_confirmed(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    admin_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)

    if not _is_root_admin(callback.from_user.username):
        await callback.answer(t("padmin.root_admin_only", ctx.language), show_alert=True)
        return

    await platform_admin_service.set_platform_admin_active(session, ctx, admin_id, False)
    await callback.message.answer(t("padmin.admin_deactivated_msg", ctx.language), reply_markup=back_button("padmin:admins", ctx.language))


@router.callback_query(lambda c: c.data == "padmin:admin_add_cancel")
async def on_admin_add_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_admins_menu(callback, session, state)


@router.callback_query(lambda c: c.data == "padmin:admin_add")
async def on_admin_add_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    await state.set_state(AddPlatformAdmin.waiting_telegram_id)
    await callback.message.answer(t("padmin.ask_admin_telegram_id", ctx.language), reply_markup=back_button("padmin:admin_add_cancel", ctx.language))


@router.message(AddPlatformAdmin.waiting_telegram_id)
async def on_admin_telegram_id(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    identifier = message.text.strip()

    if identifier.isdigit():
        target_user = await workspace_service.get_or_create_user(session, telegram_user_id=int(identifier), username=None, full_name=None)
    else:
        target_user = await workspace_service.get_user_by_username(session, identifier)
        if target_user is None:
            await message.answer(t("padmin.admin_username_not_found", ctx.language), reply_markup=back_button("padmin:admin_add_cancel", ctx.language))
            return

    await state.update_data(target_user_id=target_user.id)
    role_keys = list(PLATFORM_ROLES.keys())
    kb = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text=k, callback_data=f"padmin:admin_role:{k}")] for k in role_keys] + [[InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:admin_add_cancel")]])
    await message.answer(t("padmin.pick_admin_role", ctx.language), reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("padmin:admin_role:"))
async def on_admin_role(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    role_key = callback.data.split(":", 2)[2]
    data = await state.get_data()
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)

    await platform_admin_service.add_platform_admin(session, ctx, target_user_id=data["target_user_id"], role_key=role_key)
    await state.set_state(None)
    await callback.message.answer(t("padmin.admin_added", ctx.language, role=role_key), reply_markup=back_button("padmin:admins", ctx.language))
