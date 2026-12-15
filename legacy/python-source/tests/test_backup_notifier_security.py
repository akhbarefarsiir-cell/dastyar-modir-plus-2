"""The backup-notifier allow-list is loaded from a private environment variable."""

from dastyar.backup_notifier import security


def test_allow_list_is_loaded_from_private_environment(monkeypatch):
    monkeypatch.setenv("BACKUP_NOTIFIER_ALLOWED_TELEGRAM_USER_IDS", "111111, 222222")
    assert security._load_allowed_ids() == frozenset({111111, 222222})


def test_invalid_or_empty_allow_list_denies_everyone(monkeypatch):
    monkeypatch.setenv("BACKUP_NOTIFIER_ALLOWED_TELEGRAM_USER_IDS", "not-an-id, -2,,")
    monkeypatch.setattr(security, "ALLOWED_TELEGRAM_USER_IDS", frozenset())
    assert security._load_allowed_ids() == frozenset()
    assert not security.is_allowed(1)
    assert not security.is_allowed(None)


def test_allowed_id_check_uses_loaded_private_configuration(monkeypatch):
    monkeypatch.setenv("BACKUP_NOTIFIER_ALLOWED_TELEGRAM_USER_IDS", "333333")
    allowed = security._load_allowed_ids()
    assert 333333 in allowed
    assert 444444 not in allowed
