from sqlalchemy import ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from dastyar.db.base import Base

FEATURE_KEY = "transfer_bots_enabled"


class TransferConnection(Base):
    """A standalone transfer bot (ربات انتقال محتوا به پیام‌رسان‌های داخلی /
    به واتس‌اپ, or any later bot speaking Transfer Protocol v1) this
    Workspace paired with from "🔄 پیام‌رسان‌های داخلی → 🔌 ربات‌های انتقال".
    The API key and webhook secret come back from the transfer bot's
    `POST /api/v1/pair` once and are stored Fernet-encrypted
    (`transfer_service`), never shown again.
    """

    __tablename__ = "transfer_connections"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    base_url: Mapped[str] = mapped_column(String(255))
    service_kind: Mapped[str] = mapped_column(String(64))
    remote_client_id: Mapped[str] = mapped_column(String(64))
    api_key_enc: Mapped[str] = mapped_column(Text)
    webhook_secret_enc: Mapped[str] = mapped_column(Text)
    last_error: Mapped[str | None] = mapped_column(String(500), nullable=True)


class ChannelTransferLink(Base):
    """One destination on a transfer bot (its own id, e.g. a Bale channel or
    a WhatsApp channel registered there) that a Channel's published posts
    are also sent to. A Channel can have any number of these, across any
    number of connections."""

    __tablename__ = "channel_transfer_links"
    __table_args__ = (UniqueConstraint("channel_id", "connection_id", "remote_destination_id", name="uq_channel_transfer_link"),)

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    channel_id: Mapped[str] = mapped_column(ForeignKey("channels.id", ondelete="CASCADE"), index=True)
    connection_id: Mapped[str] = mapped_column(ForeignKey("transfer_connections.id", ondelete="CASCADE"), index=True)
    remote_destination_id: Mapped[str] = mapped_column(String(64))
    destination_name: Mapped[str] = mapped_column(String(255))
    messenger: Mapped[str] = mapped_column(String(32))
