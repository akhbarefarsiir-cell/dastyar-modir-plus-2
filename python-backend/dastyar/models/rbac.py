from sqlalchemy import Boolean, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from dastyar.db.base import Base
from dastyar.models.enums import RoleScope


class Role(Base):
    """A Role always belongs to exactly one scope (PLATFORM or WORKSPACE) —
    a Workspace admin role can never accidentally grant a Platform
    permission and vice versa (section 46). Roles are DB rows, not code
    constants, so new roles can be added without a deploy (section 11/41).
    """

    __tablename__ = "roles"
    __table_args__ = (UniqueConstraint("key", "scope", name="uq_role_key_scope"),)

    key: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(128))
    scope: Mapped[RoleScope] = mapped_column()
    is_system: Mapped[bool] = mapped_column(Boolean, default=False)

    permissions: Mapped[list["Permission"]] = relationship(secondary="role_permissions", back_populates="roles")


class Permission(Base):
    """Granular `resource.action` permission (section 12). Never a single
    catch-all flag — every checkable action in the product maps to exactly
    one row here so a Role can grant/deny at that resolution.
    """

    __tablename__ = "permissions"

    key: Mapped[str] = mapped_column(String(128), unique=True)
    name: Mapped[str] = mapped_column(String(255))
    scope: Mapped[RoleScope] = mapped_column()

    roles: Mapped[list["Role"]] = relationship(secondary="role_permissions", back_populates="permissions")


class RolePermission(Base):
    __tablename__ = "role_permissions"
    __table_args__ = (UniqueConstraint("role_id", "permission_id", name="uq_role_permission"),)

    role_id: Mapped[str] = mapped_column(ForeignKey("roles.id"), index=True)
    permission_id: Mapped[str] = mapped_column(ForeignKey("permissions.id"), index=True)
