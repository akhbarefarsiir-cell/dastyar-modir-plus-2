"""Workspace side of Transfer Protocol v1: pairing with standalone transfer
bots (🔌 ربات‌های انتقال), linking a Channel to destinations on them, and
handing each published post to those bots after the Telegram publish.

The transfer bot owns delivery from there on (its own queue, retries and
per-messenger formatting), so a relay here is one HTTP call per connection;
a failure is logged and recorded on the connection, and never fails the
Telegram publish itself — same contract as the older `_relay_to_*` relays.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import logging
from collections import defaultdict

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from dastyar.config import get_settings
from dastyar.core.exceptions import NotFound
from dastyar.core.tenant import TenantContext, tenant_scoped
from dastyar.integrations.telegram_api import download_file_bytes
from dastyar.integrations.transfer_client import TransferClient, TransferError, normalize_base_url
from dastyar.models.content import Content
from dastyar.models.enums import ContentType
from dastyar.models.transfer import ChannelTransferLink, TransferConnection
from dastyar.models.workspace import Channel
from dastyar.services import audit_service, workspace_service

logger = logging.getLogger(__name__)

MEDIA_TYPES = {ContentType.PHOTO, ContentType.VIDEO, ContentType.FILE, ContentType.VOICE}
FILENAME_BY_CONTENT_TYPE = {ContentType.PHOTO: "photo.jpg", ContentType.VIDEO: "video.mp4", ContentType.FILE: "document", ContentType.VOICE: "voice.ogg"}
RETRY_DELAY_SECONDS = 2.0


# ------------------------------------------------------------------ secrets

def _fernet() -> Fernet:
    # Derived from SECRET_KEY: rotating SECRET_KEY means pairing again.
    key = base64.urlsafe_b64encode(hashlib.sha256(f"transfer-connections:{get_settings().secret_key}".encode()).digest())
    return Fernet(key)


def _encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def _decrypt(value: str) -> str:
    try:
        return _fernet().decrypt(value.encode()).decode()
    except InvalidToken as exc:
        raise TransferError("key_unreadable", "stored API key can't be decrypted (SECRET_KEY changed?); pair this transfer bot again") from exc


def client_for(connection: TransferConnection) -> TransferClient:
    return TransferClient(connection.base_url, _decrypt(connection.api_key_enc))


# -------------------------------------------------------------- connections

async def list_connections(session: AsyncSession, ctx: TenantContext) -> list[TransferConnection]:
    stmt = tenant_scoped(select(TransferConnection), TransferConnection, ctx).order_by(TransferConnection.created_at)
    return list((await session.execute(stmt)).scalars().all())


async def get_connection(session: AsyncSession, ctx: TenantContext, connection_id: str) -> TransferConnection:
    stmt = tenant_scoped(select(TransferConnection).where(TransferConnection.id == connection_id), TransferConnection, ctx)
    connection = (await session.execute(stmt)).scalar_one_or_none()
    if connection is None:
        raise NotFound(f"transfer connection {connection_id} not found")
    return connection


async def pair_connection(session: AsyncSession, ctx: TenantContext, *, name: str, base_url: str, code: str) -> TransferConnection:
    """`base_url` must already be normalized (`normalize_base_url`). Raises
    TransferError when the transfer bot refuses the code or can't be reached."""
    ctx.require_permission("workspace.settings")
    result = await TransferClient(base_url).pair(code)
    connection = TransferConnection(
        workspace_id=ctx.workspace_id, name=name[:255], base_url=base_url, service_kind=result.service[:64] or "unknown",
        remote_client_id=result.client_id[:64], api_key_enc=_encrypt(result.api_key), webhook_secret_enc=_encrypt(result.webhook_secret),
    )
    session.add(connection)
    await session.flush()
    await audit_service.log_workspace_action(
        session, workspace_id=ctx.workspace_id, actor_user_id=ctx.user_id,
        action="transfer_connection.pair", target_type="TransferConnection", target_id=connection.id,
    )
    return connection


async def remove_connection(session: AsyncSession, ctx: TenantContext, connection_id: str) -> None:
    ctx.require_permission("workspace.settings")
    connection = await get_connection(session, ctx, connection_id)
    await session.execute(delete(ChannelTransferLink).where(ChannelTransferLink.connection_id == connection.id))
    await session.delete(connection)
    await session.flush()
    await audit_service.log_workspace_action(
        session, workspace_id=ctx.workspace_id, actor_user_id=ctx.user_id,
        action="transfer_connection.remove", target_type="TransferConnection", target_id=connection_id,
    )


def check_base_url(raw: str) -> str:
    """Raises ValueError(reason) — see `normalize_base_url`."""
    return normalize_base_url(raw, allow_private=get_settings().transfer_allow_private_urls)


# ------------------------------------------------------------ channel links

async def list_channel_links(session: AsyncSession, ctx: TenantContext, channel_id: str) -> list[ChannelTransferLink]:
    stmt = tenant_scoped(select(ChannelTransferLink).where(ChannelTransferLink.channel_id == channel_id), ChannelTransferLink, ctx).order_by(ChannelTransferLink.created_at)
    return list((await session.execute(stmt)).scalars().all())


async def link_destination(session: AsyncSession, ctx: TenantContext, *, channel_id: str, connection_id: str, destination: dict) -> ChannelTransferLink:
    """`destination` is one item of the transfer bot's destination list
    (`id`, `name`, `messenger`). Linking the same one twice is a no-op."""
    ctx.require_permission("workspace.channels")
    await workspace_service.get_channel(session, ctx, channel_id)
    await get_connection(session, ctx, connection_id)
    remote_id = str(destination["id"])[:64]
    existing = (await session.execute(select(ChannelTransferLink).where(
        ChannelTransferLink.channel_id == channel_id, ChannelTransferLink.connection_id == connection_id,
        ChannelTransferLink.remote_destination_id == remote_id,
    ))).scalar_one_or_none()
    if existing is not None:
        return existing
    link = ChannelTransferLink(
        workspace_id=ctx.workspace_id, channel_id=channel_id, connection_id=connection_id, remote_destination_id=remote_id,
        destination_name=str(destination.get("name") or remote_id)[:255], messenger=str(destination.get("messenger") or "?")[:32],
    )
    session.add(link)
    await session.flush()
    return link


async def unlink(session: AsyncSession, ctx: TenantContext, link_id: str) -> ChannelTransferLink:
    ctx.require_permission("workspace.channels")
    stmt = tenant_scoped(select(ChannelTransferLink).where(ChannelTransferLink.id == link_id), ChannelTransferLink, ctx)
    link = (await session.execute(stmt)).scalar_one_or_none()
    if link is None:
        raise NotFound(f"transfer link {link_id} not found")
    await session.delete(link)
    await session.flush()
    return link


# -------------------------------------------------------------------- relay

async def channel_has_links(session: AsyncSession, channel_id: str) -> bool:
    stmt = select(ChannelTransferLink.id).where(ChannelTransferLink.channel_id == channel_id).limit(1)
    return (await session.execute(stmt)).first() is not None


async def relay_published_content(session: AsyncSession, channel: Channel, content: Content, caption_html: str, *, job_id: str) -> None:
    """Hand one published post to every transfer bot this Channel is linked
    to. The Idempotency-Key is stable per (job, channel), so a re-run of the
    same publishing job never makes a transfer bot send twice."""
    links = list((await session.execute(select(ChannelTransferLink).where(ChannelTransferLink.channel_id == channel.id))).scalars().all())
    if not links:
        return
    by_connection: dict[str, list[str]] = defaultdict(list)
    for link in links:
        by_connection[link.connection_id].append(link.remote_destination_id)
    connections = (await session.execute(select(TransferConnection).where(TransferConnection.id.in_(by_connection)))).scalars().all()

    content_type, file_bytes = await _payload(content)
    if content_type is ContentType.TEXT and not caption_html.strip():
        return
    for connection in connections:
        try:
            await _deliver_with_retry(
                client_for(connection), idempotency_key=f"dastyar:{job_id}:{channel.id}", destination_ids=by_connection[connection.id],
                content_type=content_type.value, text_html=caption_html, file_bytes=file_bytes,
                file_name=FILENAME_BY_CONTENT_TYPE.get(content_type) if file_bytes is not None else None, client_ref=job_id,
            )
            connection.last_error = None
        except TransferError as exc:
            connection.last_error = f"{exc.code}: {exc}"[:500]
            logger.warning("Transfer relay failed for channel=%s connection=%s: %s", channel.id, connection.id, connection.last_error)


async def _payload(content: Content) -> tuple[ContentType, bytes | None]:
    file_id = (content.raw_payload or {}).get("file_id")
    if content.content_type not in MEDIA_TYPES or not file_id:
        return ContentType.TEXT, None
    try:
        return content.content_type, await download_file_bytes(file_id)
    except Exception as exc:  # noqa: BLE001 — any download failure degrades to text, never fails the relay
        # e.g. over Telegram's 20 MB bot download limit: still send the text.
        logger.warning("Transfer relay: media download failed (%s); sending text only", exc)
        return ContentType.TEXT, None


async def _deliver_with_retry(client: TransferClient, **kwargs) -> None:
    try:
        await client.deliver(**kwargs)
    except TransferError as exc:
        if not exc.retryable:
            raise
        await asyncio.sleep(RETRY_DELAY_SECONDS)
        await client.deliver(**kwargs)
