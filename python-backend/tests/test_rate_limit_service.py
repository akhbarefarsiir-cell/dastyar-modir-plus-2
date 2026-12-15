"""`check_rate_limit` (core/rate_limit.py) used to be defined and never
called anywhere — no anti-spam/anti-flood protection actually existed
despite `GlobalSetting.rate_limit_defaults` being seeded with real numbers.
These tests cover the enforcement layer (`services/rate_limit_service.py`)
that now sits on top of it: reads the configured limit, raises
`RateLimited` once it's exceeded, supports "notify once per window" for a
flood-prone caller, and fails OPEN (never blocks real usage) if Redis
itself is unreachable.
"""

import pytest

from dastyar.core.exceptions import RateLimited
from dastyar.services import global_settings_service, rate_limit_service


def _fake_counter():
    counts: dict[tuple[str, str], int] = {}

    async def _check(bucket: str, key: str, limit: int, window_seconds: int) -> bool:
        counts[(bucket, key)] = counts.get((bucket, key), 0) + 1
        return counts[(bucket, key)] <= limit

    return _check


@pytest.mark.asyncio
async def test_enforce_noop_for_unknown_bucket(session):
    await rate_limit_service.enforce(session, "no_such_bucket", "user-1")


@pytest.mark.asyncio
async def test_enforce_raises_once_limit_exceeded(session, monkeypatch):
    await global_settings_service.set_setting(session, "rate_limit_defaults", {"bot_command": {"limit": 2, "window_seconds": 60}})
    monkeypatch.setattr(rate_limit_service, "check_rate_limit", _fake_counter())

    await rate_limit_service.enforce(session, "bot_command", "user-1")
    await rate_limit_service.enforce(session, "bot_command", "user-1")
    with pytest.raises(RateLimited) as exc_info:
        await rate_limit_service.enforce(session, "bot_command", "user-1")
    assert exc_info.value.bucket == "bot_command"
    assert exc_info.value.notify is True


@pytest.mark.asyncio
async def test_enforce_does_not_affect_other_keys(session, monkeypatch):
    await global_settings_service.set_setting(session, "rate_limit_defaults", {"bot_command": {"limit": 1, "window_seconds": 60}})
    monkeypatch.setattr(rate_limit_service, "check_rate_limit", _fake_counter())

    await rate_limit_service.enforce(session, "bot_command", "user-1")
    with pytest.raises(RateLimited):
        await rate_limit_service.enforce(session, "bot_command", "user-1")
    # A different subject (user-2) has its own independent counter.
    await rate_limit_service.enforce(session, "bot_command", "user-2")


@pytest.mark.asyncio
async def test_enforce_notify_once_per_window(session, monkeypatch):
    await global_settings_service.set_setting(session, "rate_limit_defaults", {"bot_command": {"limit": 1, "window_seconds": 60}})
    monkeypatch.setattr(rate_limit_service, "check_rate_limit", _fake_counter())

    await rate_limit_service.enforce(session, "bot_command", "user-1", notify_once=True)

    with pytest.raises(RateLimited) as first:
        await rate_limit_service.enforce(session, "bot_command", "user-1", notify_once=True)
    assert first.value.notify is True

    with pytest.raises(RateLimited) as second:
        await rate_limit_service.enforce(session, "bot_command", "user-1", notify_once=True)
    assert second.value.notify is False


@pytest.mark.asyncio
async def test_enforce_fails_open_when_redis_unreachable(session, monkeypatch):
    await global_settings_service.set_setting(session, "rate_limit_defaults", {"bot_command": {"limit": 1, "window_seconds": 60}})

    async def _broken(*args, **kwargs):
        raise ConnectionError("redis is down")

    monkeypatch.setattr(rate_limit_service, "check_rate_limit", _broken)

    # Must not raise RateLimited — a Redis outage fails open.
    await rate_limit_service.enforce(session, "bot_command", "user-1")
    await rate_limit_service.enforce(session, "bot_command", "user-1")
