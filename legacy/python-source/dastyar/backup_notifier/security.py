"""Access control for the confidential backup-notifier bot.

The allow-list is configured only through the private environment variable
BACKUP_NOTIFIER_ALLOWED_TELEGRAM_USER_IDS (comma-separated numeric IDs).
No personal Telegram identifiers are stored in this public source tree.

Every handler in bot.py MUST check is_allowed() before doing anything
observable. An empty or invalid allow-list denies access to everyone.
"""

import os


def _load_allowed_ids() -> frozenset[int]:
    raw = os.getenv("BACKUP_NOTIFIER_ALLOWED_TELEGRAM_USER_IDS", "")
    values: set[int] = set()
    for item in raw.split(","):
        item = item.strip()
        if not item:
            continue
        try:
            value = int(item)
        except ValueError:
            continue
        if value > 0:
            values.add(value)
    return frozenset(values)


ALLOWED_TELEGRAM_USER_IDS = _load_allowed_ids()


def is_allowed(telegram_user_id: int | None) -> bool:
    return telegram_user_id is not None and telegram_user_id in ALLOWED_TELEGRAM_USER_IDS
