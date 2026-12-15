"""Regression tests for letting a Platform Admin set/rotate the live
AbanGateway token from inside the bot itself (`padmin:abantoken`), so a
token change never needs a server login or a redeploy — requested after
the user asked for an alternative to manually editing `.env` on the
server. The DB-stored value (a GlobalSetting) always wins over `.env`'s
`ABANGATEWAY_API_TOKEN` when present (`get_effective_abangateway_token`),
and `get_gateway`/`is_gateway_configured` activate real payments purely
based on whether *some* token is available — no other setting to keep in
sync.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers.platform_admin import payments as padmin_payments
from dastyar.bot.states import AbanGatewayTokenSetup
from dastyar.i18n import t
from dastyar.services import global_settings_service, payment_gateway, subscription_service
from tests.conftest import make_workspace_with_owner
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int, text: str | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


def _fsm(user_id: int) -> FSMContext:
    return FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))


# --- token resolution: DB always wins over .env ---

@pytest.mark.asyncio
async def test_get_effective_token_falls_back_to_env_when_no_db_row(session, monkeypatch):
    class _FakeSettings:
        abangateway_api_token = "env-token"

    monkeypatch.setattr(payment_gateway, "get_settings", lambda: _FakeSettings())

    assert await payment_gateway.get_effective_abangateway_token(session) == "env-token"


@pytest.mark.asyncio
async def test_get_effective_token_prefers_db_over_env(session, monkeypatch):
    class _FakeSettings:
        abangateway_api_token = "env-token"

    monkeypatch.setattr(payment_gateway, "get_settings", lambda: _FakeSettings())
    await global_settings_service.set_setting(session, "abangateway_api_token", "db-token")

    assert await payment_gateway.get_effective_abangateway_token(session) == "db-token"


@pytest.mark.asyncio
async def test_gateway_activates_from_a_db_token_alone_with_no_env_token(session, monkeypatch):
    """The whole point of this feature: an admin who has never touched
    .env can paste a token in the bot and payments work immediately."""
    class _FakeSettings:
        abangateway_api_token = ""

    monkeypatch.setattr(payment_gateway, "get_settings", lambda: _FakeSettings())
    assert await payment_gateway.is_gateway_configured(session) is False

    await global_settings_service.set_setting(session, "abangateway_api_token", "db-only-token")

    assert await payment_gateway.is_gateway_configured(session) is True
    gateway = await payment_gateway.get_gateway(session)
    assert isinstance(gateway, payment_gateway.AbanGatewayAdapter)


# --- admin UI: set / clear via the bot, never echoing the full token ---

@pytest.mark.asyncio
async def test_token_screen_shows_unset_status_and_no_clear_button_when_empty(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9901)
    fsm = _fsm(admin_user.telegram_user_id)

    await padmin_payments.on_abangateway_token_start(_callback(admin_user.telegram_user_id, "padmin:abantoken"), session, fsm)

    text = answer_mock.await_args.args[0]
    assert t("padmin.abantoken_status_unset", "fa") in text
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert "padmin:abantoken_clear" not in datas
    assert await fsm.get_state() == AbanGatewayTokenSetup.waiting_token


@pytest.mark.asyncio
async def test_setting_a_token_saves_it_masked_and_activates_immediately(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9902)
    fsm = _fsm(admin_user.telegram_user_id)
    await fsm.set_state(AbanGatewayTokenSetup.waiting_token)

    await padmin_payments.on_abangateway_token_set(_message(admin_user.telegram_user_id, "ag_live_4m27wcrwa8afi8p8qujdc4nby57d7nej8wadkvsqr37gebpd"), session, fsm)

    saved = await global_settings_service.get_setting(session, "abangateway_api_token")
    assert saved == "ag_live_4m27wcrwa8afi8p8qujdc4nby57d7nej8wadkvsqr37gebpd"
    assert await fsm.get_state() is None

    confirmation = answer_mock.await_args.args[0]
    # Never echo the full secret back into a chat transcript.
    assert "ag_live_4m27wcrwa8afi8p8qujdc4nby57d7nej8wadkvsqr37gebpd" not in confirmation
    assert "ebpd" in confirmation  # last 4 chars, for the admin to recognize it


@pytest.mark.asyncio
async def test_setting_an_invalid_token_is_rejected_and_not_saved(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9903)
    fsm = _fsm(admin_user.telegram_user_id)
    await fsm.set_state(AbanGatewayTokenSetup.waiting_token)

    await padmin_payments.on_abangateway_token_set(_message(admin_user.telegram_user_id, "short"), session, fsm)

    assert answer_mock.await_args.args[0] == t("padmin.abantoken_invalid", "fa")
    assert await global_settings_service.get_setting(session, "abangateway_api_token") == ""
    assert await fsm.get_state() == AbanGatewayTokenSetup.waiting_token  # stays put for a retry


@pytest.mark.asyncio
async def test_clearing_the_token_falls_back_to_env(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    class _FakeSettings:
        abangateway_api_token = "env-fallback-token"

    monkeypatch.setattr(payment_gateway, "get_settings", lambda: _FakeSettings())

    admin_user = await make_platform_admin(session, telegram_user_id=9904)
    fsm = _fsm(admin_user.telegram_user_id)
    await global_settings_service.set_setting(session, "abangateway_api_token", "db-token-to-clear")

    await padmin_payments.on_abangateway_token_clear(_callback(admin_user.telegram_user_id, "padmin:abantoken_clear"), session, fsm)

    assert await global_settings_service.get_setting(session, "abangateway_api_token") == ""
    assert await payment_gateway.get_effective_abangateway_token(session) == "env-fallback-token"


# --- end to end: a DB-only token (set via the bot) is enough for a
# customer to see the real payment button, with zero .env changes ---

@pytest.mark.asyncio
async def test_customer_sees_card_to_card_button_after_admin_sets_db_token(session, monkeypatch):
    from dastyar.bot.handlers import subscription

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    class _FakeSettings:
        abangateway_api_token = ""  # nothing in .env at all

    monkeypatch.setattr(payment_gateway, "get_settings", lambda: _FakeSettings())
    await global_settings_service.set_setting(session, "abangateway_api_token", "db-set-by-admin")

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9905, name="WS")
    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")
    await subscription_service.update_plan_price(session, basic, 100000)
    fsm = _fsm(owner.telegram_user_id)
    await fsm.update_data(workspace_id=workspace.id)

    await subscription.on_plan_selected(_callback(owner.telegram_user_id, f"sub:plan:{basic.id}"), session, fsm)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert "sub:pay:card" in datas
