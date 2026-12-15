from dataclasses import dataclass, field

from sqlalchemy import Select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from dastyar.core.exceptions import NotAuthenticated, PermissionDenied, TenantMismatch
from dastyar.models.platform import PlatformAdmin, User
from dastyar.models.rbac import Role
from dastyar.models.workspace import WorkspaceMember


@dataclass(frozen=True)
class TenantContext:
    """Everything a Workspace-scoped service is allowed to know about "who
    is calling and for which workspace". Built exactly once per
    request/update by `resolve_tenant_context` — services never accept a
    bare `workspace_id` string from a caller-controlled source (Bot
    callback_data, API path param) as the basis for a data query; they take
    a `TenantContext` instead, so a forged workspace_id in a callback simply
    doesn't resolve to a context and the request is rejected before any
    query runs (IDOR defense, section 52/65).
    """

    user_id: str
    workspace_id: str
    workspace_member_id: str
    role_key: str
    permission_keys: frozenset[str] = field(default_factory=frozenset)
    language: str = "fa"

    def has_permission(self, key: str) -> bool:
        return key in self.permission_keys

    def require_permission(self, key: str) -> None:
        if not self.has_permission(key):
            raise PermissionDenied(key)

    def assert_owns(self, workspace_id: str) -> None:
        if workspace_id != self.workspace_id:
            raise TenantMismatch(self.workspace_id, workspace_id)


@dataclass(frozen=True)
class PlatformContext:
    """The Platform-Admin equivalent of `TenantContext`. Deliberately a
    different type so a function typed to accept one can never accidentally
    be handed the other (section 46 — the two admin surfaces never mix).
    """

    user_id: str
    platform_admin_id: str
    role_key: str
    permission_keys: frozenset[str] = field(default_factory=frozenset)
    language: str = "fa"
    two_factor_enabled: bool = False

    def has_permission(self, key: str) -> bool:
        return key in self.permission_keys

    def require_permission(self, key: str) -> None:
        if not self.has_permission(key):
            raise PermissionDenied(key)


async def resolve_tenant_context(session: AsyncSession, telegram_user_id: int, workspace_id: str) -> TenantContext:
    from sqlalchemy import select

    user = (await session.execute(select(User).where(User.telegram_user_id == telegram_user_id))).scalar_one_or_none()
    if user is None:
        raise NotAuthenticated("unknown telegram user")

    member = (
        await session.execute(
            select(WorkspaceMember)
            .options(selectinload(WorkspaceMember.role).selectinload(Role.permissions))
            .where(
                WorkspaceMember.workspace_id == workspace_id,
                WorkspaceMember.user_id == user.id,
                WorkspaceMember.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if member is None:
        raise NotAuthenticated("user is not an active member of this workspace")

    permission_keys = frozenset(p.key for p in member.role.permissions)
    return TenantContext(
        user_id=user.id,
        workspace_id=workspace_id,
        workspace_member_id=member.id,
        role_key=member.role.key,
        permission_keys=permission_keys,
        language=user.language.value,
    )


async def resolve_platform_context(session: AsyncSession, telegram_user_id: int) -> PlatformContext:
    from sqlalchemy import select

    user = (await session.execute(select(User).where(User.telegram_user_id == telegram_user_id))).scalar_one_or_none()
    if user is None:
        raise NotAuthenticated("unknown telegram user")

    admin = (
        await session.execute(
            select(PlatformAdmin)
            .options(selectinload(PlatformAdmin.role).selectinload(Role.permissions))
            .where(PlatformAdmin.user_id == user.id, PlatformAdmin.is_active.is_(True))
        )
    ).scalar_one_or_none()
    if admin is None:
        raise NotAuthenticated("user is not an active platform admin")

    permission_keys = frozenset(p.key for p in admin.role.permissions)
    return PlatformContext(
        user_id=user.id,
        platform_admin_id=admin.id,
        role_key=admin.role.key,
        permission_keys=permission_keys,
        language=user.language.value,
        two_factor_enabled=admin.two_factor_secret is not None,
    )


def tenant_scoped(stmt: Select, model, ctx: TenantContext) -> Select:
    """Apply the mandatory `workspace_id` filter to a SELECT against any
    workspace-scoped model. Every service-layer query against a
    workspace-scoped table MUST be built through this helper (or filter
    workspace_id inline) rather than issuing a bare `select(Model)` — this
    is the single choke point tests in `tests/test_tenant_isolation.py`
    exercise.
    """
    return stmt.where(model.workspace_id == ctx.workspace_id)


def assert_row_in_tenant(row, ctx: TenantContext) -> None:
    """Defense in depth: even after a scoped fetch, re-check the row's
    workspace_id before mutating it or returning it across a trust boundary.
    """
    workspace_id = getattr(row, "workspace_id", None)
    if workspace_id != ctx.workspace_id:
        raise TenantMismatch(ctx.workspace_id, workspace_id)
