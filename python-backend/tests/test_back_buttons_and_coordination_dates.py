"""Two fixes from the same round of live-usage feedback:

- "هیچ بخشی از فرآیندهای ربات بدون دکمه بازگشت نباشد" — every text-input
  wizard step across the bot must show an inline back/cancel button that
  also clears the FSM state (not just navigate — a bare `back_button()`
  pointed at a menu-render callback would leave the wizard's `state.
  set_state(...)` stuck, the exact same class of bug as the earlier Rubika
  "stuck wizard" regression). The literal example reported: the "add
  workspace admin" username step had no way back. This file spot-checks a
  representative sample across the affected routers rather than every
  single prompt.
- The Platform Admin "🤝 هماهنگی با مدیر" payment-approval screen can now
  set the new Subscription's end date directly (Gregorian or Jalali),
  instead of only a day-count.
"""

import datetime

import jdatetime
import pytest
from unittest.mock import AsyncMock

from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers import admins, channels, subscription
from dastyar.bot.handlers.platform_admin import payments as padmin_payments
from dastyar.bot.states import ApproveCoordination
from dastyar.core.tenant import resolve_tenant_context
from dastyar.models.enums import PaymentStatus
from dastyar.services import subscription_service, workspace_service
from tests.conftest import make_workspace_with_owner
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int, text: str | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(workspace_id: str | None, *, user_id: int) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))
    if workspace_id:
        await fsm.update_data(workspace_id=workspace_id)
    return fsm


def _buttons(markup) -> set[str]:
    return {b.callback_data for row in markup.inline_keyboard for b in row}


# --- back buttons: representative sample across the affected routers ---

@pytest.mark.asyncio
async def test_admin_invite_username_prompt_has_a_back_button(session, monkeypatch):
    """The literal reported case."""
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8401, name="WS")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await admins.on_invite_start(_callback(owner.telegram_user_id, "admin:invite"), session, state)

    assert await state.get_state() is not None
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "admin:cancel" in _buttons(markup)


@pytest.mark.asyncio
async def test_admin_invite_back_button_clears_state_and_reopens_admin_menu(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8402, name="WS")
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    from dastyar.bot.states import InviteMember
    await state.set_state(InviteMember.waiting_username)

    await admins.on_invite_cancel(_callback(owner.telegram_user_id, "admin:cancel"), session, state)

    assert await state.get_state() is None  # not stuck any more
    answer_mock.assert_awaited()  # the admins menu re-rendered


@pytest.mark.asyncio
async def test_add_channel_wizard_prompts_have_back_buttons(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8403, name="WS")
    import dastyar.services.subscription_service as sub_svc
    await sub_svc.ensure_default_plans(session)
    await sub_svc.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await channels.on_add_channel_start(_callback(owner.telegram_user_id, "channel:add"), session, state)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "channel:addcancel" in _buttons(markup)

    await channels.on_channel_name(_message(owner.telegram_user_id, text="My channel"), session, state)
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "channel:addcancel" in _buttons(markup)


@pytest.mark.asyncio
async def test_add_channel_cancel_clears_state(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8404, name="WS")
    import dastyar.services.subscription_service as sub_svc
    await sub_svc.ensure_default_plans(session)
    await sub_svc.activate_free_trial(session, workspace_id=workspace.id, user_id=owner.id)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    from dastyar.bot.states import AddChannel
    await state.set_state(AddChannel.waiting_name)

    await channels.on_add_channel_cancel(_callback(owner.telegram_user_id, "channel:addcancel"), session, state)

    assert await state.get_state() is None


@pytest.mark.asyncio
async def test_subscription_coordination_prompt_has_a_back_button(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8405, name="WS")
    coord_plan = next(p for p in await subscription_service.list_all_plans(session) if p.key == subscription_service.COORDINATION_PLAN_KEY)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await subscription.on_plan_selected(_callback(owner.telegram_user_id, f"sub:plan:{coord_plan.id}"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "sub:cancel" in _buttons(markup)


@pytest.mark.asyncio
async def test_platform_admin_add_admin_prompt_has_a_back_button(session, monkeypatch):
    from dastyar.bot.handlers.platform_admin import admins as padmin_admins

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    admin_user = await make_platform_admin(session, telegram_user_id=8407)
    state = await _fsm(None, user_id=admin_user.telegram_user_id)

    await padmin_admins.on_admin_add_start(_callback(admin_user.telegram_user_id, "padmin:admin_add"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "padmin:admin_add_cancel" in _buttons(markup)


# --- coordination approval: exact end date (Gregorian + Jalali) ---

@pytest.mark.asyncio
async def test_approve_coordination_payment_by_exact_gregorian_datetime(session):
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8410, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    payment = await subscription_service.submit_coordination_request(session, workspace_id=ctx.workspace_id, details="6 months")

    expires_at = datetime.datetime(2026, 12, 31, 23, 59, 59, tzinfo=datetime.timezone.utc)
    await subscription_service.approve_coordination_payment(session, payment, platform_admin_id="fake-admin", expires_at=expires_at)

    subscription = await subscription_service.get_active_subscription(session, ctx.workspace_id)
    assert subscription.expires_at.replace(tzinfo=datetime.timezone.utc) == expires_at


@pytest.mark.asyncio
async def test_coordination_approval_screen_offers_days_and_both_calendars(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8411, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    payment = await subscription_service.submit_coordination_request(session, workspace_id=ctx.workspace_id, details="x")

    admin_user = await make_platform_admin(session, telegram_user_id=8412)
    state = await _fsm(None, user_id=admin_user.telegram_user_id)

    await padmin_payments.on_payment_approve_coordination_start(_callback(admin_user.telegram_user_id, f"padmin:pay_approve_coord:{payment.id}"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = _buttons(markup)
    # No payment_id suffix here — it's already in FSM state
    # (`approve_payment_id`, set just above); appending a full UUID onto
    # this specific prefix used to push callback_data past Telegram's
    # 64-byte limit (a real "BUTTON_DATA_INVALID" in production).
    assert "padmin:pay_approve_coord_days" in datas
    assert "padmin:pay_approve_coord_date_g" in datas
    assert "padmin:pay_approve_coord_date_j" in datas
    assert "padmin:pay_approve_coord_cancel" in datas
    assert all(len(data.encode("utf-8")) <= 64 for data in datas)


@pytest.mark.asyncio
async def test_coordination_approval_by_gregorian_date_sets_exact_expiry(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8413, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    payment = await subscription_service.submit_coordination_request(session, workspace_id=ctx.workspace_id, details="x")

    admin_user = await make_platform_admin(session, telegram_user_id=8414)
    state = await _fsm(None, user_id=admin_user.telegram_user_id)
    await state.update_data(approve_payment_id=payment.id)

    await padmin_payments.on_payment_approve_coordination_date_g_start(_callback(admin_user.telegram_user_id, "padmin:pay_approve_coord_date_g"), session, state)
    await padmin_payments.on_payment_approve_coordination_date(_message(admin_user.telegram_user_id, text="2027-05-20"), session, state)

    subscription = await subscription_service.get_active_subscription(session, ctx.workspace_id)
    assert subscription.expires_at.replace(tzinfo=datetime.timezone.utc) == datetime.datetime(2027, 5, 20, 23, 59, 59, tzinfo=datetime.timezone.utc)
    assert await state.get_state() is None


@pytest.mark.asyncio
async def test_coordination_approval_by_jalali_date_converts_to_the_right_gregorian_day(session, monkeypatch):
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8415, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    payment = await subscription_service.submit_coordination_request(session, workspace_id=ctx.workspace_id, details="x")

    admin_user = await make_platform_admin(session, telegram_user_id=8416)
    state = await _fsm(None, user_id=admin_user.telegram_user_id)
    await state.update_data(approve_payment_id=payment.id)

    # A Jalali date far enough in the future to stay past "now" regardless
    # of when this test runs.
    expected_gregorian = jdatetime.date(1409, 1, 1).togregorian()
    await padmin_payments.on_payment_approve_coordination_date_j_start(_callback(admin_user.telegram_user_id, "padmin:pay_approve_coord_date_j"), session, state)
    await padmin_payments.on_payment_approve_coordination_date(_message(admin_user.telegram_user_id, text="1409-01-01"), session, state)

    subscription = await subscription_service.get_active_subscription(session, ctx.workspace_id)
    assert subscription.expires_at.date() == expected_gregorian


@pytest.mark.asyncio
async def test_coordination_approval_rejects_a_past_date(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8417, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    payment = await subscription_service.submit_coordination_request(session, workspace_id=ctx.workspace_id, details="x")

    admin_user = await make_platform_admin(session, telegram_user_id=8418)
    state = await _fsm(None, user_id=admin_user.telegram_user_id)
    await state.update_data(approve_payment_id=payment.id, approve_coord_calendar="gregorian")
    await state.set_state(ApproveCoordination.waiting_expires_date)

    await padmin_payments.on_payment_approve_coordination_date(_message(admin_user.telegram_user_id, text="2020-01-01"), session, state)

    assert await state.get_state() == ApproveCoordination.waiting_expires_date.state  # still mid-flow, not silently accepted
    assert payment.status == PaymentStatus.PENDING_REVIEW


@pytest.mark.asyncio
async def test_coordination_approval_rejects_an_invalid_date_format(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=8419, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    payment = await subscription_service.submit_coordination_request(session, workspace_id=ctx.workspace_id, details="x")

    admin_user = await make_platform_admin(session, telegram_user_id=8420)
    state = await _fsm(None, user_id=admin_user.telegram_user_id)
    await state.update_data(approve_payment_id=payment.id, approve_coord_calendar="jalali")
    await state.set_state(ApproveCoordination.waiting_expires_date)

    await padmin_payments.on_payment_approve_coordination_date(_message(admin_user.telegram_user_id, text="not a date"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "padmin:pay_approve_coord_cancel" in _buttons(markup)
    assert payment.status == PaymentStatus.PENDING_REVIEW
