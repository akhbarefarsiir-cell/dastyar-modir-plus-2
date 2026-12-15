from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from dastyar.db.base import Base

MODULE_KEY = "telegram_eitaa"


class EitaaDestination(Base):
    """A workspace's own Eitaa (ایتا) bot+chat pair to mirror a Channel's
    content into, via eitaayar.ir's bot API — same shape as
    `RubikaDestination`/`BaleDestination`, reached the same way from a
    Channel's own "🔄 اتصال به پیام‌رسان‌های داخلی" screen
    (`bot/handlers/channel_settings.py`'s `cheitaa:*` flow). Gated behind
    `module_service.require_module_enabled` (a per-workspace toggle in
    ⚙️ تنظیمات) so creating a destination is unreachable until the
    workspace turns the module on.

    `bot_token_ref` is eitaayar.ir's own full token shape (e.g.
    "bot208958:<hash>"), used as-is in the API base URL — unlike Rubika/
    Bale, eitaayar has no separate numeric bot id.
    """

    __tablename__ = "eitaa_destinations"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    eitaa_chat_id: Mapped[str] = mapped_column(String(64))
    bot_token_ref: Mapped[str] = mapped_column(String(255))
    proxy_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
