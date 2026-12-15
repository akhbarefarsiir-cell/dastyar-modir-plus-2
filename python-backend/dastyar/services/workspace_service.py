"""Workspace lifecycle + membership (sections 6, 41, 46). Creating a
Workspace always creates its `owner` `WorkspaceMember` row in the same
transaction, so a Workspace can never exist without an Owner able to
manage it.
"""

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from dastyar.config import get_settings
from dastyar.core.exceptions import NotFound, PermissionDenied
from dastyar.core.tenant import TenantContext, tenant_scoped
from dastyar.models.enums import RoleScope, UserLanguage
from dastyar.models.platform import User, Workspace
from dastyar.models.rbac import Role
from dastyar.models.workspace import Channel, WorkspaceMember
from dastyar.services import audit_service

def default_channel_signature() -> str | None:
    """Platform-wide default channel signature (`DEFAULT_CHANNEL_SIGNATURE`
    in .env) — applies to every channel (existing and new) unless the
    channel sets its own custom signature or explicitly disables it
    (`Channel.signature_default_disabled`). None when the platform set no
    default. HTML markup is safe since every publish send already uses
    parse_mode="HTML" (`integrations/telegram_api.py`)."""
    return get_settings().default_channel_signature.strip() or None


async def create_workspace_for_user(session: AsyncSession, *, user: User, name: str) -> Workspace:
    workspace = Workspace(owner_user_id=user.id, name=name)
    session.add(workspace)
    await session.flush()

    owner_role = (await session.execute(select(Role).where(Role.key == "owner", Role.scope == RoleScope.WORKSPACE))).scalar_one()
    session.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role_id=owner_role.id))
    await session.flush()
    return workspace


async def rename_workspace(session: AsyncSession, ctx: TenantContext, *, name: str) -> Workspace:
    ctx.require_permission("workspace.settings")
    workspace = (await session.execute(select(Workspace).where(Workspace.id == ctx.workspace_id))).scalar_one()
    workspace.name = name
    await session.flush()
    await audit_service.log_workspace_action(
        session, workspace_id=ctx.workspace_id, actor_user_id=ctx.user_id,
        action="workspace.rename", target_type="Workspace", target_id=workspace.id, meta={"name": name},
    )
    return workspace


async def get_or_create_user(session: AsyncSession, *, telegram_user_id: int, username: str | None, full_name: str | None) -> User:
    user = (await session.execute(select(User).where(User.telegram_user_id == telegram_user_id))).scalar_one_or_none()
    if user is not None:
        # Keep username/full_name fresh on every call (this runs on
        # essentially every Update) — otherwise a user who changed their
        # Telegram username after their first /start, or had none set yet
        # back then, stays permanently unfindable by get_user_by_username
        # (the "invite an admin by username" flow relies on this being
        # current, not just a first-ever snapshot).
        if username is not None and user.username != username:
            user.username = username
        if full_name is not None and user.full_name != full_name:
            user.full_name = full_name
        return user
    user = User(telegram_user_id=telegram_user_id, username=username, full_name=full_name)
    session.add(user)
    await session.flush()
    return user


async def get_user_by_id(session: AsyncSession, user_id: str) -> User:
    user = (await session.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if user is None:
        raise NotFound(f"user {user_id} not found")
    return user


async def get_user_by_username(session: AsyncSession, username: str) -> User | None:
    """Telegram gives bots no way to resolve an arbitrary @username to a
    user_id unless that person has interacted with THIS bot before (no
    generic "look up any user by username" Bot API method exists) — this
    only ever finds a User already in our own database, i.e. someone who's
    /start'd the bot at least once. Case-insensitive, matching Telegram's
    own username matching.
    """
    normalized = username.lstrip("@").strip().lower()
    return (await session.execute(select(User).where(func.lower(User.username) == normalized))).scalar_one_or_none()


async def set_user_language(session: AsyncSession, user: User, language: str) -> User:
    user.language = UserLanguage(language)
    await session.flush()
    return user


async def list_user_workspaces(session: AsyncSession, user_id: str) -> list[Workspace]:
    result = await session.execute(
        select(Workspace).join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id).where(
            WorkspaceMember.user_id == user_id, WorkspaceMember.is_active.is_(True)
        )
    )
    return list(result.scalars().all())


async def invite_member(session: AsyncSession, ctx: TenantContext, *, target_user: User, role_key: str) -> WorkspaceMember:
    ctx.require_permission("workspace.members")
    role = (await session.execute(select(Role).where(Role.key == role_key, Role.scope == RoleScope.WORKSPACE))).scalar_one_or_none()
    if role is None:
        raise NotFound(f"workspace role {role_key} not found")

    existing = (
        await session.execute(select(WorkspaceMember).where(WorkspaceMember.workspace_id == ctx.workspace_id, WorkspaceMember.user_id == target_user.id))
    ).scalar_one_or_none()
    if existing:
        existing.role_id = role.id
        existing.is_active = True
        await session.flush()
        member = existing
    else:
        member = WorkspaceMember(workspace_id=ctx.workspace_id, user_id=target_user.id, role_id=role.id)
        session.add(member)
        await session.flush()

    await audit_service.log_workspace_action(
        session, workspace_id=ctx.workspace_id, actor_user_id=ctx.user_id,
        action="member.invite", target_type="WorkspaceMember", target_id=member.id, meta={"role": role_key},
    )
    return member


async def remove_member(session: AsyncSession, ctx: TenantContext, member_id: str) -> None:
    ctx.require_permission("workspace.members")
    if member_id == ctx.workspace_member_id:
        raise PermissionDenied("workspace.members")  # cannot remove yourself through this path
    member = (
        await session.execute(tenant_scoped(select(WorkspaceMember).where(WorkspaceMember.id == member_id), WorkspaceMember, ctx))
    ).scalar_one_or_none()
    if member is None:
        raise NotFound(f"member {member_id} not found")
    member.is_active = False
    await session.flush()

    await audit_service.log_workspace_action(
        session, workspace_id=ctx.workspace_id, actor_user_id=ctx.user_id,
        action="member.remove", target_type="WorkspaceMember", target_id=member.id,
    )


async def list_members(session: AsyncSession, ctx: TenantContext) -> list[WorkspaceMember]:
    ctx.require_permission("workspace.members")
    stmt = tenant_scoped(select(WorkspaceMember), WorkspaceMember, ctx).options(selectinload(WorkspaceMember.role))
    return list((await session.execute(stmt)).scalars().all())


async def create_channel(session: AsyncSession, ctx: TenantContext, *, name: str, chat_id: str, platform: str = "TELEGRAM") -> Channel:
    ctx.require_permission("workspace.channels")
    channel = Channel(workspace_id=ctx.workspace_id, name=name, chat_id=chat_id, platform=platform)
    session.add(channel)
    await session.flush()
    await audit_service.log_workspace_action(
        session, workspace_id=ctx.workspace_id, actor_user_id=ctx.user_id,
        action="channel.create", target_type="Channel", target_id=channel.id, meta={"chat_id": chat_id},
    )
    return channel


async def list_channels(session: AsyncSession, ctx: TenantContext, *, active_only: bool = False) -> list[Channel]:
    stmt = tenant_scoped(select(Channel), Channel, ctx)
    if active_only:
        stmt = stmt.where(Channel.is_active.is_(True))
    return list((await session.execute(stmt)).scalars().all())


async def get_channel(session: AsyncSession, ctx: TenantContext, channel_id: str) -> Channel:
    channel = (await session.execute(tenant_scoped(select(Channel).where(Channel.id == channel_id), Channel, ctx))).scalar_one_or_none()
    if channel is None:
        raise NotFound(f"channel {channel_id} not found")
    return channel


async def set_channel_signature_template(session: AsyncSession, ctx: TenantContext, channel_id: str, template_id: str | None) -> Channel:
    """`template_id=None` clears the override — the channel falls back to
    whatever Template a publish job otherwise picks (redesign spec: امضا و
    قالب محتوا).
    """
    ctx.require_permission("workspace.channels")
    channel = await get_channel(session, ctx, channel_id)
    if template_id is not None:
        from dastyar.services import template_service

        await template_service.get_template(session, ctx, template_id)  # tenant-checked existence
    channel.signature_template_id = template_id
    await session.flush()
    return channel


async def set_channel_signature_text(session: AsyncSession, ctx: TenantContext, channel_id: str, text: str | None) -> Channel:
    """`text=None` clears the channel's own signature — publishing then
    falls back to whatever Template-based signature (`signature_template_id`
    / the job's own template) would otherwise apply.
    """
    ctx.require_permission("workspace.channels")
    channel = await get_channel(session, ctx, channel_id)
    channel.signature_text = text
    await session.flush()
    return channel


async def set_channel_signature_default_disabled(session: AsyncSession, ctx: TenantContext, channel_id: str, disabled: bool) -> Channel:
    """Only matters while the channel has no custom `signature_text` of its
    own — that always takes priority regardless of this flag.
    """
    ctx.require_permission("workspace.channels")
    channel = await get_channel(session, ctx, channel_id)
    channel.signature_default_disabled = disabled
    await session.flush()
    return channel


async def set_channel_watermark_config(session: AsyncSession, ctx: TenantContext, channel_id: str, config: dict) -> Channel:
    ctx.require_permission("workspace.channels")
    channel = await get_channel(session, ctx, channel_id)
    channel.watermark_config = config
    await session.flush()
    return channel


async def set_channel_watermark_default_disabled(session: AsyncSession, ctx: TenantContext, channel_id: str, disabled: bool) -> Channel:
    """Only matters while the channel has no `watermark_config` of its own
    — that always takes priority regardless of this flag.
    """
    ctx.require_permission("workspace.channels")
    channel = await get_channel(session, ctx, channel_id)
    channel.watermark_default_disabled = disabled
    await session.flush()
    return channel


async def set_channel_rubika_destination(session: AsyncSession, ctx: TenantContext, channel_id: str, destination_id: str | None) -> Channel:
    """`destination_id=None` unlinks — publishing to this Channel no
    longer relays to Rubika (redesign spec: اتصال به پیام‌رسان‌های داخلی).
    """
    ctx.require_permission("workspace.channels")
    channel = await get_channel(session, ctx, channel_id)
    if destination_id is not None:
        from dastyar.modules.telegram_rubika import service as rubika_service

        await rubika_service.get_destination(session, ctx, destination_id)  # tenant-checked existence
    channel.rubika_destination_id = destination_id
    await session.flush()
    return channel


async def set_channel_bale_destination(session: AsyncSession, ctx: TenantContext, channel_id: str, destination_id: str | None) -> Channel:
    """Same as `set_channel_rubika_destination`, for the Bale link."""
    ctx.require_permission("workspace.channels")
    channel = await get_channel(session, ctx, channel_id)
    if destination_id is not None:
        from dastyar.modules.telegram_bale import service as bale_service

        await bale_service.get_destination(session, ctx, destination_id)  # tenant-checked existence
    channel.bale_destination_id = destination_id
    await session.flush()
    return channel


async def set_channel_eitaa_destination(session: AsyncSession, ctx: TenantContext, channel_id: str, destination_id: str | None) -> Channel:
    """Same as `set_channel_rubika_destination`, for the Eitaa link."""
    ctx.require_permission("workspace.channels")
    channel = await get_channel(session, ctx, channel_id)
    if destination_id is not None:
        from dastyar.modules.telegram_eitaa import service as eitaa_service

        await eitaa_service.get_destination(session, ctx, destination_id)  # tenant-checked existence
    channel.eitaa_destination_id = destination_id
    await session.flush()
    return channel


async def set_channel_soroush_destination(session: AsyncSession, ctx: TenantContext, channel_id: str, destination_id: str | None) -> Channel:
    """Same as `set_channel_rubika_destination`, for the Soroush Plus link."""
    ctx.require_permission("workspace.channels")
    channel = await get_channel(session, ctx, channel_id)
    if destination_id is not None:
        from dastyar.modules.telegram_soroush import service as soroush_service

        await soroush_service.get_destination(session, ctx, destination_id)  # tenant-checked existence
    channel.soroush_destination_id = destination_id
    await session.flush()
    return channel


async def set_channel_igap_destination(session: AsyncSession, ctx: TenantContext, channel_id: str, destination_id: str | None) -> Channel:
    """Same as `set_channel_rubika_destination`, for the iGap link."""
    ctx.require_permission("workspace.channels")
    channel = await get_channel(session, ctx, channel_id)
    if destination_id is not None:
        from dastyar.modules.telegram_igap import service as igap_service

        await igap_service.get_destination(session, ctx, destination_id)  # tenant-checked existence
    channel.igap_destination_id = destination_id
    await session.flush()
    return channel


async def set_channel_schedule(session: AsyncSession, ctx: TenantContext, channel_id: str, mode, config: dict | None = None) -> Channel:
    """Default queue mode (فوری/زمان‌دار/دوره‌ای/پیش‌نویس) content sent
    straight to the bot uses when routed to this Channel — `config` is
    only meaningful for SCHEDULED/RECURRING, same shape as
    `PublishingJob.recurrence`.
    """
    ctx.require_permission("workspace.channels")
    channel = await get_channel(session, ctx, channel_id)
    channel.default_schedule_mode = mode
    channel.default_schedule_config = config
    await session.flush()
    return channel


async def set_channel_default_destination(session: AsyncSession, ctx: TenantContext, channel_id: str, is_default: bool) -> Channel:
    """Whether ambient/forwarded content (`bot/handlers/auto_publish.py`,
    no menu button) is routed to this Channel — «📌 انتخاب کانال/کانال‌های
    پیش‌فرض» on the Post-Subscription panel.
    """
    ctx.require_permission("workspace.channels")
    channel = await get_channel(session, ctx, channel_id)
    channel.is_default_destination = is_default
    await session.flush()
    return channel


async def remove_channel(session: AsyncSession, ctx: TenantContext, channel_id: str) -> None:
    ctx.require_permission("workspace.channels")
    channel = (await session.execute(tenant_scoped(select(Channel).where(Channel.id == channel_id), Channel, ctx))).scalar_one_or_none()
    if channel is None:
        raise NotFound(f"channel {channel_id} not found")
    await session.delete(channel)
    await session.flush()
    await audit_service.log_workspace_action(
        session, workspace_id=ctx.workspace_id, actor_user_id=ctx.user_id,
        action="channel.remove", target_type="Channel", target_id=channel_id,
    )
