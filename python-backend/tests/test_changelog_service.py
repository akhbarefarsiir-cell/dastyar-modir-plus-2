""""📡 مانیتورینگ → آخرین به‌روزرسانی‌های ربات": the changelog is read
straight from `git log` on the deployed repo (see changelog_service.py's
module docstring for why) rather than a new DB table. These tests build a
throwaway git repo so they never depend on — or get thrown off by — this
project's own real commit history.
"""

import subprocess
from unittest.mock import AsyncMock

import pytest
from aiogram.fsm.context import FSMContext
from aiogram.fsm.storage.base import StorageKey
from aiogram.fsm.storage.memory import MemoryStorage
from aiogram.types import CallbackQuery, Chat
from aiogram.types import Message as TgMessage
from aiogram.types import User as TgUser

from dastyar.bot.handlers.platform_admin import dashboard as padmin_dashboard
from dastyar.services import changelog_service
from tests.test_platform_admin_panel import make_platform_admin


def _git(cwd, *args, env=None):
    subprocess.run(["git", "-C", str(cwd), *args], check=True, capture_output=True, env=env)


@pytest.fixture
def fake_repo(tmp_path, monkeypatch):
    repo = tmp_path / "repo"
    repo.mkdir()
    _git(repo, "init", "-q")
    _git(repo, "config", "user.email", "t@example.com")
    _git(repo, "config", "user.name", "T")

    (repo / "a.py").write_text("a")
    _git(repo, "add", "a.py")
    _git(
        repo, "commit", "-q", "-m", "عنوان اول\n\nپاراگراف اول توضیح.\n\nپاراگراف دوم توضیح.",
        env={"GIT_AUTHOR_DATE": "2026-01-01T10:00:00+00:00", "GIT_COMMITTER_DATE": "2026-01-01T10:00:00+00:00", "PATH": __import__("os").environ["PATH"], "HOME": str(tmp_path)},
    )

    (repo / "b.py").write_text("b")
    (repo / "a.py").write_text("a2")
    _git(repo, "add", "-A")
    _git(
        repo, "commit", "-q", "-m", "عنوان دوم بدون توضیح",
        env={"GIT_AUTHOR_DATE": "2026-01-02T11:30:00+00:00", "GIT_COMMITTER_DATE": "2026-01-02T11:30:00+00:00", "PATH": __import__("os").environ["PATH"], "HOME": str(tmp_path)},
    )

    monkeypatch.setattr(changelog_service, "REPO_ROOT", repo)
    return repo


def test_parses_multi_paragraph_body_and_files_correctly(fake_repo):
    entries = changelog_service.get_recent_changes(limit=10)

    assert len(entries) == 2
    newest, oldest = entries
    assert newest["subject"] == "عنوان دوم بدون توضیح"
    assert newest["body"] == ""
    assert sorted(newest["files"]) == ["a.py", "b.py"]

    assert oldest["subject"] == "عنوان اول"
    assert oldest["body"] == "پاراگراف اول توضیح.\n\nپاراگراف دوم توضیح."
    assert oldest["files"] == ["a.py"]


def test_offset_skips_the_newest_commits(fake_repo):
    entries = changelog_service.get_recent_changes(limit=10, offset=1)
    assert len(entries) == 1
    assert entries[0]["subject"] == "عنوان اول"


def test_format_jalali_converts_gregorian_correctly(fake_repo):
    """Real production bug: this used to stop at UTC instead of shifting to
    Iran local time (+03:30), showing every changelog entry several hours
    behind when it actually happened.
    """
    entries = changelog_service.get_recent_changes(limit=1)
    # 2026-01-02T11:30:00+00:00 UTC -> 2026-01-02T15:00 Iran local time,
    # which is 1404-10-12 Jalali (no day rollover from the +03:30 shift).
    assert changelog_service.format_jalali(entries[0]["date"]) == "1404/10/12 15:00"


def test_format_jalali_rolls_the_calendar_day_forward_past_midnight_iran_time(fake_repo, monkeypatch):
    """A commit made late UTC evening can land on the *next* Iran-local
    calendar day — the naive "just format the UTC value" bug wouldn't ever
    show this, since it never crossed the +03:30 boundary at all.
    """
    import datetime

    utc_value = datetime.datetime(2026, 1, 2, 21, 0, tzinfo=datetime.timezone.utc)  # 00:30 Iran-local on Jan 3
    assert changelog_service.format_jalali(utc_value) == "1404/10/13 00:30"


def test_unavailable_when_repo_root_is_not_a_git_checkout(tmp_path, monkeypatch):
    not_a_repo = tmp_path / "not_a_repo"
    not_a_repo.mkdir()
    monkeypatch.setattr(changelog_service, "REPO_ROOT", not_a_repo)

    with pytest.raises(changelog_service.ChangelogUnavailable):
        changelog_service.get_recent_changes()


# --- the Monitoring handler built on top of it ---

def _message(user_id: int) -> TgMessage:
    return TgMessage(message_id=1, date=0, chat=Chat(id=user_id, type="private"), from_user=TgUser(id=user_id, is_bot=False, first_name="T"))


def _callback(user_id: int, data: str) -> CallbackQuery:
    return CallbackQuery(id="1", from_user=TgUser(id=user_id, is_bot=False, first_name="T"), chat_instance="x", data=data, message=_message(user_id))


async def _fsm(user_id: int) -> FSMContext:
    return FSMContext(storage=MemoryStorage(), key=StorageKey(bot_id=1, chat_id=user_id, user_id=user_id))


def _buttons(markup):
    return {b.callback_data for row in markup.inline_keyboard for b in row}


@pytest.mark.asyncio
async def test_changelog_screen_shows_entries_and_no_older_button_when_exhausted(session, monkeypatch, fake_repo):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)

    admin_user = await make_platform_admin(session, telegram_user_id=9701)
    state = await _fsm(admin_user.telegram_user_id)
    await padmin_dashboard.on_monitor_changelog(_callback(admin_user.telegram_user_id, "padmin:monitor_changelog:0"), session, state)

    text = answer_mock.await_args.args[0]
    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "عنوان اول" in text
    assert "عنوان دوم بدون توضیح" in text
    assert "a.py" in text
    assert "padmin:monitoring" in _buttons(markup)
    assert not any(cb.startswith("padmin:monitor_changelog:") for cb in _buttons(markup))


@pytest.mark.asyncio
async def test_changelog_screen_shows_older_button_when_more_remain(session, monkeypatch, fake_repo):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(padmin_dashboard, "_CHANGELOG_PAGE_SIZE", 1)

    admin_user = await make_platform_admin(session, telegram_user_id=9702)
    state = await _fsm(admin_user.telegram_user_id)
    await padmin_dashboard.on_monitor_changelog(_callback(admin_user.telegram_user_id, "padmin:monitor_changelog:0"), session, state)

    markup = answer_mock.await_args.kwargs["reply_markup"]
    assert "padmin:monitor_changelog:1" in _buttons(markup)


@pytest.mark.asyncio
async def test_changelog_screen_escapes_html_unsafe_commit_text(session, monkeypatch, tmp_path):
    """Real production bug: a commit's own trailer
    (`Co-Authored-By: ... <noreply@anthropic.com>`) contains a bare
    `<...>` — sent as-is with `parse_mode="HTML"`, Telegram's parser reads
    it as an unsupported start tag and rejects the WHOLE message
    (`TelegramBadRequest: can't parse entities`), so the "آخرین
    به‌روزرسانی‌ها" screen never rendered at all. Every dynamic piece of a
    changelog entry must be HTML-escaped before being sent.
    """
    repo = tmp_path / "repo"
    repo.mkdir()
    _git(repo, "init", "-q")
    _git(repo, "config", "user.email", "t@example.com")
    _git(repo, "config", "user.name", "T")
    (repo / "a.py").write_text("a")
    _git(repo, "add", "a.py")
    env = {"GIT_AUTHOR_DATE": "2026-01-01T10:00:00+00:00", "GIT_COMMITTER_DATE": "2026-01-01T10:00:00+00:00", "PATH": __import__("os").environ["PATH"], "HOME": str(tmp_path)}
    _git(repo, "commit", "-q", "-m", "رفع باگ ورودی <script>\n\nCo-Authored-By: Claude <noreply@anthropic.com>", env=env)
    monkeypatch.setattr(changelog_service, "REPO_ROOT", repo)

    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    admin_user = await make_platform_admin(session, telegram_user_id=9704)
    state = await _fsm(admin_user.telegram_user_id)

    await padmin_dashboard.on_monitor_changelog(_callback(admin_user.telegram_user_id, "padmin:monitor_changelog:0"), session, state)

    text = answer_mock.await_args.args[0]
    assert "<script>" not in text
    assert "<noreply@anthropic.com>" not in text
    assert "&lt;script&gt;" in text
    assert "&lt;noreply@anthropic.com&gt;" in text


@pytest.mark.asyncio
async def test_changelog_screen_falls_back_gracefully_when_git_unavailable(session, monkeypatch, tmp_path):
    answer_mock = AsyncMock()
    monkeypatch.setattr(TgMessage, "answer", answer_mock)
    monkeypatch.setattr(changelog_service, "REPO_ROOT", tmp_path / "nope")

    admin_user = await make_platform_admin(session, telegram_user_id=9703)
    state = await _fsm(admin_user.telegram_user_id)
    await padmin_dashboard.on_monitor_changelog(_callback(admin_user.telegram_user_id, "padmin:monitor_changelog:0"), session, state)

    text = answer_mock.await_args.args[0]
    assert "در دسترس نیست" in text or "git" in text.lower()
