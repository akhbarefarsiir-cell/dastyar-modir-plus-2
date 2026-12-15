from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from dastyar.db.base import Base

MODULE_KEY = "telegram_soroush"


class SoroushDestination(Base):
    """A workspace's own Soroush Plus (سروش پلاس) bot+chat pair to mirror a
    Channel's content into — same shape as `RubikaDestination`/
    `BaleDestination`/`EitaaDestination`, reached the same way from a
    Channel's own "🔄 اتصال به پیام‌رسان‌های داخلی" screen
    (`bot/handlers/channel_settings.py`'s `chsoroush:*` flow). Gated behind
    `module_service.require_module_enabled` (a per-workspace toggle in
    🔄 پیام‌رسان‌های داخلی) so creating a destination is unreachable until
    the workspace turns the module on.
    """

    __tablename__ = "soroush_destinations"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    soroush_chat_id: Mapped[str] = mapped_column(String(64))
    bot_token_ref: Mapped[str] = mapped_column(String(255))
    proxy_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
