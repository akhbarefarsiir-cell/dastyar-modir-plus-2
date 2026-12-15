"""ENVIRONMENT=production must refuse to run against dev-only fallbacks
(SQLite instead of a real Postgres, in-memory FSM storage instead of
Redis) rather than silently degrading the way local/dev setups do —
this is the explicit "migrate off SQLite/no-Redis for production" ask.
"""

import pytest

from dastyar.bot.session_state import build_storage
from dastyar.config.settings import Settings
from dastyar.db.session import _validate_production_database_url


def test_sqlite_in_production_is_rejected():
    with pytest.raises(RuntimeError, match="production"):
        _validate_production_database_url("sqlite+aiosqlite:///./dev.db", is_production=True)


def test_sqlite_in_development_is_allowed():
    _validate_production_database_url("sqlite+aiosqlite:///./dev.db", is_production=False)


def test_postgres_in_production_is_allowed():
    _validate_production_database_url("postgresql+asyncpg://u:p@host/db", is_production=True)


@pytest.mark.asyncio
async def test_unreachable_redis_falls_back_in_development(monkeypatch):
    monkeypatch.setattr("dastyar.bot.session_state.get_settings", lambda: Settings(environment="development", redis_url="redis://127.0.0.1:1"))
    storage = await build_storage()
    from aiogram.fsm.storage.memory import MemoryStorage
    assert isinstance(storage, MemoryStorage)


@pytest.mark.asyncio
async def test_unreachable_redis_hard_fails_in_production(monkeypatch):
    monkeypatch.setattr("dastyar.bot.session_state.get_settings", lambda: Settings(environment="production", secret_key="x" * 64, redis_url="redis://127.0.0.1:1"))
    with pytest.raises(RuntimeError, match="Redis"):
        await build_storage()
