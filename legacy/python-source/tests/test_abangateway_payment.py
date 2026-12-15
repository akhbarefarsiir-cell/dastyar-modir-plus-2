"""Automatic card-to-card via AbanGateway (https://abangateway.ir/docs/api)
— replaces the old "upload a receipt, admin reviews" card-to-card flow and
the never-wired "online payment (gateway)" option with one automatic
confirmation, matched by the bank's own SMS notification. Confirmation
lands through either the webhook (`api/payments_api.py`) or the poll cron
(`workers/tasks.py::check_pending_gateway_payments`) — both funnel through
the same `subscription_service.confirm_gateway_payment`.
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
from dastyar.core.tenant import resolve_tenant_context
from dastyar.i18n import t
from dastyar.integrations import abangateway
from dastyar.models.enums import PaymentStatus
from dastyar.services import payment_gateway, subscription_service
from dastyar.workers import tasks as worker_tasks
from tests.conftest import make_workspace_with_owner


def _message(user_id: int) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"))


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(workspace_id: str, *, user_id: int) -> FSMContext:
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))
    await fsm.update_data(workspace_id=workspace_id)
    return fsm


# --- invoice id parsing ---

def test_invoice_id_from_payment_url():
    assert abangateway.invoice_id_from_payment_url("https://abangateway.ir/pay/inv_a3f9k2m8p1q7r4s6") == "inv_a3f9k2m8p1q7r4s6"
    assert abangateway.invoice_id_from_payment_url("https://abangateway.ir/pay/inv_a3f9k2m8p1q7r4s6/") == "inv_a3f9k2m8p1q7r4s6"


# --- adapter: create_payment_request ---

@pytest.mark.asyncio
async def test_create_payment_request_converts_toman_to_rial(session, monkeypatch):
    """Plan.price is stored in Toman; AbanGateway's API wants Rial
    (1 Toman = 10 Rial) — getting this wrong would under/overcharge 10x."""
    captured = {}

    async def fake_create_invoice(amount_rial, **kwargs):
        captured["amount_rial"] = amount_rial
        return {"payment_url": "https://abangateway.ir/pay/inv_test123"}

    monkeypatch.setattr(abangateway, "create_invoice", fake_create_invoice)

    adapter = payment_gateway.AbanGatewayAdapter()
    url = await adapter.create_payment_request(session, 150000, "subscription:xyz")

    assert captured["amount_rial"] == 1_500_000
    assert url == "https://abangateway.ir/pay/inv_test123"


@pytest.mark.asyncio
async def test_create_payment_request_raises_gateway_unavailable_on_api_error(session, monkeypatch):
    async def fake_create_invoice(amount_rial, **kwargs):
        raise abangateway.AbanGatewayError(422, "amount_not_allowed", "too small")

    monkeypatch.setattr(abangateway, "create_invoice", fake_create_invoice)

    adapter = payment_gateway.AbanGatewayAdapter()
    with pytest.raises(payment_gateway.GatewayUnavailableError):
        await adapter.create_payment_request(session, 1000, "subscription:xyz")


# --- adapter: verify_payment ---

@pytest.mark.asyncio
async def test_verify_payment_true_when_verified(session, monkeypatch):
    async def fake_verify_invoice(invoice_id, **kwargs):
        assert invoice_id == "inv_abc"
        return {"verified": True, "invoice_id": invoice_id}

    monkeypatch.setattr(abangateway, "verify_invoice", fake_verify_invoice)

    adapter = payment_gateway.AbanGatewayAdapter()
    assert await adapter.verify_payment(session, "https://abangateway.ir/pay/inv_abc") is True


@pytest.mark.asyncio
async def test_verify_payment_raises_not_yet_confirmed(session, monkeypatch):
    async def fake_verify_invoice(invoice_id, **kwargs):
        raise abangateway.InvoiceNotYetPaid()

    monkeypatch.setattr(abangateway, "verify_invoice", fake_verify_invoice)

    adapter = payment_gateway.AbanGatewayAdapter()
    with pytest.raises(payment_gateway.PaymentNotYetConfirmed):
        await adapter.verify_payment(session, "https://abangateway.ir/pay/inv_abc")


@pytest.mark.asyncio
async def test_verify_payment_false_on_other_errors(session, monkeypatch):
    async def fake_verify_invoice(invoice_id, **kwargs):
        raise abangateway.AbanGatewayError(410, "invoice_expired")

    monkeypatch.setattr(abangateway, "verify_invoice", fake_verify_invoice)

    adapter = payment_gateway.AbanGatewayAdapter()
    assert await adapter.verify_payment(session, "https://abangateway.ir/pay/inv_abc") is False


@pytest.mark.asyncio
async def test_verify_invoice_treats_already_verified_409_as_success(monkeypatch):
    """AbanGateway's own idempotency rule: only the first successful verify
    call actually verifies; every later one returns 409 already_verified —
    which must still read as a confirmed payment, not a failure."""
    call_count = {"n": 0}

    async def fake_request(method, path, *, json_body=None, token=None):
        call_count["n"] += 1
        raise abangateway.AbanGatewayError(409, "already_verified")

    monkeypatch.setattr(abangateway, "_request", fake_request)

    result = await abangateway.verify_invoice("inv_xyz")
    assert result["verified"] is True
    assert call_count["n"] == 1


# --- subscription_service.confirm_gateway_payment ---

def _use_abangateway(monkeypatch) -> None:
    """`get_gateway()` normally returns `MockGatewayAdapter` in tests (no
    token configured anywhere) — this routes it to a real
    `AbanGatewayAdapter()` instance instead, so monkeypatching `AbanGateway
    Adapter.verify_payment`/`create_payment_request` (or the underlying
    `abangateway` module functions) actually takes effect. Patched on
    `subscription_service` itself (not `payment_gateway`) since `from
    dastyar.services.payment_gateway import get_gateway` bound its own
    separate name there at import time.

    Also fakes `get_settings()` as seen by `services/payment_gateway.py`
    (`get_effective_abangateway_token`'s fallback when no GlobalSetting
    override exists — a separate bound name from `dastyar.config`'s own
    `get_settings`, per the module-scoping lesson above) so
    `is_gateway_configured` — the guard `on_plan_selected`/`on_pay_card`
    actually check — reports AbanGateway as configured too.
    """

    async def _fake_get_gateway(session):
        return payment_gateway.AbanGatewayAdapter()

    monkeypatch.setattr(subscription_service, "get_gateway", _fake_get_gateway)

    class _FakeSettings:
        abangateway_api_token = "test-token"
        abangateway_public_callback_url = ""

    monkeypatch.setattr(payment_gateway, "get_settings", lambda: _FakeSettings())


async def _ctx_with_gateway_payment(session, monkeypatch, telegram_user_id: int, price=100000):
    _use_abangateway(monkeypatch)

    async def fake_create_invoice(amount_rial, **kwargs):
        return {"payment_url": f"https://abangateway.ir/pay/inv_{telegram_user_id}"}

    monkeypatch.setattr(abangateway, "create_invoice", fake_create_invoice)

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=telegram_user_id, name="WS")
    ctx = await resolve_tenant_context(session, owner.telegram_user_id, workspace.id)
    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")
    await subscription_service.update_plan_price(session, basic, price)
    payment, payment_url = await subscription_service.start_gateway_payment(session, workspace_id=ctx.workspace_id, plan=basic)
    return ctx, payment, payment_url


@pytest.mark.asyncio
async def test_confirm_gateway_payment_activates_subscription_on_success(session, monkeypatch):
    ctx, payment, _url = await _ctx_with_gateway_payment(session, monkeypatch, 9601)
    monkeypatch.setattr(payment_gateway.AbanGatewayAdapter, "verify_payment", AsyncMock(return_value=True))

    ok = await subscription_service.confirm_gateway_payment(session, payment)

    assert ok is True
    assert payment.status == PaymentStatus.COMPLETED
    assert await subscription_service.workspace_has_active_subscription(session, ctx.workspace_id)


@pytest.mark.asyncio
async def test_confirm_gateway_payment_is_idempotent(session, monkeypatch):
    """A second call (redelivered webhook, or an overlapping poll tick)
    must not re-verify or double-activate — checked here by making a
    second verify_payment call blow up if it's ever reached."""
    ctx, payment, _url = await _ctx_with_gateway_payment(session, monkeypatch, 9602)
    verify_mock = AsyncMock(return_value=True)
    monkeypatch.setattr(payment_gateway.AbanGatewayAdapter, "verify_payment", verify_mock)

    assert await subscription_service.confirm_gateway_payment(session, payment) is True
    verify_mock.assert_awaited_once()

    verify_mock.side_effect = AssertionError("should not re-verify an already-COMPLETED payment")
    assert await subscription_service.confirm_gateway_payment(session, payment) is True


@pytest.mark.asyncio
async def test_confirm_gateway_payment_not_yet_paid_leaves_pending_not_rejected(session, monkeypatch):
    _ctx, payment, _url = await _ctx_with_gateway_payment(session, monkeypatch, 9603)

    async def fake_verify(self, session, reference):
        raise payment_gateway.PaymentNotYetConfirmed()

    monkeypatch.setattr(payment_gateway.AbanGatewayAdapter, "verify_payment", fake_verify)

    ok = await subscription_service.confirm_gateway_payment(session, payment)

    assert ok is False
    assert payment.status == PaymentStatus.PENDING_REVIEW  # not REJECTED — safe to retry


@pytest.mark.asyncio
async def test_confirm_gateway_payment_rejects_on_hard_failure(session, monkeypatch):
    _ctx, payment, _url = await _ctx_with_gateway_payment(session, monkeypatch, 9604)
    monkeypatch.setattr(payment_gateway.AbanGatewayAdapter, "verify_payment", AsyncMock(return_value=False))

    ok = await subscription_service.confirm_gateway_payment(session, payment)

    assert ok is False
    assert payment.status == PaymentStatus.REJECTED


# --- bot UI: on_pay_card now creates an AbanGateway invoice ---

@pytest.mark.asyncio
async def test_on_pay_card_shows_the_payment_url(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    _use_abangateway(monkeypatch)

    async def fake_create_invoice(amount_rial, **kwargs):
        return {"payment_url": "https://abangateway.ir/pay/inv_realtest"}

    monkeypatch.setattr(abangateway, "create_invoice", fake_create_invoice)

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9605, name="WS")
    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")
    await subscription_service.update_plan_price(session, basic, 50000)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await state.update_data(selected_plan_id=basic.id)

    await subscription.on_pay_card(_callback(owner.telegram_user_id, "sub:pay:card"), session, state)

    sent_text = answer_mock.await_args.args[0]
    assert "https://abangateway.ir/pay/inv_realtest" in sent_text


@pytest.mark.asyncio
async def test_on_pay_card_shows_a_friendly_error_when_gateway_is_unavailable(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    _use_abangateway(monkeypatch)

    async def fake_create_invoice(amount_rial, **kwargs):
        raise abangateway.AbanGatewayError(0, "not_configured")

    monkeypatch.setattr(abangateway, "create_invoice", fake_create_invoice)

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9606, name="WS")
    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")
    await subscription_service.update_plan_price(session, basic, 50000)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await state.update_data(selected_plan_id=basic.id)

    await subscription.on_pay_card(_callback(owner.telegram_user_id, "sub:pay:card"), session, state)

    assert answer_mock.await_args.args[0] == t("sub.card_to_card_unavailable", "fa")


@pytest.mark.asyncio
async def test_on_pay_card_refuses_when_gateway_isnt_configured_at_all(session, monkeypatch):
    """Defense in depth for the default/unconfigured deployment (no
    AbanGateway token set anywhere) — `on_pay_card` must never fall
    through to `MockGatewayAdapter` and hand a real user a fake
    "mock://" payment link, even if a stale keyboard somehow still shows
    the button.
    """
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())
    create_invoice_mock = AsyncMock(side_effect=AssertionError("must not attempt to create an invoice when unconfigured"))
    monkeypatch.setattr(abangateway, "create_invoice", create_invoice_mock)

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9612, name="WS")
    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")
    await subscription_service.update_plan_price(session, basic, 50000)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)
    await state.update_data(selected_plan_id=basic.id)

    await subscription.on_pay_card(_callback(owner.telegram_user_id, "sub:pay:card"), session, state)

    assert answer_mock.await_args.args[0] == t("sub.card_to_card_unavailable", "fa")
    create_invoice_mock.assert_not_awaited()


@pytest.mark.asyncio
async def test_plan_selection_hides_the_card_to_card_button_when_unconfigured(session, monkeypatch):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    await subscription_service.ensure_default_plans(session)
    workspace, owner = await make_workspace_with_owner(session, telegram_user_id=9613, name="WS")
    basic = next(p for p in await subscription_service.list_all_plans(session) if p.key == "basic")
    await subscription_service.update_plan_price(session, basic, 50000)
    state = await _fsm(workspace.id, user_id=owner.telegram_user_id)

    await subscription.on_plan_selected(_callback(owner.telegram_user_id, f"sub:plan:{basic.id}"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert "sub:pay:card" not in datas


# --- poll cron: check_pending_gateway_payments ---

@pytest.mark.asyncio
async def test_poll_confirms_a_paid_invoice_and_notifies_the_owner(session, monkeypatch):
    ctx, payment, url = await _ctx_with_gateway_payment(session, monkeypatch, 9607)
    invoice_id = abangateway.invoice_id_from_payment_url(url)

    async def fake_get_invoice(iid, **kwargs):
        assert iid == invoice_id
        return {"status": "paid"}

    monkeypatch.setattr(abangateway, "get_invoice", fake_get_invoice)
    monkeypatch.setattr(payment_gateway.AbanGatewayAdapter, "verify_payment", AsyncMock(return_value=True))
    send_message_mock = AsyncMock()
    monkeypatch.setattr(worker_tasks, "send_message", send_message_mock)

    await worker_tasks._poll_one_gateway_payment(session, payment)

    assert payment.status == PaymentStatus.COMPLETED
    assert await subscription_service.workspace_has_active_subscription(session, ctx.workspace_id)
    send_message_mock.assert_awaited_once()


@pytest.mark.asyncio
async def test_poll_rejects_an_expired_invoice(session, monkeypatch):
    _ctx, payment, url = await _ctx_with_gateway_payment(session, monkeypatch, 9608)

    async def fake_get_invoice(iid, **kwargs):
        return {"status": "expired"}

    monkeypatch.setattr(abangateway, "get_invoice", fake_get_invoice)

    await worker_tasks._poll_one_gateway_payment(session, payment)

    assert payment.status == PaymentStatus.REJECTED


@pytest.mark.asyncio
async def test_poll_leaves_a_still_pending_invoice_untouched(session, monkeypatch):
    _ctx, payment, url = await _ctx_with_gateway_payment(session, monkeypatch, 9609)

    async def fake_get_invoice(iid, **kwargs):
        return {"status": "pending"}

    monkeypatch.setattr(abangateway, "get_invoice", fake_get_invoice)

    await worker_tasks._poll_one_gateway_payment(session, payment)

    assert payment.status == PaymentStatus.PENDING_REVIEW


@pytest.mark.asyncio
async def test_check_pending_gateway_payments_is_a_no_op_when_not_configured(session, monkeypatch):
    """The default deployment has no AbanGateway token anywhere (env or a
    Platform-Admin-set GlobalSetting) — resolving that still takes one
    lookup, but the poll cron must return before ever touching the Payment
    table (never call `_poll_one_gateway_payment`)."""
    import contextlib

    @contextlib.asynccontextmanager
    async def fake_session_scope():
        yield session

    monkeypatch.setattr(worker_tasks, "session_scope", fake_session_scope)

    poll_one_mock = AsyncMock(side_effect=AssertionError("should not poll any payment when AbanGateway isn't configured"))
    monkeypatch.setattr(worker_tasks, "_poll_one_gateway_payment", poll_one_mock)

    await worker_tasks.check_pending_gateway_payments(None)

    poll_one_mock.assert_not_awaited()


# --- admin panel: GATEWAY payments never appear in the manual-review queue ---

@pytest.mark.asyncio
async def test_pending_gateway_payments_are_hidden_from_the_manual_admin_queue(session, monkeypatch):
    from dastyar.bot.handlers.platform_admin import payments as padmin_payments
    from tests.test_platform_admin_panel import make_platform_admin

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    _ctx, payment, _url = await _ctx_with_gateway_payment(session, monkeypatch, 9610)
    manual_payment = await subscription_service.submit_card_to_card_payment(
        session, workspace_id=_ctx.workspace_id,
        plan=(await subscription_service.get_free_trial_plan(session)), receipt_file_id="file1",
    )

    admin_user = await make_platform_admin(session, telegram_user_id=9611)
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=9611, user_id=9611))

    await padmin_payments.on_payments(_message(admin_user.telegram_user_id), session, fsm)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert f"padmin:payment:{payment.id}" not in datas  # the automatic GATEWAY one
    assert f"padmin:payment:{manual_payment.id}" in datas  # the manual one still needs review


# --- Platform Admin: AbanGateway connectivity test button ---

@pytest.mark.asyncio
async def test_abangateway_connectivity_test_creates_and_shows_a_throwaway_invoice(session, monkeypatch):
    from dastyar.bot.handlers.platform_admin import payments as padmin_payments
    from tests.test_platform_admin_panel import make_platform_admin

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    async def fake_create_invoice(amount_rial, **kwargs):
        return {"invoice_id": "inv_diag1", "payable_toman": 5000, "payment_url": "https://abangateway.ir/pay/inv_diag1"}

    monkeypatch.setattr(abangateway, "create_invoice", fake_create_invoice)

    admin_user = await make_platform_admin(session, telegram_user_id=9614)
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=9614, user_id=9614))

    await padmin_payments.on_abangateway_test_start(_callback(admin_user.telegram_user_id, "padmin:abantest"), session, fsm)

    sent_text = answer_mock.await_args.args[0]
    assert "inv_diag1" in sent_text
    assert "https://abangateway.ir/pay/inv_diag1" in sent_text
    markup = answer_mock.await_args.kwargs["reply_markup"]
    datas = {b.callback_data for row in markup.inline_keyboard for b in row}
    assert "padmin:abantest_status:inv_diag1" in datas
    assert "padmin:abantest_cancel:inv_diag1" in datas


@pytest.mark.asyncio
async def test_abangateway_connectivity_test_shows_a_friendly_error(session, monkeypatch):
    from dastyar.bot.handlers.platform_admin import payments as padmin_payments
    from tests.test_platform_admin_panel import make_platform_admin

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    async def fake_create_invoice(amount_rial, **kwargs):
        raise abangateway.AbanGatewayError(401, "invalid_token", "bad token")

    monkeypatch.setattr(abangateway, "create_invoice", fake_create_invoice)

    admin_user = await make_platform_admin(session, telegram_user_id=9615)
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=9615, user_id=9615))

    await padmin_payments.on_abangateway_test_start(_callback(admin_user.telegram_user_id, "padmin:abantest"), session, fsm)

    sent_text = answer_mock.await_args.args[0]
    assert "bad token" in sent_text or "invalid_token" in sent_text


@pytest.mark.asyncio
async def test_abangateway_connectivity_test_explains_an_empty_fee_wallet(session, monkeypatch):
    """A real report: the token/connection work fine, but AbanGateway
    refuses to open any invoice — even this throwaway test one — while the
    merchant's own fee wallet is empty. That's a very different, very
    actionable situation from "your token is wrong" and deserves its own
    message instead of a raw JSON error dump."""
    from dastyar.bot.handlers.platform_admin import payments as padmin_payments
    from tests.test_platform_admin_panel import make_platform_admin

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(CallbackQuery, "answer", AsyncMock())

    async def fake_create_invoice(amount_rial, **kwargs):
        raise abangateway.AbanGatewayError(
            402, "insufficient_fee_wallet",
            "{'error': {'code': 'insufficient_fee_wallet', 'message': 'Fee wallet balance is not enough to open this invoice', 'details': {'required_rial': 30000, 'available_rial': 0}}}",
        )

    monkeypatch.setattr(abangateway, "create_invoice", fake_create_invoice)

    admin_user = await make_platform_admin(session, telegram_user_id=9617)
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=9617, user_id=9617))

    await padmin_payments.on_abangateway_test_start(_callback(admin_user.telegram_user_id, "padmin:abantest"), session, fsm)

    sent_text = answer_mock.await_args.args[0]
    assert sent_text == t("padmin.abantest_error_insufficient_wallet", "fa")
    assert "insufficient_fee_wallet" not in sent_text  # a raw error code, not useful to a non-technical admin


@pytest.mark.asyncio
async def test_abangateway_connectivity_test_status_and_cancel(session, monkeypatch):
    from dastyar.bot.handlers.platform_admin import payments as padmin_payments
    from tests.test_platform_admin_panel import make_platform_admin

    monkeypatch.setattr(TgMessage, "answer", AsyncMock())
    callback_answer_mock = AsyncMock()
    monkeypatch.setattr(CallbackQuery, "answer", callback_answer_mock)

    get_invoice_mock = AsyncMock(return_value={"status": "pending"})
    cancel_invoice_mock = AsyncMock(return_value={"status": "cancelled"})
    monkeypatch.setattr(abangateway, "get_invoice", get_invoice_mock)
    monkeypatch.setattr(abangateway, "cancel_invoice", cancel_invoice_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9616)
    fsm = FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=9616, user_id=9616))

    await padmin_payments.on_abangateway_test_status(_callback(admin_user.telegram_user_id, "padmin:abantest_status:inv_diag2"), session, fsm)
    get_invoice_mock.assert_awaited_once_with("inv_diag2", token="")
    assert "pending" in callback_answer_mock.await_args.args[0]

    await padmin_payments.on_abangateway_test_cancel(_callback(admin_user.telegram_user_id, "padmin:abantest_cancel:inv_diag2"), session, fsm)
    cancel_invoice_mock.assert_awaited_once_with("inv_diag2", token="")
