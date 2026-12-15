"""Two related fixes from the same live-usage report:

- The "🤝 هماهنگی با مدیر" (manual subscription request) detail screen must
  show who actually submitted it (username), when (Jalali date/time), and
  their free-text message — previously only the workspace's short id and
  the plan name were shown, with no way to tell which member asked or when.
- `on_dispatcher_error` (bot/handlers/error_handler.py) now appends the raw
  exception to the generic "خطایی پیش آمد" message when the failing user is
  a Platform Admin, so a live bug report ("هی این پیام رو میده") comes with
  an actual traceback to act on instead of nothing.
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
from dastyar.core.tenant import resolve_tenant_context
from dastyar.services import subscription_service
from tests.conftest import make_workspace_with_owner
from tests.test_platform_admin_panel import make_platform_admin


def _message(user_id: int, text: str | None = None) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"), text=text)


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(user_id: int) -> FSMContext:
    return FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))


@pytest.mark.asyncio
async def test_payment_detail_shows_requester_username_and_timestamp(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await subscription_service.ensure_default_plans(session)
    workspace, requester = await make_workspace_with_owner(session, telegram_user_id=9601, name="WS")
    requester.username = "some_owner"
    ctx = await resolve_tenant_context(session, requester.telegram_user_id, workspace.id)
    payment = await subscription_service.submit_coordination_request(
        session, workspace_id=ctx.workspace_id, details="۶ ماه نیاز دارم", requester_user_id=ctx.user_id,
    )

    admin_user = await make_platform_admin(session, telegram_user_id=9602)
    state = await _fsm(admin_user.telegram_user_id)
    await padmin_payments.on_payment_detail(_callback(admin_user.telegram_user_id, f"padmin:payment:{payment.id}"), session, state)

    text = answer_mock.await_args.args[0]
    assert "@some_owner" in text
    assert "۶ ماه نیاز دارم" in text
    # Jalali year for 2026 is 1405 — just assert a plausible Jalali date shape landed, not an exact string.
    assert "140" in text


@pytest.mark.asyncio
async def test_payment_detail_falls_back_to_dash_when_requester_unknown(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9603, name="WS2")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    # Simulates a Payment row created before this migration/feature existed.
    payment = await subscription_service.submit_coordination_request(session, workspace_id=ctx.workspace_id, details="x")

    admin_user = await make_platform_admin(session, telegram_user_id=9604)
    state = await _fsm(admin_user.telegram_user_id)
    await padmin_payments.on_payment_detail(_callback(admin_user.telegram_user_id, f"padmin:payment:{payment.id}"), session, state)

    text = answer_mock.await_args.args[0]
    assert "—" in text


@pytest.mark.asyncio
async def test_pending_list_distinguishes_two_manual_requests_by_requester(session, monkeypatch):
    """Real bug report: two pending "🤝 هماهنگی با مدیر" requests both
    showed the exact same "درخواست دستی — 0" label (MANUAL_REQUEST always
    carries amount=0), with no way to tell which button was which before
    opening one.
    """
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    await subscription_service.ensure_default_plans(session)

    ws1, req1 = await make_workspace_with_owner(session, telegram_user_id=9605, name="WS1")
    req1.username = "alice"
    ctx1 = await resolve_tenant_context(session, req1.telegram_user_id, ws1.id)
    await subscription_service.submit_coordination_request(session, workspace_id=ctx1.workspace_id, details="x", requester_user_id=ctx1.user_id)

    ws2, req2 = await make_workspace_with_owner(session, telegram_user_id=9606, name="WS2")
    req2.username = "bob"
    ctx2 = await resolve_tenant_context(session, req2.telegram_user_id, ws2.id)
    await subscription_service.submit_coordination_request(session, workspace_id=ctx2.workspace_id, details="y", requester_user_id=ctx2.user_id)

    admin_user = await make_platform_admin(session, telegram_user_id=9607)
    state = await _fsm(admin_user.telegram_user_id)
    await padmin_payments.on_payments(_callback(admin_user.telegram_user_id, "padmin:payments"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    labels = [b.text for row in markup.inline_keyboard for b in row]
    assert any("@alice" in label for label in labels)
    assert any("@bob" in label for label in labels)
    assert len(set(labels)) == len(labels)  # no two rows read identically


@pytest.mark.asyncio
async def test_coordination_days_button_callback_data_stays_under_the_64_byte_limit(session, monkeypatch):
    """Regression for the real production crash: `padmin:pay_approve_
    coord_days:{payment_id}` (a 36-char UUID appended) came to 66 bytes,
    past Telegram's 64-byte callback_data limit — sendMessage was then
    rejected outright (TelegramBadRequest: BUTTON_DATA_INVALID), which is
    exactly what the user hit tapping "🔢 تعداد روز".
    """
    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9608, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    payment = await subscription_service.submit_coordination_request(session, workspace_id=ctx.workspace_id, details="x")

    admin_user = await make_platform_admin(session, telegram_user_id=9609)
    state = await _fsm(admin_user.telegram_user_id)
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    await padmin_payments.on_payment_approve_coordination_start(_callback(admin_user.telegram_user_id, f"padmin:pay_approve_coord:{payment.id}"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    for row in markup.inline_keyboard:
        for button in row:
            assert len(button.callback_data.encode("utf-8")) <= 64, button.callback_data


@pytest.mark.asyncio
async def test_payment_approve_shows_capacity_alert_and_leaves_payment_pending(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    callback_answer_mock = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", callback_answer_mock)

    plan = await subscription_service.create_plan(session, key="custom_capacitytest", name="ظرفیت‌دار", price=0.0, duration_days=30, limits={}, max_subscribers=1)
    ws1, owner1 = await make_workspace_with_owner(session, telegram_user_id=9610, name="WS1")
    payment1 = await subscription_service.submit_card_to_card_payment(session, workspace_id=ws1.id, plan=plan, receipt_file_id="f1")
    await subscription_service.approve_payment(session, payment1, platform_admin_id="admin")

    ws2, owner2 = await make_workspace_with_owner(session, telegram_user_id=9611, name="WS2")
    payment2 = await subscription_service.submit_card_to_card_payment(session, workspace_id=ws2.id, plan=plan, receipt_file_id="f2")

    admin_user = await make_platform_admin(session, telegram_user_id=9612)
    state = await _fsm(admin_user.telegram_user_id)

    await padmin_payments.on_payment_approve(_callback(admin_user.telegram_user_id, f"padmin:pay_approve:{payment2.id}"), session, state)

    from dastyar.i18n import t
    from dastyar.models.enums import PaymentStatus

    callback_answer_mock.assert_awaited_once_with(t("padmin.plan_capacity_reached", "fa"), show_alert=True)
    assert payment2.status == PaymentStatus.PENDING_REVIEW
    assert not await subscription_service.workspace_has_active_subscription(session, ws2.id)
