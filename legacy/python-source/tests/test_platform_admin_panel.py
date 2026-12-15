"""Regression tests for two real production bugs a user hit while testing
on Windows: (1) rendering the Platform Admin list of admins / a Workspace's
member list crashed with `MissingGreenlet` because `.role` was accessed
without eager-loading it — this is exactly what `admins.py`'s list
comprehensions do; (2) `/start` crashed for any user hitting the Force
Subscription gate because `global_settings_service.get_setting` returns the
raw stored value, not `{"value": ...}`, so `custom.get("value")` blew up on
a plain string.
"""

import pytest
from sqlalchemy import select

from dastyar.core.rbac_seed import PLATFORM_ROLES
from dastyar.core.tenant import resolve_platform_context
from dastyar.models.platform import PlatformAdmin, User
from dastyar.models.rbac import Role
from dastyar.models.enums import RoleScope
from dastyar.services import global_settings_service, platform_admin_service, workspace_service
from tests.conftest import make_workspace_member, make_workspace_with_owner


async def make_platform_admin(session, *, telegram_user_id: int, role_key: str = "super_admin") -> User:
    user = User(telegram_user_id=telegram_user_id)
    session.add(user)
    await session.flush()

    role = (await session.execute(select(Role).where(Role.key == role_key, Role.scope == RoleScope.PLATFORM))).scalar_one()
    session.add(PlatformAdmin(user_id=user.id, role_id=role.id))
    await session.flush()
    return user


@pytest.mark.asyncio
async def test_list_platform_admins_does_not_lazy_load_role(session):
    assert set(PLATFORM_ROLES) >= {"super_admin"}
    admin_user = await make_platform_admin(session, telegram_user_id=7001)
    ctx = await resolve_platform_context(session, admin_user.telegram_user_id)

    admins = await platform_admin_service.list_platform_admins(session, ctx)
    # This is exactly what `platform_admin/admins.py::on_admins_menu` does —
    # it must not require a lazy load (which crashes with MissingGreenlet
    # under AsyncSession outside a greenlet_spawn context).
    lines = [f"• {a.role.key} — {'active' if a.is_active else 'inactive'}" for a in admins]
    assert any("super_admin" in line for line in lines)


@pytest.mark.asyncio
async def test_list_workspace_members_does_not_lazy_load_role(session):
    workspace, _owner = await make_workspace_with_owner(session, telegram_user_id=7002, name="WS")
    await make_workspace_member(session, workspace, telegram_user_id=7003, role_key="editor")

    from dastyar.core.tenant import resolve_tenant_context

    ctx = await resolve_tenant_context(session, _owner.telegram_user_id, workspace.id)
    members = await workspace_service.list_members(session, ctx)
    lines = [f"• {m.role.key}" for m in members]
    assert len(lines) == 2


@pytest.mark.asyncio
async def test_force_subscription_message_falls_back_when_no_row_exists():
    """No GlobalSetting row exists yet in a fresh DB — `get_setting` must
    return a plain string here (per `DEFAULTS`), and callers must not
    assume a `{"value": ...}` wrapper."""
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import StaticPool
    from dastyar.db.base import Base
    import dastyar.models  # noqa: F401

    eng = create_async_engine("sqlite+aiosqlite:///:memory:", future=True, poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(bind=eng, expire_on_commit=False)
    async with factory() as s:
        custom = await global_settings_service.get_setting(s, "force_subscription_message")
        assert isinstance(custom, str)
        assert custom
    await eng.dispose()
