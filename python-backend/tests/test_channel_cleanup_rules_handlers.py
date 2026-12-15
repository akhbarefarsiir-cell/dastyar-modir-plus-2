""""🧹 پاکسازی پیش‌فرض متن" — end-to-end handler tests for
`bot/handlers/channel_cleanup_rules.py`: the button-grid menu (status+
label / scope+label per rule), toggling, cycling scope, the info alert,
and that callback_data always fits Telegram's 64-byte limit.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import channel_cleanup_rules
from dastyar.content import caption_rules
from dastyar.core.tenant import resolve_tenant_context
from dastyar.services import template_service, workspace_service
from tests.conftest import make_workspace_with_owner

MAX_CALLBACK_DATA_BYTES = 64


def _message(user_id: int) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"))


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(user_id: int) -> FSMContext:
    return FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))


def _buttons(markup):
    return {b.callback_data for row in markup.inline_keyboard for b in row}


def _assert_all_callback_data_fit(markup) -> None:
    for row in markup.inline_keyboard:
        for button in row:
            if button.callback_data is not None:
                size = len(button.callback_data.encode("utf-8"))
                assert size <= MAX_CALLBACK_DATA_BYTES, f"callback_data too long ({size} bytes): {button.callback_data!r}"


async def _channel_and_ctx(session, telegram_user_id: int):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    return channel, ctx, owner


@pytest.mark.asyncio
async def test_menu_lists_all_six_rules_with_valid_callback_data(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    channel, ctx, owner = await _channel_and_ctx(session, 8701)
    state = await _fsm(owner.telegram_user_id)
    await state.update_data(workspace_id=ctx.workspace_id)

    await channel_cleanup_rules.on_cleanup_menu(_callback(owner.telegram_user_id, f"chcleanup:menu:{channel.id}"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    _assert_all_callback_data_fit(markup)
    datas = _buttons(markup)
    for key in caption_rules.DEFAULT_CLEANUP_RULE_KEYS:
        assert f"chcleanup:toggle:{key}" in datas
        assert f"chcleanup:scope:{key}" in datas
        assert f"chcleanup:info:{key}" in datas


@pytest.mark.asyncio
async def test_menu_shows_on_status_by_default(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    channel, ctx, owner = await _channel_and_ctx(session, 8702)
    state = await _fsm(owner.telegram_user_id)
    await state.update_data(workspace_id=ctx.workspace_id)

    await channel_cleanup_rules.on_cleanup_menu(_callback(owner.telegram_user_id, f"chcleanup:menu:{channel.id}"), session, state)

    text = answer_mock.await_args.args[0]
    markup = answer_mock.await_args.kwargs["reply_markup"]
    all_texts = {b.text for row in markup.inline_keyboard for b in row}
    assert channel.name in text
    assert any("فعال" in text_ for text_ in all_texts)


@pytest.mark.asyncio
async def test_toggle_flips_only_that_key_for_that_channel(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    channel, ctx, owner = await _channel_and_ctx(session, 8703)
    other_channel = await workspace_service.create_channel(session, ctx, name="c2", chat_id="-100b")
    state = await _fsm(owner.telegram_user_id)
    await state.update_data(workspace_id=ctx.workspace_id, chcleanup_channel_id=channel.id)

    # "hashtag" is on by default (platform default) — toggling it creates
    # a channel-level override that turns it off.
    await channel_cleanup_rules.on_cleanup_toggle(_callback(owner.telegram_user_id, "chcleanup:toggle:hashtag"), session, state)

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    status = template_service.channel_cleanup_rules_status(refreshed)
    assert status["hashtag"]["enabled"] is False
    assert status["telegram_id"] is None

    other_refreshed = await workspace_service.get_channel(session, ctx, other_channel.id)
    assert template_service.channel_cleanup_rules_status(other_refreshed)["hashtag"] is None


@pytest.mark.asyncio
async def test_toggle_twice_returns_to_the_default_on_state(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    channel, ctx, owner = await _channel_and_ctx(session, 8704)
    state = await _fsm(owner.telegram_user_id)
    await state.update_data(workspace_id=ctx.workspace_id, chcleanup_channel_id=channel.id)

    await channel_cleanup_rules.on_cleanup_toggle(_callback(owner.telegram_user_id, "chcleanup:toggle:external_link"), session, state)
    await channel_cleanup_rules.on_cleanup_toggle(_callback(owner.telegram_user_id, "chcleanup:toggle:external_link"), session, state)

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert template_service.channel_cleanup_rules_status(refreshed)["external_link"]["enabled"] is True


@pytest.mark.asyncio
async def test_scope_cycles_between_line_and_match(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    channel, ctx, owner = await _channel_and_ctx(session, 8705)
    state = await _fsm(owner.telegram_user_id)
    await state.update_data(workspace_id=ctx.workspace_id, chcleanup_channel_id=channel.id)

    await channel_cleanup_rules.on_cleanup_scope(_callback(owner.telegram_user_id, "chcleanup:scope:internal_hyperlink"), session, state)
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert template_service.channel_cleanup_rules_status(refreshed)["internal_hyperlink"]["scope"] == caption_rules.CLEANUP_SCOPE_MATCH

    await channel_cleanup_rules.on_cleanup_scope(_callback(owner.telegram_user_id, "chcleanup:scope:internal_hyperlink"), session, state)
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert template_service.channel_cleanup_rules_status(refreshed)["internal_hyperlink"]["scope"] == caption_rules.CLEANUP_SCOPE_LINE


@pytest.mark.asyncio
async def test_channel_override_wins_over_platform_default_in_the_menu(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    channel, ctx, owner = await _channel_and_ctx(session, 8706)
    await template_service.set_platform_cleanup_rule(session, "telegram_id", enabled=True)
    channel = await workspace_service.get_channel(session, ctx, channel.id)
    await template_service.set_channel_cleanup_rule(session, channel, "telegram_id", enabled=False)
    state = await _fsm(owner.telegram_user_id)
    await state.update_data(workspace_id=ctx.workspace_id)

    await channel_cleanup_rules.on_cleanup_menu(_callback(owner.telegram_user_id, f"chcleanup:menu:{channel.id}"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    row = next(r for r in markup.inline_keyboard if any(b.callback_data == "chcleanup:toggle:telegram_id" for b in r))
    status_button = next(b for b in row if b.callback_data == "chcleanup:toggle:telegram_id")
    assert "غیرفعال" in status_button.text


@pytest.mark.asyncio
async def test_info_shows_an_example_via_alert(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", answer_mock)
    channel, ctx, owner = await _channel_and_ctx(session, 8707)
    state = await _fsm(owner.telegram_user_id)
    await state.update_data(workspace_id=ctx.workspace_id)

    await channel_cleanup_rules.on_cleanup_info(_callback(owner.telegram_user_id, "chcleanup:info:hashtag"), session, state)

    assert answer_mock.await_args.kwargs.get("show_alert") is True
    assert "هشتگ" in answer_mock.await_args.args[0]
