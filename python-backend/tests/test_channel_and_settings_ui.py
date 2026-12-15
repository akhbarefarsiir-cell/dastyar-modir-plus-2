"""UI-copy/ordering fixes requested after the per-channel settings launch:

- The self-service "manual payment request" purchase option is gone
  entirely (only gateway/card-to-card remain as self-service methods).
- The Telegram->Rubika module toggle in Settings is hidden (and its
  callback rejected) until the Workspace has an active Subscription.
- The channel list explains that tapping a channel opens its settings.
- A channel's own settings screen leads with "صف انتشار" (queue mode),
  and that button's own text shows the channel's current mode.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import channels, internal_messengers, settings
from dastyar.core.tenant import resolve_tenant_context
from dastyar.i18n import t
from dastyar.models.enums import ScheduleMode
from dastyar.models.telegram_rubika import MODULE_KEY
from dastyar.services import feature_flag_service, module_service, subscription_service, workspace_service
from tests.conftest import make_workspace_with_owner


def _message(user_id: int) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"))


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(workspace_id: str, *, user_id: int) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))
    await fsm.update_data(workspace_id=workspace_id)
    return fsm


@pytest.mark.asyncio
async def test_manual_payment_method_is_never_offered(session, monkeypatch):
    from dastyar.bot.handlers.subscription import on_plan_selected

    from dastyar.services import global_settings_service

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    # AbanGateway is considered configured purely by token presence — set
    # one the same way a Platform Admin would from `padmin:abantoken`.
    await global_settings_service.set_setting(session, "abangateway_api_token", "test-token")

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9201, name="WS")
    await feature_flag_service.set_feature_enabled(session, "card_to_card_payment_enabled", True)
    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")
    await subscription_service.update_plan_price(session, basic, 100000)

    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await on_plan_selected(_callback(owner.telegram_user_id, f"sub:plan:{basic.id}"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    callback_datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert "sub:pay:manual" not in callback_datas
    assert "sub:pay:gateway" not in callback_datas  # removed: "online payment" gateway option deleted
    assert "sub:pay:card" in callback_datas  # now powers AbanGateway's automatic card-to-card
    assert not hasattr(subscription_service, "submit_manual_request")


@pytest.mark.asyncio
async def test_internal_messengers_menu_gated_before_subscription_and_shown_after(session, monkeypatch):
    """The Rubika/Bale/Eitaa module toggles moved out of "⚙️ تنظیمات" into
    their own main-menu "🔄 پیام‌رسان‌های داخلی" screen — same subscription
    gate as every other publish-related section (`require_active_
    subscription`), not a partial hide within a shared settings screen.
    """
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9202, name="WS")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await internal_messengers.on_messengers_menu(_message(owner.telegram_user_id), session, state)
    assert answer_mock.await_args.args[0] == t("intmsg.need_subscription", "fa")

    await subscription_service.ensure_default_plans(session)
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)

    await internal_messengers.on_messengers_menu(_message(owner.telegram_user_id), session, state)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "intmsg:toggle_rubika" in {b.callback_data for row in markup.inline_keyboard for b in row}


@pytest.mark.asyncio
async def test_toggling_rubika_module_before_subscription_is_rejected(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9203, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await internal_messengers.on_toggle_rubika(_callback(owner.telegram_user_id, "intmsg:toggle_rubika"), session, state)

    assert not await module_service.is_module_enabled(session, ctx.workspace_id, MODULE_KEY)




@pytest.mark.asyncio
async def test_channels_list_message_explains_tapping_a_channel(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9204, name="WS")
    await subscription_service.ensure_default_plans(session)
    await subscription_service.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channels.on_channels_menu(_message(owner.telegram_user_id), session, state)
    sent_text = answer_mock.await_args.args[0]
    assert t("channels.list_hint", "fa") in sent_text


@pytest.mark.asyncio
async def test_channel_settings_lead_with_queue_button_showing_current_mode(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9205, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    channel = await workspace_service.create_channel(session, ctx, name="c1", chat_id="-100a")
    await workspace_service.set_channel_schedule(session, ctx, channel.id, ScheduleMode.SCHEDULED, {"delay_minutes": 9})
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channels.on_view_channel(_callback(owner.telegram_user_id, f"channel:view:{channel.id}"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    first_button = markup.inline_keyboard[0][0]
    assert first_button.callback_data == f"chq:menu:{channel.id}"
    assert t("chq.mode.SCHEDULED", "fa") in first_button.text
