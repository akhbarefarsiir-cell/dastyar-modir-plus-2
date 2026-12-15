"""New main-menu button: "📢 کانال اطلاع‌رسانی ربات" opens the bot's
announcement channel (ANNOUNCEMENT_CHANNEL_USERNAME in .env) via a URL button, mirroring
the existing "🆘 پشتیبانی" button exactly (a Reply Keyboard button can't
open a link itself, so tapping it sends a message with an inline URL
button instead).
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.types import Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers.start import on_announcement_channel
from dastyar.bot.keyboards import post_subscription_keyboard, pre_subscription_keyboard
from dastyar.config import get_settings
from dastyar.i18n import t

SUPPORT_USERNAME = "example_support"
ANNOUNCEMENT_CHANNEL_USERNAME = "example_channel"


@pytest.fixture(autouse=True)
def _configured_links(monkeypatch):
    monkeypatch.setattr(get_settings(), "support_username", SUPPORT_USERNAME)
    monkeypatch.setattr(get_settings(), "announcement_channel_username", ANNOUNCEMENT_CHANNEL_USERNAME)


def test_channel_button_appears_in_every_language_on_the_main_menu():
    for lang in ("fa", "ar", "en"):
        for kb in (pre_subscription_keyboard(lang), post_subscription_keyboard(lang)):
            texts = {btn.text for row in kb.keyboard for btn in row}
            assert t("menu.channel", lang) in texts


@pytest.mark.asyncio
async def test_tapping_the_channel_button_sends_the_real_channel_url(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    message = TgMessage(
        message_id=1, date=0, chat=Chat(id=8001, type="private"),
        from_user=TgUser(id=8001, is_bot=False, first_name="T"), text=t("menu.channel", "fa"),
    )

    await on_announcement_channel(message, session)

    answer_mock.assert_awaited_once()
    args, kwargs = answer_mock.call_args
    assert args[0] == t("channel.prompt", "fa")
    button = kwargs["reply_markup"].inline_keyboard[0][0]
    assert button.url == f"https://t.me/{ANNOUNCEMENT_CHANNEL_USERNAME}"
