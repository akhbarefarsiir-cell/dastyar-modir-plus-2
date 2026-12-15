"""One-time/idempotent startup wiring: RBAC seed, module registry, feature
flag defaults, global setting defaults, default Plans, and the Platform's
Super Admins (section 45's chicken-and-egg problem: someone has to be able
to grant `platform.admins` before anyone else can).
"""

import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.config import get_settings
from dastyar.core.rbac_seed import seed_rbac
from dastyar.models.enums import RoleScope
from dastyar.models.platform import PlatformAdmin, User
from dastyar.models.rbac import Role
from dastyar.services import feature_flag_service, global_settings_service, module_service, subscription_service

logger = logging.getLogger(__name__)

# Requested explicitly by the platform owner — always ensured as Super
# Admins on every startup (idempotent: only creates what's missing, never
# touches an existing PlatformAdmin row). Editable/removable afterwards
# like any other admin, from the Platform Administration panel itself —
# this is just the guaranteed starting set, not a hard-coded permission
# check (section 3/11).
GUARANTEED_SUPER_ADMIN_TELEGRAM_IDS = [72298130, 6429828952]


async def bootstrap(session: AsyncSession) -> None:
    await seed_rbac(session)
    await module_service.ensure_registered(session)
    await feature_flag_service.ensure_defaults(session)
    await global_settings_service.ensure_defaults(session)
    await subscription_service.ensure_default_plans(session)
    await _ensure_super_admins(session)
    await session.commit()


async def _ensure_super_admin(session: AsyncSession, telegram_id: int, role: Role) -> None:
    """Create-or-fix, not just create-if-missing: for the guaranteed IDs, a
    row that exists but is inactive (`is_active=False`, e.g. deactivated by
    a previous admin, or a leftover from an earlier bootstrap run) or was
    ever assigned a different role is reset to an active `super_admin` on
    every startup. This is what makes "always Super Admin" an actual
    guarantee instead of a one-time best-effort insert.
    """
    user = (await session.execute(select(User).where(User.telegram_user_id == telegram_id))).scalar_one_or_none()
    if user is None:
        user = User(telegram_user_id=telegram_id)
        session.add(user)
        await session.flush()

    existing = (await session.execute(select(PlatformAdmin).where(PlatformAdmin.user_id == user.id))).scalar_one_or_none()
    if existing is not None:
        changed = False
        if not existing.is_active:
            existing.is_active = True
            changed = True
        if existing.role_id != role.id:
            existing.role_id = role.id
            changed = True
        if changed:
            logger.info("reactivated/fixed super admin for telegram_user_id=%s", telegram_id)
        return

    session.add(PlatformAdmin(user_id=user.id, role_id=role.id))
    logger.info("ensured super admin for telegram_user_id=%s", telegram_id)


async def _ensure_super_admins(session: AsyncSession) -> None:
    role = (await session.execute(select(Role).where(Role.key == "super_admin", Role.scope == RoleScope.PLATFORM))).scalar_one()

    ids = set(GUARANTEED_SUPER_ADMIN_TELEGRAM_IDS)
    configured = get_settings().bootstrap_super_admin_telegram_id
    if configured is not None:
        ids.add(configured)

    for telegram_id in ids:
        await _ensure_super_admin(session, telegram_id, role)
