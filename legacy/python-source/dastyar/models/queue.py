import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, JSON, String
from sqlalchemy.orm import Mapped, mapped_column

from dastyar.db.base import Base
from dastyar.models.enums import JobStatus


class QueueJobRecord(Base):
    """Bookkeeping row mirrored alongside every job pushed to the Redis/arq
    queue (section 39-40). The queue itself is Redis — this table exists so
    the Monitoring dashboard and Platform Audit trail can show queue depth
    and dead-lettered jobs without reading Redis internals directly.
    """

    __tablename__ = "queue_jobs"

    queue_name: Mapped[str] = mapped_column(String(64), index=True)
    job_type: Mapped[str] = mapped_column(String(64))
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[JobStatus] = mapped_column(default=JobStatus.PENDING)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, default=5)
    run_at: Mapped[datetime.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    workspace_id: Mapped[str | None] = mapped_column(ForeignKey("workspaces.id"), nullable=True, index=True)
