""""📊 گزارش‌ها → آخرین پیام‌های منتشرشده": list/edit/delete for messages
the Publishing worker actually sent to a Channel (`PublishedMessage`,
recorded by `workers/tasks.py::_publish_job_content` the moment Telegram
returns a `message_id` for a successful send). Tenant-scoped like every
other workspace service — never trust a caller-provided `message_id`,
always resolve through `tenant_scoped`/`assert_row_in_tenant` first.
"""

import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.core.exceptions import NotFound
from dastyar.core.tenant import TenantContext, assert_row_in_tenant, tenant_scoped
from dastyar.integrations.telegram_api import TelegramAPIError, delete_channel_message, edit_message_caption, edit_message_text
from dastyar.models.content import PublishedMessage
from dastyar.models.enums import ContentType
from dastyar.models.platform import User


async def record_published_message(
    session: AsyncSession,
    *,
    workspace_id: str,
    channel_id: str,
    job_id: str | None,
    sender_user_id: str | None = None,
    content_type: ContentType,
    chat_id: str,
    message_id: int,
    caption: str,
) -> PublishedMessage:
    row = PublishedMessage(
        workspace_id=workspace_id, channel_id=channel_id, job_id=job_id, sender_user_id=sender_user_id,
        content_type=content_type, chat_id=str(chat_id), message_id=message_id, caption=caption,
    )
    session.add(row)
    await session.flush()
    return row


async def list_recent(
    session: AsyncSession,
    ctx: TenantContext,
    *,
    limit: int = 20,
    since: datetime.datetime | None = None,
    until: datetime.datetime | None = None,
    sender_user_id: str | None = None,
) -> list[PublishedMessage]:
    """`since`/`until`/`sender_user_id` back "📊 گزارش‌ها → گزارش پیشرفته"'s
    combinable time-range + per-admin filters — every filter is optional
    and independent, so a caller can apply just one, both, or neither
    (the plain "🗂 آخرین پیام‌های منتشرشده" list keeps calling this with
    no filters at all).
    """
    stmt = tenant_scoped(select(PublishedMessage), PublishedMessage, ctx)
    if since is not None:
        stmt = stmt.where(PublishedMessage.created_at >= since)
    if until is not None:
        stmt = stmt.where(PublishedMessage.created_at <= until)
    if sender_user_id is not None:
        stmt = stmt.where(PublishedMessage.sender_user_id == sender_user_id)
    stmt = stmt.order_by(PublishedMessage.created_at.desc()).limit(limit)
    return list((await session.execute(stmt)).scalars().all())


async def list_senders(session: AsyncSession, ctx: TenantContext) -> list[User]:
    """Every distinct user who has actually published something in this
    workspace — backs the "👤 ادمین" filter's picker, deliberately built
    from real `PublishedMessage` rows rather than `workspace_service.
    list_members` (which requires the `workspace.members` permission a
    plain member viewing their own Reports may not hold, and would list
    members who never actually sent anything).
    """
    stmt = (
        select(User)
        .join(PublishedMessage, PublishedMessage.sender_user_id == User.id)
        .where(PublishedMessage.workspace_id == ctx.workspace_id)
        .distinct()
    )
    return list((await session.execute(stmt)).scalars().all())


async def get_message(session: AsyncSession, ctx: TenantContext, message_row_id: str) -> PublishedMessage:
    row = (await session.execute(tenant_scoped(select(PublishedMessage).where(PublishedMessage.id == message_row_id), PublishedMessage, ctx))).scalar_one_or_none()
    if row is None:
        raise NotFound(f"published message {message_row_id} not found in this workspace")
    assert_row_in_tenant(row, ctx)
    return row


async def edit_message(session: AsyncSession, row: PublishedMessage, new_text: str) -> None:
    """Dispatches to the right Telegram edit call based on what kind of
    message this was — a TEXT publish has no caption, only body text;
    everything else (photo/video/file/voice) can only have its caption
    edited. Raises `TelegramAPIError` on failure (e.g. the channel post
    was deleted directly in Telegram) — the caller decides how to surface
    that to the user; this never swallows it.
    """
    if row.content_type == ContentType.TEXT:
        await edit_message_text(row.chat_id, row.message_id, new_text)
    else:
        await edit_message_caption(row.chat_id, row.message_id, new_text)
    row.caption = new_text
    await session.flush()


async def delete_published_message(session: AsyncSession, row: PublishedMessage) -> bool:
    """Deletes the channel post itself first, then this row. Returns False
    (row still deleted here regardless — a post already gone from
    Telegram shouldn't keep cluttering the list forever) when the
    Telegram-side delete failed, so a bulk-delete caller can report an
    accurate per-item success/failure count.
    """
    ok = True
    try:
        await delete_channel_message(row.chat_id, row.message_id)
    except TelegramAPIError:
        ok = False
    await session.delete(row)
    await session.flush()
    return ok
