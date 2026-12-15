"""CRUD for a workspace's Soroush Plus Destinations — the piece
`bot/handlers/channel_settings.py`'s per-channel "🔄 اتصال به
پیام‌رسان‌های داخلی" screen (`chsoroush:*`) needs to link one of the
workspace's own Channels straight to a Soroush Plus chat. Gated behind
`module_service.require_module_enabled` (a real per-workspace toggle) so
creating a destination is unreachable until the workspace turns the
module on — same shape as `telegram_bale/service.py`.
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.core.exceptions import NotFound
from dastyar.core.tenant import TenantContext, assert_row_in_tenant, tenant_scoped
from dastyar.models.telegram_soroush import MODULE_KEY, SoroushDestination
from dastyar.services import module_service


async def create_destination(session: AsyncSession, ctx: TenantContext, *, name: str, chat_id: str, bot_token_ref: str, proxy_url: str | None = None) -> SoroushDestination:
    await module_service.require_module_enabled(session, ctx.workspace_id, MODULE_KEY)
    ctx.require_permission("workspace.channels")
    destination = SoroushDestination(
        workspace_id=ctx.workspace_id, name=name, soroush_chat_id=chat_id, bot_token_ref=bot_token_ref, proxy_url=proxy_url,
    )
    session.add(destination)
    await session.flush()
    return destination


async def list_destinations(session: AsyncSession, ctx: TenantContext) -> list[SoroushDestination]:
    return list((await session.execute(tenant_scoped(select(SoroushDestination), SoroushDestination, ctx))).scalars().all())


async def get_destination(session: AsyncSession, ctx: TenantContext, destination_id: str) -> SoroushDestination:
    destination = (await session.execute(tenant_scoped(select(SoroushDestination).where(SoroushDestination.id == destination_id), SoroushDestination, ctx))).scalar_one_or_none()
    if destination is None:
        raise NotFound(f"destination {destination_id} not found")
    assert_row_in_tenant(destination, ctx)
    return destination


async def delete_destination(session: AsyncSession, ctx: TenantContext, destination_id: str) -> None:
    ctx.require_permission("workspace.channels")
    destination = await get_destination(session, ctx, destination_id)
    await session.delete(destination)
    await session.flush()
