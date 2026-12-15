import datetime
import html

from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.bot.handlers.common import BotEvent, reply
from dastyar.bot.handlers.platform_admin.common import resolve_platform_ctx
from dastyar.bot.keyboards import back_button
from dastyar.i18n import all_variants, t
from dastyar.services import changelog_service, monitoring_service, platform_stats_service, server_resource_service

router = Router(name="platform_admin_dashboard")


async def on_dashboard(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    stats = await platform_stats_service.get_dashboard(session, ctx)

    text = f"📊 <b>{t('padmin.dashboard_title', ctx.language)}</b>\n\n" + t(
        "padmin.dashboard_body", ctx.language,
        users_total=stats["users"]["total"], users_active=stats["users"]["active"],
        users_inactive=stats["users"]["inactive"], users_suspended=stats["users"]["suspended"],
        users_subscribed=stats["users"]["subscribed"],
        near_expiry=stats["subscriptions"]["near_expiry"], expired=stats["subscriptions"]["expired"],
        payments_total=stats["payments"]["total"], payments_pending=stats["payments"]["pending_review"],
        workspaces_total=stats["workspaces"]["total"], workspaces_channels=stats["workspaces"]["channels"],
        publications=stats["activity"]["publications"],
        recent_errors=stats["activity"]["recent_errors"],
    )
    await reply(event, text, parse_mode="HTML", reply_markup=back_button("padmin:home", ctx.language))


router.callback_query(lambda c: c.data == "padmin:dashboard")(on_dashboard)
router.message(F.text.in_(all_variants("padmin.menu.dashboard")))(on_dashboard)


# ============================= Monitoring =============================
# Three focused reports rather than one dump: user activity (who's doing
# what), overall bot status (is everything actually up, and what's been
# failing), and server resources (is the host itself running out of
# room). Every count/sample here reads real data — nothing simulated.

async def on_monitoring(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    ctx.require_permission("monitoring.queue")
    kb = InlineKeyboardMarkup(inline_keyboard=[
        [InlineKeyboardButton(text=t("padmin.monitor_users_button", ctx.language), callback_data="padmin:monitor_users")],
        [InlineKeyboardButton(text=t("padmin.monitor_status_button", ctx.language), callback_data="padmin:monitor_status")],
        [InlineKeyboardButton(text=t("padmin.monitor_disk_button", ctx.language), callback_data="padmin:monitor_disk")],
        [InlineKeyboardButton(text=t("padmin.monitor_changelog_button", ctx.language), callback_data="padmin:monitor_changelog:0")],
        [InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:home")],
    ])
    await reply(event, t("padmin.monitoring_menu_title", ctx.language), reply_markup=kb)


router.callback_query(lambda c: c.data == "padmin:monitoring")(on_monitoring)
router.message(F.text.in_(all_variants("padmin.menu.monitoring")))(on_monitoring)


def _format_datetime(value: datetime.datetime) -> str:
    return value.strftime("%Y-%m-%d %H:%M")


@router.callback_query(lambda c: c.data == "padmin:monitor_users")
async def on_monitor_users(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    report = await platform_stats_service.get_user_activity_report(session, ctx)

    feed_lines = [
        f"• {_format_datetime(item['created_at'])} — {item['actor']} — {item['action']} ({item['workspace_name']})"
        for item in report["recent_activity"]
    ]
    feed_text = "\n".join(feed_lines) if feed_lines else t("padmin.monitor_no_activity", ctx.language)

    text = f"👥 <b>{t('padmin.monitor_users_title', ctx.language)}</b>\n\n" + t(
        "padmin.monitor_users_body", ctx.language,
        new_users_24h=report["new_users"]["last_24h"], new_users_7d=report["new_users"]["last_7d"],
        new_workspaces_24h=report["new_workspaces"]["last_24h"], new_workspaces_7d=report["new_workspaces"]["last_7d"],
        payments_24h=report["payments_last_24h"], publications_24h=report["publications_last_24h"],
        feed=feed_text,
    )
    await reply(event, text, parse_mode="HTML", reply_markup=back_button("padmin:monitoring", ctx.language))


@router.callback_query(lambda c: c.data == "padmin:monitor_status")
async def on_monitor_status(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    ctx.require_permission("monitoring.queue")
    report = await monitoring_service.get_bot_status_report(session)

    queues_text = ", ".join(f"{queue}: {statuses}" for queue, statuses in report["queues"].items()) or "-"
    errors_text = "\n".join(
        f"• {_format_datetime(err.created_at)} [{err.source}] {err.message}" for err in report["recent_errors"]
    ) or t("padmin.monitor_no_errors", ctx.language)
    failed_jobs_text = "\n".join(
        f"• {_format_datetime(job.created_at)} — {(job.last_error or '')[:200]}" for job in report["recent_failed_jobs"]
    ) or t("padmin.monitor_no_failed_jobs", ctx.language)

    text = f"🤖 <b>{t('padmin.monitor_status_title', ctx.language)}</b>\n\n" + t(
        "padmin.monitor_status_body", ctx.language,
        database=report["database"]["status"], redis=report["redis"]["status"], queues=queues_text,
        recent_errors=errors_text, recent_failed_jobs=failed_jobs_text,
    )
    await reply(event, text, parse_mode="HTML", reply_markup=back_button("padmin:monitoring", ctx.language))


@router.callback_query(lambda c: c.data == "padmin:monitor_disk")
async def on_monitor_disk(event: BotEvent, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, event.from_user.id, state)
    ctx.require_permission("monitoring.queue")
    report = await server_resource_service.get_server_resource_report(session)

    disk, mem, load, db = report["disk"], report["memory"], report["load_average"], report["database"]
    unavailable = t("padmin.monitor_unavailable", ctx.language)

    text = f"💾 <b>{t('padmin.monitor_disk_title', ctx.language)}</b>\n\n" + t(
        "padmin.monitor_disk_body", ctx.language,
        disk_used=disk.get("percent_used", unavailable), disk_used_gb=disk.get("used_gb", unavailable), disk_total_gb=disk.get("total_gb", unavailable), disk_free_gb=disk.get("free_gb", unavailable),
        mem_used=mem.get("percent_used", unavailable), mem_used_mb=mem.get("used_mb", unavailable), mem_total_mb=mem.get("total_mb", unavailable),
        load1=load.get("1min", unavailable), load5=load.get("5min", unavailable), load15=load.get("15min", unavailable),
        db_size=f"{db['size_mb']} MB" if "size_mb" in db else unavailable,
    )
    await reply(event, text, parse_mode="HTML", reply_markup=back_button("padmin:monitoring", ctx.language))


_CHANGELOG_PAGE_SIZE = 6
_CHANGELOG_MAX_FILES_SHOWN = 5
_CHANGELOG_DESCRIPTION_CHARS = 220


def _format_changelog_entry(entry: dict, lang: str) -> str:
    """The final text is sent with `parse_mode="HTML"` (for the `<b>` title
    above the entry list) — every piece of this entry ultimately comes from
    a commit subject/body/file path, which is free-form text nobody
    reviews for Telegram-HTML-safety (e.g. this very codebase's own commit
    trailer, `Co-Authored-By: ... <noreply@anthropic.com>`, contains a
    bare `<...>` that Telegram's HTML parser reads as an unsupported start
    tag and rejects the WHOLE message for). Every dynamic value must be
    HTML-escaped before going into the template; only the literal `<b>`
    added by the caller stays real markup.
    """
    description = ""
    if entry["body"]:
        excerpt = entry["body"][:_CHANGELOG_DESCRIPTION_CHARS]
        if len(entry["body"]) > _CHANGELOG_DESCRIPTION_CHARS:
            excerpt += "…"
        description = t("padmin.monitor_changelog_description", lang, text=html.escape(excerpt))

    files = entry["files"]
    shown_files = ", ".join(html.escape(f) for f in files[:_CHANGELOG_MAX_FILES_SHOWN])
    if len(files) > _CHANGELOG_MAX_FILES_SHOWN:
        shown_files += t("padmin.monitor_changelog_more_files", lang, count=len(files) - _CHANGELOG_MAX_FILES_SHOWN)
    elif not files:
        shown_files = "—"

    return t(
        "padmin.monitor_changelog_entry", lang,
        date=changelog_service.format_jalali(entry["date"]), subject=html.escape(entry["subject"]),
        description=description, files=shown_files,
    )


@router.callback_query(lambda c: c.data.startswith("padmin:monitor_changelog:"))
async def on_monitor_changelog(callback: CallbackQuery, session: AsyncSession, state: FSMContext) -> None:
    ctx = await resolve_platform_ctx(session, callback.from_user.id, state)
    ctx.require_permission("monitoring.queue")
    offset = int(callback.data.split(":", 2)[2])

    try:
        # Fetch one extra entry to know whether an "older" page exists,
        # without a second git call just to check.
        entries = changelog_service.get_recent_changes(limit=_CHANGELOG_PAGE_SIZE + 1, offset=offset)
    except changelog_service.ChangelogUnavailable:
        await callback.message.answer(t("padmin.monitor_changelog_unavailable", ctx.language), reply_markup=back_button("padmin:monitoring", ctx.language))
        return

    has_more = len(entries) > _CHANGELOG_PAGE_SIZE
    entries = entries[:_CHANGELOG_PAGE_SIZE]

    if not entries:
        await callback.message.answer(t("padmin.monitor_changelog_empty", ctx.language), reply_markup=back_button("padmin:monitoring", ctx.language))
        return

    body = "\n\n".join(_format_changelog_entry(e, ctx.language) for e in entries)
    text = f"<b>{t('padmin.monitor_changelog_title', ctx.language)}</b>\n{t('padmin.monitor_changelog_intro', ctx.language)}\n\n{body}"

    rows = []
    if has_more:
        rows.append([InlineKeyboardButton(text=t("padmin.monitor_changelog_more_button", ctx.language), callback_data=f"padmin:monitor_changelog:{offset + _CHANGELOG_PAGE_SIZE}")])
    rows.append([InlineKeyboardButton(text=t("common.back", ctx.language), callback_data="padmin:monitoring")])
    await callback.message.answer(text, parse_mode="HTML", reply_markup=InlineKeyboardMarkup(inline_keyboard=rows))
