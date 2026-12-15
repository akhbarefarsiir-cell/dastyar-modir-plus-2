"""Regression tests for a real production bug the user hit: clicking a plan
in the Platform Admin plans list did nothing (Telegram silently swallows the
exception, no global error handler exists). Root cause: `on_plan_detail`
called `t("padmin.plan_detail", ctx.language, key=plan.key, ...)`, but `t()`'s
own signature is `t(key: str, lang=None, **kwargs)` — passing a kwarg
literally named `key` collided with `t()`'s positional `key` parameter and
raised `TypeError: t() got multiple values for argument 'key'`.

Also covers the two features added alongside the fix: an "add new plan"
wizard (the admin panel had no way to create a plan at all) and a plan
activate/deactivate toggle (soft-delete, since a hard delete would orphan
Subscriptions/Payments referencing the plan via foreign key).
"""

from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser
from sqlalchemy import select

from dastyar.bot.handlers.platform_admin import plans as padmin_plans
from dastyar.bot.states import AddPlan
from dastyar.core.exceptions import PlanDeletionNotAllowed
from dastyar.models.enums import SubscriptionStatus
from dastyar.models.subscription import Plan, Subscription
from dastyar.services import subscription_service
from tests.conftest import make_workspace_with_owner
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"))


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


def _fsm(user_id: int) -> FSMContext:
    return FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))


# --- bug fix: clicking a plan must actually render its detail screen ---

@pytest.mark.asyncio
async def test_plan_detail_does_not_crash_on_key_kwarg_collision(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9701)
    plan = await subscription_service.create_plan(
        session, key="test_plan_a", name="پلن تست", price=100000, duration_days=30,
        limits={"channels": 1, "destinations": 1, "workspace_admins": 1},
    )

    await padmin_plans.on_plan_detail(_callback(admin_user.telegram_user_id, f"padmin:plan:{plan.id}"), session, _fsm(9701))

    answer_mock.assert_awaited_once()
    text = answer_mock.await_args.args[0]
    assert "پلن تست" in text
    assert "test_plan_a" in text


@pytest.mark.asyncio
async def test_plans_menu_lists_plan_with_active_status_prefix_and_add_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9702)
    plan = await subscription_service.create_plan(
        session, key="test_plan_b", name="پلن دو", price=50000, duration_days=30,
        limits={"channels": 1, "destinations": 1, "workspace_admins": 1},
    )

    await padmin_plans.on_plans_menu(_message(admin_user.telegram_user_id), session, _fsm(9702))

    markup = answer_mock.await_args.kwargs["reply_markup"]
    buttons = [b for row in markup.inline_keyboard for b in row]
    plan_button = next(b for b in buttons if b.callback_data == f"padmin:plan:{plan.id}")
    assert plan_button.text.startswith("✅")
    assert any(b.callback_data == "padmin:plan_add" for b in buttons)


# --- activate/deactivate toggle (soft delete) ---

@pytest.mark.asyncio
async def test_toggle_deactivates_then_reactivates_plan(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    admin_user = await make_platform_admin(session, telegram_user_id=9703)
    plan = await subscription_service.create_plan(
        session, key="test_plan_c", name="پلن سه", price=10000, duration_days=30,
        limits={"channels": 1, "destinations": 1, "workspace_admins": 1},
    )
    assert plan.is_active is True

    await padmin_plans.on_plan_toggle_active(_callback(admin_user.telegram_user_id, f"padmin:plan_toggle:{plan.id}"), session, _fsm(9703))
    refreshed = (await session.execute(select(Plan).where(Plan.id == plan.id))).scalar_one()
    assert refreshed.is_active is False
    assert refreshed not in await subscription_service.list_active_plans(session)
    assert refreshed in await subscription_service.list_all_plans(session)

    await padmin_plans.on_plan_toggle_active(_callback(admin_user.telegram_user_id, f"padmin:plan_toggle:{plan.id}"), session, _fsm(9703))
    refreshed = (await session.execute(select(Plan).where(Plan.id == plan.id))).scalar_one()
    assert refreshed.is_active is True


# --- add-plan wizard ---

@pytest.mark.asyncio
async def test_add_plan_wizard_happy_path_creates_active_plan(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9704)
    uid = admin_user.telegram_user_id
    fsm = _fsm(uid)

    await padmin_plans.on_add_plan_start(_callback(uid, "padmin:plan_add"), session, fsm)
    assert await fsm.get_state() == AddPlan.waiting_name

    await padmin_plans.on_add_plan_name(_message(uid).model_copy(update={"text": "پلن ویژه"}), session, fsm)
    assert await fsm.get_state() == AddPlan.waiting_price

    await padmin_plans.on_add_plan_price(_message(uid).model_copy(update={"text": "200000"}), session, fsm)
    assert await fsm.get_state() == AddPlan.waiting_duration_days

    await padmin_plans.on_add_plan_duration(_message(uid).model_copy(update={"text": "30"}), session, fsm)
    assert await fsm.get_state() == AddPlan.waiting_channels_limit

    await padmin_plans.on_add_plan_channels_limit(_message(uid).model_copy(update={"text": "3"}), session, fsm)
    assert await fsm.get_state() == AddPlan.waiting_destinations_limit

    await padmin_plans.on_add_plan_destinations_limit(_message(uid).model_copy(update={"text": "5"}), session, fsm)
    assert await fsm.get_state() == AddPlan.waiting_admins_limit

    await padmin_plans.on_add_plan_admins_limit(_message(uid).model_copy(update={"text": "2"}), session, fsm)
    assert await fsm.get_state() == AddPlan.waiting_max_subscribers

    await padmin_plans.on_add_plan_max_subscribers(_message(uid).model_copy(update={"text": "50"}), session, fsm)
    assert await fsm.get_state() is None

    created = (await session.execute(select(Plan).where(Plan.name == "پلن ویژه"))).scalar_one()
    assert created.price == 200000
    assert created.duration_days == 30
    assert created.limits == {"channels": 3, "destinations": 5, "workspace_admins": 2}
    assert created.max_subscribers == 50
    assert created.is_active is True
    assert created.key.startswith("custom_")


@pytest.mark.asyncio
async def test_add_plan_wizard_dash_for_max_subscribers_means_unlimited(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9712)
    uid = admin_user.telegram_user_id
    fsm = _fsm(uid)

    await padmin_plans.on_add_plan_start(_callback(uid, "padmin:plan_add"), session, fsm)
    await padmin_plans.on_add_plan_name(_message(uid).model_copy(update={"text": "پلن نامحدود"}), session, fsm)
    await padmin_plans.on_add_plan_price(_message(uid).model_copy(update={"text": "-"}), session, fsm)
    await padmin_plans.on_add_plan_duration(_message(uid).model_copy(update={"text": "30"}), session, fsm)
    await padmin_plans.on_add_plan_channels_limit(_message(uid).model_copy(update={"text": "3"}), session, fsm)
    await padmin_plans.on_add_plan_destinations_limit(_message(uid).model_copy(update={"text": "5"}), session, fsm)
    await padmin_plans.on_add_plan_admins_limit(_message(uid).model_copy(update={"text": "2"}), session, fsm)
    await padmin_plans.on_add_plan_max_subscribers(_message(uid).model_copy(update={"text": "-"}), session, fsm)

    created = (await session.execute(select(Plan).where(Plan.name == "پلن نامحدود"))).scalar_one()
    assert created.max_subscribers is None


@pytest.mark.asyncio
async def test_add_plan_wizard_rejects_invalid_number_and_stays_on_step(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9705)
    uid = admin_user.telegram_user_id
    fsm = _fsm(uid)

    await padmin_plans.on_add_plan_start(_callback(uid, "padmin:plan_add"), session, fsm)
    await padmin_plans.on_add_plan_name(_message(uid).model_copy(update={"text": "پلن نامعتبر"}), session, fsm)
    await padmin_plans.on_add_plan_price(_message(uid).model_copy(update={"text": "-"}), session, fsm)
    assert await fsm.get_state() == AddPlan.waiting_duration_days

    await padmin_plans.on_add_plan_duration(_message(uid).model_copy(update={"text": "not-a-number"}), session, fsm)
    assert await fsm.get_state() == AddPlan.waiting_duration_days  # stays put on invalid input

    await padmin_plans.on_add_plan_duration(_message(uid).model_copy(update={"text": "0"}), session, fsm)
    assert await fsm.get_state() == AddPlan.waiting_duration_days  # 0 is not a positive int


@pytest.mark.asyncio
async def test_add_plan_cancel_clears_state_without_creating_plan(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9706)
    uid = admin_user.telegram_user_id
    fsm = _fsm(uid)

    await padmin_plans.on_add_plan_start(_callback(uid, "padmin:plan_add"), session, fsm)
    await padmin_plans.on_add_plan_name(_message(uid).model_copy(update={"text": "پلن لغوشده"}), session, fsm)
    await padmin_plans.on_add_plan_cancel(_callback(uid, "padmin:plan_add_cancel"), session, fsm)

    assert await fsm.get_state() is None
    existing = (await session.execute(select(Plan).where(Plan.name == "پلن لغوشده"))).scalars().first()
    assert existing is None


# --- hard delete: only a custom plan with zero Subscriptions/Payments ---

@pytest.mark.asyncio
async def test_delete_button_is_only_offered_for_custom_plans(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await subscription_service.ensure_default_plans(session)
    admin_user = await make_platform_admin(session, telegram_user_id=9707)
    uid = admin_user.telegram_user_id

    system_plan = (await session.execute(select(Plan).where(Plan.key == subscription_service.FREE_TRIAL_PLAN_KEY))).scalar_one()
    await padmin_plans.on_plan_detail(_callback(uid, f"padmin:plan:{system_plan.id}"), session, _fsm(uid))
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"padmin:plan_delete:{system_plan.id}" not in datas

    custom_plan = await subscription_service.create_plan(session, key="custom_abc123", name="ویژه", price=None, duration_days=30, limits={})
    await padmin_plans.on_plan_detail(_callback(uid, f"padmin:plan:{custom_plan.id}"), session, _fsm(uid))
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"padmin:plan_delete:{custom_plan.id}" in datas


@pytest.mark.asyncio
async def test_delete_plan_service_rejects_a_system_plan(session):
    await subscription_service.ensure_default_plans(session)
    plan = (await session.execute(select(Plan).where(Plan.key == subscription_service.FREE_TRIAL_PLAN_KEY))).scalar_one()

    with pytest.raises(PlanDeletionNotAllowed):
        await subscription_service.delete_plan(session, plan)

    still_there = (await session.execute(select(Plan).where(Plan.id == plan.id))).scalar_one_or_none()
    assert still_there is not None


@pytest.mark.asyncio
async def test_delete_plan_service_rejects_a_custom_plan_with_a_subscription(session):
    plan = await subscription_service.create_plan(session, key="custom_inuse", name="در حال استفاده", price=0.0, duration_days=30, limits={})
    workspace, _owner = await make_workspace_with_owner(session, telegram_user_id=9708, name="WS")
    session.add(Subscription(workspace_id=workspace.id, plan_id=plan.id, status=SubscriptionStatus.ACTIVE))
    await session.flush()

    with pytest.raises(PlanDeletionNotAllowed):
        await subscription_service.delete_plan(session, plan)


@pytest.mark.asyncio
async def test_delete_plan_service_removes_an_unused_custom_plan(session):
    plan = await subscription_service.create_plan(session, key="custom_unused", name="بلااستفاده", price=0.0, duration_days=30, limits={})

    await subscription_service.delete_plan(session, plan)

    gone = (await session.execute(select(Plan).where(Plan.id == plan.id))).scalar_one_or_none()
    assert gone is None


@pytest.mark.asyncio
async def test_delete_plan_handler_confirmation_flow_deletes_and_reports(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    admin_user = await make_platform_admin(session, telegram_user_id=9709)
    uid = admin_user.telegram_user_id
    plan = await subscription_service.create_plan(session, key="custom_deleteme", name="حذف‌شدنی", price=0.0, duration_days=30, limits={})

    await padmin_plans.on_plan_delete_prompt(_callback(uid, f"padmin:plan_delete:{plan.id}"), session, _fsm(uid))
    kb = answer_mock.await_args.kwargs["reply_markup"]
    confirm_data = {b.callback_data for row in kb.inline_keyboard for b in row}
    assert f"padmin:plan_delete_confirm:{plan.id}" in confirm_data

    await padmin_plans.on_plan_delete_confirmed(_callback(uid, f"padmin:plan_delete_confirm:{plan.id}"), session, _fsm(uid))

    gone = (await session.execute(select(Plan).where(Plan.id == plan.id))).scalar_one_or_none()
    assert gone is None


@pytest.mark.asyncio
async def test_delete_plan_handler_shows_a_clear_message_when_in_use(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    admin_user = await make_platform_admin(session, telegram_user_id=9710)
    uid = admin_user.telegram_user_id
    plan = await subscription_service.create_plan(session, key="custom_inuse2", name="در حال استفاده ۲", price=0.0, duration_days=30, limits={})
    workspace, _owner = await make_workspace_with_owner(session, telegram_user_id=9711, name="WS2")
    session.add(Subscription(workspace_id=workspace.id, plan_id=plan.id, status=SubscriptionStatus.ACTIVE))
    await session.flush()

    await padmin_plans.on_plan_delete_confirmed(_callback(uid, f"padmin:plan_delete_confirm:{plan.id}"), session, _fsm(uid))

    still_there = (await session.execute(select(Plan).where(Plan.id == plan.id))).scalar_one_or_none()
    assert still_there is not None
