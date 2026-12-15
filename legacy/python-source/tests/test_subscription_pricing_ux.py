"""Regression tests for three real production issues a user hit after
setting a plan's price and trying to buy it as a customer:

1. Selecting a paid plan showed "روش پرداخت را انتخاب کنید:" (choose a
   payment method) with nothing under it but a back button — because
   AbanGateway wasn't configured yet (no token, `is_gateway_configured`
   is False), the card-to-card button was correctly hidden, but nothing
   told the user *why* there was nothing to pick.
2. Prices were shown with the raw internal currency code "IRT" instead of
   "تومان" (Toman).
3. "🤝 هماهنگی با مدیر" (coordination plan) is free/negotiated per-request —
   it must never show users a price, and admins must not be able to set a
   fixed price on it at all.
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import subscription
from dastyar.bot.handlers.platform_admin import plans as padmin_plans
from dastyar.i18n import t
from dastyar.services import subscription_service
from tests.conftest import make_workspace_with_owner
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"))


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(workspace_id: str, *, user_id: int) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))
    await fsm.update_data(workspace_id=workspace_id)
    return fsm


# --- issue 1: no dead-end "pick a payment method" screen with nothing to pick ---

@pytest.mark.asyncio
async def test_plan_selection_explains_when_no_payment_method_is_available(session, monkeypatch):
    """Gateway not configured (the real-world default until an admin sets
    ABANGATEWAY_* in .env) + a priced plan must show a clear "unavailable,
    contact support" message, never an empty payment-method list."""
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9801, name="WS")
    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")
    await subscription_service.update_plan_price(session, basic, 100000)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await subscription.on_plan_selected(_callback(owner.telegram_user_id, f"sub:plan:{basic.id}"), session, state)

    assert answer_mock.await_args.args[0] == t("sub.card_to_card_unavailable", "fa")
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert datas == {"menu:subscription"}


# --- issue 2: currency shown as "تومان", never the raw "IRT" code ---

@pytest.mark.asyncio
async def test_user_facing_price_label_shows_toman_not_currency_code(session):
    await subscription_service.ensure_default_plans(session)
    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")
    await subscription_service.update_plan_price(session, basic, 150000)

    label = subscription._price_label(basic, "fa")
    assert "تومان" in label
    assert "IRT" not in label


@pytest.mark.asyncio
async def test_admin_price_label_shows_toman_not_currency_code(session):
    await subscription_service.ensure_default_plans(session)
    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")
    await subscription_service.update_plan_price(session, basic, 150000)

    label = padmin_plans._price_label(basic, "fa")
    assert "تومان" in label
    assert "IRT" not in label


# --- issue 3: coordination plan never shows/accepts a price ---

@pytest.mark.asyncio
async def test_coordination_plan_button_shows_no_price_to_users(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9802, name="WS")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await subscription.on_subscription_menu(_message(owner.telegram_user_id), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    coordination_plan = await subscription_service.get_coordination_plan(session)
    button = next(b for row in markup.inline_keyboard for b in row if b.callback_data == f"sub:plan:{coordination_plan.id}")
    assert button.text == coordination_plan.name
    assert "—" not in button.text


@pytest.mark.asyncio
async def test_coordination_plan_detail_hides_edit_price_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await subscription_service.ensure_default_plans(session)
    admin_user = await make_platform_admin(session, telegram_user_id=9803)
    coordination_plan = await subscription_service.get_coordination_plan(session)
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=9803, user_id=9803))

    await padmin_plans.on_plan_detail(_callback(admin_user.telegram_user_id, f"padmin:plan:{coordination_plan.id}"), session, fsm)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"padmin:plan_price:{coordination_plan.id}" not in datas
    text = answer_mock.await_args.args[0]
    assert t("padmin.price_negotiated", "fa") in text


@pytest.mark.asyncio
async def test_admin_cannot_set_a_fixed_price_on_the_coordination_plan(session, monkeypatch):
    """Defense in depth: even if a stale keyboard still shows the edit-price
    button, the handler itself must refuse."""
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await subscription_service.ensure_default_plans(session)
    admin_user = await make_platform_admin(session, telegram_user_id=9804)
    coordination_plan = await subscription_service.get_coordination_plan(session)
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=9804, user_id=9804))

    await padmin_plans.on_plan_price_start(_callback(admin_user.telegram_user_id, f"padmin:plan_price:{coordination_plan.id}"), session, fsm)

    assert await fsm.get_state() is None
    assert answer_mock.await_args.args[0] == t("padmin.price_negotiated", "fa")
