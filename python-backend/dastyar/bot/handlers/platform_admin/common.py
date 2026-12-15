"""Entry point into Platform Administration — deliberately a separate
command (`/admin`) and a separate Router from every Workspace-facing
handler (section 6: Platform Admin Panel must not be merged with the
regular user panel). `resolve_platform_ctx` raises `NotAuthenticated` for
any user without an active `PlatformAdmin` row, which the router-level
error handler turns into a plain "access denied" reply.

A recognized admin doesn't have to remember the `/admin` command though —
`is_platform_admin` is checked from `bot/handlers/start.py` to both surface
a one-time hint right after `/start` and add a persistent Reply Keyboard
button (`menu.platform_admin_button` in `dastyar/i18n`), both of which
land here.
"""

import time

from aiogram import F, Router
from aiogram.filters import Command
from aiogram.fsm.context import FSMContext
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, ensure_user, reply
from dastyar.bot.keyboards import platform_admin_menu
from dastyar.bot.states import PlatformTwoFactorVerify
from dastyar.core.exceptions import NotAuthenticated, TwoFactorRequired
from dastyar.core.tenant import PlatformContext, resolve_platform_context
from dastyar.i18n import all_variants, t

router = Router(name="platform_admin_common")

# How long a successful TOTP code stays good for (section 45) — the Bot
# process has no concept of "logging out", so re-asking for a code on
# every single tap would make 2FA unusable; re-asking this often instead
# bounds how long a stolen/left-open Telegram session stays a free pass
# into the Platform Admin panel.
TWO_FACTOR_SESSION_SECONDS = 12 * 60 * 60


async def is_two_factor_verified(state: FSMContext) -> bool:
    data = await state.get_data()
    verified_until = data.get("pa_2fa_verified_until")
    return bool(verified_until) and time.time() < verified_until


async def mark_two_factor_verified(state: FSMContext) -> None:
    await state.update_data(pa_2fa_verified_until=time.time() + TWO_FACTOR_SESSION_SECONDS)


async def resolve_platform_ctx(session: AsyncSession, telegram_user_id: int, state: FSMContext | None = None) -> PlatformContext:
    """The single choke point every Platform Admin handler resolves its
    `PlatformContext` through. When `state` is given and this admin has
    2FA enabled (`PlatformAdmin.two_factor_secret` set), any action taken
    before a fresh TOTP code was verified this session raises
    `TwoFactorRequired` instead of returning a context — callers that
    don't pass `state` (e.g. `is_platform_admin`'s plain existence check)
    intentionally skip this gate.
    """
    ctx = await resolve_platform_context(session, telegram_user_id)
    if state is not None and ctx.two_factor_enabled and not await is_two_factor_verified(state):
        raise TwoFactorRequired()
    return ctx


async def is_platform_admin(session: AsyncSession, telegram_user_id: int) -> bool:
    try:
        await resolve_platform_ctx(session, telegram_user_id)
        return True
    except NotAuthenticated:
        return False


async def open_admin_panel(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    user = await ensure_user(session, event)
    try:
        ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    except NotAuthenticated:
        await reply(event, t("padmin.access_denied", user.language.value))
        return
    except TwoFactorRequired:
        await state.set_state(PlatformTwoFactorVerify.waiting_code)
        await reply(event, t("padmin.2fa.ask_code_verify", user.language.value))
        return
    await reply(event, t("padmin.title", ctx.language), reply_markup=platform_admin_menu(ctx.language))


router.message(Command("admin"))(open_admin_panel)
router.message(F.text.in_(all_variants("menu.platform_admin_button")))(open_admin_panel)
router.callback_query(lambda c: c.data == "padmin:home")(open_admin_panel)
