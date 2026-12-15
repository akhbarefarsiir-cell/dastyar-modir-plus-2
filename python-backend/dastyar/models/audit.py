import datetime

from sqlalchemy import DateTime, ForeignKey, JSON, String
from sqlalchemy.orm import Mapped, mapped_column

from dastyar.db.base import Base
from dastyar.models.enums import AuditScope


class PlatformAuditLog(Base):
    """Immutable trail of every Platform Admin action (section 44). No
    service in the codebase issues a DELETE against this table — only a
    dedicated, Super-Admin-gated maintenance path could, and none exists
    today, satisfying "not deletable by regular admins".
    """

    __tablename__ = "platform_audit_logs"

    platform_admin_id: Mapped[str] = mapped_column(ForeignKey("platform_admins.id"), index=True)
    action: Mapped[str] = mapped_column(String(128))
    target_type: Mapped[str] = mapped_column(String(64))
    target_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    meta: Mapped[dict] = mapped_column(JSON, default=dict)


class WorkspaceAuditLog(Base):
    __tablename__ = "workspace_audit_logs"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    actor_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(128))
    target_type: Mapped[str] = mapped_column(String(64))
    target_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    meta: Mapped[dict] = mapped_column(JSON, default=dict)


class ErrorLog(Base):
    __tablename__ = "error_logs"

    workspace_id: Mapped[str | None] = mapped_column(ForeignKey("workspaces.id"), nullable=True, index=True)
    scope: Mapped[AuditScope] = mapped_column()
    source: Mapped[str] = mapped_column(String(128))
    message: Mapped[str] = mapped_column(String(2000))
    traceback_summary: Mapped[str | None] = mapped_column(String(4000), nullable=True)
