"""Ambient "just send it" publishing (`bot/handlers/auto_publish.py`):
content sent or forwarded straight to the bot — no menu button — gets
published to every active Channel, once the Workspace has an active
Subscription. Mirrors the mocking pattern in test_publishing.py's
`test_immediate_publish_runs_inline_when_redis_is_unreachable` to exercise
a real end-to-end publish without hitting Redis or the real Telegram API.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

import dastyar.queue.client as queue_client
import dastyar.workers.tasks as worker_tasks
from dastyar.bot.handlers.auto_publish import on_ambient_content
from dastyar.core.tenant import resolve_tenant_context
from dastyar.i18n import t
from dastyar.services import subscription_service, workspace_service
from tests.conftest import make_workspace_with_owner


async def _fsm_with_workspace(workspace_id: str, *, chat_id: int) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=chat_id, user_id=chat_id))
    await fsm.update_data(workspace_id=workspace_id)
    return fsm


def _text_message(chat_id: int, text: str) -> TgMessage:
    return TgMessage(
        message_id=1, date=0, chat=Chat(id=chat_id, type="private"),
        from_user=TgUser(id=chat_id, is_bot=False, first_name="T"), text=text,
    )


def _mock_inline_publish(monkeypatch):
    async def fake_no_pool():
        return None

    monkeypatch.setattr(queue_client, "get_redis_pool", fake_no_pool)
    sent = []

    async def fake_send_message(chat_id, text, reply_markup=None, parse_mode="HTML"):
        sent.append((chat_id, text))
        return {"message_id": 1}

    monkeypatch.setattr(worker_tasks, "send_message", fake_send_message)
    return sent


@pytest.mark.asyncio
async def test_sending_text_with_an_active_subscription_publishes_to_every_active_channel(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    sent = _mock_inline_publish(monkeypatch)

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6201, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    c1 = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    c2 = await workspace_service.create_channel(session, ctx, name="c2", chat_id="-100b")
    # Not testing the platform-wide default signature here — disable it so
    # the assertion below stays focused on ambient-publish fan-out.
    await workspace_service.set_channel_signature_default_disabled(session, ctx, c1.id, True)
    await workspace_service.set_channel_signature_default_disabled(session, ctx, c2.id, True)
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)

    state = await _fsm_with_workspace(workspace.id, chat_id=owner.telegram_user_id)
    message = _text_message(owner.telegram_user_id, "خبر فوری: محتوای جدید")

    await on_ambient_content(message, session, state)

    assert sorted(sent) == [("-100a", "خبر فوری: محتوای جدید"), ("-100b", "خبر فوری: محتوای جدید")]
    answer_mock.assert_awaited_once_with(t("content.published_now", "fa"))


@pytest.mark.asyncio
async def test_no_active_subscription_is_silently_ignored(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    _mock_inline_publish(monkeypatch)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6202, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")

    state = await _fsm_with_workspace(workspace.id, chat_id=owner.telegram_user_id)
    message = _text_message(owner.telegram_user_id, "این نباید منتشر شود")

    await on_ambient_content(message, session, state)

    answer_mock.assert_not_awaited()


@pytest.mark.asyncio
async def test_only_channels_marked_as_default_destinations_receive_ambient_content(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    sent = _mock_inline_publish(monkeypatch)

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6205, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    default_channel = await workspace_service.create_channel(session, ctx, name="default", chat_id="-100default")
    opted_out_channel = await workspace_service.create_channel(session, ctx, name="opted-out", chat_id="-100optout")
    await workspace_service.set_channel_default_destination(session, ctx, opted_out_channel.id, False)
    await workspace_service.set_channel_signature_default_disabled(session, ctx, default_channel.id, True)
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)

    state = await _fsm_with_workspace(workspace.id, chat_id=owner.telegram_user_id)
    message = _text_message(owner.telegram_user_id, "فقط برای کانال پیش‌فرض")

    await on_ambient_content(message, session, state)

    assert sent == [("-100default", "فقط برای کانال پیش‌فرض")]


@pytest.mark.asyncio
async def test_no_channels_yet_gets_a_helpful_reply_not_a_crash(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    _mock_inline_publish(monkeypatch)

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6203, name="WS")
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)

    state = await _fsm_with_workspace(workspace.id, chat_id=owner.telegram_user_id)
    message = _text_message(owner.telegram_user_id, "متن بدون کانال")

    await on_ambient_content(message, session, state)

    answer_mock.assert_awaited_once_with(t("content.no_channels", "fa"))


@pytest.mark.asyncio
async def test_an_unrecognized_slash_command_is_never_published_as_content(session, monkeypatch):
    """Regression: before the "/"-prefix guard, a typo'd or unknown command
    like "/foobar" fell through every Command-filtered handler and landed
    here as plain text — which would have published the literal command
    string to every active channel.
    """
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    sent = _mock_inline_publish(monkeypatch)

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=6204, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)

    state = await _fsm_with_workspace(workspace.id, chat_id=owner.telegram_user_id)
    message = _text_message(owner.telegram_user_id, "/foobar")

    await on_ambient_content(message, session, state)

    assert sent == []
    answer_mock.assert_not_awaited()


@pytest.mark.asyncio
async def test_no_active_workspace_context_is_silently_ignored(session, monkeypatch):
    """A user with no Workspace yet (still onboarding) sending arbitrary
    text must not crash or attempt to resolve a tenant context that
    doesn't exist — the onboarding handlers own that state, not us.
    """
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    _mock_inline_publish(monkeypatch)

    state = await _fsm_with_workspace("", chat_id=9999)
    await state.update_data(workspace_id=None)
    message = _text_message(9999, "سلام")

    await on_ambient_content(message, session, state)

    answer_mock.assert_not_awaited()
