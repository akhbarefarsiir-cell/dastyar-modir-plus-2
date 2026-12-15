import datetime

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from dastyar.db.base import Base
from dastyar.models.enums import UserLanguage, UserStatus, WorkspaceStatus


class User(Base):
    """A Platform-level identity. Telegram is the only auth surface today,
    but `telegram_user_id` is kept separate from `id` so a future login
    method (magic link, OAuth, ...) can be added without renaming the PK
    every FK in the schema points to.

    `language` is a personal preference independent of any Workspace — the
    whole Bot UI (menus, prompts, confirmations) renders in this language
    via `dastyar/i18n`, and switching it from Settings takes effect
    immediately on the next message.
    """

    __tablename__ = "users"

    telegram_user_id: Mapped[int] = mapped_column(BigInteger, unique=True, index=True)
    username: Mapped[str | None] = mapped_column(String(255), nullable=True)
    full_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status: Mapped[UserStatus] = mapped_column(default=UserStatus.ACTIVE)
    language: Mapped[UserLanguage] = mapped_column(default=UserLanguage.FA)
    # Set the moment this User's free trial is ever activated (any
    # Workspace) and never cleared — deliberately Platform-level, not tied
    # to a Workspace or its Subscription rows, so it survives that
    # Workspace's later purge (workspace_lifecycle_service.purge_workspace)
    # and a user can't reset their one-time trial by abandoning a workspace
    # and starting a new one.
    free_trial_used_at: Mapped[datetime.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    owned_workspaces: Mapped[list["Workspace"]] = relationship(back_populates="owner", foreign_keys="Workspace.owner_user_id")


class Workspace(Base):
    """Platform-level pointer/index row for a tenant. Everything the
    workspace actually *owns* (channels, routes, templates, content, ...)
    lives in workspace-scoped tables keyed by `workspace_id` — this row
    only carries what Platform Administration needs to list/search
    workspaces without touching tenant data (section 46).
    """

    __tablename__ = "workspaces"

    owner_user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    status: Mapped[WorkspaceStatus] = mapped_column(default=WorkspaceStatus.ACTIVE)
    # Set once a Subscription lapses with nothing to replace it; cleared the
    # moment the workspace becomes exempt again (a new active Subscription,
    # or a pending/approved "coordinate with admin" request). A scheduled
    # sweep purges the workspace's data once this deadline passes and it's
    # still unexempt (`services/workspace_lifecycle_service.py`).
    grace_deadline: Mapped[datetime.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)

    owner: Mapped["User"] = relationship(back_populates="owned_workspaces", foreign_keys=[owner_user_id])


class PlatformAdmin(Base):
    """A `User` granted Platform-level administrative access. Deliberately
    NOT the same table/permission-space as `WorkspaceMember` (section 46) —
    a Platform Admin has zero implicit access to any Workspace's data; that
    requires the explicit, audited read path in
    `services/platform_admin_service.py::view_workspace`.
    """

    __tablename__ = "platform_admins"

    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), unique=True)
    role_id: Mapped[str] = mapped_column(ForeignKey("roles.id"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    two_factor_secret: Mapped[str | None] = mapped_column(String(64), nullable=True)

    user: Mapped["User"] = relationship()
    role: Mapped["Role"] = relationship()
