import datetime
import html

import jdatetime
from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, Message
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, reply
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.handlers.platform_admin.common import resolve_platform_ctx
from dastyar.bot.keyboards import back_button
from dastyar.bot.states import SearchUser
from dastyar.i18n import all_variants, t
from dastyar.models.enums import UserStatus
from dastyar.models.platform import User
from dastyar.services import platform_admin_service, subscription_service

router = Router(name="platform_admin_users")

_STATUS_KEY = {"ACTIVE": "common.active", "INACTIVE": "common.inactive", "SUSPENDED": "common.suspended"}


def _status_label(status_value: str, lang: str) -> str:
    return t(_STATUS_KEY.get(status_value, "common.not_found"), lang)


def _format_jalali_date(value: datetime.datetime) -> str:
    aware = value.astimezone(datetime.timezone.utc) if value.tzinfo else value.replace(tzinfo=datetime.timezone.utc)
    return jdatetime.datetime.fromgregorian(datetime=aware).strftime("%Y/%m/%d")


def _users_keyboard(users: list[User], lang: str) -> InlineKeyboardMarkup:
    rows = [
        [InlineKeyboardButton(text=f"{u.username or u.telegram_user_id} ({_status_label(u.status.value, lang)})", callback_data=f"padmin:user:{u.id}")]
        for u in users
    ]
    rows.append([InlineKeyboardButton(text=t("padmin.search_user_button", lang), callback_data="padmin:user_search")])
    rows.append([InlineKeyboardButton(text=t("common.back", lang), callback_data="padmin:home")])
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def on_users(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    users = await platform_admin_service.search_users(session, ctx, limit=15)
    await reply(event, t("padmin.users_title", ctx.language), reply_markup=_users_keyboard(users, ctx.language))


router.callback_query(lambda c: c.data == "padmin:users")(on_users)
router.message(F.text.in_(all_variants("padmin.menu.users")))(on_users)


@router.callback_query(lambda c: c.data == "padmin:user_search")
async def on_search_user_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    await state.set_state(SearchUser.waiting_query)
    await callback.message.answer(t("padmin.ask_search_query", ctx.language), reply_markup=back_button("padmin:users", ctx.language))


@router.message(SearchUser.waiting_query)
async def on_search_user_query(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    query = (message.text or "").strip()[:128]
    await state.set_state(None)
    if not query:
        await message.answer(t("padmin.ask_search_query", ctx.language), reply_markup=back_button("padmin:users", ctx.language))
        return

    users = await platform_admin_service.search_users(session, ctx, query=query, limit=15)
    if not users:
        await message.answer(t("padmin.no_search_results", ctx.language), reply_markup=back_button("padmin:users", ctx.language))
        return
    await message.answer(t("padmin.search_results_title", ctx.language), reply_markup=_users_keyboard(users, ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:user:"))
async def on_user_detail(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    user_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    user = await platform_admin_service.get_user(session, ctx, user_id)

    kb_rows = [[InlineKeyboardButton(text=t("padmin.view_workspaces_button", ctx.language), callback_data=f"padmin:user_ws:{user.id}")]]
    if user.status != UserStatus.SUSPENDED:
        kb_rows.append([InlineKeyboardButton(text=t("padmin.suspend_button", ctx.language), callback_data=f"padmin:suspend:{user.id}")])
    else:
        kb_rows.append([InlineKeyboardButton(text=t("padmin.unsuspend_button", ctx.language), callback_data=f"padmin:activate:{user.id}")])
    kb_rows.append([InlineKeyboardButton(text=t("padmin.delete_user_button", ctx.language), callback_data=f"padmin:user_delete:{user.id}")])
    kb_rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:users")])

    text = t("padmin.user_detail", ctx.language, name=user.username or user.full_name or user.telegram_user_id, status=_status_label(user.status.value, ctx.language), telegram_id=user.telegram_user_id)
    await callback.message.answer(text, parse_mode="HTML", reply_markup=InlineKeyboardMarkup(inline_keyboard=kb_rows))


@router.callback_query(lambda c: c.data.startswith("padmin:user_delete:"))
async def on_user_delete_prompt(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    user_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    user = await platform_admin_service.get_user(session, ctx, user_id)

    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("padmin.delete_user_confirm_button", ctx.language), callback_data=f"padmin:user_delete_confirm:{user.id}")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data=f"padmin:user:{user.id}")],
    ])
    name = user.username or user.full_name or user.telegram_user_id
    await callback.message.answer(t("padmin.delete_user_confirm", ctx.language, name=name), reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("padmin:user_delete_confirm:"))
async def on_user_delete_confirmed(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    user_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    await platform_admin_service.delete_user(session, ctx, user_id)
    await callback.message.answer(t("padmin.user_deleted", ctx.language), reply_markup=back_button("padmin:users", ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:suspend:"))
async def on_suspend(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    user_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    await platform_admin_service.set_user_status(session, ctx, user_id, UserStatus.SUSPENDED)
    await callback.answer(t("padmin.user_suspended", ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:activate:"))
async def on_activate(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    user_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    await platform_admin_service.set_user_status(session, ctx, user_id, UserStatus.ACTIVE)
    await callback.answer(t("padmin.user_unsuspended", ctx.language))


@router.callback_query(lambda c: c.data.startswith("padmin:user_ws:"))
async def on_user_workspaces(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    from dastyar.services import workspace_service

    user_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    workspaces = await workspace_service.list_user_workspaces(session, user_id)
    if not workspaces:
        await callback.message.answer(t("padmin.no_workspaces_for_user", ctx.language), reply_markup=back_button("padmin:users", ctx.language))
        return
    rows = [[InlineKeyboardButton(text=w.name, callback_data=f"padmin:view_ws:{w.id}")] for w in workspaces]
    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:users")])
    await callback.message.answer(t("padmin.user_workspaces_title", ctx.language), reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))


@router.callback_query(lambda c: c.data.startswith("padmin:view_ws:"))
async def on_view_workspace(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    """Section 9: viewing a workspace's data is always audited by
    `platform_admin_service.view_workspace` — never a silent read.
    """
    workspace_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    detail = await platform_admin_service.view_workspace(session, ctx, workspace_id)
    active_subscription = await subscription_service.get_active_subscription(session, workspace_id)

    channels_text = "\n".join(f"• {html.escape(c.name)} — <code>{html.escape(c.chat_id)}</code>" for c in detail["channels"]) or t("padmin.workspace_no_channels", ctx.language)
    text = t(
        "padmin.workspace_detail", ctx.language,
        name=detail["workspace"].name, status=_status_label(detail["workspace"].status.value, ctx.language),
        channels=channels_text, members=len(detail["members"]),
    )
    kb_rows = []
    if active_subscription:
        text += t("padmin.workspace_active_subscription", ctx.language, expires=_format_jalali_date(active_subscription.expires_at))
        kb_rows.append([InlineKeyboardButton(text=t("padmin.cancel_subscription_button", ctx.language), callback_data=f"padmin:cancel_sub:{active_subscription.id}")])
    kb_rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:users")])
    await callback.message.answer(text, reply_markup=InlineKeyboardMarkup(inline_keyboard=kb_rows))


@router.callback_query(lambda c: c.data.startswith("padmin:cancel_sub:"))
async def on_cancel_subscription(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    from sqlalchemy import select

    from dastyar.models.subscription import Subscription

    subscription_id = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("subscriptions.cancel")
    subscription = (await session.execute(select(Subscription).where(Subscription.id == subscription_id))).scalar_one()
    await subscription_service.cancel_subscription(session, subscription, platform_admin_id=ctx.platform_admin_id)
    await callback.answer(t("padmin.subscription_cancelled", ctx.language))
