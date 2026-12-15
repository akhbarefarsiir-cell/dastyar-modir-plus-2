"""`TELEGRAM_API_BASE_URL` lets the bot point at a self-hosted Local Bot
API Server instead of api.telegram.org, to get past the public API's
hard 20MB download cap for bots. Checks `_api_base()` builds a usable
prefix regardless of a trailing slash in the configured value.
"""

import dastyar.integrations.telegram_api as telegram_api


def test_api_base_strips_trailing_slash(monkeypatch):
    settings = telegram_api.get_settings()
    monkeypatch.setattr(settings, "telegram_api_base_url", "http://localhost:8081/")

    assert telegram_api._api_base() == "http://localhost:8081"


def test_api_base_defaults_to_public_api(monkeypatch):
    settings = telegram_api.get_settings()
    monkeypatch.setattr(settings, "telegram_api_base_url", "https://api.telegram.org")

    assert telegram_api._api_base() == "https://api.telegram.org"
