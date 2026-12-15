import datetime
import uuid

from sqlalchemy import DateTime
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def new_uuid() -> str:
    return str(uuid.uuid4())


def utcnow() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def ensure_aware(value: datetime.datetime | None) -> datetime.datetime | None:
    """SQLite has no native timezone-aware datetime type: a `DateTime
    (timezone=True)` value written as UTC-aware comes back **naive** the
    moment it's loaded by a genuinely fresh query (a new session — e.g.
    the Bot's per-Update `SessionLocal()` — not the same in-memory object
    via the identity map). The app always writes UTC, so a naive value
    read back is always UTC; wrap it before comparing/subtracting against
    a fresh `utcnow()`, or Python raises `TypeError: can't subtract
    offset-naive and offset-aware datetimes`. A no-op under Postgres,
    whose TIMESTAMPTZ round-trips the offset correctly.
    """
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=datetime.timezone.utc)
    return value


class Base(DeclarativeBase):
    """Shared declarative base for every table in the platform.

    Every model gets a UUID primary key (safe to expose in Bot callback_data
    / API responses without leaking sequential counts) and a `created_at`
    column, so audit/ordering queries never need a per-model special case.
    """

    id: Mapped[str] = mapped_column(primary_key=True, default=new_uuid)
    created_at: Mapped[datetime.datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
