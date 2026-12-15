from sqlalchemy import Boolean, ForeignKey, JSON, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from dastyar.db.base import Base


class Module(Base):
    """Registry row for a pluggable module (section 23). `is_core` modules
    (Users/Workspace/Auth/Config) cannot be disabled per-workspace; optional
    modules like `telegram_rubika` can be toggled by their owning workspace
    via `WorkspaceModule`.
    """

    __tablename__ = "modules"

    key: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(128))
    is_core: Mapped[bool] = mapped_column(Boolean, default=False)


class WorkspaceModule(Base):
    __tablename__ = "workspace_modules"
    __table_args__ = (UniqueConstraint("workspace_id", "module_key", name="uq_workspace_module"),)

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    module_key: Mapped[str] = mapped_column(ForeignKey("modules.key"))
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    config: Mapped[dict] = mapped_column(JSON, default=dict)


class Feature(Base):
    """Global feature flag (section 57). Read through
    `services/feature_flag_service.py` which applies a short-TTL cache so a
    Platform Admin toggle takes effect within seconds, not on redeploy.
    """

    __tablename__ = "features"

    key: Mapped[str] = mapped_column(String(64), unique=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    description: Mapped[str | None] = mapped_column(String(255), nullable=True)


class GlobalSetting(Base):
    __tablename__ = "global_settings"

    key: Mapped[str] = mapped_column(String(128), unique=True)
    value: Mapped[dict] = mapped_column(JSON, default=dict)
    description: Mapped[str | None] = mapped_column(String(255), nullable=True)
