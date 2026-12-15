"""The backup-notifier bot must never do anything observable for anyone
outside its fixed two-admin allow-list (see dastyar/backup_notifier/security.py's
own docstring for why this is a separate, hard-coded list rather than a
read of the product bot's PlatformAdmin table).
"""

from dastyar.backup_notifier.security import ALLOWED_TELEGRAM_USER_IDS, is_allowed


def test_the_two_configured_super_admins_are_allowed():
    assert ALLOWED_TELEGRAM_USER_IDS == frozenset({72298130, 6429828952})
    for telegram_id in ALLOWED_TELEGRAM_USER_IDS:
        assert is_allowed(telegram_id)


def test_a_random_or_unauthenticated_sender_is_never_allowed():
    assert not is_allowed(1)
    assert not is_allowed(123456789)
    assert not is_allowed(None)
