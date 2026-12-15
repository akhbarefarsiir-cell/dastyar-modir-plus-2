"""Real 2FA enforcement for Platform Admins (section 45). `TwoFactorPort`
(TOTP via pyotp) and `PlatformAdmin.two_factor_secret` existed since the
initial schema, but nothing ever generated a secret or called `.verify()`
— these tests cover the parts that now actually do: the service functions
that persist/check a secret, and the session gate in
`bot/handlers/platform_admin/common.py::resolve_platform_ctx` that every
other Platform Admin handler goes through.
"""

import time

import pyotp
import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage

from dastyar.bot.handlers.platform_admin import common as padmin_common
from dastyar.core.exceptions import TwoFactorRequired
from dastyar.core.security import TwoFactorPort
from dastyar.core.tenant import resolve_platform_context
from dastyar.services import platform_admin_service
from tests.test_platform_admin_panel import make_platform_admin


def _fsm(storage: MemoryStorage | None = None) -> FSMContext:
    storage = storage or MemoryStorage()
    key = StorageKey(bot_id=1, chat_id=1, user_id=1)
    return FSMContext(storage=storage, key=key)


@pytest.mark.asyncio
async def test_enable_two_factor_persists_the_secret(session):
    admin_user = await make_platform_admin(session, telegram_user_id=9001)
    ctx = await resolve_platform_context(session, admin_user.telegram_user_id)
    secret = TwoFactorPort.generate_secret()

    await platform_admin_service.enable_two_factor(session, ctx, secret)

    admin = await platform_admin_service.get_own_platform_admin(session, ctx)
    assert admin.two_factor_secret == secret


@pytest.mark.asyncio
async def test_verify_two_factor_code_accepts_a_real_totp_and_rejects_garbage(session):
    admin_user = await make_platform_admin(session, telegram_user_id=9002)
    ctx = await resolve_platform_context(session, admin_user.telegram_user_id)
    secret = TwoFactorPort.generate_secret()
    await platform_admin_service.enable_two_factor(session, ctx, secret)

    valid_code = pyotp.TOTP(secret).now()
    assert await platform_admin_service.verify_two_factor_code(session, ctx, valid_code) is True
    assert await platform_admin_service.verify_two_factor_code(session, ctx, "000000") is False


@pytest.mark.asyncio
async def test_disable_two_factor_clears_the_secret(session):
    admin_user = await make_platform_admin(session, telegram_user_id=9003)
    ctx = await resolve_platform_context(session, admin_user.telegram_user_id)
    await platform_admin_service.enable_two_factor(session, ctx, TwoFactorPort.generate_secret())

    await platform_admin_service.disable_two_factor(session, ctx)

    admin = await platform_admin_service.get_own_platform_admin(session, ctx)
    assert admin.two_factor_secret is None


@pytest.mark.asyncio
async def test_resolve_platform_ctx_without_state_skips_the_2fa_gate(session):
    """`is_platform_admin`'s plain existence check (start.py's hint,
    is_platform_admin()) must never itself demand a TOTP code — only
    real Platform Admin actions do, and those always pass `state`.
    """
    admin_user = await make_platform_admin(session, telegram_user_id=9004)
    ctx0 = await resolve_platform_context(session, admin_user.telegram_user_id)
    await platform_admin_service.enable_two_factor(session, ctx0, TwoFactorPort.generate_secret())

    ctx = await padmin_common.resolve_platform_ctx(session, admin_user.telegram_user_id)
    assert ctx.two_factor_enabled is True


@pytest.mark.asyncio
async def test_resolve_platform_ctx_with_state_blocks_until_verified(session):
    admin_user = await make_platform_admin(session, telegram_user_id=9005)
    ctx0 = await resolve_platform_context(session, admin_user.telegram_user_id)
    await platform_admin_service.enable_two_factor(session, ctx0, TwoFactorPort.generate_secret())

    state = _fsm()
    with pytest.raises(TwoFactorRequired):
        await padmin_common.resolve_platform_ctx(session, admin_user.telegram_user_id, state)

    await padmin_common.mark_two_factor_verified(state)
    ctx = await padmin_common.resolve_platform_ctx(session, admin_user.telegram_user_id, state)
    assert ctx.platform_admin_id == ctx0.platform_admin_id


@pytest.mark.asyncio
async def test_resolve_platform_ctx_ignores_a_stale_verification(session):
    admin_user = await make_platform_admin(session, telegram_user_id=9006)
    ctx0 = await resolve_platform_context(session, admin_user.telegram_user_id)
    await platform_admin_service.enable_two_factor(session, ctx0, TwoFactorPort.generate_secret())

    state = _fsm()
    await padmin_common.mark_two_factor_verified(state)
    # Simulate the verification window having expired.
    await state.update_data(pa_2fa_verified_until=time.time() - 1)

    with pytest.raises(TwoFactorRequired):
        await padmin_common.resolve_platform_ctx(session, admin_user.telegram_user_id, state)


@pytest.mark.asyncio
async def test_admin_without_2fa_enabled_is_never_gated(session):
    admin_user = await make_platform_admin(session, telegram_user_id=9007)
    state = _fsm()
    ctx = await padmin_common.resolve_platform_ctx(session, admin_user.telegram_user_id, state)
    assert ctx.two_factor_enabled is False
