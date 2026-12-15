from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import event
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from tenacity import retry, retry_if_exception, stop_after_attempt, wait_exponential

from dastyar.config import get_settings

settings = get_settings()


def _validate_production_database_url(database_url: str, *, is_production: bool) -> None:
    """SQLite is a single-file, single-writer database meant for local/dev
    use only (see the PRAGMA block below for exactly what that costs even
    with the WAL+busy_timeout workaround). A production deploy
    (ENVIRONMENT=production) must be pointed at a real PostgreSQL instance
    via DATABASE_URL — refusing to start here beats silently running
    production traffic against a database that can't actually handle
    concurrent writers.
    """
    if is_production and database_url.startswith("sqlite"):
        raise RuntimeError(
            "ENVIRONMENT=production است اما DATABASE_URL هنوز روی SQLite تنظیم شده.\n"
            "برای اجرای واقعی، یک PostgreSQL واقعی لازم است — در فایل .env مقدار زیر را تنظیم کنید:\n"
            "DATABASE_URL=postgresql+asyncpg://<user>:<pass>@<host>:5432/<db>\n"
            "(برای راه‌اندازی سریع با Docker Compose، سرویس postgres در docker-compose.yml همین حالا آماده است.)"
        )


_validate_production_database_url(settings.database_url, is_production=settings.is_production)

engine = create_async_engine(settings.database_url, pool_pre_ping=True, future=True)

if settings.database_url.startswith("sqlite"):
    # SQLite allows only one writer at a time; the Bot opens a brand new
    # session per Telegram update (bot/middlewares.py) and several updates
    # can arrive within milliseconds of each other (an album, a burst of
    # channel posts) — each is its own write transaction. Without a
    # busy_timeout, a second writer hitting a lock the first hasn't
    # released yet fails immediately with "database is locked" instead of
    # just waiting the (usually well under a second) moment for it to
    # clear. WAL mode also lets readers proceed without waiting on a
    # writer at all, further cutting how often this can happen. Neither
    # applies to Postgres, which handles concurrent writers natively.
    @event.listens_for(engine.sync_engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=30000")
        cursor.close()

SessionLocal = async_sessionmaker(bind=engine, expire_on_commit=False, class_=AsyncSession)


async def get_session() -> AsyncIterator[AsyncSession]:
    """FastAPI/aiogram dependency: one session per request/update."""
    async with SessionLocal() as session:
        yield session


def _is_sqlite_locked(exc: BaseException) -> bool:
    return isinstance(exc, OperationalError) and "database is locked" in str(exc).lower()


@retry(
    reraise=True,
    stop=stop_after_attempt(6),
    wait=wait_exponential(multiplier=0.2, min=0.2, max=5),
    retry=retry_if_exception(_is_sqlite_locked),
)
async def flush_with_retry(session: AsyncSession) -> None:
    """`session.flush()` with a bounded retry for SQLite's "database is
    locked". The connect-time PRAGMAs above (WAL + busy_timeout) already
    make SQLite itself wait out a lock instead of failing immediately —
    but a burst of many updates landing at once (e.g. a backlog Telegram
    delivers all together right after the bot reconnects, each opening
    its own write transaction) can still occasionally lose that race in
    practice. This adds one more layer above the DB-level one so a single
    unlucky writer retries instead of dropping the message outright. A
    no-op passthrough on Postgres — `_is_sqlite_locked` never matches its
    errors, since Postgres handles concurrent writers natively and never
    raises this particular message.
    """
    await session.flush()


@asynccontextmanager
async def session_scope() -> AsyncIterator[AsyncSession]:
    """Explicit transaction scope for worker jobs and scripts."""
    async with SessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
