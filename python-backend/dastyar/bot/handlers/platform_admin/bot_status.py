"""Bot Status control (پنل ادمین → 🚦 وضعیت ربات): temporarily lock the
whole bot out for regular users (never Platform Admins, who always need
access to undo it) via `MaintenanceModeMiddleware`, and independently
disable individual user-facing sections — each checked at that section's
own entry point (`bot/handlers/common.py::require_section_enabled`).
Both support "right now" or "in N minutes from now"; time is evaluated at
check time (`bot_status_service._is_due`), so nothing needs to wake up to
flip the switch.

Every screen this file sends — the detail screen itself, and the
confirmation after applying any action — carries the *current* toggle
button for its target, so an admin can always flip a switch back with one
more tap on the button right in front of them, without hunting for a
different screen.
"""

import datetime

from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import (
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
)
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, reply
from dastyar.bot.handlers.menu_guard import bail_if_menu_button
from dastyar.bot.handlers.platform_admin.common import resolve_platform_ctx
from dastyar.bot.keyboards import back_button
from dastyar.bot.states import BotStatusSchedule
from dastyar.core.tenant import PlatformContext
from dastyar.i18n import all_variants, t
from dastyar.services import bot_status_service

router = Router(name="platform_admin_bot_status")


def _format_eta(iso_value: str) -> str:
    dt = datetime.datetime.fromisoformat(iso_value)
    return dt.strftime("%Y-%m-%d %H:%M UTC")


def _target_name(lang: str, target: str) -> str:
    if target == "maintenance":
        return t("padmin.maintenance_title", lang)
    return bot_status_service.TOGGLEABLE_SECTIONS.get(target.split(":", 1)[1], target)


def _choice_keyboard(lang: str, target: str, *, is_active: bool) -> InlineKeyboardMarkup:
    if is_active:
        return InlineKeyboardMarkup(inline_keyboard=[
            [InlineKeyboardButton(text=t("padmin.bot_status_enable_button", lang), callback_data=f"padmin:botstatus_enable:{target}")],
            [InlineKeyboardButton(text=t("common.back", lang), callback_data="padmin:botstatus")],
        ])
    return InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("padmin.bot_status_now_button", lang), callback_data=f"padmin:botstatus_now:{target}")],
        [InlineKeyboardButton(text=t("padmin.bot_status_schedule_button", lang), callback_data=f"padmin:botstatus_schedule:{target}")],
        [InlineKeyboardButton(text=t("common.back", lang), callback_data="padmin:botstatus")],
    ])


async def _render_status(session: AsyncSession, ctx: PlatformContext, target: str) -> tuple[str, InlineKeyboardMarkup]:
    """The single source of truth for "what does target X's status screen
    look like right now" — used both when an admin navigates to it and
    right after any action on it, so the resulting screen's button always
    matches reality (never stale).
    """
    if target == "maintenance":
        entry = await bot_status_service.get_maintenance_state(session)
        if entry is None:
            status_line, is_active = t("padmin.maintenance_status_off", ctx.language), False
        elif await bot_status_service.is_maintenance_active(session):
            status_line, is_active = t("padmin.maintenance_status_active", ctx.language), True
        else:
            status_line, is_active = t("padmin.maintenance_status_scheduled", ctx.language, eta=_format_eta(entry["scheduled_at"])), True
        header = t("padmin.maintenance_title", ctx.language)
    else:
        section_key = target.split(":", 1)[1]
        sections = await bot_status_service.get_disabled_sections(session)
        entry = sections.get(section_key)
        if entry is None:
            status_line, is_active = t("padmin.section_status_off", ctx.language), False
        elif await bot_status_service.is_section_disabled(session, section_key):
            status_line, is_active = t("padmin.section_status_active", ctx.language), True
        else:
            status_line, is_active = t("padmin.section_status_scheduled", ctx.language, eta=_format_eta(entry["scheduled_at"])), True
        header = bot_status_service.TOGGLEABLE_SECTIONS.get(section_key, section_key)

    text = f"{header}\n\n{status_line}"
    return text, _choice_keyboard(ctx.language, target, is_active=is_active)


async def on_bot_status_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    ctx.require_permission("platform.settings")
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("padmin.bot_status_maintenance_button", ctx.language), callback_data="padmin:botstatus_maintenance")],
        [InlineKeyboardButton(text=t("padmin.bot_status_sections_button", ctx.language), callback_data="padmin:botstatus_sections")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:home")],
    ])
    await reply(event, t("padmin.bot_status_menu_title", ctx.language), reply_markup=kb)


router.callback_query(lambda c: c.data == "padmin:botstatus")(on_bot_status_menu)
router.message(F.text.in_(all_variants("padmin.menu.bot_status")))(on_bot_status_menu)


@router.callback_query(lambda c: c.data == "padmin:botstatus_maintenance")
async def on_maintenance_screen(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    text, kb = await _render_status(session, ctx, "maintenance")
    await callback.message.answer(text, reply_markup=kb)


@router.callback_query(lambda c: c.data == "padmin:botstatus_sections")
async def on_sections_list(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    disabled = await bot_status_service.get_disabled_sections(session)

    rows = []
    for key, name in bot_status_service.TOGGLEABLE_SECTIONS.items():
        active = key in disabled
        rows.append([InlineKeyboardButton(text=f"{'⛔️' if active else '✅'} {name}", callback_data=f"padmin:botstatus_target:section:{key}")])
    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:botstatus")])
    await callback.message.answer(t("padmin.sections_title", ctx.language), reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))


@router.callback_query(lambda c: c.data.startswith("padmin:botstatus_target:section:"))
async def on_section_screen(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    section_key = callback.data.split(":", 3)[3]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    text, kb = await _render_status(session, ctx, f"section:{section_key}")
    await callback.message.answer(text, reply_markup=kb)


async def _apply_now(session: AsyncSession, target: str) -> None:
    if target == "maintenance":
        await bot_status_service.set_maintenance(session, scheduled_at=None, message=None)
    else:
        await bot_status_service.set_section_disabled(session, target.split(":", 1)[1], scheduled_at=None)


async def _apply_schedule(session: AsyncSession, target: str, scheduled_at: datetime.datetime) -> None:
    if target == "maintenance":
        await bot_status_service.set_maintenance(session, scheduled_at=scheduled_at, message=None)
    else:
        await bot_status_service.set_section_disabled(session, target.split(":", 1)[1], scheduled_at=scheduled_at)


async def _apply_enable(session: AsyncSession, target: str) -> None:
    if target == "maintenance":
        await bot_status_service.clear_maintenance(session)
    else:
        await bot_status_service.clear_section_disabled(session, target.split(":", 1)[1])


@router.callback_query(lambda c: c.data.startswith("padmin:botstatus_now:"))
async def on_apply_now(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    target = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    await _apply_now(session, target)

    if target == "maintenance":
        confirm = t("padmin.maintenance_enabled_now", ctx.language)
    else:
        confirm = t("padmin.section_disabled_now_msg", ctx.language, name=_target_name(ctx.language, target))
    status_text, kb = await _render_status(session, ctx, target)
    await callback.message.answer(f"{confirm}\n\n{status_text}", reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("padmin:botstatus_enable:"))
async def on_apply_enable(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    target = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    await _apply_enable(session, target)

    if target == "maintenance":
        confirm = t("padmin.maintenance_disabled_msg", ctx.language)
    else:
        confirm = t("padmin.section_enabled_msg", ctx.language, name=_target_name(ctx.language, target))
    status_text, kb = await _render_status(session, ctx, target)
    await callback.message.answer(f"{confirm}\n\n{status_text}", reply_markup=kb)


@router.callback_query(lambda c: c.data.startswith("padmin:botstatus_schedule:"))
async def on_schedule_start(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    target = callback.data.split(":", 2)[2]
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("platform.settings")
    await state.update_data(botstatus_target=target)
    await state.set_state(BotStatusSchedule.waiting_minutes)
    await callback.message.answer(t("padmin.ask_schedule_minutes", ctx.language), reply_markup=back_button("padmin:botstatus", ctx.language))


@router.message(BotStatusSchedule.waiting_minutes)
async def on_schedule_minutes(message: Message, session: AsyncSession, state: FSMContext) -> None:
    await bail_if_menu_button(message, state)
    ctx = await resolve_platform_ctx(session, message.from_user.id, state)
    ctx.require_permission("platform.settings")

    try:
        minutes = int(message.text.strip())
        if minutes <= 0:
            raise ValueError
    except ValueError:
        await message.answer(t("padmin.invalid_schedule_minutes", ctx.language), reply_markup=back_button("padmin:botstatus", ctx.language))
        return

    data = await state.get_data()
    target = data["botstatus_target"]
    scheduled_at = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(minutes=minutes)
    await _apply_schedule(session, target, scheduled_at)
    await state.set_state(None)

    eta = scheduled_at.strftime("%Y-%m-%d %H:%M UTC")
    if target == "maintenance":
        confirm = t("padmin.maintenance_scheduled_msg", ctx.language, eta=eta)
    else:
        confirm = t("padmin.section_scheduled_msg", ctx.language, name=_target_name(ctx.language, target), eta=eta)
    status_text, kb = await _render_status(session, ctx, target)
    await message.answer(f"{confirm}\n\n{status_text}", reply_markup=kb)
