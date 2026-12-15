"""Pre-Subscription "🤖 معرفی ربات" (bot/handlers/onboarding.py's
`_INTRO_TOPICS`) — a light regression guard, same shape as
test_help_content.py's for the post-subscription guide: every topic still
renders, and the topic list stays in sync with what the product actually
does (added "🎬 محتوای اینستاگرامی" alongside the pre-existing
channels/publish/rubika topics).
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import onboarding


def _message(user_id: int) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"))


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


@pytest.mark.asyncio
async def test_intro_menu_lists_every_topic(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await onboarding.on_intro(_callback(2001, "menu:pre_intro"), session)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    for key in onboarding._INTRO_TOPICS:
        assert f"onb:intro:{key}" in datas


@pytest.mark.asyncio
async def test_every_intro_topic_renders_without_crashing(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    for key in onboarding._INTRO_TOPICS:
        await onboarding.on_intro_topic(_callback(2002, f"onb:intro:{key}"), session)
    assert answer_mock.await_count == len(onboarding._INTRO_TOPICS)


@pytest.mark.asyncio
async def test_instagram_intro_topic_mentions_the_feature(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await onboarding.on_intro_topic(_callback(2003, "onb:intro:instagram"), session)

    text = answer_mock.await_args.args[0]
    assert "استوری" in text


@pytest.mark.asyncio
async def test_unknown_intro_topic_shows_an_alert_not_a_crash(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", answer_mock)
    await onboarding.on_intro_topic(_callback(2004, "onb:intro:not_a_real_topic"), session)
    answer_mock.assert_awaited_once()
