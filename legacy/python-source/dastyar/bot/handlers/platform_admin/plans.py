"""Platform Admin plan management (section 22) — the default monthly
Plans are seeded with `price=None` ("TBD") on bootstrap
(`subscription_service.DEFAULT_PLANS`); this is where an admin fills in
the real price, so the Subscription menu stops showing "قیمت به‌زودی
اعلام می‌شود" for it.
"""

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
from dastyar.bot.states import AddPlan, EditPlanMaxSubscribers, EditPlanName, EditPlanPrice
from dastyar.core.exceptions import PlanDeletionNotAllowed
from dastyar.i18n import all_variants, t
from dastyar.models.subscription import Plan
from dastyar.services import subscription_service

router = Router(name="platform_admin_plans")


def _price_label(plan: Plan, lang: str) -> str:
    # "🤝 هماهنگی با مدیر": the price is negotiated per-request by an admin,
    # never a fixed number — never show "TBD"/an amount for it.
    if plan.key == subscription_service.COORDINATION_PLAN_KEY:
        return t("padmin.price_negotiated", lang)
    if plan.price is None:
        return t("padmin.price_unknown", lang)
    if plan.price == 0:
        return t("padmin.price_free", lang)
    return f"{plan.price:,.0f} {t('common.currency_toman', lang)}"


async def on_plans_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    ctx.require_permission("subscriptions.change")
    plans = await subscription_service.list_all_plans(session)
    rows = [
        [InlineKeyboardButton(text=f"{'✅' if p.is_active else '⛔️'} {p.name} — {_price_label(p, ctx.language)}", callback_data=f"padmin:plan:{p.id}")]
        for p in plans
    ]
    rows.append([InlineKeyboardButton(text=t("padmin.add_plan_button", ctx.language), callback_data="padmin:plan_add")])
    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:home")])
    await reply(event, t("padmin.plans_title", ctx.language), reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))


router.callback_query(lambda c: c.data == "padmin:plans")(on_plans_menu)
router.message(F.text.in_(all_variants("padmin.menu.plans")))(on_plans_menu)


@router.callback_query(lambda c: c.data.startswith("padmin:plan:"))
async def on_plan_detail(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    plan_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("subscriptions.change")
    plan = (await session.execute(select(Plan).where(Plan.id == plan_id))).scalar_one()

    toggle_label = t("padmin.deactivate_plan_button", ctx.language) if plan.is_active else t("padmin.activate_plan_button", ctx.language)
    kb_rows = [[InlineKeyboardButton(text=t("padmin.edit_name_button", ctx.language), callback_data=f"padmin:plan_name:{plan.id}")]]
    # "🤝 هماهنگی با مدیر" has no fixed price to edit — it's negotiated
    # per-request by an admin (`approve_coordination_payment`).
    if plan.key != subscription_service.COORDINATION_PLAN_KEY:
        kb_rows.append([InlineKeyboardButton(text=t("padmin.edit_price_button", ctx.language), callback_data=f"padmin:plan_price:{plan.id}")])
    kb_rows.append([InlineKeyboardButton(text=t("padmin.edit_max_subscribers_button", ctx.language), callback_data=f"padmin:plan_max_subs:{plan.id}")])
    kb_rows.append([InlineKeyboardButton(text=toggle_label, callback_data=f"padmin:plan_toggle:{plan.id}")])
    # Only a Platform-Admin-created custom plan can ever be hard-deleted —
    # one of the 5 seeded DEFAULT_PLANS is re-created by ensure_default_plans
    # on the next boot regardless, so the button would be misleading there;
    # `subscription_service.delete_plan` also independently refuses it.
    if plan.key.startswith("custom_"):
        kb_rows.append([InlineKeyboardButton(text=t("padmin.delete_plan_button", ctx.language), callback_data=f"padmin:plan_delete:{plan.id}")])
    kb_rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:plans")])
    kb = InlineKeyboardMarkup(inline_keyboard=kb_rows)
    max_subscribers_label = plan.max_subscribers if plan.max_subscribers is not None else t("padmin.plan_max_subscribers_unlimited", ctx.language)
    text = t(
        "padmin.plan_detail", ctx.language,
        name=plan.name, plan_key=plan.key, price=_price_label(plan, ctx.language), duration_days=plan.duration_days,
        limits=plan.limits, max_subscribers=max_subscribers_label, status=t("common.active", ctx.language) if plan.is_active else t("common.inactive", ctx.language),
    )
    await callback.message.answer(text, reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("padmin:plan_toggle:"))
async def on_plan_toggle_active(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    plan_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("subscriptions.change")
    plan = (await session.execute(select(Plan).where(Plan.id == plan_id))).scalar_one()
    updated = await subscription_service.set_plan_active(session, plan, not plan.is_active)
    await callback.answer(t("padmin.plan_activated" if updated.is_active else "padmin.plan_deactivated", ctx.language))
    await on_plan_detail(callback, session, state)


@router.callback_query(lambda c: c.data == "padmin:plan_price_cancel")
async def on_plan_price_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_plans_menu(callback, session, state)


@router.callback_query(lambda c: c.data == "padmin:plan_name_cancel")
async def on_plan_name_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_plans_menu(callback, session, state)


@router.callback_query(lambda c: c.data.startswith("padmin:plan_name:"))
async def on_plan_name_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    plan_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("subscriptions.change")
    await state.update_data(edit_plan_id=plan_id)
    await state.set_state(EditPlanName.waiting_name)
    await callback.message.answer(t("padmin.ask_new_name", ctx.language), reply_markup=back_button("padmin:plan_name_cancel", ctx.language))


@router.message(EditPlanName.waiting_name)
async def on_plan_name_set(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("subscriptions.change")
    name = message.text.strip()[:128]
    if not name:
        await message.answer(t("padmin.invalid_plan_name", ctx.language), reply_markup=back_button("padmin:plan_name_cancel", ctx.language))
        return

    data = await state.get_data()
    plan = (await session.execute(select(Plan).where(Plan.id == data["edit_plan_id"]))).scalar_one()
    await subscription_service.update_plan_name(session, plan, name)
    await state.set_state(None)
    await message.answer(t("padmin.name_updated", ctx.language, name=plan.name), reply_markup=back_button("padmin:plans", ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:plan_price:"))
async def on_plan_price_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    plan_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    plan = (await session.execute(select(Plan).where(Plan.id == plan_id))).scalar_one()
    if plan.key == subscription_service.COORDINATION_PLAN_KEY:
        # Defense in depth: the button is already hidden on the detail
        # screen, but a stale/cached keyboard must never be able to set a
        # fixed price on the negotiated coordination plan.
        await callback.message.answer(t("padmin.price_negotiated", ctx.language), reply_markup=back_button("padmin:plans", ctx.language))
        return
    await state.update_data(edit_plan_id=plan_id)
    await state.set_state(EditPlanPrice.waiting_price)
    await callback.message.answer(t("padmin.ask_new_price", ctx.language), reply_markup=back_button("padmin:plan_price_cancel", ctx.language))


@router.message(EditPlanPrice.waiting_price)
async def on_plan_price_set(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("subscriptions.change")
    try:
        price = float(message.text.strip())
    except ValueError:
        await message.answer(t("padmin.invalid_price", ctx.language), reply_markup=back_button("padmin:plan_price_cancel", ctx.language))
        return

    data = await state.get_data()
    plan = (await session.execute(select(Plan).where(Plan.id == data["edit_plan_id"]))).scalar_one()
    await subscription_service.update_plan_price(session, plan, price)
    await state.set_state(None)
    await message.answer(t("padmin.price_updated", ctx.language, name=plan.name, price=f"{price:,.0f} {t('common.currency_toman', ctx.language)}"), reply_markup=back_button("padmin:plans", ctx.language))


@router.callback_query(lambda c: c.data == "padmin:plan_max_subs_cancel")
async def on_plan_max_subs_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_plans_menu(callback, session, state)


@router.callback_query(lambda c: c.data.startswith("padmin:plan_max_subs:"))
async def on_plan_max_subs_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    plan_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("subscriptions.change")
    await state.update_data(edit_plan_id=plan_id)
    await state.set_state(EditPlanMaxSubscribers.waiting_max_subscribers)
    await callback.message.answer(t("padmin.ask_new_max_subscribers", ctx.language), reply_markup=back_button("padmin:plan_max_subs_cancel", ctx.language))


@router.message(EditPlanMaxSubscribers.waiting_max_subscribers)
async def on_plan_max_subs_set(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("subscriptions.change")
    text = message.text.strip()
    if text == "-":
        max_subscribers = None
    else:
        try:
            max_subscribers = int(text)
            if max_subscribers <= 0:
                raise ValueError
        except ValueError:
            await message.answer(t("padmin.invalid_max_subscribers", ctx.language), reply_markup=back_button("padmin:plan_max_subs_cancel", ctx.language))
            return

    data = await state.get_data()
    plan = (await session.execute(select(Plan).where(Plan.id == data["edit_plan_id"]))).scalar_one()
    await subscription_service.update_plan_max_subscribers(session, plan, max_subscribers)
    await state.set_state(None)
    await message.answer(t("padmin.max_subscribers_updated", ctx.language), reply_markup=back_button("padmin:plans", ctx.language))


# ============================= Add a new plan =============================
# `key` is generated internally (a short random slug) rather than typed by
# the admin — it only ever matters for the handful of hard-coded system
# plans (FREE_TRIAL_PLAN_KEY, COORDINATION_PLAN_KEY); a plain custom plan
# has no code anywhere that needs to address it by key.

@router.callback_query(lambda c: c.data == "padmin:plan_add_cancel")
async def on_add_plan_cancel(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    await state.set_state(None)
    await on_plans_menu(callback, session, state)


@router.callback_query(lambda c: c.data == "padmin:plan_add")
async def on_add_plan_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    await state.set_state(AddPlan.waiting_name)
    await callback.message.answer(t("padmin.ask_plan_name", ctx.language), reply_markup=back_button("padmin:plan_add_cancel", ctx.language))


@router.message(AddPlan.waiting_name)
async def on_add_plan_name(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    name = message.text.strip()[:128]
    if not name:
        await message.answer(t("padmin.invalid_plan_name", ctx.language), reply_markup=back_button("padmin:plan_add_cancel", ctx.language))
        return
    await state.update_data(new_plan_name=name)
    await state.set_state(AddPlan.waiting_price)
    await message.answer(t("padmin.ask_plan_price", ctx.language), reply_markup=back_button("padmin:plan_add_cancel", ctx.language))


@router.message(AddPlan.waiting_price)
async def on_add_plan_price(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    text = message.text.strip()
    price = None
    if text != "-":
        try:
            price = float(text)
        except ValueError:
            await message.answer(t("padmin.invalid_price", ctx.language), reply_markup=back_button("padmin:plan_add_cancel", ctx.language))
            return
    await state.update_data(new_plan_price=price)
    await state.set_state(AddPlan.waiting_duration_days)
    await message.answer(t("padmin.ask_plan_duration", ctx.language), reply_markup=back_button("padmin:plan_add_cancel", ctx.language))


async def _ask_positive_int(message: Message, ctx, state: FSMContext, *, data_key: str, next_state, next_prompt_key: str) -> bool:
    """Shared validation for the plain "send a positive whole number"
    steps (duration/each limit) — returns True and advances the wizard on
    success, or re-prompts and returns False on invalid input.
    """
    try:
        value = int(message.text.strip())
        if value <= 0:
            raise ValueError
    except ValueError:
        await message.answer(t("padmin.invalid_plan_number", ctx.language), reply_markup=back_button("padmin:plan_add_cancel", ctx.language))
        return False
    await state.update_data(**{data_key: value})
    await state.set_state(next_state)
    await message.answer(t(next_prompt_key, ctx.language), reply_markup=back_button("padmin:plan_add_cancel", ctx.language))
    return True


@router.message(AddPlan.waiting_duration_days)
async def on_add_plan_duration(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    await _ask_positive_int(
        message, ctx, state, data_key="new_plan_duration_days",
        next_state=AddPlan.waiting_channels_limit, next_prompt_key="padmin.ask_plan_channels_limit",
    )


@router.message(AddPlan.waiting_channels_limit)
async def on_add_plan_channels_limit(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    await _ask_positive_int(
        message, ctx, state, data_key="new_plan_channels_limit",
        next_state=AddPlan.waiting_destinations_limit, next_prompt_key="padmin.ask_plan_destinations_limit",
    )


@router.message(AddPlan.waiting_destinations_limit)
async def on_add_plan_destinations_limit(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    await _ask_positive_int(
        message, ctx, state, data_key="new_plan_destinations_limit",
        next_state=AddPlan.waiting_admins_limit, next_prompt_key="padmin.ask_plan_admins_limit",
    )


@router.message(AddPlan.waiting_admins_limit)
async def on_add_plan_admins_limit(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    try:
        admins_limit = int(message.text.strip())
        if admins_limit <= 0:
            raise ValueError
    except ValueError:
        await message.answer(t("padmin.invalid_plan_number", ctx.language), reply_markup=back_button("padmin:plan_add_cancel", ctx.language))
        return

    await state.update_data(new_plan_admins_limit=admins_limit)
    await state.set_state(AddPlan.waiting_max_subscribers)
    await message.answer(t("padmin.ask_plan_max_subscribers", ctx.language), reply_markup=back_button("padmin:plan_add_cancel", ctx.language))


@router.message(AddPlan.waiting_max_subscribers)
async def on_add_plan_max_subscribers(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("subscriptions.change")
    text = message.text.strip()
    if text == "-":
        max_subscribers = None
    else:
        try:
            max_subscribers = int(text)
            if max_subscribers <= 0:
                raise ValueError
        except ValueError:
            await message.answer(t("padmin.invalid_max_subscribers", ctx.language), reply_markup=back_button("padmin:plan_add_cancel", ctx.language))
            return

    data = await state.get_data()
    import uuid

    plan = await subscription_service.create_plan(
        session,
        key=f"custom_{uuid.uuid4().hex[:8]}",
        name=data["new_plan_name"],
        price=data["new_plan_price"],
        duration_days=data["new_plan_duration_days"],
        limits={
            "channels": data["new_plan_channels_limit"],
            "destinations": data["new_plan_destinations_limit"],
            "workspace_admins": data["new_plan_admins_limit"],
        },
        max_subscribers=max_subscribers,
    )
    await state.set_state(None)
    await message.answer(t("padmin.plan_created", ctx.language, name=plan.name), reply_markup=back_button("padmin:plans", ctx.language))


# ============================ Delete a custom plan ============================

@router.callback_query(lambda c: c.data.startswith("padmin:plan_delete:"))
async def on_plan_delete_prompt(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    plan_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("subscriptions.change")
    plan = (await session.execute(select(Plan).where(Plan.id == plan_id))).scalar_one()

    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("padmin.delete_plan_confirm_button", ctx.language), callback_data=f"padmin:plan_delete_confirm:{plan.id}")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data=f"padmin:plan:{plan.id}")],
    ])
    await callback.message.answer(t("padmin.delete_plan_confirm", ctx.language, name=plan.name), reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("padmin:plan_delete_confirm:"))
async def on_plan_delete_confirmed(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    plan_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("subscriptions.change")
    plan = (await session.execute(select(Plan).where(Plan.id == plan_id))).scalar_one()

    try:
        await subscription_service.delete_plan(session, plan)
    except PlanDeletionNotAllowed as exc:
        message_key = "padmin.plan_not_deletable_system" if "system plan" in exc.reason else "padmin.plan_not_deletable_in_use"
        await callback.message.answer(t(message_key, ctx.language), reply_markup=back_button(f"padmin:plan:{plan.id}", ctx.language))
        return

    await callback.message.answer(t("padmin.plan_deleted", ctx.language), reply_markup=back_button("padmin:plans", ctx.language))
