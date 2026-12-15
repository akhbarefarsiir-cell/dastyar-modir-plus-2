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

from dastyar.bot.handlers.common import BotEvent, reply, require_section_enabled, resolve_active_context
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.handlers.start import show_main_menu
from dastyar.bot.keyboards import back_button
from dastyar.bot.states import CoordinationRequest
from dastyar.core.exceptions import PlanCapacityReached
from dastyar.i18n import all_variants, t
from dastyar.models.subscription import Plan
from dastyar.services import feature_flag_service, subscription_service
from dastyar.services.payment_gateway import GatewayUnavailableError, is_gateway_configured

router = Router(name="subscription")


def _to_jalali(value: datetime.datetime) -> jdatetime.datetime:
    aware = value.astimezone(datetime.timezone.utc) if value.tzinfo else value.replace(tzinfo=datetime.timezone.utc)
    return jdatetime.datetime.fromgregorian(datetime=aware)


def _format_jalali_date(value: datetime.datetime) -> str:
    return _to_jalali(value).strftime("%Y/%m/%d")


def _format_jalali_datetime(value: datetime.datetime) -> str:
    return _to_jalali(value).strftime("%Y/%m/%d %H:%M")


def _price_label(plan: Plan, lang: str) -> str:
    if plan.price is None:
        return t("sub.price_tbd", lang)
    if plan.price == 0:
        return t("sub.price_free", lang)
    return f"{plan.price:,.0f} {t('common.currency_toman', lang)}"


def _plan_button_text(plan: Plan, lang: str) -> str:
    # "🤝 هماهنگی با مدیر": price is decided per-request by an admin, not a
    # fixed number — never show a price/TBD label for it to users.
    if plan.key == subscription_service.COORDINATION_PLAN_KEY:
        return plan.name
    return f"{plan.name} — {_price_label(plan, lang)}"


def _plans_keyboard(plans: list[Plan], lang: str) -> InlineKeyboardMarkup:
    rows = [[InlineKeyboardButton(text=_plan_button_text(p, lang), callback_data=f"sub:plan:{p.id}")] for p in plans]
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="menu:home")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def on_subscription_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    """Serves both "💳 خرید اشتراک" (pre-subscription) and "📊 وضعیت اعتبار"
    (post-subscription) — same plan-purchase/renewal screen either way. The
    free-trial plan is never listed here since it has its own direct button
    (`on_trial_direct`) that skips straight to activation.
    """
    ctx = await resolve_active_context(session, event, state)
    if not await require_section_enabled(event, session, ctx, "subscription"):
        return
    active = await subscription_service.get_active_subscription(session, ctx.workspace_id)
    if active:
        plan = (await session.execute(select(Plan).where(Plan.id == active.plan_id))).scalar_one()
        status_line = t("sub.current", ctx.language, plan=plan.name, expires=_format_jalali_date(active.expires_at))
    else:
        status_line = t("sub.none_active", ctx.language)
    plans = [p for p in await subscription_service.list_active_plans(session) if p.key != subscription_service.FREE_TRIAL_PLAN_KEY]
    await reply(event, status_line + t("sub.pick_plan", ctx.language), reply_markup=_plans_keyboard(plans, ctx.language))


router.callback_query(lambda c: c.data == "menu:subscription")(on_subscription_menu)
router.message(F.text.in_(all_variants("menu.subscription")))(on_subscription_menu)
router.message(F.text.in_(all_variants("menu.pre_purchase")))(on_subscription_menu)
router.message(F.text.in_(all_variants("menu.post_credit_status")))(on_subscription_menu)


@router.callback_query(lambda c: c.data == "sub:cancel")
async def on_subscription_flow_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_subscription_menu(callback, session, state)


async def on_trial_direct(message: Message, session: AsyncSession, state: FSMContext) -> None:
    """"🎁 اشتراک تستی ۳ روزه - رایگان" on the Pre-Subscription menu —
    activates instantly, no plan-picking screen, then drops the user
    straight into the Post-Subscription Main Panel (no back-button step).
    """
    ctx = await resolve_active_context(session, message, state)
    try:
        subscription = await subscription_service.activate_free_trial(session, workspace_id=ctx.workspace_id, user_id=ctx.user_id)
    except ValueError:
        await message.answer(t("sub.free_trial_already_used", ctx.language), reply_markup=back_button(lang=ctx.language))
        return
    except PlanCapacityReached:
        await message.answer(t("sub.plan_capacity_reached", ctx.language), reply_markup=back_button(lang=ctx.language))
        return
    await message.answer(t("sub.free_trial_activated", ctx.language, expires=_format_jalali_datetime(subscription.expires_at)))
    await show_main_menu(message, session, state)


router.message(F.text.in_(all_variants("menu.pre_trial")))(on_trial_direct)


@router.callback_query(lambda c: c.data.startswith("sub:plan:"))
async def on_plan_selected(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    plan_id = callback.data.split(":", 2)[2]
    ctx = await resolve_active_context(session, callback, state)
    plan = (await session.execute(select(Plan).where(Plan.id == plan_id))).scalar_one()
    await state.update_data(selected_plan_id=plan_id)

    # "🤝 هماهنگی با مدیر": collects free-text details instead of a
    # payment method — an admin reviews and picks the duration by hand.
    if plan.key == subscription_service.COORDINATION_PLAN_KEY:
        await state.set_state(CoordinationRequest.waiting_details)
        await callback.message.answer(t("sub.coordination_ask_details", ctx.language), reply_markup=back_button("sub:cancel", ctx.language))
        return

    rows = []
    # Free plan (price == 0): instant, no-approval-needed activation.
    if plan.price == 0:
        rows.append([InlineKeyboardButton(text=t("sub.method_free", ctx.language), callback_data="sub:pay:free")])
    else:
        # Card-to-card needs a defined amount — hidden for a plan whose
        # price is still "TBD" (section 22: admin sets it later). Also
        # hidden until AbanGateway is actually configured — a token exists,
        # either set by a Platform Admin from inside the bot
        # (`padmin:abantoken`) or `ABANGATEWAY_API_TOKEN` in .env —
        # otherwise a real user could hit the still-default
        # `MockGatewayAdapter` and get shown a fake "mock://" payment link.
        gateway_configured = await is_gateway_configured(session)
        if plan.price is not None and gateway_configured and await feature_flag_service.is_feature_enabled(session, "card_to_card_payment_enabled"):
            rows.append([InlineKeyboardButton(text=t("sub.method_card", ctx.language), callback_data="sub:pay:card")])

    if not rows:
        # No payment method is available at all (gateway not configured
        # yet, or the plan's price isn't set) — telling the user to "pick a
        # payment method" with nothing to pick is a dead end. Say why
        # instead of showing an empty list with just a back button.
        await callback.message.answer(t("sub.card_to_card_unavailable", ctx.language), reply_markup=back_button("menu:subscription", ctx.language))
        return

    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="menu:subscription")])
    await callback.message.answer(t("sub.pick_payment_method", ctx.language), reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))


@router.callback_query(lambda c: c.data == "sub:pay:card")
async def on_pay_card(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    """Card-to-card, automatically confirmed via AbanGateway (bank-SMS
    matching on a unique exact amount) — no receipt upload, no manual
    admin review. `start_gateway_payment` creates the AbanGateway invoice
    and returns its `payment_url`; confirmation lands either through the
    webhook (`api/payments_api.py`, if a public callback URL is
    configured) or the `check_pending_gateway_payments` poll cron within
    about a minute either way.
    """
    ctx = await resolve_active_context(session, callback, state)
    # Defense in depth: `on_plan_selected` already hides this button unless
    # AbanGateway is actually configured, but the callback itself must
    # never trust that a still-shown/cached keyboard reflects the current
    # server config — never fall through to `MockGatewayAdapter` and show
    # a real user a fake "mock://" payment link.
    if not await is_gateway_configured(session):
        await callback.message.answer(t("sub.card_to_card_unavailable", ctx.language), reply_markup=back_button(lang=ctx.language))
        return

    data = await state.get_data()
    plan = (await session.execute(select(Plan).where(Plan.id == data["selected_plan_id"]))).scalar_one()
    try:
        _, payment_url = await subscription_service.start_gateway_payment(session, workspace_id=ctx.workspace_id, plan=plan)
    except GatewayUnavailableError:
        await callback.message.answer(t("sub.card_to_card_unavailable", ctx.language), reply_markup=back_button(lang=ctx.language))
        return
    await callback.message.answer(t("sub.card_to_card_redirect", ctx.language, url=payment_url), reply_markup=back_button(lang=ctx.language))


@router.callback_query(lambda c: c.data == "sub:pay:free")
async def on_pay_free(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_active_context(session, callback, state)
    try:
        subscription = await subscription_service.activate_free_trial(session, workspace_id=ctx.workspace_id, user_id=ctx.user_id)
    except ValueError:
        await callback.message.answer(t("sub.free_trial_already_used", ctx.language), reply_markup=back_button(lang=ctx.language))
        return
    except PlanCapacityReached:
        await callback.message.answer(t("sub.plan_capacity_reached", ctx.language), reply_markup=back_button(lang=ctx.language))
        return
    await callback.message.answer(
        t("sub.free_trial_activated", ctx.language, expires=_format_jalali_datetime(subscription.expires_at)),
        reply_markup=back_button(lang=ctx.language),
    )


@router.message(CoordinationRequest.waiting_details)
async def on_coordination_details(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_active_context(session, message, state)
    details = (message.text or "").strip()[:2000]
    payment = await subscription_service.submit_coordination_request(session, workspace_id=ctx.workspace_id, details=details, requester_user_id=ctx.user_id)
    await state.set_state(None)
    await message.answer(t("sub.coordination_submitted", ctx.language), reply_markup=back_button(lang=ctx.language))

    from dastyar.bootstrap import GUARANTEED_SUPER_ADMIN_TELEGRAM_IDS
    from dastyar.integrations.telegram_api import TelegramAPIError, send_message

    notify_text = (
        f"🤝 درخواست هماهنگی جدید\n\n"
        f"Workspace: {ctx.workspace_id[:8]}\n"
        f"جزئیات: {details}\n\n"
        f"برای بررسی: /admin → 💳 پرداخت‌های در انتظار → Payment {payment.id[:8]}"
    )
    for admin_telegram_id in GUARANTEED_SUPER_ADMIN_TELEGRAM_IDS:
        try:
            await send_message(admin_telegram_id, notify_text)
        except TelegramAPIError:
            pass  # admin may not have started a chat with the bot yet — the request still waits in the panel
