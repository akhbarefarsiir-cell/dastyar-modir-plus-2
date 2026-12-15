"""Workspace API (section 51) — every route is implicitly scoped to
`ctx.workspace_id` resolved from the caller's JWT; no endpoint accepts a
`workspace_id` path/query parameter, precisely so a forged one can never
be supplied (IDOR defense, section 52/65).
"""

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.api.deps import get_db, get_workspace_context
from dastyar.core.tenant import TenantContext
from dastyar.services import publishing_service, workspace_service

router = APIRouter(prefix="/workspace", tags=["workspace"])


@router.get("/channels")
async def list_channels(ctx: TenantContext = Depends(get_workspace_context), session: AsyncSession = Depends(get_db)):
    channels = await workspace_service.list_channels(session, ctx)
    return [{"id": c.id, "name": c.name, "chat_id": c.chat_id, "is_active": c.is_active} for c in channels]


class CreateChannelBody(BaseModel):
    name: str
    chat_id: str


@router.post("/channels")
async def create_channel(body: CreateChannelBody, ctx: TenantContext = Depends(get_workspace_context), session: AsyncSession = Depends(get_db)):
    channel = await workspace_service.create_channel(session, ctx, name=body.name, chat_id=body.chat_id)
    await session.commit()
    return {"id": channel.id, "name": channel.name}


@router.get("/publishing-jobs")
async def list_publishing_jobs(ctx: TenantContext = Depends(get_workspace_context), session: AsyncSession = Depends(get_db)):
    jobs = await publishing_service.list_jobs(session, ctx)
    return [{"id": j.id, "status": j.status.value, "schedule_mode": j.schedule_mode.value} for j in jobs]
