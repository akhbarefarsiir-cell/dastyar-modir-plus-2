"""One-time/idempotent startup wiring: RBAC seed, module registry, feature
flag defaults, global setting defaults, default Plans, and the Platform's
Super Admins.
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


async def bootstrap(session: AsyncSession) -> None:
    await seed_rbac(session)
    await module_service.ensure_registered(session)
    await feature_flag_service.ensure_defaults(session)
    await global_settings_service.ensure_defaults(session)
    await subscription_service.ensure_default_plans(session)
    await _ensure_super_admins(session)
    await session.commit()


async def _ensure_super_admin(session: AsyncSession, telegram_id: int, role: Role) -> None:
    """Create-or-fix the configured platform Super Admin."""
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
            logger.info("reactivated/fixed configured super admin")
        return

    session.add(PlatformAdmin(user_id=user.id, role_id=role.id))
    logger.info("ensured configured super admin")


async def _ensure_super_admins(session: AsyncSession) -> None:
    role = (await session.execute(select(Role).where(Role.key == "super_admin", Role.scope == RoleScope.PLATFORM))).scalar_one()

    raw_ids = get_settings().bootstrap_super_admin_telegram_ids
    ids: set[int] = set()
    for item in raw_ids.split(","):
        item = item.strip()
        if not item:
            continue
        try:
            value = int(item)
        except ValueError as exc:
            raise ValueError("BOOTSTRAP_SUPER_ADMIN_TELEGRAM_IDS must be comma-separated integers") from exc
        if value <= 0:
            raise ValueError("BOOTSTRAP_SUPER_ADMIN_TELEGRAM_IDS values must be positive Telegram user IDs")
        ids.add(value)

    # Backward compatibility: a single ID may still be configured.
    legacy_id = get_settings().bootstrap_super_admin_telegram_id
    if legacy_id is not None:
        ids.add(legacy_id)

    for telegram_id in sorted(ids):
        await _ensure_super_admin(session, telegram_id, role)
