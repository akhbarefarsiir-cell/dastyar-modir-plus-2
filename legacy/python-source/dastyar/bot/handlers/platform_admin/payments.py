import datetime

import jdatetime
from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import (
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, reply
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.handlers.platform_admin.common import resolve_platform_ctx
from dastyar.bot.keyboards import back_button
from dastyar.bot.states import AbanGatewayTokenSetup, ApproveCoordination
from dastyar.core.exceptions import PlanCapacityReached
from dastyar.i18n import all_variants, t
from dastyar.models.enums import PaymentMethod, PaymentStatus
from dastyar.models.platform import User
from dastyar.models.subscription import Payment, Plan
from dastyar.services import global_settings_service, subscription_service
from dastyar.services.payment_gateway import get_effective_abangateway_token

router = Router(name="platform_admin_payments")

_METHOD_KEY = {"GATEWAY": "sub.method_card_auto", "CARD_TO_CARD": "sub.method_card", "MANUAL_REQUEST": "sub.method_manual"}


def _method_label(method_value: str, lang: str) -> str:
    return t(_METHOD_KEY.get(method_value, "common.not_found"), lang)


def _format_jalali(value: datetime.datetime) -> str:
    local = value.astimezone(datetime.timezone.utc) if value.tzinfo else value.replace(tzinfo=datetime.timezone.utc)
    return jdatetime.datetime.fromgregorian(datetime=local).strftime("%Y/%m/%d %H:%M")


def _requester_label(user: "User | None") -> str:
    if user is None:
        return "—"
    return f"@{user.username}" if user.username else str(user.telegram_user_id)


async def on_payments(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    """GATEWAY-method payments (AbanGateway card-to-card) are deliberately
    excluded — those are confirmed entirely automatically (webhook / poll
    cron, see `workers/tasks.py::check_pending_gateway_payments`), so an
    admin manually "approving" one here before AbanGateway itself has seen
    the transfer would activate a subscription nobody actually paid for
    yet.
    """
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    ctx.require_permission("payments.view")
    payments = (await session.execute(
        select(Payment).where(Payment.status == PaymentStatus.PENDING_REVIEW, Payment.method != PaymentMethod.GATEWAY).limit(15)
    )).scalars().all()
    if not payments:
        kb = InlineKeyboardMarkup(inline_keyboard=[
            [InlineKeyboardButton(text=t("padmin.abantoken_button", ctx.language), callback_data="padmin:abantoken")],
            [InlineKeyboardButton(text=t("padmin.abantest_button", ctx.language), callback_data="padmin:abantest")],
            [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:home")],
        ])
        await reply(event, t("padmin.no_pending_payments", ctx.language), reply_markup=kb)
        return

    # MANUAL_REQUEST payments (coordination requests) always carry
    # amount=0 — without this, every pending manual request in the list
    # showed the exact same "درخواست دستی — 0" label, with no way to tell
    # two apart before opening one. Batch-fetched so N pending payments
    # cost one extra query, not N.
    requester_ids = [p.requester_user_id for p in payments if p.requester_user_id]
    requesters: dict[str, User] = {}
    if requester_ids:
        users = (await session.execute(select(User).where(User.id.in_(requester_ids)))).scalars().all()
        requesters = {u.id: u for u in users}

    def _row_label(p: Payment) -> str:
        method_label = _method_label(p.method.value, ctx.language)
        if p.method == PaymentMethod.MANUAL_REQUEST:
            return f"{method_label} — {_requester_label(requesters.get(p.requester_user_id))}"
        return f"{method_label} — {p.amount:,.0f}"

    rows = [
        [InlineKeyboardButton(text=_row_label(p), callback_data=f"padmin:payment:{p.id}")]
        for p in payments
    ]
    rows.append([InlineKeyboardButton(text=t("padmin.abantoken_button", ctx.language), callback_data="padmin:abantoken")])
    rows.append([InlineKeyboardButton(text=t("padmin.abantest_button", ctx.language), callback_data="padmin:abantest")])
    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:home")])
    await reply(event, t("padmin.pending_payments_title", ctx.language), reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))


# --- AbanGateway connectivity test (section: diagnostic only, never
# touches Payment/Subscription rows — creates/cancels a throwaway real
# invoice directly against the configured AbanGateway account so a
# Platform Admin can confirm the token/credentials work without going
# through an actual subscription purchase). ---

_TEST_INVOICE_AMOUNT_RIAL = 50_000  # small, but comfortably above AbanGateway's own minimum


@router.callback_query(lambda c: c.data == "padmin:abantest")
async def on_abangateway_test_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    from dastyar.integrations import abangateway

    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("payments.view")

    token = await get_effective_abangateway_token(session)
    try:
        invoice = await abangateway.create_invoice(_TEST_INVOICE_AMOUNT_RIAL, description="Dastyar bot — connectivity test", token=token)
    except abangateway.AbanGatewayError as exc:
        # "insufficient_fee_wallet": the token/connection itself is fine —
        # AbanGateway just won't open any invoice (even this throwaway test
        # one) until the merchant's own fee wallet holds enough balance.
        # Every account starts here; worth a dedicated, actionable message
        # instead of the raw JSON error dump.
        if exc.code == "insufficient_fee_wallet":
            await callback.message.answer(t("padmin.abantest_error_insufficient_wallet", ctx.language), reply_markup=back_button("padmin:payments", ctx.language))
            return
        await callback.message.answer(t("padmin.abantest_error", ctx.language, error=str(exc)), reply_markup=back_button("padmin:payments", ctx.language))
        return

    invoice_id = invoice["invoice_id"]
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("padmin.abantest_status_button", ctx.language), callback_data=f"padmin:abantest_status:{invoice_id}")],
        [InlineKeyboardButton(text=t("padmin.abantest_cancel_button", ctx.language), callback_data=f"padmin:abantest_cancel:{invoice_id}")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:payments")],
    ])
    await callback.message.answer(
        t(
            "padmin.abantest_result", ctx.language,
            payable=f"{invoice.get('payable_toman') or invoice.get('payable_rial', 0) / 10:,.0f}",
            url=invoice.get("payment_url", ""), invoice_id=invoice_id,
        ),
        reply_markup=kb,
    )


@router.callback_query(lambda c: c.data.startswith("padmin:abantest_status:"))
async def on_abangateway_test_status(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    from dastyar.integrations import abangateway

    invoice_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("payments.view")

    token = await get_effective_abangateway_token(session)
    try:
        invoice = await abangateway.get_invoice(invoice_id, token=token)
    except abangateway.AbanGatewayError as exc:
        await callback.answer(t("padmin.abantest_error", ctx.language, error=str(exc)), show_alert=True)
        return
    await callback.answer(t("padmin.abantest_status_result", ctx.language, status=invoice.get("status", "?")), show_alert=True)


@router.callback_query(lambda c: c.data.startswith("padmin:abantest_cancel:"))
async def on_abangateway_test_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    from dastyar.integrations import abangateway

    invoice_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("payments.view")

    token = await get_effective_abangateway_token(session)
    try:
        await abangateway.cancel_invoice(invoice_id, token=token)
    except abangateway.AbanGatewayError as exc:
        await callback.answer(t("padmin.abantest_error", ctx.language, error=str(exc)), show_alert=True)
        return
    await callback.answer(t("padmin.abantest_cancelled", ctx.language), show_alert=True)


# --- AbanGateway token management: set/rotate/clear the live token from
# inside the bot itself — no server login or redeploy required. The DB
# value (a GlobalSetting) always wins over .env's ABANGATEWAY_API_TOKEN
# when present (`payment_gateway.get_effective_abangateway_token`); .env
# stays as the fallback for a fresh deployment that hasn't set one yet. ---

def _mask_token(token: str) -> str:
    if len(token) <= 8:
        return "•" * len(token)
    return f"{token[:6]}{'•' * 6}{token[-4:]}"


@router.callback_query(lambda c: c.data == "padmin:abantoken")
async def on_abangateway_token_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("payments.view")

    db_token = await global_settings_service.get_setting(session, "abangateway_api_token")
    status = t("padmin.abantoken_status_set", ctx.language, masked=_mask_token(db_token)) if db_token else t("padmin.abantoken_status_unset", ctx.language)

    kb_rows = []
    if db_token:
        kb_rows.append([InlineKeyboardButton(text=t("padmin.abantoken_clear_button", ctx.language), callback_data="padmin:abantoken_clear")])
    kb_rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:payments")])

    await state.set_state(AbanGatewayTokenSetup.waiting_token)
    await callback.message.answer(t("padmin.abantoken_ask", ctx.language, status=status), reply_markup=InlineKeyboardMarkup(inline_keyboard=kb_rows))


@router.callback_query(lambda c: c.data == "padmin:abantoken_clear")
async def on_abangateway_token_clear(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("payments.view")

    await global_settings_service.set_setting(session, "abangateway_api_token", "")
    await state.set_state(None)
    await callback.message.answer(t("padmin.abantoken_cleared", ctx.language), reply_markup=back_button("padmin:payments", ctx.language))


@router.message(AbanGatewayTokenSetup.waiting_token)
async def on_abangateway_token_set(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("payments.view")

    token = (message.text or "").strip()
    if len(token) < 10 or " " in token:
        # Never echo the rejected value back — even a malformed paste could
        # be a mistyped real credential.
        await message.answer(t("padmin.abantoken_invalid", ctx.language))
        return

    await global_settings_service.set_setting(session, "abangateway_api_token", token)
    await state.set_state(None)
    await message.answer(t("padmin.abantoken_saved", ctx.language, masked=_mask_token(token)), reply_markup=back_button("padmin:payments", ctx.language))


router.callback_query(lambda c: c.data == "padmin:payments")(on_payments)
router.message(F.text.in_(all_variants("padmin.menu.payments")))(on_payments)


@router.callback_query(lambda c: c.data.startswith("padmin:payment:"))
async def on_payment_detail(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    payment_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("payments.view_receipt")
    payment = (await session.execute(select(Payment).where(Payment.id == payment_id))).scalar_one()
    plan = (await session.execute(select(Plan).where(Plan.id == payment.plan_id))).scalar_one()
    requester = None
    if payment.requester_user_id:
        requester = (await session.execute(select(User).where(User.id == payment.requester_user_id))).scalar_one_or_none()

    if payment.receipt_file_id:
        await callback.message.answer_photo(payment.receipt_file_id, caption=t("padmin.payment_receipt_caption", ctx.language, amount=f"{payment.amount:,.0f}", method=_method_label(payment.method.value, ctx.language)))

    is_coordination = plan.key == subscription_service.COORDINATION_PLAN_KEY
    approve_cb = f"padmin:pay_approve_coord:{payment.id}" if is_coordination else f"padmin:pay_approve:{payment.id}"
    approve_label = t("padmin.approve_and_set_duration_button", ctx.language) if is_coordination else t("padmin.approve_button", ctx.language)
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=approve_label, callback_data=approve_cb), InlineKeyboardButton(text=t("padmin.reject_button", ctx.language), callback_data=f"padmin:pay_reject:{payment.id}")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:payments")],
    ])
    text = t(
        "padmin.payment_detail", ctx.language,
        short_id=payment.id[:8], workspace_short_id=payment.workspace_id[:8], plan_name=plan.name,
        requester=_requester_label(requester), requested_at=_format_jalali(payment.created_at),
    )
    if payment.notes:
        text += t("padmin.payment_request_details", ctx.language, notes=payment.notes)
    await callback.message.answer(text, reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("padmin:pay_approve:"))
async def on_payment_approve(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    payment_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("payments.approve")
    payment = (await session.execute(select(Payment).where(Payment.id == payment_id))).scalar_one()
    try:
        await subscription_service.approve_payment(session, payment, platform_admin_id=ctx.platform_admin_id)
    except PlanCapacityReached:
        await callback.answer(t("padmin.plan_capacity_reached", ctx.language), show_alert=True)
        return
    await callback.answer(t("padmin.payment_approved", ctx.language))


@router.callback_query(lambda c: c.data == "padmin:pay_approve_coord_cancel")
async def on_payment_approve_coordination_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_payments(callback, session, state)


@router.callback_query(lambda c: c.data.startswith("padmin:pay_approve_coord:"))
async def on_payment_approve_coordination_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    payment_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("payments.approve")
    await state.update_data(approve_payment_id=payment_id)
    kb = InlineKeyboardMarkup(inline_keyboard=[
        # No `:{payment_id}` suffix here (unlike the other two buttons'
        # exact match below might suggest) — `approve_payment_id` is
        # already in FSM state from the line above, same as the date-g/
        # date-j buttons right below it. Appending a full UUID onto this
        # specific prefix used to push callback_data to 66 bytes, past
        # Telegram's 64-byte hard limit — the whole sendMessage was then
        # silently rejected server-side (BUTTON_DATA_INVALID), which is
        # why tapping "✅ تأیید و تعیین مدت" → "🔢 تعداد روز" always failed
        # with the bot's generic error message and no visible cause.
        [InlineKeyboardButton(text=t("padmin.duration_by_days_button", ctx.language), callback_data="padmin:pay_approve_coord_days")],
        [InlineKeyboardButton(text=t("padmin.duration_by_date_g_button", ctx.language), callback_data="padmin:pay_approve_coord_date_g")],
        [InlineKeyboardButton(text=t("padmin.duration_by_date_j_button", ctx.language), callback_data="padmin:pay_approve_coord_date_j")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:pay_approve_coord_cancel")],
    ])
    await callback.message.answer(t("padmin.ask_duration_mode", ctx.language), reply_markup=kb)


@router.callback_query(lambda c: c.data == "padmin:pay_approve_coord_days")
async def on_payment_approve_coordination_days_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("payments.approve")
    await state.set_state(ApproveCoordination.waiting_duration_days)
    await callback.message.answer(t("padmin.ask_duration_days", ctx.language), reply_markup=back_button("padmin:pay_approve_coord_cancel", ctx.language))


@router.message(ApproveCoordination.waiting_duration_days)
async def on_payment_approve_coordination_duration(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("payments.approve")
    try:
        duration_days = int(message.text.strip())
        if duration_days <= 0:
            raise ValueError
    except ValueError:
        await message.answer(t("padmin.invalid_duration", ctx.language), reply_markup=back_button("padmin:pay_approve_coord_cancel", ctx.language))
        return

    data = await state.get_data()
    payment = (await session.execute(select(Payment).where(Payment.id == data["approve_payment_id"]))).scalar_one()
    try:
        await subscription_service.approve_coordination_payment(session, payment, platform_admin_id=ctx.platform_admin_id, duration_days=duration_days)
    except PlanCapacityReached:
        await message.answer(t("padmin.plan_capacity_reached", ctx.language), reply_markup=back_button("padmin:payments", ctx.language))
        return
    await state.set_state(None)
    await message.answer(t("padmin.duration_approved", ctx.language, days=duration_days), reply_markup=back_button("padmin:payments", ctx.language))


@router.callback_query(lambda c: c.data == "padmin:pay_approve_coord_date_g")
async def on_payment_approve_coordination_date_g_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("payments.approve")
    await state.update_data(approve_coord_calendar="gregorian")
    await state.set_state(ApproveCoordination.waiting_expires_date)
    await callback.message.answer(t("padmin.ask_expires_date_gregorian", ctx.language), reply_markup=back_button("padmin:pay_approve_coord_cancel", ctx.language))


@router.callback_query(lambda c: c.data == "padmin:pay_approve_coord_date_j")
async def on_payment_approve_coordination_date_j_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("payments.approve")
    await state.update_data(approve_coord_calendar="jalali")
    await state.set_state(ApproveCoordination.waiting_expires_date)
    await callback.message.answer(t("padmin.ask_expires_date_jalali", ctx.language), reply_markup=back_button("padmin:pay_approve_coord_cancel", ctx.language))


@router.message(ApproveCoordination.waiting_expires_date)
async def on_payment_approve_coordination_date(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("payments.approve")

    data = await state.get_data()
    calendar = data.get("approve_coord_calendar", "gregorian")
    raw = message.text.strip().translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789")).replace("/", "-")

    if calendar == "jalali":
        parts = raw.split("-")
        try:
            if len(parts) != 3:
                raise ValueError
            expires_date = jdatetime.date(int(parts[0]), int(parts[1]), int(parts[2])).togregorian()
        except ValueError:
            await message.answer(t("padmin.invalid_expires_date", ctx.language), reply_markup=back_button("padmin:pay_approve_coord_cancel", ctx.language))
            return
    else:
        try:
            expires_date = datetime.date.fromisoformat(raw)
        except ValueError:
            await message.answer(t("padmin.invalid_expires_date", ctx.language), reply_markup=back_button("padmin:pay_approve_coord_cancel", ctx.language))
            return

    expires_at = datetime.datetime.combine(expires_date, datetime.time(23, 59, 59), tzinfo=datetime.timezone.utc)
    if expires_at <= datetime.datetime.now(datetime.timezone.utc):
        await message.answer(t("padmin.expires_date_in_past", ctx.language), reply_markup=back_button("padmin:pay_approve_coord_cancel", ctx.language))
        return

    payment = (await session.execute(select(Payment).where(Payment.id == data["approve_payment_id"]))).scalar_one()
    try:
        await subscription_service.approve_coordination_payment(session, payment, platform_admin_id=ctx.platform_admin_id, expires_at=expires_at)
    except PlanCapacityReached:
        await message.answer(t("padmin.plan_capacity_reached", ctx.language), reply_markup=back_button("padmin:payments", ctx.language))
        return
    await state.set_state(None)
    await message.answer(t("padmin.expires_date_approved", ctx.language, date=expires_date.isoformat()), reply_markup=back_button("padmin:payments", ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:pay_reject:"))
async def on_payment_reject(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    payment_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("payments.reject")
    payment = (await session.execute(select(Payment).where(Payment.id == payment_id))).scalar_one()
    await subscription_service.reject_payment(session, payment, platform_admin_id=ctx.platform_admin_id)
    await callback.answer(t("padmin.payment_rejected", ctx.language))
