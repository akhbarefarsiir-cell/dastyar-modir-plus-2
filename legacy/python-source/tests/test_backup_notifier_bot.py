"""The confidential backup bot must register + confirm for the two
allowed super admins, and do absolutely nothing observable for anyone
else — no reply of any kind (see bot.py's own docstring: even an "access
denied" message would leak that this bot exists and does something).
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.types import Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.backup_notifier.bot import handle_start
from dastyar.backup_notifier.security import ALLOWED_TELEGRAM_USER_IDS
from dastyar.backup_notifier.state import NotifierState


def _start_message(user_id: int) -> TgMessage:
    return TgMessage(
        message_id=1, date=0, chat=Chat(id=user_id, type="private"),
        from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text="/start",
    )


@pytest.mark.asyncio
async def test_start_from_allowed_admin_registers_and_replies(tmp_path, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    allowed_id = next(iter(ALLOWED_TELEGRAM_USER_IDS))
    state = NotifierState(tmp_path / "state.json")

    await handle_start(_start_message(allowed_id), state)

    assert allowed_id in state.subscribers
    answer_mock.assert_awaited_once()


@pytest.mark.asyncio
async def test_start_from_a_stranger_is_silently_ignored(tmp_path, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    stranger_id = 999999999
    assert stranger_id not in ALLOWED_TELEGRAM_USER_IDS
    state = NotifierState(tmp_path / "state.json")

    await handle_start(_start_message(stranger_id), state)

    assert stranger_id not in state.subscribers
    answer_mock.assert_not_awaited()


@pytest.mark.asyncio
async def test_repeat_start_from_an_already_registered_admin_still_replies_but_does_not_reset_timer(tmp_path, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    allowed_id = next(iter(ALLOWED_TELEGRAM_USER_IDS))
    state = NotifierState(tmp_path / "state.json")

    await handle_start(_start_message(allowed_id), state)
    first_started_at = state.subscribers[allowed_id].started_at

    await handle_start(_start_message(allowed_id), state)

    assert state.subscribers[allowed_id].started_at == first_started_at
    assert answer_mock.await_count == 2
