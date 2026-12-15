"""Builds the Persian "what happened" text that goes under each backup zip.

Two sources, both read-only:
  - aggregate row counts from the product database (new users/workspaces,
    admin actions, errors, publishing failures) — never individual tenant
    rows, since this text leaves the server in a Telegram caption;
  - the deployed repo's own git log (reusing
    `dastyar.services.changelog_service`, the same source the product
    bot's "آخرین به‌روزرسانی‌ها" screen already uses), for what actually
    changed in the code during the window.

Never raises: a database or git problem degrades the section to an
"unavailable" note rather than blocking the backup itself from being
sent — a stale-but-delivered backup beats no backup because the summary
couldn't be built.
"""

from __future__ import annotations

import datetime
import logging

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.models.audit import ErrorLog, PlatformAuditLog
from dastyar.models.content import PublishedMessage, PublishingJob
from dastyar.models.enums import JobStatus
from dastyar.models.platform import User, Workspace
from dastyar.services.changelog_service import ChangelogUnavailable, format_jalali, get_recent_changes

logger = logging.getLogger(__name__)

_GIT_LOG_LIMIT = 30
_PERSIAN_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


async def _count_since(session: AsyncSession, model, since: datetime.datetime) -> int:
    result = await session.execute(select(func.count()).select_from(model).where(model.created_at >= since))
    return result.scalar_one()


async def _failed_jobs_since(session: AsyncSession, since: datetime.datetime) -> int:
    result = await session.execute(
        select(func.count()).select_from(PublishingJob).where(
            PublishingJob.created_at >= since, PublishingJob.status == JobStatus.FAILED
        )
    )
    return result.scalar_one()


async def _platform_stats_lines(session: AsyncSession, since: datetime.datetime) -> list[str]:
    try:
        new_users = await _count_since(session, User, since)
        new_workspaces = await _count_since(session, Workspace, since)
        published = await _count_since(session, PublishedMessage, since)
        admin_actions = await _count_since(session, PlatformAuditLog, since)
        errors = await _count_since(session, ErrorLog, since)
        failed_jobs = await _failed_jobs_since(session, since)
    except Exception:
        logger.exception("backup_notifier: could not compute platform stats for summary")
        return ["⚠️ خلاصه‌ی آماری در دسترس نبود (خطا در خواندن دیتابیس)."]

    return [
        f"👤 کاربر جدید: {new_users}",
        f"🏢 ورک‌اسپیس جدید: {new_workspaces}",
        f"📤 پیام منتشرشده: {published}",
        f"🛠 اقدام ادمین پلتفرم: {admin_actions}",
        f"❌ خطای ثبت‌شده: {errors}",
        f"🚫 صف انتشار ناموفق: {failed_jobs}",
    ]


def _git_log_lines(since: datetime.datetime) -> list[str]:
    try:
        entries = get_recent_changes(limit=_GIT_LOG_LIMIT)
    except ChangelogUnavailable:
        return ["⚠️ تاریخچه‌ی گیت در دسترس نبود."]

    in_window = [entry for entry in entries if entry["date"] >= since]
    if not in_window:
        return ["— هیچ کامیت جدیدی در این بازه ثبت نشده."]

    lines = [f"• {entry['subject']}" for entry in in_window]
    if len(in_window) == _GIT_LOG_LIMIT:
        lines.append(f"… و احتمالاً موارد بیشتر (فقط {_GIT_LOG_LIMIT} مورد آخر بررسی شد).")
    return lines


async def build_summary_text(session: AsyncSession, since: datetime.datetime, until: datetime.datetime) -> str:
    stats_lines = await _platform_stats_lines(session, since)
    commit_lines = _git_log_lines(since)

    text = (
        f"🗓 بازه: {format_jalali(since)} تا {format_jalali(until)}\n\n"
        "📊 خلاصه‌ی فعالیت پلتفرم:\n" + "\n".join(stats_lines) + "\n\n"
        "🧾 تغییرات کد در این بازه:\n" + "\n".join(commit_lines)
    )
    # Platform-wide digit convention is Western (0-9) everywhere else, but
    # this report is specifically for the backup bot's two admins — kept
    # local to this function rather than touching `format_jalali` (shared
    # with the product bot's own changelog screen, which stays Western).
    return text.translate(_PERSIAN_DIGITS)
