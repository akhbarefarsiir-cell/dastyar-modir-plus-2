"""Both the "🆘 پشتیبانی" and "📢 کانال ربات" screens are dead ends once
opened (a Reply Keyboard button, not the inline message they land on, is
what shows the main menu) — a "⬅️ بازگشت" inline button was added under
the existing URL button on each so a user can get back to the main menu
without retyping/re-tapping the Reply Keyboard.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.types import Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers.start import on_announcement_channel, on_support
from dastyar.config import get_settings
from dastyar.i18n import t

SUPPORT_USERNAME = "example_support"
ANNOUNCEMENT_CHANNEL_USERNAME = "example_channel"


@pytest.fixture(autouse=True)
def _configured_links(monkeypatch):
    monkeypatch.setattr(get_settings(), "support_username", SUPPORT_USERNAME)
    monkeypatch.setattr(get_settings(), "announcement_channel_username", ANNOUNCEMENT_CHANNEL_USERNAME)


def _message(user_id: int, text: str) -> TgMessage:
    return TgMessage(
        message_id=1, date=0, chat=Chat(id=user_id, type="private"),
        from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text,
    )


@pytest.mark.asyncio
async def test_support_screen_has_a_back_button_under_the_url_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await on_support(_message(9101, t("menu.support", "fa")), session)

    rows = answer_mock.call_args.kwargs["reply_markup"].inline_keyboard
    assert rows[0][0].url == f"https://t.me/{SUPPORT_USERNAME}"
    assert rows[1][0].callback_data == "menu:home"
    assert rows[1][0].text == t("common.back", "fa")


@pytest.mark.asyncio
async def test_channel_screen_has_a_back_button_under_the_url_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await on_announcement_channel(_message(9102, t("menu.channel", "fa")), session)

    rows = answer_mock.call_args.kwargs["reply_markup"].inline_keyboard
    assert rows[0][0].url == f"https://t.me/{ANNOUNCEMENT_CHANNEL_USERNAME}"
    assert rows[1][0].callback_data == "menu:home"
    assert rows[1][0].text == t("common.back", "fa")


@pytest.mark.asyncio
async def test_unconfigured_support_and_channel_say_so_instead_of_linking(session, monkeypatch):
    monkeypatch.setattr(get_settings(), "support_username", "")
    monkeypatch.setattr(get_settings(), "announcement_channel_username", "")
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await on_support(_message(9103, t("menu.support", "fa")), session)
    assert answer_mock.call_args.args[0] == t("support.not_configured", "fa")
    assert [[b.callback_data for b in row] for row in answer_mock.call_args.kwargs["reply_markup"].inline_keyboard] == [["menu:home"]]

    await on_announcement_channel(_message(9104, t("menu.channel", "fa")), session)
    assert answer_mock.call_args.args[0] == t("channel.not_configured", "fa")
