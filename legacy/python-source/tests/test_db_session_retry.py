"""SQLite's connect-time WAL + busy_timeout PRAGMAs (db/session.py) make a
single writer wait out a lock instead of failing immediately — but under a
real burst (many channel_post updates delivered at once after the bot
reconnects, each opening its own write transaction) that alone wasn't
enough in practice (a real "database is locked" report on a live run).
`flush_with_retry` adds an application-level retry as a second layer.
"""

import asyncio

import pytest
from sqlalchemy.exc import OperationalError

from dastyar.db.session import flush_with_retry


@pytest.fixture(autouse=True)
def _no_real_backoff_delay(monkeypatch):
    """The retries under test are real (tenacity's own scheduling), just
    the wall-clock backoff sleep is skipped — these tests assert on retry
    *counts*, not timing, so there's nothing to lose by not waiting."""
    real_sleep = asyncio.sleep

    async def instant_sleep(_seconds):
        await real_sleep(0)

    monkeypatch.setattr(asyncio, "sleep", instant_sleep)


class _FakeSession:
    def __init__(self, fail_times: int, exc_factory):
        self.fail_times = fail_times
        self.exc_factory = exc_factory
        self.calls = 0

    async def flush(self):
        self.calls += 1
        if self.calls <= self.fail_times:
            raise self.exc_factory()


def _locked_error() -> OperationalError:
    return OperationalError("INSERT INTO transfer_jobs ...", {}, Exception("database is locked"))


def _other_error() -> OperationalError:
    return OperationalError("INSERT INTO transfer_jobs ...", {}, Exception("no such table: transfer_jobs"))


async def test_flush_with_retry_recovers_from_transient_lock():
    session = _FakeSession(fail_times=2, exc_factory=_locked_error)

    await flush_with_retry(session)

    assert session.calls == 3


async def test_flush_with_retry_gives_up_after_exhausting_attempts():
    session = _FakeSession(fail_times=10, exc_factory=_locked_error)

    with pytest.raises(OperationalError, match="database is locked"):
        await flush_with_retry(session)

    assert session.calls == 6  # stop_after_attempt(6)


async def test_flush_with_retry_does_not_retry_unrelated_operational_errors():
    session = _FakeSession(fail_times=1, exc_factory=_other_error)

    with pytest.raises(OperationalError, match="no such table"):
        await flush_with_retry(session)

    assert session.calls == 1  # failed immediately, no retry
