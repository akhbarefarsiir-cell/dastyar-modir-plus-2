from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from dastyar.db.base import Base

MODULE_KEY = "telegram_igap"


class IgapDestination(Base):
    """A workspace's own iGap (آیگپ) bot+channel pair to mirror a
    Channel's content into — same shape as `RubikaDestination`/
    `BaleDestination`/`EitaaDestination`/`SoroushDestination`, reached the
    same way from a Channel's own "🔄 اتصال به پیام‌رسان‌های داخلی" screen
    (`bot/handlers/channel_settings.py`'s `chigap:*` flow). Gated behind
    `module_service.require_module_enabled` so creating a destination is
    unreachable until the workspace turns the module on.

    `igap_room_id` is iGap's own numeric room id (a `uint64` in its Bot
    API, unlike the other three platforms' free-form string chat ids) —
    stored as a string here like every other destination's chat id column,
    parsed back to int only where the iGap protobuf client needs it
    (`igap_client.py`).
    """

    __tablename__ = "igap_destinations"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    igap_room_id: Mapped[str] = mapped_column(String(64))
    bot_token_ref: Mapped[str] = mapped_column(String(255))
    proxy_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
