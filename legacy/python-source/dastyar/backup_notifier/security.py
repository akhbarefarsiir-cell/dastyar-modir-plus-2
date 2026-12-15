"""Access control for the confidential backup-notifier bot.

This allow-list is intentionally independent from `dastyar.bootstrap`'s
`GUARANTEED_SUPER_ADMIN_TELEGRAM_IDS` (which seeds the *product* bot's
`PlatformAdmin` table and is editable afterwards from inside that bot's
admin panel). Deliberately duplicated, not imported: who can pull a full
source-code archive of the server must never change as a side effect of
someone editing admin roles in the other bot's panel. Changing this list
is itself a security-sensitive action and should be done here, on
purpose, by touching this file.

Every handler in `bot.py` MUST check `is_allowed()` before doing anything
observable (registering a subscriber, replying, sending a file). Anyone
else — even if they send `/start` — gets silently ignored: no reply, no
error, nothing that would confirm this bot exists or does anything.
"""

ALLOWED_TELEGRAM_USER_IDS: frozenset[int] = frozenset({72298130, 6429828952})


def is_allowed(telegram_user_id: int | None) -> bool:
    return telegram_user_id is not None and telegram_user_id in ALLOWED_TELEGRAM_USER_IDS
