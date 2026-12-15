"""The bot's half of the report-backup switch (پنل ادمین → 🗄 بکاپ و گزارش).

Sending backups is NOT done by this bot: the server's `backup.py` timer
(`deploy/backup.json`, help/AUTO_BACKUP_REPORT_BOT.md) does it and sends to
@ai_gozaresh_bot. The bot only owns a small JSON switch file in its data
folder that the timer reads, and shows the status file the timer writes
next to it. Contract (skill `bot-standard`):

- `report-backup.json` (written here, atomically):
  `{"enabled": bool, "send_now": "<ISO>", "updated_by": <telegram id>, "updated_at": "<ISO>"}`;
  a missing file means ON.
- `report-backup.status.json` (written by backup.py): `checked_at,
  last_sent_at, last_reason_fa, last_file, ok, error, enabled`.

Deliberately a file, not a GlobalSetting row: the timer runs on the host
outside the bot's database connection and only reads this file.
"""

from __future__ import annotations

import datetime
import json
import logging
import os
from pathlib import Path

from dastyar.config import get_settings

logger = logging.getLogger(__name__)

SWITCH_NAME = "report-backup.json"
STATUS_NAME = "report-backup.status.json"
HELP_PAGE = "help/AUTO_BACKUP_REPORT_BOT.md"


def data_dir() -> Path:
    return Path(get_settings().data_dir)


def _now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def _read_json(path: Path) -> dict | None:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as exc:
        logger.warning("could not read %s: %s", path, exc)
        return None
    return value if isinstance(value, dict) else None


def read_switch(folder: Path | None = None) -> dict:
    """Current switch; a missing or broken file means ON (same rule as backup.py)."""
    folder = folder or data_dir()
    current = _read_json(folder / SWITCH_NAME) or {}
    return {
        "enabled": current.get("enabled", True) is not False,
        "send_now": str(current.get("send_now") or ""),
        "updated_by": current.get("updated_by"),
        "updated_at": current.get("updated_at"),
    }


def _write_atomic(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def set_enabled(enabled: bool, *, updated_by: int, folder: Path | None = None) -> dict:
    """Toggle; keeps the last `send_now` so toggling never re-triggers a send."""
    folder = folder or data_dir()
    current = read_switch(folder)
    payload = {"enabled": bool(enabled), "send_now": current["send_now"], "updated_by": updated_by, "updated_at": _now_iso()}
    _write_atomic(folder / SWITCH_NAME, payload)
    return payload


def request_send_now(*, updated_by: int, folder: Path | None = None) -> dict:
    """"📤 ارسال بکاپ همین حالا": a new `send_now` value makes backup.py send at once."""
    folder = folder or data_dir()
    current = read_switch(folder)
    now = _now_iso()
    payload = {"enabled": current["enabled"], "send_now": now, "updated_by": updated_by, "updated_at": now}
    _write_atomic(folder / SWITCH_NAME, payload)
    return payload


def read_status(folder: Path | None = None) -> dict | None:
    """What backup.py last reported, or None when the server timer never ran."""
    return _read_json((folder or data_dir()) / STATUS_NAME)
