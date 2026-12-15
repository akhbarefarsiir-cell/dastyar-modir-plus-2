from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from dastyar.db.base import Base

MODULE_KEY = "telegram_rubika"


class RubikaDestination(Base):
    """Ported from `rubika_client.py` single bot-token/chat config.
    `proxy_url` lets each destination carry its own Iran-hosted proxy per
    the network limitation documented in `RUBIKA_BRIDGE.md` (section 24 of
    the mapping doc) instead of one process-wide setting.

    A Channel links to one of these directly (`Channel.rubika_destination_id`,
    set from `bot/handlers/channel_settings.py`'s per-channel "🔄 اتصال به
    پیام‌رسان‌های داخلی" screen) — the only way this table is used now that
    the "🔄 Telegram → Rubika" external-source-monitoring bridge
    (TelegramSource/TransferRoute/TransferJob/MessageMap) was removed as a
    confirmed-unused duplicate of this simpler per-channel link.
    """

    __tablename__ = "rubika_destinations"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    rubika_chat_id: Mapped[str] = mapped_column(String(64))
    bot_token_ref: Mapped[str] = mapped_column(String(255))
    proxy_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    template_id: Mapped[str | None] = mapped_column(ForeignKey("templates.id"), nullable=True)
