"""Backs "📡 مانیتورینگ → آخرین به‌روزرسانی‌های ربات": a list of recent
changes made to the bot, shown to Platform Admins.

Deliberately reads straight from the deployed repo's own `git log` instead
of a new database table an admin (or I) would have to remember to insert
into on every future change:

- Git history is append-only by construction — a commit is never silently
  edited or dropped — so this list can never shrink or lose an entry on
  its own, satisfying "هیچ‌وقت خودبه‌خود حذف یا کم نشه" for free.
- It updates the moment a new commit is deployed, with zero extra code
  path to keep in sync and no migration.
- The running bot process IS a checked-out copy of this repo, so its own
  commit history already has everything asked for: a date+time, a title
  (the commit subject), and the changed files — `REPO_ROOT` is derived
  from this module's own file path rather than a hardcoded server path,
  so this works the same in dev, CI, and production without configuration.
"""

import datetime
import subprocess
from pathlib import Path

import jdatetime

REPO_ROOT = Path(__file__).resolve().parents[2]
_RECORD_SEP = "\x1e"
_FIELD_SEP = "\x1f"
# Same convention as `bot/handlers/direct_content.py`'s schedule picker and
# `bot/handlers/published_messages.py`'s report — every user-facing time in
# this app is shown in Iran Standard Time (UTC+03:30, no DST), never UTC.
_IRAN_OFFSET = datetime.timedelta(hours=3, minutes=30)


class ChangelogUnavailable(Exception):
    """git itself isn't reachable here (missing binary, not a git checkout,
    a shallow clone with no history, ...). Must never crash the Monitoring
    screen — callers show a friendly "unavailable" message instead.
    """


def _run_git(*args: str) -> str:
    try:
        result = subprocess.run(
            ["git", "-C", str(REPO_ROOT), *args],
            capture_output=True, text=True, timeout=10, check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise ChangelogUnavailable(str(exc)) from exc
    if result.returncode != 0:
        raise ChangelogUnavailable(result.stderr.strip() or "git command failed")
    return result.stdout


def format_jalali(value: datetime.datetime) -> str:
    """`git log`'s `%aI` carries the commit author's own timezone offset
    (whatever their machine was set to) — normalized to UTC first so every
    commit converts consistently regardless of who made it, then shifted
    to Iran local time for display (real bug: this used to stop at UTC,
    showing every changelog entry ۳ ساعت و ۳۰ دقیقه behind the actual
    Iran-local time it happened at)."""
    aware = value.astimezone(datetime.timezone.utc) if value.tzinfo else value.replace(tzinfo=datetime.timezone.utc)
    iran_local = aware + _IRAN_OFFSET
    return jdatetime.datetime.fromgregorian(datetime=iran_local).strftime("%Y/%m/%d %H:%M")


def get_recent_changes(*, limit: int = 20, offset: int = 0) -> list[dict]:
    """Most recent commit first (or starting `offset` commits back, for the
    "⏪ موارد قدیمی‌تر" pagination button). Each entry:
    `{"hash": str, "date": datetime, "subject": str, "body": str, "files": list[str]}`
    `subject` is the commit's first line (the Persian title); `body` is
    whatever follows it (the exact description, when the commit has one).

    Two separate `git` calls rather than one combined `--name-only` pass:
    a commit body can itself contain blank lines (multi-paragraph
    descriptions — common in this repo), which makes it impossible to
    tell, from output alone, where the body ends and the changed-file
    list begins. Fetching file lists per-commit via `diff-tree` costs one
    extra process per entry, but `limit` is always small (this is a
    Monitoring screen, not a full log), so it stays fast.
    """
    log_format = f"{_RECORD_SEP}%H{_FIELD_SEP}%aI{_FIELD_SEP}%s{_FIELD_SEP}%b"
    raw = _run_git("log", f"--skip={offset}", f"-n{limit}", f"--pretty=format:{log_format}")

    entries = []
    for chunk in raw.split(_RECORD_SEP):
        if not chunk.strip():
            continue
        commit_hash, iso_date, subject, body = chunk.split(_FIELD_SEP, 3)
        # `--root`: without it, a repo's very first (parent-less) commit
        # shows zero changed files, since diff-tree normally diffs against
        # the parent and a root commit has none.
        files_raw = _run_git("diff-tree", "--no-commit-id", "--name-only", "-r", "--root", commit_hash)
        files = [line for line in files_raw.splitlines() if line]
        entries.append({
            "hash": commit_hash,
            "date": datetime.datetime.fromisoformat(iso_date),
            "subject": subject,
            "body": body.strip("\n"),
            "files": files,
        })
    return entries
