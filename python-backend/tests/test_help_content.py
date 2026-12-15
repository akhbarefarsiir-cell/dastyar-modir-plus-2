"""In-bot user guide (بخش «📖 آموزش کار با ربات», bot/handlers/help.py) —
this file's own docstring is explicit that its text must never promise a
capability the product doesn't actually have. These tests are a light
regression guard: every topic still renders, and the "channels" topic
(updated this round for the new per-channel "🎬 محتوای اینستاگرامی"
section and the caption-cleanup defaults toggle) mentions both.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import help as help_handlers


def _message(user_id: int) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"))


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


@pytest.mark.asyncio
async def test_help_menu_lists_every_topic(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await help_handlers.on_help_menu(_callback(1001, "menu:help"), session, None)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    for key in help_handlers._TOPICS:
        assert f"help:{key}" in datas


@pytest.mark.asyncio
async def test_every_topic_renders_without_crashing(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    for key in help_handlers._TOPICS:
        await help_handlers.on_help_topic(_callback(1002, f"help:{key}"), session)
    assert answer_mock.await_count == len(help_handlers._TOPICS)


@pytest.mark.asyncio
async def test_channels_topic_mentions_image_content_generation_and_caption_defaults(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await help_handlers.on_help_topic(_callback(1003, "help:channels"), session)

    text = answer_mock.await_args.args[0]
    assert "تولید محتوای تصویری" in text
    assert "قاعده‌ی پیش‌فرض عمومی" in text


@pytest.mark.asyncio
async def test_overview_topic_lists_the_default_channels_button(session, monkeypatch):
    """Real staleness bug: "📌 کانال‌های پیش‌فرض" is a real post-subscription
    main-panel button (`keyboards.post_subscription_keyboard`) but was
    missing entirely from the overview topic's panel-button list.
    """
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await help_handlers.on_help_topic(_callback(1007, "help:overview"), session)

    text = answer_mock.await_args.args[0]
    assert "کانال‌های پیش‌فرض" in text


@pytest.mark.asyncio
async def test_queue_reports_topic_mentions_the_published_messages_tools(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await help_handlers.on_help_topic(_callback(1005, "help:queue_reports"), session)

    text = answer_mock.await_args.args[0]
    assert "آخرین پیام‌های منتشرشده" in text
    assert "گزارش پیشرفته" in text


@pytest.mark.asyncio
async def test_settings_topic_mentions_workspace_rename(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await help_handlers.on_help_topic(_callback(1006, "help:settings"), session)

    text = answer_mock.await_args.args[0]
    assert "تغییر نام فضای کاری" in text


@pytest.mark.asyncio
async def test_unknown_topic_shows_an_alert_not_a_crash(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", answer_mock)
    await help_handlers.on_help_topic(_callback(1004, "help:not_a_real_topic"), session)
    answer_mock.assert_awaited_once()
