"""ForceSubscriptionMiddleware (bot/middlewares.py): the Mandatory
Membership gate applied before every request, not just `/start`
(bot/handlers/start.py's own `enforce` call stays too, for that one
entrypoint — harmless double-check). Mirrors test_bot_status.py's direct
middleware-call style for MaintenanceModeMiddleware.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.middlewares import ForceSubscriptionMiddleware
from dastyar.i18n import t
from dastyar.models.enums import MembershipKind
from dastyar.services import force_subscription_service as fsub_service
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int, *, text: str | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _pending_membership(session, monkeypatch) -> None:
    await fsub_service.create_membership(
        session, kind=MembershipKind.CHANNEL, display_title="Marketing", chat_id="@marketing", scope="ALL_USERS",
    )

    async def fake_not_joined(chat_id, user_id):
        return {"status": "left"}

    monkeypatch.setattr(fsub_service, "get_chat_member", fake_not_joined)


@pytest.mark.asyncio
async def test_middleware_blocks_any_handler_when_a_membership_is_pending(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    await _pending_membership(session, monkeypatch)
    handler = AsyncMock(return_value="handled")

    # Any ordinary message/button, not just /start, must be blocked.
    message = _message(9501, text="⚙️ تنظیمات")
    result = await ForceSubscriptionMiddleware()(handler, message, {"session": session})

    assert result is None
    handler.assert_not_awaited()


@pytest.mark.asyncio
async def test_middleware_lets_everyone_through_when_nothing_pending(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    handler = AsyncMock(return_value="handled")

    message = _message(9502, text="⚙️ تنظیمات")
    result = await ForceSubscriptionMiddleware()(handler, message, {"session": session})

    assert result == "handled"
    handler.assert_awaited_once()


@pytest.mark.asyncio
async def test_middleware_never_blocks_a_platform_admin(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    await _pending_membership(session, monkeypatch)
    admin_user = await make_platform_admin(session, telegram_user_id=9503)
    handler = AsyncMock(return_value="handled")

    message = _message(admin_user.telegram_user_id, text="⚙️ تنظیمات")
    result = await ForceSubscriptionMiddleware()(handler, message, {"session": session})

    assert result == "handled"
    handler.assert_awaited_once()


@pytest.mark.asyncio
async def test_middleware_never_blocks_its_own_recheck_button(session, monkeypatch):
    """`fsub:check` must always reach `on_check_membership` — that handler
    calls `enforce` itself to re-verify and report the result. Gating the
    very button meant to trigger the recheck would make it unreachable
    forever once a user is first blocked.
    """
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    await _pending_membership(session, monkeypatch)
    handler = AsyncMock(return_value="handled")

    callback = _callback(9504, "fsub:check")
    result = await ForceSubscriptionMiddleware()(handler, callback, {"session": session})

    assert result == "handled"
    handler.assert_awaited_once()
