"""Real 2FA for Platform Admins (section 45). `TwoFactorPort` (TOTP via
pyotp) and `PlatformAdmin.two_factor_secret` already existed, but nothing
ever generated a secret or called `.verify()` — this is what actually
wires it up: enable/disable here, both requiring a live code (never just a
button tap) before touching the DB, and the session-level gate itself
lives in `common.py::resolve_platform_ctx` so every other Platform Admin
handler enforces it automatically once enabled.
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
from dastyar.bot.handlers.platform_admin.common import (
    mark_two_factor_verified,
    open_admin_panel,
    resolve_platform_ctx,
)
from dastyar.bot.keyboards import back_button
from dastyar.bot.states import (
    PlatformTwoFactorDisable,
    PlatformTwoFactorSetup,
    PlatformTwoFactorVerify,
)
from dastyar.core.security import TwoFactorPort
from dastyar.core.tenant import resolve_platform_context
from dastyar.i18n import all_variants, t
from dastyar.services import platform_admin_service

router = Router(name="platform_admin_security")


async def on_security_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    status_key = "padmin.2fa.status_on" if ctx.two_factor_enabled else "padmin.2fa.status_off"
    toggle_cb = "padmin:2fa_disable" if ctx.two_factor_enabled else "padmin:2fa_enable"
    toggle_label = t("padmin.2fa.disable_button", ctx.language) if ctx.two_factor_enabled else t("padmin.2fa.enable_button", ctx.language)
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=toggle_label, callback_data=toggle_cb)],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:home")],
    ])
    text = t("padmin.2fa.title", ctx.language) + "\n" + t(status_key, ctx.language)
    await reply(event, text, reply_markup=kb)


router.callback_query(lambda c: c.data == "padmin:security")(on_security_menu)
router.message(F.text.in_(all_variants("padmin.menu.security")))(on_security_menu)


@router.callback_query(lambda c: c.data == "padmin:2fa_setup_cancel")
async def on_2fa_enable_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.update_data(pending_2fa_secret=None)
    await state.set_state(None)
    await on_security_menu(callback, session, state)


@router.callback_query(lambda c: c.data == "padmin:2fa_enable")
async def on_2fa_enable_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    secret = TwoFactorPort.generate_secret()
    await state.update_data(pending_2fa_secret=secret)
    await state.set_state(PlatformTwoFactorSetup.waiting_code)
    await callback.message.answer(t("padmin.2fa.setup_instructions", ctx.language, secret=secret), parse_mode="HTML", reply_markup=back_button("padmin:2fa_setup_cancel", ctx.language))


@router.message(PlatformTwoFactorSetup.waiting_code)
async def on_2fa_enable_confirm(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    data = await state.get_data()
    secret = data.get("pending_2fa_secret")
    if not secret or not TwoFactorPort.verify(secret, message.text.strip()):
        await message.answer(t("padmin.2fa.invalid_code", ctx.language), reply_markup=back_button("padmin:2fa_setup_cancel", ctx.language))
        return

    await platform_admin_service.enable_two_factor(session, ctx, secret)
    await state.update_data(pending_2fa_secret=None)
    await mark_two_factor_verified(state)
    await state.set_state(None)
    await message.answer(t("padmin.2fa.enabled", ctx.language), reply_markup=back_button("padmin:home", ctx.language))


@router.callback_query(lambda c: c.data == "padmin:2fa_disable_cancel")
async def on_2fa_disable_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_security_menu(callback, session, state)


@router.callback_query(lambda c: c.data == "padmin:2fa_disable")
async def on_2fa_disable_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    await state.set_state(PlatformTwoFactorDisable.waiting_code)
    await callback.message.answer(t("padmin.2fa.ask_code_disable", ctx.language), reply_markup=back_button("padmin:2fa_disable_cancel", ctx.language))


@router.message(PlatformTwoFactorDisable.waiting_code)
async def on_2fa_disable_confirm(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    if not await platform_admin_service.verify_two_factor_code(session, ctx, message.text.strip()):
        await message.answer(t("padmin.2fa.invalid_code", ctx.language), reply_markup=back_button("padmin:2fa_disable_cancel", ctx.language))
        return

    await platform_admin_service.disable_two_factor(session, ctx)
    await state.set_state(None)
    await message.answer(t("padmin.2fa.disabled", ctx.language), reply_markup=back_button("padmin:home", ctx.language))


@router.message(PlatformTwoFactorVerify.waiting_code)
async def on_2fa_verify(message: Message, session: AsyncSession, state: FSMContext) -> None:
    """Intentionally resolves via the raw, ungated `resolve_platform_context`
    (not `common.resolve_platform_ctx`) — this handler IS the
    verification step the gate is waiting on, so it can't itself require
    an already-verified session without deadlocking.
    """
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_context(session, message.from_user.id)
    if not await platform_admin_service.verify_two_factor_code(session, ctx, message.text.strip()):
        await message.answer(t("padmin.2fa.invalid_code", ctx.language))
        return

    await mark_two_factor_verified(state)
    await state.set_state(None)
    await message.answer(t("padmin.2fa.verified", ctx.language))
    await open_admin_panel(message, session, state)
