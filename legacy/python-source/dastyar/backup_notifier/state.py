"""Local persistence for the backup-notifier bot.

Deliberately a small JSON file, not a table in the product's PostgreSQL
database: this is single-process operational state ("who has started this
bot, when was the last backup sent"), not tenant/product data, so it does
not need an Alembic migration or to live in the schema every workspace
service reasons about. It DOES need to survive container restarts, so the
configured path (`Settings.backup_notifier_state_file`) must point at a
mounted volume in production (see docker-compose.yml's `backup_bot`
service).

Only one process (the backup-notifier bot) ever touches this file, so a
plain read-modify-write guarded by an in-process `asyncio.Lock` is enough
— no cross-process locking is needed.
"""

from __future__ import annotations

import asyncio
import dataclasses
import datetime
import json
import logging
from pathlib import Path

logger = logging.getLogger(__name__)


def _utcnow() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def _parse_dt(value: str | None) -> datetime.datetime | None:
    return datetime.datetime.fromisoformat(value) if value else None


@dataclasses.dataclass
class Subscriber:
    chat_id: int
    started_at: datetime.datetime


class NotifierState:
    """In-memory state mirrored to `path` after every mutation."""

    def __init__(self, path: Path) -> None:
        self._path = path
        self._lock = asyncio.Lock()
        self.subscribers: dict[int, Subscriber] = {}
        self.last_sent_at: datetime.datetime | None = None
        self._load()

    def _load(self) -> None:
        if not self._path.exists():
            return
        try:
            raw = json.loads(self._path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            logger.exception("backup_notifier: could not read state file %s — starting empty", self._path)
            return
        for telegram_id_str, sub in raw.get("subscribers", {}).items():
            self.subscribers[int(telegram_id_str)] = Subscriber(
                chat_id=sub["chat_id"], started_at=_parse_dt(sub["started_at"])
            )
        self.last_sent_at = _parse_dt(raw.get("last_sent_at"))

    def _write(self) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "subscribers": {
                str(telegram_id): {"chat_id": sub.chat_id, "started_at": sub.started_at.isoformat()}
                for telegram_id, sub in self.subscribers.items()
            },
            "last_sent_at": self.last_sent_at.isoformat() if self.last_sent_at else None,
        }
        tmp_path = self._path.with_suffix(".tmp")
        tmp_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp_path.replace(self._path)

    async def register(self, telegram_user_id: int, chat_id: int) -> bool:
        """Record that an allowed admin started the bot. Returns True the
        first time this admin registers, False if they already had (a
        repeat `/start` is a no-op, not a re-registration with a new
        timestamp — the 12h clock should not reset just because someone
        taps /start again).
        """
        async with self._lock:
            if telegram_user_id in self.subscribers:
                return False
            self.subscribers[telegram_user_id] = Subscriber(chat_id=chat_id, started_at=_utcnow())
            self._write()
            return True

    def active_chat_ids(self) -> list[int]:
        return [sub.chat_id for sub in self.subscribers.values()]

    def quorum_reached(self, required_count: int) -> bool:
        return len(self.subscribers) >= required_count

    def window_start(self) -> datetime.datetime:
        """Start of the "what happened" summary window: since the last
        backup, or since the earliest subscriber registered if none was
        ever sent.
        """
        if self.last_sent_at is not None:
            return self.last_sent_at
        starts = [sub.started_at for sub in self.subscribers.values()]
        return min(starts) if starts else _utcnow()

    def is_due(self, interval: datetime.timedelta) -> bool:
        if self.last_sent_at is None:
            return True
        return _utcnow() - self.last_sent_at >= interval

    async def mark_sent(self, when: datetime.datetime | None = None) -> None:
        async with self._lock:
            self.last_sent_at = when or _utcnow()
            self._write()
