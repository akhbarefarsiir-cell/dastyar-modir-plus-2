"""پنل ادمین → 🗄 بکاپ و گزارش (super admins only).

The switch for the server-side backup timer that sends this bot's backup to
@ai_gozaresh_bot (`services/report_backup_switch.py` has the file contract).
The bot never sends a backup itself and never holds the report bot token.
"""

import datetime
import html

from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, reply
from dastyar.bot.handlers.platform_admin.common import resolve_platform_ctx
from dastyar.core.exceptions import PermissionDenied
from dastyar.core.tenant import PlatformContext
from dastyar.i18n import all_variants, t
from dastyar.services import audit_service, report_backup_switch
from dastyar.services.changelog_service import format_jalali

router = Router(name="platform_admin_report_backup")

SUPER_ADMIN_ROLE = "super_admin"


def format_iso(value) -> str:
    """ISO time from backup.py → Jalali, Tehran time; unparsable → shown as is."""
    if not value:
        return "—"
    try:
        return format_jalali(datetime.datetime.fromisoformat(str(value)))
    except ValueError:
        return str(value)


def status_text(lang: str, status: dict | None) -> str:
    if not status:
        return t("rb.status_missing", lang, page=report_backup_switch.HELP_PAGE)
    checked = format_iso(status.get("checked_at"))
    if status.get("ok") is False:
        return t("rb.status_error", lang, error=html.escape(str(status.get("error") or "—")), checked=checked)
    if not status.get("last_sent_at"):
        return t("rb.status_never", lang, checked=checked)
    return t(
        "rb.status_ok", lang,
        last=format_iso(status.get("last_sent_at")),
        reason=html.escape(str(status.get("last_reason_fa") or "—")),
        checked=checked,
    )


def _render(lang: str) -> tuple[str, InlineKeyboardMarkup]:
    switch = report_backup_switch.read_switch()
    enabled = switch["enabled"]
    text = t(
        "rb.title", lang,
        state=t("rb.state_on" if enabled else "rb.state_off", lang),
        status=status_text(lang, report_backup_switch.read_status()),
    )
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("rb.toggle_on" if enabled else "rb.toggle_off", lang), callback_data="padmin:rb_toggle")],
        [InlineKeyboardButton(text=t("rb.send_now", lang), callback_data="padmin:rb_send_now")],
        [InlineKeyboardButton(text=t("common.back", lang), callback_data="padmin:home")],
    ])
    return text, kb


async def _super_admin_ctx(session: AsyncSession, telegram_user_id: int, state: FSMContext) -> PlatformContext:
    ctx = await resolve_platform_ctx(session, telegram_user_id, state)
    if ctx.role_key != SUPER_ADMIN_ROLE:
        raise PermissionDenied(SUPER_ADMIN_ROLE)
    return ctx


async def on_report_backup_menu(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await _super_admin_ctx(session, event.from_user.id, state)
    text, kb = _render(ctx.language)
    await reply(event, text, reply_markup=kb, parse_mode="HTML")


router.callback_query(lambda c: c.data == "padmin:report_backup")(on_report_backup_menu)
router.message(F.text.in_(all_variants("padmin.menu.report_backup")))(on_report_backup_menu)


@router.callback_query(lambda c: c.data == "padmin:rb_toggle")
async def on_report_backup_toggle(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await _super_admin_ctx(session, callback.from_user.id, state)
    enabled = not report_backup_switch.read_switch()["enabled"]
    try:
        report_backup_switch.set_enabled(enabled, updated_by=callback.from_user.id)
    except OSError as exc:
        await callback.answer(t("rb.write_failed", ctx.language, error=exc), show_alert=True)
        return
    await audit_service.log_platform_action(
        session, platform_admin_id=ctx.platform_admin_id, action="report_backup.toggle",
        target_type="report_backup", meta={"enabled": enabled},
    )
    await callback.answer(t("rb.toggled_on" if enabled else "rb.toggled_off", ctx.language))
    text, kb = _render(ctx.language)
    await reply(callback, text, reply_markup=kb, parse_mode="HTML")


@router.callback_query(lambda c: c.data == "padmin:rb_send_now")
async def on_report_backup_send_now(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await _super_admin_ctx(session, callback.from_user.id, state)
    try:
        report_backup_switch.request_send_now(updated_by=callback.from_user.id)
    except OSError as exc:
        await callback.answer(t("rb.write_failed", ctx.language, error=exc), show_alert=True)
        return
    await audit_service.log_platform_action(
        session, platform_admin_id=ctx.platform_admin_id, action="report_backup.send_now", target_type="report_backup",
    )
    await callback.answer(t("rb.send_now_queued", ctx.language), show_alert=True)
    text, kb = _render(ctx.language)
    await reply(callback, text, reply_markup=kb, parse_mode="HTML")
