""""🔤 فونت این کانال" — end-to-end handler tests for
`bot/handlers/channel_font.py`: the weight list, the replace/revert flow
(with the "show current font sample first" preview and .ttf/.otf
validation), and that callback_data always fits Telegram's 64-byte limit.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat, Document
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import channel_font
from dastyar.bot.states import ChannelFontSetup
from dastyar.content.story_render import default_font_path
from dastyar.core.tenant import resolve_tenant_context
from dastyar.services import content_font_service, workspace_service
from tests.conftest import make_workspace_with_owner

MAX_CALLBACK_DATA_BYTES = 64

# Real bundled TTF bytes — a fake placeholder like b"FONT-BYTES" isn't
# parseable font data, so render_font_sample() would throw and the
# merged photo+buttons message would silently fall back to a plain text
# message instead (see channel_font._show_weight_screen's except branch).
_REAL_FONT_BYTES = open(default_font_path("bold"), "rb").read()


def _message(user_id: int, text: str | None = None, document=None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text, document=document)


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
async def test_menu_lists_the_three_weights_with_valid_callback_data(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    channel, ctx, owner = await _channel_and_ctx(session, 8601)
    state = await _fsm(owner.telegram_user_id)
    await state.update_data(workspace_id=ctx.workspace_id)

    await channel_font.on_channel_font_menu(_callback(owner.telegram_user_id, f"chfont:menu:{channel.id}"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    _assert_all_callback_data_fit(markup)
    datas = _buttons(markup)
    for weight in content_font_service.FONT_WEIGHTS:
        assert f"chfont:weight:{channel.id}:{weight}" in datas


@pytest.mark.asyncio
async def test_weight_screen_shows_platform_default_status_then_custom_after_replace(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    photo_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer_photo", photo_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    channel, ctx, owner = await _channel_and_ctx(session, 8602)
    state = await _fsm(owner.telegram_user_id)
    await state.update_data(workspace_id=ctx.workspace_id)

    await channel_font.on_channel_font_weight(_callback(owner.telegram_user_id, f"chfont:weight:{channel.id}:bold"), session, state)
    markup = photo_mock.await_args.kwargs["reply_markup"]
    assert f"chfont:revert:{channel.id}:bold" not in _buttons(markup)

    await channel_font.on_channel_font_replace_start(_callback(owner.telegram_user_id, f"chfont:replace:{channel.id}:bold"), session, state)
    assert await state.get_state() == ChannelFontSetup.waiting_upload

    monkeypatch.setattr(channel_font, "download_file_bytes", AsyncMock(return_value=_REAL_FONT_BYTES))
    document = Document(file_id="new-bold-font", file_unique_id="u1", file_name="MyFont.ttf", mime_type="font/ttf")
    await channel_font.on_channel_font_upload_received(_message(owner.telegram_user_id, document=document), session, state)
    assert await state.get_state() is None

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert content_font_service.channel_font_status(refreshed)["bold"] == "new-bold-font"

    markup = photo_mock.await_args.kwargs["reply_markup"]
    assert f"chfont:revert:{channel.id}:bold" in _buttons(markup)


@pytest.mark.asyncio
async def test_upload_rejects_a_non_font_document(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(TgMessage, "answer_photo", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    channel, ctx, owner = await _channel_and_ctx(session, 8603)
    state = await _fsm(owner.telegram_user_id)
    await state.update_data(workspace_id=ctx.workspace_id)

    await channel_font.on_channel_font_replace_start(_callback(owner.telegram_user_id, f"chfont:replace:{channel.id}:medium"), session, state)

    bad_document = Document(file_id="bad", file_unique_id="u2", file_name="notafont.png", mime_type="image/png")
    await channel_font.on_channel_font_upload_received(_message(owner.telegram_user_id, document=bad_document), session, state)

    assert await state.get_state() == ChannelFontSetup.waiting_upload
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert content_font_service.channel_font_status(refreshed)["medium"] is None


@pytest.mark.asyncio
async def test_revert_clears_the_channel_override(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    channel, ctx, owner = await _channel_and_ctx(session, 8604)
    channel = await workspace_service.get_channel(session, ctx, channel.id)
    await content_font_service.set_channel_custom_font(session, channel, "regular", "existing-file")
    state = await _fsm(owner.telegram_user_id)
    await state.update_data(workspace_id=ctx.workspace_id)

    await channel_font.on_channel_font_revert(_callback(owner.telegram_user_id, f"chfont:revert:{channel.id}:regular"), session, state)

    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert content_font_service.channel_font_status(refreshed)["regular"] is None


@pytest.mark.asyncio
async def test_weight_screen_sends_the_current_font_sample_first(session, monkeypatch):
    photo_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer_photo", photo_mock)
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    channel, ctx, owner = await _channel_and_ctx(session, 8605)
    state = await _fsm(owner.telegram_user_id)
    await state.update_data(workspace_id=ctx.workspace_id)

    await channel_font.on_channel_font_weight(_callback(owner.telegram_user_id, f"chfont:weight:{channel.id}:bold"), session, state)

    photo_mock.assert_awaited_once()
    caption = photo_mock.await_args.kwargs.get("caption") or photo_mock.await_args.args[-1]
    assert "Vazirmatn" in caption  # no channel/platform override yet -> bundled default's real name
