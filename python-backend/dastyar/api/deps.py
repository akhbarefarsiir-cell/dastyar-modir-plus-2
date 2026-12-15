"""Auth dependencies for the four API surfaces (section 51). Every
dependency here builds its context from the verified JWT `sub`/`scope`
claims only — never from a path/query parameter the caller supplies — so
an endpoint can't be tricked into acting on a workspace_id the token
doesn't actually carry (IDOR defense, mirrors `core/tenant.py`).
"""

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.core.security import decode_token
from dastyar.core.tenant import PlatformContext, TenantContext, resolve_platform_context, resolve_tenant_context
from dastyar.db.session import get_session


async def get_db() -> AsyncSession:
    async for session in get_session():
        yield session


def _bearer_token(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "missing bearer token")
    return authorization.split(" ", 1)[1]


async def get_platform_context(
    authorization: str | None = Header(default=None), session: AsyncSession = Depends(get_db)
) -> PlatformContext:
    token = _bearer_token(authorization)
    payload = decode_token(token)
    if payload is None or payload.get("scope") != "platform":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid token")

    from sqlalchemy import select

    from dastyar.models.platform import PlatformAdmin, User

    admin = (await session.execute(select(PlatformAdmin).where(PlatformAdmin.id == payload["sub"]))).scalar_one_or_none()
    if admin is None or not admin.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "platform admin not found or inactive")
    user = (await session.execute(select(User).where(User.id == admin.user_id))).scalar_one()
    return await resolve_platform_context(session, user.telegram_user_id)


async def get_workspace_context(
    authorization: str | None = Header(default=None), session: AsyncSession = Depends(get_db)
) -> TenantContext:
    token = _bearer_token(authorization)
    payload = decode_token(token)
    if payload is None or payload.get("scope") != "workspace":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid token")

    from sqlalchemy import select

    from dastyar.models.platform import User

    user = (await session.execute(select(User).where(User.id == payload["sub"]))).scalar_one_or_none()
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "user not found")
    return await resolve_tenant_context(session, user.telegram_user_id, payload["workspace_id"])
