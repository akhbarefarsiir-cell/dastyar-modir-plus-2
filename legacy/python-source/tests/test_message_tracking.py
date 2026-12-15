"""dastyar/bot/message_tracking.py: after any new message the bot sends in
a chat, whatever bot message was previously showing there gets deleted —
implemented once at the aiogram session-middleware layer so it applies
uniformly across every handler without touching each one individually.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.exceptions import TelegramBadRequest

from dastyar.bot import message_tracking


class _FakeMethod:
    def __init__(self, api_method: str, chat_id):
        self.__api_method__ = api_method
        self.chat_id = chat_id


class _FakeMessage:
    def __init__(self, message_id: int):
        self.message_id = message_id


@pytest.fixture(autouse=True)
def _clean_tracking_state(monkeypatch):
    monkeypatch.setattr(message_tracking, "_last_message_id", {})


@pytest.mark.asyncio
async def test_first_message_in_a_chat_is_tracked_without_deleting_anything():
    bot = AsyncMock()
    make_request = AsyncMock(return_value=_FakeMessage(101))
    method = _FakeMethod("sendMessage", chat_id=555)

    result = await message_tracking.delete_previous_message_middleware(make_request, bot, method)

    assert result.message_id == 101
    bot.delete_message.assert_not_awaited()
    assert message_tracking._last_message_id[555] == 101


@pytest.mark.asyncio
async def test_second_message_deletes_the_first_and_tracks_itself():
    bot = AsyncMock()
    method = _FakeMethod("sendMessage", chat_id=555)

    make_request = AsyncMock(return_value=_FakeMessage(101))
    await message_tracking.delete_previous_message_middleware(make_request, bot, method)

    make_request = AsyncMock(return_value=_FakeMessage(102))
    await message_tracking.delete_previous_message_middleware(make_request, bot, method)

    bot.delete_message.assert_awaited_once_with(555, 101)
    assert message_tracking._last_message_id[555] == 102


@pytest.mark.asyncio
async def test_a_failed_delete_never_blocks_the_new_message_from_being_returned():
    """The previous message might already be gone (user deleted it, or it's
    older than Telegram's 48h delete window) — that must never surface as
    an error on the handler that just sent the NEW message."""
    bot = AsyncMock()
    bot.delete_message.side_effect = TelegramBadRequest(method=None, message="message to delete not found")
    method = _FakeMethod("sendMessage", chat_id=555)

    make_request = AsyncMock(return_value=_FakeMessage(101))
    await message_tracking.delete_previous_message_middleware(make_request, bot, method)

    make_request = AsyncMock(return_value=_FakeMessage(102))
    result = await message_tracking.delete_previous_message_middleware(make_request, bot, method)

    assert result.message_id == 102
    assert message_tracking._last_message_id[555] == 102


@pytest.mark.asyncio
async def test_different_chats_are_tracked_independently():
    bot = AsyncMock()

    await message_tracking.delete_previous_message_middleware(AsyncMock(return_value=_FakeMessage(1)), bot, _FakeMethod("sendMessage", chat_id=1))
    await message_tracking.delete_previous_message_middleware(AsyncMock(return_value=_FakeMessage(2)), bot, _FakeMethod("sendMessage", chat_id=2))

    bot.delete_message.assert_not_awaited()  # each chat's first message — nothing to delete yet
    assert message_tracking._last_message_id == {1: 1, 2: 2}


@pytest.mark.asyncio
async def test_non_send_methods_are_never_tracked_or_touched():
    """editMessage*/answerCallbackQuery/deleteMessage etc. must pass through
    untouched — an edit keeps the same message_id (nothing to replace), and
    a callback-query answer isn't a real chat message at all."""
    bot = AsyncMock()
    make_request = AsyncMock(return_value="whatever the real method returns")

    result = await message_tracking.delete_previous_message_middleware(make_request, bot, _FakeMethod("answerCallbackQuery", chat_id=None))

    assert result == "whatever the real method returns"
    bot.delete_message.assert_not_awaited()
    assert message_tracking._last_message_id == {}


@pytest.mark.asyncio
async def test_send_media_group_tracks_the_last_message_in_the_returned_list():
    bot = AsyncMock()
    method = _FakeMethod("sendMediaGroup", chat_id=555)
    make_request = AsyncMock(return_value=[_FakeMessage(201), _FakeMessage(202), _FakeMessage(203)])

    await message_tracking.delete_previous_message_middleware(make_request, bot, method)

    assert message_tracking._last_message_id[555] == 203
