"""Rubika/Bale/Eitaa linking now uses ONE platform-wide bot per messenger
(RUBIKA_BOT_TOKEN/BALE_BOT_TOKEN/EITAA_BOT_TOKEN in .env) instead of each
workspace creating and pasting in its own bot token — a workspace only
adds that platform bot as admin to its own channel and supplies the
chat_id. Two things every platform must get right:
  1. the "add destination" entry point refuses to even start the wizard
     when the platform's bot token isn't configured yet;
  2. a successful link actually uses the platform's fixed token (never
     anything typed by the workspace user) when creating the Destination
     row and when testing the connection.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import channel_settings
from dastyar.bot.states import ChannelBaleSetup, ChannelEitaaSetup, ChannelIgapSetup, ChannelRubikaSetup, ChannelSoroushSetup
from dastyar.config import get_settings
from dastyar.core.tenant import resolve_tenant_context
from dastyar.i18n import t
from dastyar.modules.telegram_bale import service as bale_service
from dastyar.modules.telegram_bale.bale_client import BaleClient
from dastyar.modules.telegram_eitaa import service as eitaa_service
from dastyar.modules.telegram_eitaa.eitaa_client import EitaaClient
from dastyar.modules.telegram_igap import service as igap_service
from dastyar.modules.telegram_igap.igap_client import IgapClient
from dastyar.modules.telegram_rubika import service as rubika_service
from dastyar.modules.telegram_rubika.rubika_client import RubikaClient
from dastyar.modules.telegram_soroush import service as soroush_service
from dastyar.modules.telegram_soroush.soroush_client import SoroushClient
from dastyar.services import module_service, workspace_service
from tests.conftest import make_workspace_with_owner
from tests.test_queue_delay_and_rubika_stuck_state import _callback, _fsm, _message


@pytest.fixture(autouse=True)
def _clear_settings_cache():
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


async def _setup_channel(session, telegram_user_id: int, module_key: str):
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await module_service.ensure_registered(session)
    await module_service.set_module_enabled(session, ctx.workspace_id, module_key, True)
    return workspace, owner, channel


# --- "not configured" guard: no platform token -> wizard never starts ---

@pytest.mark.asyncio
async def test_rubika_new_destination_refuses_to_start_without_a_platform_token(session, monkeypatch):
    monkeypatch.delenv("RUBIKA_BOT_TOKEN", raising=False)
    callback_answer = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", callback_answer)
    workspace, owner, channel = await _setup_channel(session, 9401, "telegram_rubika")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channel_settings.on_rubika_new_start(_callback(owner.telegram_user_id, f"chrub:new:{channel.id}"), session, state)

    assert await state.get_state() is None
    callback_answer.assert_awaited_once_with(t("chrub.not_configured", "fa"), show_alert=True)


@pytest.mark.asyncio
async def test_bale_new_destination_refuses_to_start_without_a_platform_token(session, monkeypatch):
    monkeypatch.delenv("BALE_BOT_TOKEN", raising=False)
    callback_answer = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", callback_answer)
    workspace, owner, channel = await _setup_channel(session, 9402, "telegram_bale")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channel_settings.on_bale_new_start(_callback(owner.telegram_user_id, f"chbale:new:{channel.id}"), session, state)

    assert await state.get_state() is None
    callback_answer.assert_awaited_once_with(t("chbale.not_configured", "fa"), show_alert=True)


@pytest.mark.asyncio
async def test_eitaa_new_destination_refuses_to_start_without_a_platform_token(session, monkeypatch):
    monkeypatch.delenv("EITAA_BOT_TOKEN", raising=False)
    callback_answer = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", callback_answer)
    workspace, owner, channel = await _setup_channel(session, 9403, "telegram_eitaa")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channel_settings.on_eitaa_new_start(_callback(owner.telegram_user_id, f"cheitaa:new:{channel.id}"), session, state)

    assert await state.get_state() is None
    callback_answer.assert_awaited_once_with(t("cheitaa.not_configured", "fa"), show_alert=True)


@pytest.mark.asyncio
async def test_soroush_new_destination_refuses_to_start_without_a_platform_token(session, monkeypatch):
    monkeypatch.delenv("SOROUSH_BOT_TOKEN", raising=False)
    callback_answer = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", callback_answer)
    workspace, owner, channel = await _setup_channel(session, 9407, "telegram_soroush")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channel_settings.on_soroush_new_start(_callback(owner.telegram_user_id, f"chsoroush:new:{channel.id}"), session, state)

    assert await state.get_state() is None
    callback_answer.assert_awaited_once_with(t("chsoroush.not_configured", "fa"), show_alert=True)


# --- happy path: the FIXED platform token is what actually gets used ---

@pytest.mark.asyncio
async def test_linking_rubika_uses_the_platform_token_not_anything_the_user_typed(session, monkeypatch):
    monkeypatch.setenv("RUBIKA_BOT_TOKEN", "platform-rubika-token")
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    send_mock = AsyncMock()
    monkeypatch.setattr(RubikaClient, "send_message", send_mock)

    workspace, owner, channel = await _setup_channel(session, 9404, "telegram_rubika")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await state.update_data(rub_channel_id=channel.id, rub_dest_name="D")
    await state.set_state(ChannelRubikaSetup.waiting_chat_id)

    # the message text is the destination chat_id — never a token anymore
    await channel_settings.on_rubika_dest_chat_id(_message(owner.telegram_user_id, text="rub-chat-1"), session, state)

    send_mock.assert_awaited_once_with("rub-chat-1", t("rubika.wizard.test_message", "fa"))
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    linked = refreshed.rubika_destination_id
    assert linked is not None
    destination = await rubika_service.get_destination(session, ctx, linked)
    assert destination.bot_token_ref == "platform-rubika-token"
    assert destination.rubika_chat_id == "rub-chat-1"


@pytest.mark.asyncio
async def test_linking_bale_uses_the_platform_token_not_anything_the_user_typed(session, monkeypatch):
    monkeypatch.setenv("BALE_BOT_TOKEN", "platform-bale-token")
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    send_mock = AsyncMock()
    monkeypatch.setattr(BaleClient, "send_message", send_mock)

    workspace, owner, channel = await _setup_channel(session, 9405, "telegram_bale")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await state.update_data(bale_channel_id=channel.id, bale_dest_name="D")
    await state.set_state(ChannelBaleSetup.waiting_chat_id)

    await channel_settings.on_bale_dest_chat_id(_message(owner.telegram_user_id, text="bale-chat-1"), session, state)

    send_mock.assert_awaited_once()
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.bale_destination_id is not None
    destination = await bale_service.get_destination(session, ctx, refreshed.bale_destination_id)
    assert destination.bot_token_ref == "platform-bale-token"
    assert destination.bale_chat_id == "bale-chat-1"


@pytest.mark.asyncio
async def test_linking_eitaa_uses_the_platform_token_not_anything_the_user_typed(session, monkeypatch):
    monkeypatch.setenv("EITAA_BOT_TOKEN", "platform-eitaa-token")
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    send_mock = AsyncMock()
    monkeypatch.setattr(EitaaClient, "send_message", send_mock)

    workspace, owner, channel = await _setup_channel(session, 9406, "telegram_eitaa")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await state.update_data(eitaa_channel_id=channel.id, eitaa_dest_name="D")
    await state.set_state(ChannelEitaaSetup.waiting_chat_id)

    await channel_settings.on_eitaa_dest_chat_id(_message(owner.telegram_user_id, text="eitaa-chat-1"), session, state)

    send_mock.assert_awaited_once()
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.eitaa_destination_id is not None
    destination = await eitaa_service.get_destination(session, ctx, refreshed.eitaa_destination_id)
    assert destination.bot_token_ref == "platform-eitaa-token"
    assert destination.eitaa_chat_id == "eitaa-chat-1"


@pytest.mark.asyncio
async def test_igap_new_destination_refuses_to_start_without_a_platform_token(session, monkeypatch):
    monkeypatch.delenv("IGAP_BOT_TOKEN", raising=False)
    callback_answer = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", callback_answer)
    workspace, owner, channel = await _setup_channel(session, 9409, "telegram_igap")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channel_settings.on_igap_new_start(_callback(owner.telegram_user_id, f"chigap:new:{channel.id}"), session, state)

    assert await state.get_state() is None
    callback_answer.assert_awaited_once_with(t("chigap.not_configured", "fa"), show_alert=True)


@pytest.mark.asyncio
async def test_linking_soroush_uses_the_platform_token_not_anything_the_user_typed(session, monkeypatch):
    monkeypatch.setenv("SOROUSH_BOT_TOKEN", "platform-soroush-token")
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    send_mock = AsyncMock()
    monkeypatch.setattr(SoroushClient, "send_message", send_mock)

    workspace, owner, channel = await _setup_channel(session, 9408, "telegram_soroush")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await state.update_data(soroush_channel_id=channel.id, soroush_dest_name="D")
    await state.set_state(ChannelSoroushSetup.waiting_chat_id)

    await channel_settings.on_soroush_dest_chat_id(_message(owner.telegram_user_id, text="soroush-chat-1"), session, state)

    send_mock.assert_awaited_once()
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.soroush_destination_id is not None
    destination = await soroush_service.get_destination(session, ctx, refreshed.soroush_destination_id)
    assert destination.bot_token_ref == "platform-soroush-token"
    assert destination.soroush_chat_id == "soroush-chat-1"


@pytest.mark.asyncio
async def test_linking_igap_uses_the_platform_token_not_anything_the_user_typed(session, monkeypatch):
    monkeypatch.setenv("IGAP_BOT_TOKEN", "platform-igap-token")
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    send_mock = AsyncMock()
    monkeypatch.setattr(IgapClient, "send_channel_message", send_mock)

    workspace, owner, channel = await _setup_channel(session, 9410, "telegram_igap")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await state.update_data(igap_channel_id=channel.id, igap_dest_name="D")
    await state.set_state(ChannelIgapSetup.waiting_chat_id)

    # the message text is iGap's numeric room_id — never a token anymore
    await channel_settings.on_igap_dest_chat_id(_message(owner.telegram_user_id, text="555"), session, state)

    send_mock.assert_awaited_once()
    refreshed = await workspace_service.get_channel(session, ctx, channel.id)
    assert refreshed.igap_destination_id is not None
    destination = await igap_service.get_destination(session, ctx, refreshed.igap_destination_id)
    assert destination.bot_token_ref == "platform-igap-token"
    assert destination.igap_room_id == "555"
