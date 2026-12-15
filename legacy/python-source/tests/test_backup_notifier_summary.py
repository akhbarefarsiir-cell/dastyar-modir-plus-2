import datetime

import pytest

from dastyar.backup_notifier import summary as summary_module
from dastyar.models.audit import ErrorLog
from dastyar.models.enums import AuditScope
from dastyar.models.platform import User


@pytest.mark.asyncio
async def test_summary_counts_only_rows_inside_the_window(session, monkeypatch):
    monkeypatch.setattr(summary_module, "get_recent_changes", lambda limit: [])

    now = datetime.datetime.now(datetime.timezone.utc)
    since = now - datetime.timedelta(hours=12)

    inside_user = User(telegram_user_id=111, created_at=now - datetime.timedelta(hours=1))
    outside_user = User(telegram_user_id=222, created_at=now - datetime.timedelta(hours=20))
    session.add_all([inside_user, outside_user])
    await session.flush()

    error_inside = ErrorLog(scope=AuditScope.PLATFORM, source="test", message="boom", created_at=now - datetime.timedelta(minutes=5))
    session.add(error_inside)
    await session.flush()

    text = await summary_module.build_summary_text(session, since, now)

    assert "👤 کاربر جدید: ۱" in text
    assert "❌ خطای ثبت‌شده: ۱" in text
    assert not any(ch.isdigit() and ch in "0123456789" for ch in text)  # no Western digits anywhere in the report


@pytest.mark.asyncio
async def test_summary_includes_git_commits_from_the_window(session, monkeypatch):
    now = datetime.datetime.now(datetime.timezone.utc)
    since = now - datetime.timedelta(hours=12)

    monkeypatch.setattr(
        summary_module,
        "get_recent_changes",
        lambda limit: [
            {"subject": "افزودن قابلیت جدید", "date": now - datetime.timedelta(hours=1)},
            {"subject": "کامیت قدیمی خارج از بازه", "date": now - datetime.timedelta(hours=20)},
        ],
    )

    text = await summary_module.build_summary_text(session, since, now)

    assert "افزودن قابلیت جدید" in text
    assert "کامیت قدیمی خارج از بازه" not in text


@pytest.mark.asyncio
async def test_summary_date_range_uses_persian_digits(session, monkeypatch):
    monkeypatch.setattr(summary_module, "get_recent_changes", lambda limit: [])

    now = datetime.datetime(2026, 9, 3, 12, 52, tzinfo=datetime.timezone.utc)
    since = now - datetime.timedelta(hours=12)

    text = await summary_module.build_summary_text(session, since, now)

    assert "🗓 بازه:" in text
    range_line = next(line for line in text.splitlines() if line.startswith("🗓"))
    assert not any(ch in "0123456789" for ch in range_line)  # the jalali date itself must be Persian digits too


@pytest.mark.asyncio
async def test_summary_never_raises_when_git_log_is_unavailable(session, monkeypatch):
    def _raise(limit):
        raise summary_module.ChangelogUnavailable("no git here")

    monkeypatch.setattr(summary_module, "get_recent_changes", _raise)

    now = datetime.datetime.now(datetime.timezone.utc)
    text = await summary_module.build_summary_text(session, now - datetime.timedelta(hours=12), now)

    assert "در دسترس نبود" in text
