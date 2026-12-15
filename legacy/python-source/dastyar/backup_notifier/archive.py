"""Builds the zip archive sent by the backup-notifier bot.

Zips the ENTIRE project tree with no exclusions — `.git`, `venv`/
`__pycache__`, `backups/` (Postgres dumps), and `.env` (secrets) are all
included. This is a deliberate choice, not an oversight: `.env` holds
`SECRET_KEY`, the database password, and both bot tokens, and a `venv`
directory can be large — both trade-offs (secrets travel through this
bot's chat; the archive can be large) were explicitly confirmed by the
platform owner, who also confirmed this deployment sends large files fine
today (Telegram's public Bot API sendDocument limit is 50MB — a Local Bot
API Server, already supported via `TELEGRAM_API_BASE_URL`, raises that to
2000MB; see that setting's docstring in `dastyar/config/settings.py`). If
this ever runs against the plain public API with a multi-GB repo
checkout, sending will fail with a "file too large" error from Telegram
itself — that's a Telegram-side limit, not something to work around here.

`dest_path` must not be inside `source_dir` (cycle.py always builds it in
a separate `tempfile.TemporaryDirectory()`) — zipping while writing into
the same tree would corrupt or infinitely grow the archive.
"""

from __future__ import annotations

import zipfile
from pathlib import Path


def build_backup_zip(source_dir: Path, dest_path: Path) -> Path:
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(dest_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(source_dir.rglob("*")):
            if path.is_dir():
                continue
            zf.write(path, arcname=str(path.relative_to(source_dir)))
    return dest_path
