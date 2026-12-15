"""Safety rails for a public deployment: no sample secrets in production,
and the Telegram webhook endpoint stays closed unless webhook mode is
actually configured (otherwise anyone could post a fake Update)."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from dastyar.api import bot_api
from dastyar.config import get_settings
from dastyar.config.settings import Settings


def test_production_refuses_the_sample_secret_key():
    with pytest.raises(ValueError, match="SECRET_KEY"):
        Settings(_env_file=None, environment="production", secret_key="insecure-dev-key")


def test_production_refuses_a_sample_webhook_secret_when_webhook_mode_is_on():
    with pytest.raises(ValueError, match="TELEGRAM_WEBHOOK_SECRET"):
        Settings(_env_file=None, environment="production", secret_key="x" * 64, telegram_webhook_public_url="https://bot.example", telegram_webhook_secret="change-me")


def test_production_starts_with_real_secrets_and_development_keeps_defaults():
    Settings(_env_file=None, environment="production", secret_key="x" * 64)
    Settings(_env_file=None, environment="development")


def _client() -> TestClient:
    app = FastAPI()
    app.include_router(bot_api.router)
    return TestClient(app)


@pytest.mark.parametrize("public_url, secret", [("", "a-real-secret"), ("https://bot.example", "change-me")])
def test_webhook_is_closed_unless_webhook_mode_is_configured(monkeypatch, public_url, secret):
    monkeypatch.setattr(get_settings(), "telegram_webhook_public_url", public_url)
    monkeypatch.setattr(get_settings(), "telegram_webhook_secret", secret)
    resp = _client().post("/bot/webhook", json={"update_id": 1}, headers={"X-Telegram-Bot-Api-Secret-Token": secret})
    assert resp.status_code == 404


def test_webhook_rejects_a_wrong_secret_when_configured(monkeypatch):
    monkeypatch.setattr(get_settings(), "telegram_webhook_public_url", "https://bot.example")
    monkeypatch.setattr(get_settings(), "telegram_webhook_secret", "a-real-secret")
    resp = _client().post("/bot/webhook", json={"update_id": 1}, headers={"X-Telegram-Bot-Api-Secret-Token": "guess"})
    assert resp.status_code == 401
