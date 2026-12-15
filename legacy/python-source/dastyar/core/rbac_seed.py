"""Seed data for Roles/Permissions (sections 11-12, 41).

Running this is idempotent and safe to call on every startup — it only
inserts rows that don't already exist by `key`. Both Role and Permission
stay fully editable afterwards through Platform Administration; this seed
only guarantees the system ships with a sane starting set, it is not a
hard-coded ceiling (section 11/41: "Role System must be extensible").
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.models.enums import RoleScope
from dastyar.models.rbac import Permission, Role, RolePermission

PLATFORM_PERMISSIONS = [
    "users.view", "users.search", "users.edit", "users.suspend", "users.activate",
    "subscriptions.view", "subscriptions.create", "subscriptions.renew", "subscriptions.change", "subscriptions.cancel",
    "payments.view", "payments.view_receipt", "payments.approve", "payments.reject",
    "platform.settings", "platform.force_subscription", "platform.admins", "platform.modules", "platform.features",
    "monitoring.logs", "monitoring.errors", "monitoring.queue", "monitoring.workers",
    "workspace.view_any",
]

WORKSPACE_PERMISSIONS = [
    "workspace.view", "workspace.channels", "workspace.routes", "workspace.templates", "workspace.publish",
    "workspace.members", "workspace.settings", "workspace.reports",
]

PLATFORM_ROLES: dict[str, list[str]] = {
    "super_admin": PLATFORM_PERMISSIONS,
    "administrator": [p for p in PLATFORM_PERMISSIONS if not p.startswith("platform.admins")],
    "finance_admin": [p for p in PLATFORM_PERMISSIONS if p.startswith("subscriptions.") or p.startswith("payments.")],
    "support_admin": [p for p in PLATFORM_PERMISSIONS if p.startswith("users.") or p == "workspace.view_any"],
    "technical_admin": [p for p in PLATFORM_PERMISSIONS if p.startswith("monitoring.") or p.startswith("platform.modules") or p.startswith("platform.features")],
    "viewer": ["users.view", "subscriptions.view", "payments.view", "monitoring.logs", "workspace.view_any"],
}

WORKSPACE_ROLES: dict[str, list[str]] = {
    "owner": WORKSPACE_PERMISSIONS,
    "admin": WORKSPACE_PERMISSIONS,
    "editor": ["workspace.view", "workspace.channels", "workspace.templates", "workspace.publish"],
    "publisher": ["workspace.view", "workspace.publish"],
    "viewer": ["workspace.view", "workspace.reports"],
}


async def seed_rbac(session: AsyncSession) -> None:
    existing_perms = {p.key: p for p in (await session.execute(select(Permission))).scalars().all()}

    async def ensure_permission(key: str, scope: RoleScope) -> Permission:
        if key in existing_perms:
            return existing_perms[key]
        perm = Permission(key=key, name=key.replace(".", " ").replace("_", " ").title(), scope=scope)
        session.add(perm)
        await session.flush()
        existing_perms[key] = perm
        return perm

    for key in PLATFORM_PERMISSIONS:
        await ensure_permission(key, RoleScope.PLATFORM)
    for key in WORKSPACE_PERMISSIONS:
        await ensure_permission(key, RoleScope.WORKSPACE)

    existing_roles = {
        (r.key, r.scope): r for r in (await session.execute(select(Role))).scalars().all()
    }

    async def ensure_role(key: str, name: str, scope: RoleScope, permission_keys: list[str]) -> None:
        role = existing_roles.get((key, scope))
        if role is None:
            role = Role(key=key, name=name, scope=scope, is_system=True)
            session.add(role)
            await session.flush()
            existing_roles[(key, scope)] = role

        current = {
            rp.permission_id
            for rp in (await session.execute(select(RolePermission).where(RolePermission.role_id == role.id))).scalars().all()
        }
        for pk in permission_keys:
            perm = existing_perms[pk]
            if perm.id not in current:
                session.add(RolePermission(role_id=role.id, permission_id=perm.id))

    for key, perms in PLATFORM_ROLES.items():
        await ensure_role(key, key.replace("_", " ").title(), RoleScope.PLATFORM, perms)
    for key, perms in WORKSPACE_ROLES.items():
        await ensure_role(key, key.title(), RoleScope.WORKSPACE, perms)

    await session.commit()
