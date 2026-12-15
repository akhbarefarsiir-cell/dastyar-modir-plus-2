"""Platform Administration over Users/Workspaces/Platform Admins
(sections 8-10). Every mutating or workspace-viewing action here is
audited via `audit_service.log_platform_action` — this is the one place in
the codebase allowed to read across all tenants, and it never does so
silently.
"""

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from dastyar.core.exceptions import NotFound
from dastyar.core.security import TwoFactorPort
from dastyar.core.tenant import PlatformContext
from dastyar.models.enums import UserStatus
from dastyar.models.platform import PlatformAdmin, User, Workspace
from dastyar.models.rbac import Role
from dastyar.models.workspace import Channel, WorkspaceMember
from dastyar.services import audit_service


async def search_users(session: AsyncSession, ctx: PlatformContext, *, query: str | None = None, status: UserStatus | None = None, limit: int = 50) -> list[User]:
    ctx.require_permission("users.search" if query else "users.view")
    stmt = select(User)
    if query:
        stmt = stmt.where(or_(User.username.ilike(f"%{query}%"), User.full_name.ilike(f"%{query}%")))
    if status:
        stmt = stmt.where(User.status == status)
    stmt = stmt.limit(limit)
    return list((await session.execute(stmt)).scalars().all())


async def get_user(session: AsyncSession, ctx: PlatformContext, user_id: str) -> User:
    ctx.require_permission("users.view")
    user = (await session.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if user is None:
        raise NotFound(f"user {user_id} not found")
    return user


async def set_user_status(session: AsyncSession, ctx: PlatformContext, user_id: str, status: UserStatus) -> User:
    permission = "users.suspend" if status == UserStatus.SUSPENDED else "users.activate"
    ctx.require_permission(permission)
    user = await get_user(session, ctx, user_id)
    user.status = status
    await session.flush()
    await audit_service.log_platform_action(
        session, platform_admin_id=ctx.platform_admin_id, action=f"user.set_status:{status.value}",
        target_type="User", target_id=user.id,
    )
    return user


async def delete_user(session: AsyncSession, ctx: PlatformContext, user_id: str) -> User:
    """"Delete" a User really means anonymize + suspend — a hard row
    delete would either violate foreign keys (owned Workspaces, Payments,
    AuditLog entries, and force-subscription membership records all
    reference `users.id`) or silently cascade-destroy that history.
    Clearing the identifying fields and blocking bot access accomplishes
    what an admin actually wants (this person is gone, their name is gone)
    while every historical record that still references them by id stays
    intact and referentially valid.
    """
    ctx.require_permission("users.edit")
    user = await get_user(session, ctx, user_id)
    user.username = None
    user.full_name = None
    user.status = UserStatus.SUSPENDED
    await session.flush()
    await audit_service.log_platform_action(
        session, platform_admin_id=ctx.platform_admin_id, action="user.delete",
        target_type="User", target_id=user.id,
    )
    return user


async def view_workspace(session: AsyncSession, ctx: PlatformContext, workspace_id: str) -> dict:
    """Section 9: Platform Admin viewing a workspace is *always* audited —
    this function is the only sanctioned cross-tenant read path in the
    codebase, and it never mutates anything.
    """
    ctx.require_permission("workspace.view_any")
    workspace = (await session.execute(select(Workspace).where(Workspace.id == workspace_id))).scalar_one_or_none()
    if workspace is None:
        raise NotFound(f"workspace {workspace_id} not found")

    channels = (await session.execute(select(Channel).where(Channel.workspace_id == workspace_id))).scalars().all()
    members = (await session.execute(select(WorkspaceMember).where(WorkspaceMember.workspace_id == workspace_id))).scalars().all()

    await audit_service.log_platform_action(
        session, platform_admin_id=ctx.platform_admin_id, action="workspace.view",
        target_type="Workspace", target_id=workspace_id,
    )
    return {
        "workspace": workspace,
        "channels": list(channels),
        "members": list(members),
    }


async def list_platform_admins(session: AsyncSession, ctx: PlatformContext) -> list[PlatformAdmin]:
    ctx.require_permission("platform.admins")
    stmt = select(PlatformAdmin).options(selectinload(PlatformAdmin.role), selectinload(PlatformAdmin.user))
    return list((await session.execute(stmt)).scalars().all())


async def add_platform_admin(session: AsyncSession, ctx: PlatformContext, *, target_user_id: str, role_key: str) -> PlatformAdmin:
    ctx.require_permission("platform.admins")
    from dastyar.models.enums import RoleScope

    role = (await session.execute(select(Role).where(Role.key == role_key, Role.scope == RoleScope.PLATFORM))).scalar_one_or_none()
    if role is None:
        raise NotFound(f"platform role {role_key} not found")

    admin = PlatformAdmin(user_id=target_user_id, role_id=role.id)
    session.add(admin)
    await session.flush()

    await audit_service.log_platform_action(
        session, platform_admin_id=ctx.platform_admin_id, action="platform_admin.add",
        target_type="PlatformAdmin", target_id=admin.id, meta={"role": role_key},
    )
    return admin


async def set_platform_admin_active(session: AsyncSession, ctx: PlatformContext, platform_admin_id: str, active: bool) -> PlatformAdmin:
    ctx.require_permission("platform.admins")
    admin = (await session.execute(select(PlatformAdmin).where(PlatformAdmin.id == platform_admin_id))).scalar_one_or_none()
    if admin is None:
        raise NotFound(f"platform admin {platform_admin_id} not found")
    admin.is_active = active
    await session.flush()

    await audit_service.log_platform_action(
        session, platform_admin_id=ctx.platform_admin_id, action=f"platform_admin.set_active:{active}",
        target_type="PlatformAdmin", target_id=admin.id,
    )
    return admin


async def get_own_platform_admin(session: AsyncSession, ctx: PlatformContext) -> PlatformAdmin:
    return (await session.execute(select(PlatformAdmin).where(PlatformAdmin.id == ctx.platform_admin_id))).scalar_one()


async def enable_two_factor(session: AsyncSession, ctx: PlatformContext, secret: str) -> PlatformAdmin:
    """Section 45: only ever called after the caller already proved they
    copied `secret` into an authenticator app by sending back one valid
    TOTP code (`bot/handlers/platform_admin/security.py`) — this function
    itself does no verification, it just persists what's already been
    confirmed.
    """
    admin = await get_own_platform_admin(session, ctx)
    admin.two_factor_secret = secret
    await session.flush()
    await audit_service.log_platform_action(
        session, platform_admin_id=ctx.platform_admin_id, action="platform_admin.2fa_enabled",
        target_type="PlatformAdmin", target_id=admin.id,
    )
    return admin


async def disable_two_factor(session: AsyncSession, ctx: PlatformContext) -> PlatformAdmin:
    admin = await get_own_platform_admin(session, ctx)
    admin.two_factor_secret = None
    await session.flush()
    await audit_service.log_platform_action(
        session, platform_admin_id=ctx.platform_admin_id, action="platform_admin.2fa_disabled",
        target_type="PlatformAdmin", target_id=admin.id,
    )
    return admin


async def verify_two_factor_code(session: AsyncSession, ctx: PlatformContext, code: str) -> bool:
    admin = await get_own_platform_admin(session, ctx)
    if not admin.two_factor_secret:
        return False
    return TwoFactorPort.verify(admin.two_factor_secret, code.strip())
