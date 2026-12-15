"""Platform API (section 51) — Platform Admin only, JWT scope=platform.
Every endpoint delegates straight to the same service functions the Bot
admin panel uses, so behaviour (permission checks, audit logging) never
diverges between the two surfaces.
"""

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.api.deps import get_db, get_platform_context
from dastyar.core.tenant import PlatformContext
from dastyar.models.enums import UserStatus
from dastyar.services import platform_admin_service, platform_stats_service

router = APIRouter(prefix="/platform", tags=["platform"])


@router.get("/dashboard")
async def dashboard(ctx: PlatformContext = Depends(get_platform_context), session: AsyncSession = Depends(get_db)):
    return await platform_stats_service.get_dashboard(session, ctx)


@router.get("/users")
async def list_users(q: str | None = None, ctx: PlatformContext = Depends(get_platform_context), session: AsyncSession = Depends(get_db)):
    users = await platform_admin_service.search_users(session, ctx, query=q)
    return [{"id": u.id, "telegram_user_id": u.telegram_user_id, "username": u.username, "status": u.status.value} for u in users]


class SetStatusBody(BaseModel):
    status: UserStatus


@router.post("/users/{user_id}/status")
async def set_user_status(user_id: str, body: SetStatusBody, ctx: PlatformContext = Depends(get_platform_context), session: AsyncSession = Depends(get_db)):
    user = await platform_admin_service.set_user_status(session, ctx, user_id, body.status)
    await session.commit()
    return {"id": user.id, "status": user.status.value}


@router.get("/workspaces/{workspace_id}")
async def view_workspace(workspace_id: str, ctx: PlatformContext = Depends(get_platform_context), session: AsyncSession = Depends(get_db)):
    detail = await platform_admin_service.view_workspace(session, ctx, workspace_id)
    await session.commit()
    return {
        "workspace": {"id": detail["workspace"].id, "name": detail["workspace"].name, "status": detail["workspace"].status.value},
        "channel_count": len(detail["channels"]),
        "member_count": len(detail["members"]),
    }
