import uuid

import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from dastyar.core.rbac_seed import seed_rbac
from dastyar.db.base import Base
import dastyar.models  # noqa: F401 — populates Base.metadata
from dastyar.models.enums import RoleScope
from dastyar.models.platform import User, Workspace
from dastyar.models.rbac import Role
from dastyar.models.workspace import WorkspaceMember
from sqlalchemy import select


@pytest_asyncio.fixture
async def engine():
    eng = create_async_engine(
        "sqlite+aiosqlite:///:memory:", future=True, poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield eng
    await eng.dispose()


@pytest_asyncio.fixture
async def session_factory(engine):
    return async_sessionmaker(bind=engine, expire_on_commit=False)


@pytest_asyncio.fixture
async def session(session_factory):
    async with session_factory() as s:
        await seed_rbac(s)
        yield s


@pytest_asyncio.fixture
async def no_redis(monkeypatch):
    """Every publishing/transfer test that goes through `create_publishing_job`
    (IMMEDIATE mode) would otherwise try to reach a real Redis instance via
    arq — this fixture swaps in a no-op pool so unit tests stay hermetic.
    """

    class _FakePool:
        async def enqueue_job(self, *args, **kwargs):
            return None

    async def _fake_get_pool():
        return _FakePool()

    monkeypatch.setattr("dastyar.queue.client.get_redis_pool", _fake_get_pool)


async def make_workspace_with_owner(session, *, telegram_user_id: int, name: str) -> tuple[Workspace, User]:
    user = User(telegram_user_id=telegram_user_id)
    session.add(user)
    await session.flush()

    workspace = Workspace(owner_user_id=user.id, name=name)
    session.add(workspace)
    await session.flush()

    owner_role = (await session.execute(select(Role).where(Role.key == "owner", Role.scope == RoleScope.WORKSPACE))).scalar_one()
    session.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role_id=owner_role.id))
    await session.flush()
    return workspace, user


async def make_workspace_member(session, workspace: Workspace, *, telegram_user_id: int, role_key: str) -> User:
    user = User(telegram_user_id=telegram_user_id)
    session.add(user)
    await session.flush()

    role = (await session.execute(select(Role).where(Role.key == role_key, Role.scope == RoleScope.WORKSPACE))).scalar_one()
    session.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role_id=role.id))
    await session.flush()
    return user
