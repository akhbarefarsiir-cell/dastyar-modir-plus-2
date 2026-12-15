"""`RateLimitMiddleware` (bot/middlewares.py) is what actually turns
`rate_limit_service.enforce` into anti-spam protection for the bot: it must
block the handler call once a Telegram user is over the configured
`bot_command` limit, but must still call through when they're within it,
and must only ever send ONE "slow down" notice per already-notified window
(`RateLimited.notify=False`) instead of flooding the chat back.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.middlewares import RateLimitMiddleware
from dastyar.core.exceptions import RateLimited
from dastyar.i18n import t


def _message(user_id: int = 1) -> TgMessage:
    return TgMessage(
        message_id=1, date=0, chat=Chat(id=user_id, type="private"),
        from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text="/start",
    )


def _callback(user_id: int = 1) -> CallbackQuery:
    return CallbackQuery(
        id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"),
        chat_instance="x", data="menu:home", message=_message(user_id),
    )


@pytest.mark.asyncio
async def test_allowed_call_reaches_the_handler(session, monkeypatch):
    async def _enforce(*args, **kwargs):
        return None

    monkeypatch.setattr("dastyar.bot.middlewares.rate_limit_service.enforce", _enforce)
    handler = AsyncMock(return_value="handled")

    result = await RateLimitMiddleware()(handler, _message(), {"session": session})

    assert result == "handled"
    handler.assert_awaited_once()


@pytest.mark.asyncio
async def test_blocked_message_never_reaches_handler_and_gets_notified(session, monkeypatch):
    async def _enforce(*args, **kwargs):
        raise RateLimited("bot_command", notify=True)

    monkeypatch.setattr("dastyar.bot.middlewares.rate_limit_service.enforce", _enforce)
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    handler = AsyncMock()

    message = _message()
    result = await RateLimitMiddleware()(handler, message, {"session": session})

    assert result is None
    handler.assert_not_awaited()
    message.answer.assert_awaited_once_with(t("security.rate_limited", "fa"))


@pytest.mark.asyncio
async def test_blocked_callback_shows_an_alert_instead_of_a_new_message(session, monkeypatch):
    async def _enforce(*args, **kwargs):
        raise RateLimited("bot_command", notify=True)

    monkeypatch.setattr("dastyar.bot.middlewares.rate_limit_service.enforce", _enforce)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    handler = AsyncMock()

    callback = _callback()
    await RateLimitMiddleware()(handler, callback, {"session": session})

    handler.assert_not_awaited()
    callback.answer.assert_awaited_once_with(t("security.rate_limited", "fa"), show_alert=True)


@pytest.mark.asyncio
async def test_repeat_block_within_the_same_window_stays_silent(session, monkeypatch):
    async def _enforce(*args, **kwargs):
        raise RateLimited("bot_command", notify=False)

    monkeypatch.setattr("dastyar.bot.middlewares.rate_limit_service.enforce", _enforce)
    notify_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", notify_mock)
    handler = AsyncMock()

    await RateLimitMiddleware()(handler, _message(), {"session": session})

    handler.assert_not_awaited()
    notify_mock.assert_not_awaited()


@pytest.mark.asyncio
async def test_missing_session_or_user_lets_the_call_through(monkeypatch):
    handler = AsyncMock(return_value="ok")
    result = await RateLimitMiddleware()(handler, _message(), {})  # no "session" in data
    assert result == "ok"
    handler.assert_awaited_once()
