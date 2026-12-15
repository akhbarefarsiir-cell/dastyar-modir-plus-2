"""CRUD for a workspace's Rubika Destinations — the piece
`bot/handlers/channel_settings.py`'s per-channel "🔄 اتصال به
پیام‌رسان‌های داخلی" screen (`chrub:*`) needs to link one of the
workspace's own Channels straight to a Rubika chat. Gated behind
`module_service.require_module_enabled` (still a real per-workspace
toggle in ⚙️ تنظیمات) so creating a destination is unreachable until
the workspace turns the module on (section 24).

Used to also host the full "Telegram → Rubika" bridge (an external
Telegram Source monitored for new posts, relayed via a Route to one or
more Destinations) — removed as a confirmed-unused duplicate of this
simpler per-channel link, which already covers what workspaces
actually used it for.
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.core.exceptions import NotFound
from dastyar.core.tenant import TenantContext, assert_row_in_tenant, tenant_scoped
from dastyar.models.telegram_rubika import MODULE_KEY, RubikaDestination
from dastyar.services import module_service


async def create_destination(session: AsyncSession, ctx: TenantContext, *, name: str, rubika_chat_id: str, bot_token_ref: str, proxy_url: str | None = None) -> RubikaDestination:
    await module_service.require_module_enabled(session, ctx.workspace_id, MODULE_KEY)
    ctx.require_permission("workspace.channels")
    destination = RubikaDestination(
        workspace_id=ctx.workspace_id, name=name, rubika_chat_id=rubika_chat_id, bot_token_ref=bot_token_ref, proxy_url=proxy_url,
    )
    session.add(destination)
    await session.flush()
    return destination


async def list_destinations(session: AsyncSession, ctx: TenantContext) -> list[RubikaDestination]:
    return list((await session.execute(tenant_scoped(select(RubikaDestination), RubikaDestination, ctx))).scalars().all())


async def get_destination(session: AsyncSession, ctx: TenantContext, destination_id: str) -> RubikaDestination:
    destination = (await session.execute(tenant_scoped(select(RubikaDestination).where(RubikaDestination.id == destination_id), RubikaDestination, ctx))).scalar_one_or_none()
    if destination is None:
        raise NotFound(f"destination {destination_id} not found")
    assert_row_in_tenant(destination, ctx)
    return destination


async def delete_destination(session: AsyncSession, ctx: TenantContext, destination_id: str) -> None:
    ctx.require_permission("workspace.channels")
    destination = await get_destination(session, ctx, destination_id)
    await session.delete(destination)
    await session.flush()
