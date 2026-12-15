"""Regression tests for the global aiogram error handler
(`bot/handlers/error_handler.py`), added after a real production bug
(`on_plan_detail`'s `t()` kwarg collision, see test_platform_admin_plans.py)
showed that any unhandled exception inside a handler used to just vanish —
aiogram's own top-level catch logs it and swallows it, so a real admin
tapping a broken button saw nothing happen at all. This makes every such
failure visible: a friendly message in the chat, and a real log entry.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram import Bot
from aiogram.types import CallbackQuery, Chat, ErrorEvent, Update
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

import dastyar.bot.handlers.error_handler as error_handler
from dastyar.bot.handlers.error_handler import on_dispatcher_error
from dastyar.core.exceptions import NotFound, PermissionDenied
from dastyar.core.rbac_seed import seed_rbac
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"))


@pytest.mark.asyncio
async def test_permission_denied_gets_a_friendly_message_not_silence(monkeypatch):
    bot = Bot.__new__(Bot)  # never actually connects — send_message is mocked
    send_mock = AsyncMock()
    monkeypatch.setattr(Bot, "send_message", send_mock)

    update = Update(update_id=1, message=_message(1001))
    event = ErrorEvent(update=update, exception=PermissionDenied("users.view"))

    handled = await on_dispatcher_error(event, bot)

    assert handled is True
    send_mock.assert_awaited_once()
    assert send_mock.await_args.args[0] == 1001
    assert "دسترسی" in send_mock.await_args.args[1]


@pytest.mark.asyncio
async def test_not_found_gets_its_own_message(monkeypatch):
    bot = Bot.__new__(Bot)
    send_mock = AsyncMock()
    monkeypatch.setattr(Bot, "send_message", send_mock)

    update = Update(update_id=2, message=_message(1002))
    event = ErrorEvent(update=update, exception=NotFound("plan xyz not found"))

    await on_dispatcher_error(event, bot)

    assert "پیدا نشد" in send_mock.await_args.args[1]


@pytest.mark.asyncio
async def test_an_unexpected_bug_still_gets_a_generic_message_never_silence(monkeypatch):
    """The exact class of bug this handler exists for: some ordinary
    TypeError deep in a handler (e.g. the historical `t()` kwarg collision)
    must never just vanish."""
    bot = Bot.__new__(Bot)
    send_mock = AsyncMock()
    monkeypatch.setattr(Bot, "send_message", send_mock)

    update = Update(update_id=3, message=_message(1003))
    event = ErrorEvent(update=update, exception=TypeError("got multiple values for argument 'key'"))

    handled = await on_dispatcher_error(event, bot)

    assert handled is True
    send_mock.assert_awaited_once()
    assert send_mock.await_args.args[1] == "⚠️ خطایی پیش آمد. لطفاً دوباره تلاش کنید یا از دکمه‌ی «بازگشت» استفاده کنید."


@pytest.mark.asyncio
async def test_callback_query_updates_are_answered_too(monkeypatch):
    """Otherwise Telegram shows an infinite loading spinner on the tapped
    button on top of the swallowed error."""
    bot = Bot.__new__(Bot)
    monkeypatch.setattr(Bot, "send_message", AsyncMock())
    answer_mock = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", answer_mock)

    callback = CallbackQuery(id="1", from_user=TgUser(id=1004, is_bot=False, first_name="T"), chat_instance="x", data="padmin:plans", message=_message(1004))
    update = Update(update_id=4, callback_query=callback)
    event = ErrorEvent(update=update, exception=RuntimeError("boom"))

    await on_dispatcher_error(event, bot)

    answer_mock.assert_awaited_once()


@pytest.mark.asyncio
async def test_platform_admin_gets_the_real_exception_appended(monkeypatch, session_factory):
    """A Platform Admin has no way to read the server log themselves — a bare
    "خطایی پیش آمد" tells them nothing actionable to report back. Since
    they already hold elevated access, appending the raw exception is safe
    and turns a vague "still broken" report into an actual traceback.
    """
    bot = Bot.__new__(Bot)
    send_mock = AsyncMock()
    monkeypatch.setattr(Bot, "send_message", send_mock)
    monkeypatch.setattr(error_handler, "SessionLocal", session_factory)

    async with session_factory() as s:
        await seed_rbac(s)
        admin_user = await make_platform_admin(s, telegram_user_id=1006)
        await s.commit()

    update = Update(update_id=6, message=_message(admin_user.telegram_user_id))
    event = ErrorEvent(update=update, exception=TypeError("got multiple values for argument 'key'"))

    await on_dispatcher_error(event, bot)

    text = send_mock.await_args.args[1]
    assert "خطایی پیش آمد" in text
    assert "TypeError: got multiple values for argument 'key'" in text


@pytest.mark.asyncio
async def test_regular_user_never_sees_exception_details(monkeypatch, session_factory):
    bot = Bot.__new__(Bot)
    send_mock = AsyncMock()
    monkeypatch.setattr(Bot, "send_message", send_mock)
    monkeypatch.setattr(error_handler, "SessionLocal", session_factory)

    update = Update(update_id=7, message=_message(1007))  # never registered as a platform admin
    event = ErrorEvent(update=update, exception=TypeError("some internal detail"))

    await on_dispatcher_error(event, bot)

    text = send_mock.await_args.args[1]
    assert text == "⚠️ خطایی پیش آمد. لطفاً دوباره تلاش کنید یا از دکمه‌ی «بازگشت» استفاده کنید."
    assert "some internal detail" not in text


@pytest.mark.asyncio
async def test_never_raises_even_if_notifying_the_chat_itself_fails(monkeypatch):
    """The error handler is the last line of defense — it must not itself
    become a new unhandled exception."""
    bot = Bot.__new__(Bot)
    monkeypatch.setattr(Bot, "send_message", AsyncMock(side_effect=RuntimeError("network down")))

    update = Update(update_id=5, message=_message(1005))
    event = ErrorEvent(update=update, exception=ValueError("whatever"))

    handled = await on_dispatcher_error(event, bot)

    assert handled is True
