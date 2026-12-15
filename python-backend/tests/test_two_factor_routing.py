"""End-to-end regression for the 2FA gate through a real `aiogram.
Dispatcher` — unlike `tests/test_two_factor.py` (which calls
`resolve_platform_ctx`/service functions directly), this exercises the
actual router wiring in bot/main.py: `/admin` must prompt for a TOTP code
instead of showing the panel once 2FA is enabled, a wrong code must not
open it, and a correct code must both open it AND leave the session
verified so a second `/admin` doesn't re-prompt within the same window.
"""

from unittest.mock import AsyncMock

import pyotp
import pytest
from aiogram import Bot, Dispatcher, Router
from aiogram.filters import Command
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import Chat, Message
from aiogram.types import User as TgUser

from dastyar.bot.handlers.platform_admin import common as padmin_common
from dastyar.bot.handlers.platform_admin import security as padmin_security
from dastyar.bot.states import PlatformTwoFactorVerify
from dastyar.core.security import TwoFactorPort
from dastyar.core.tenant import resolve_platform_context
from dastyar.services import platform_admin_service
from tests.test_platform_admin_panel import make_platform_admin

_FAKE_TOKEN = "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11"


def _build_dispatcher(session) -> Dispatcher:
    """A fresh pair of `Router`s per test, decorating the SAME real handler
    functions (`open_admin_panel`, `on_2fa_verify`) that bot/main.py wires
    up — aiogram only allows a `Router` to be attached to one Dispatcher
    ever, so the module-level singleton routers can't be reused across
    tests in one process the way production only ever builds one.
    """

    class _InjectSession:
        async def __call__(self, handler, event, data):
            data["session"] = session
            return await handler(event, data)

    common_router = Router(name="common_test")
    common_router.message(Command("admin"))(padmin_common.open_admin_panel)

    security_router = Router(name="security_test")
    security_router.message(PlatformTwoFactorVerify.waiting_code)(padmin_security.on_2fa_verify)

    dispatcher = Dispatcher(storage=MemoryStorage())
    dispatcher.update.middleware(_InjectSession())
    dispatcher.include_router(common_router)
    dispatcher.include_router(security_router)
    return dispatcher


async def _feed_text(dispatcher: Dispatcher, bot: Bot, user_id: int, text: str) -> None:
    from aiogram.types import Update

    message = Message(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text)
    await dispatcher.feed_update(bot, Update(update_id=1, message=message))


@pytest.fixture
async def bot(monkeypatch):
    monkeypatch.setattr(Message, "answer", AsyncMock())
    instance = Bot(token=_FAKE_TOKEN)
    yield instance
    await instance.session.close()


@pytest.mark.asyncio
async def test_admin_command_prompts_for_code_when_2fa_enabled(session, bot):
    admin_user = await make_platform_admin(session, telegram_user_id=9101)
    ctx0 = await resolve_platform_context(session, admin_user.telegram_user_id)
    secret = TwoFactorPort.generate_secret()
    await platform_admin_service.enable_two_factor(session, ctx0, secret)

    dispatcher = _build_dispatcher(session)
    fsm = dispatcher.fsm.resolve_context(bot=bot, chat_id=admin_user.telegram_user_id, user_id=admin_user.telegram_user_id)

    await _feed_text(dispatcher, bot, admin_user.telegram_user_id, "/admin")

    from dastyar.bot.states import PlatformTwoFactorVerify
    assert await fsm.get_state() == PlatformTwoFactorVerify.waiting_code
    assert await padmin_common.is_two_factor_verified(fsm) is False


@pytest.mark.asyncio
async def test_wrong_code_does_not_verify_or_open_the_panel(session, bot):
    admin_user = await make_platform_admin(session, telegram_user_id=9102)
    ctx0 = await resolve_platform_context(session, admin_user.telegram_user_id)
    secret = TwoFactorPort.generate_secret()
    await platform_admin_service.enable_two_factor(session, ctx0, secret)

    dispatcher = _build_dispatcher(session)
    fsm = dispatcher.fsm.resolve_context(bot=bot, chat_id=admin_user.telegram_user_id, user_id=admin_user.telegram_user_id)

    await _feed_text(dispatcher, bot, admin_user.telegram_user_id, "/admin")
    await _feed_text(dispatcher, bot, admin_user.telegram_user_id, "000000")

    from dastyar.bot.states import PlatformTwoFactorVerify
    assert await fsm.get_state() == PlatformTwoFactorVerify.waiting_code
    assert await padmin_common.is_two_factor_verified(fsm) is False


@pytest.mark.asyncio
async def test_correct_code_opens_the_panel_and_stays_verified(session, bot):
    admin_user = await make_platform_admin(session, telegram_user_id=9103)
    ctx0 = await resolve_platform_context(session, admin_user.telegram_user_id)
    secret = TwoFactorPort.generate_secret()
    await platform_admin_service.enable_two_factor(session, ctx0, secret)

    dispatcher = _build_dispatcher(session)
    fsm = dispatcher.fsm.resolve_context(bot=bot, chat_id=admin_user.telegram_user_id, user_id=admin_user.telegram_user_id)

    await _feed_text(dispatcher, bot, admin_user.telegram_user_id, "/admin")
    await _feed_text(dispatcher, bot, admin_user.telegram_user_id, pyotp.TOTP(secret).now())

    assert await fsm.get_state() is None
    assert await padmin_common.is_two_factor_verified(fsm) is True

    # A second /admin within the same window must NOT re-prompt.
    await _feed_text(dispatcher, bot, admin_user.telegram_user_id, "/admin")
    assert await fsm.get_state() is None


@pytest.mark.asyncio
async def test_admin_without_2fa_enabled_opens_directly(session, bot):
    await make_platform_admin(session, telegram_user_id=9104)

    dispatcher = _build_dispatcher(session)
    fsm = dispatcher.fsm.resolve_context(bot=bot, chat_id=9104, user_id=9104)

    await _feed_text(dispatcher, bot, 9104, "/admin")

    assert await fsm.get_state() is None
