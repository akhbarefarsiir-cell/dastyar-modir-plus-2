from sqlalchemy import BigInteger, Boolean, ForeignKey, JSON, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from dastyar.db.base import Base
from dastyar.models.enums import ScheduleMode


class WorkspaceMember(Base):
    """Membership of a `User` inside a `Workspace`, with a WORKSPACE-scope
    `Role`. This is the ONLY table that grants a user access to a
    workspace's data — the tenant-scoping layer (`core/tenant.py`) always
    resolves access through this table, never by trusting a `workspace_id`
    supplied by the caller (IDOR defense, section 52).
    """

    __tablename__ = "workspace_members"
    __table_args__ = (UniqueConstraint("workspace_id", "user_id", name="uq_workspace_member"),)

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    role_id: Mapped[str] = mapped_column(ForeignKey("roles.id"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    role: Mapped["Role"] = relationship()


class Channel(Base):
    """A publishing destination owned by a Workspace (Telegram channel/group
    the workspace's bot admin has added). Deliberately generic `platform`
    field so a non-Telegram destination type can be added later without a
    schema change (section 34's "new Sources in the future" requirement
    applies symmetrically to destinations).

    The five per-channel settings columns below (redesign spec: هر کانال
    تنظیمات مستقل خودش را دارد) each fall back to the equivalent
    Workspace-wide setting when unset, so an existing Channel that never
    configures any of these keeps behaving exactly as before this existed:
    - `signature_text`: plain text set directly from the امضا screen
      (`bot/handlers/channel_settings.py`), preferred over any Template.
    - `signature_template_id`: legacy fallback — overrides the job-level
      Template otherwise picked at publish time
      (`workers/tasks.py::_build_caption`).
    - `watermark_config`: same JSON shape as the Workspace-wide
      `WorkspaceSetting["watermark"]` blob (`services/watermark_service.py`).
    - caption cleanup rules live on `FormattingRule.channel_id` instead of
      a column here (a channel can have several).
    - `rubika_destination_id`/`bale_destination_id`/`eitaa_destination_id`/
      `soroush_destination_id`/`igap_destination_id`: this channel's own
      linked mirror in each internal messenger, all independent of one
      another — a channel can link to any combination of Rubika/Bale/
      Eitaa/Soroush Plus/iGap destinations at once.
    - `default_schedule_mode`/`default_schedule_config`: how content sent
      straight to the bot (`bot/handlers/auto_publish.py`) is queued for
      THIS channel — config shape matches `PublishingJob.recurrence`.
    """

    __tablename__ = "channels"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    platform: Mapped[str] = mapped_column(String(32), default="TELEGRAM")
    chat_id: Mapped[str] = mapped_column(String(64))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    # Whether content sent/forwarded straight to the bot (no menu step,
    # `bot/handlers/auto_publish.py`) routes here — defaults True so an
    # existing Channel keeps behaving exactly as it did before this
    # existed; "📌 انتخاب کانال/کانال‌های پیش‌فرض" on the Post-Subscription
    # panel lets a Workspace narrow this down.
    is_default_destination: Mapped[bool] = mapped_column(Boolean, default=True)
    signature_text: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    # When True, this channel never gets the platform-wide default signature
    # (`workspace_service.DEFAULT_CHANNEL_SIGNATURE`) even though
    # `signature_text` is unset — set via the امضا screen's "حذف امضای
    # پیش‌فرض" button. False (the default, for both new and existing
    # channels) means the default signature applies whenever no custom one
    # is set.
    signature_default_disabled: Mapped[bool] = mapped_column(Boolean, default=False)
    signature_template_id: Mapped[str | None] = mapped_column(ForeignKey("templates.id"), nullable=True)
    watermark_config: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # Same idea as `signature_default_disabled`, for the platform-wide
    # default watermark logo (`watermark_service.DEFAULT_LOGO_PATH`)
    # applied whenever `watermark_config` itself is unset.
    watermark_default_disabled: Mapped[bool] = mapped_column(Boolean, default=False)
    rubika_destination_id: Mapped[str | None] = mapped_column(ForeignKey("rubika_destinations.id"), nullable=True)
    bale_destination_id: Mapped[str | None] = mapped_column(ForeignKey("bale_destinations.id"), nullable=True)
    eitaa_destination_id: Mapped[str | None] = mapped_column(ForeignKey("eitaa_destinations.id"), nullable=True)
    soroush_destination_id: Mapped[str | None] = mapped_column(ForeignKey("soroush_destinations.id"), nullable=True)
    igap_destination_id: Mapped[str | None] = mapped_column(ForeignKey("igap_destinations.id"), nullable=True)
    default_schedule_mode: Mapped[ScheduleMode] = mapped_column(default=ScheduleMode.IMMEDIATE)
    default_schedule_config: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # "🎬 محتوای اینستاگرامی" per-channel content generation (story/post
    # background images) — keyed by kind (`story_single`, `story_digest`,
    # `video_cover`, `post_single`, `post_multi`), each value shaped
    # `{"default_removed": bool, "custom_background_file_id": str | None}`.
    # A missing/absent kind key means "use the platform default, as-is" —
    # same missing-means-default convention as `watermark_config` above,
    # so an existing Channel needs no backfill when this was added.
    instagram_content_config: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # This channel's own font override for "🎴 تولید محتوای تصویری"
    # (story/post generation) — keyed by weight (`bold`/`medium`/
    # `regular`, matching `content_font_service.FONT_WEIGHTS`), value is a
    # Telegram file_id. A missing/absent weight key falls through to the
    # platform-wide default font for that weight
    # (`content_font_service.resolve_font_bytes_for_channel`), same
    # missing-means-default convention as `instagram_content_config` above.
    instagram_font_config: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # "🧹 پاکسازی پیش‌فرض متن" per-channel override of the six named,
    # fixed cleanup rules (`content/caption_rules.py`'s
    # `DEFAULT_CLEANUP_RULE_KEYS`: telegram_id/hashtag/external_link/
    # internal_link/external_hyperlink/internal_hyperlink) — keyed by rule
    # key, value `{"enabled": bool, "scope": "line"|"match"}`. A
    # missing/absent key means this channel has no override for that rule
    # and inherits the platform-wide default
    # (`template_service.get_effective_cleanup_rules_config`), same
    # missing-means-default convention as `instagram_content_config` above.
    cleanup_rules_config: Mapped[dict | None] = mapped_column(JSON, nullable=True)


class WorkspaceSetting(Base):
    __tablename__ = "workspace_settings"
    __table_args__ = (UniqueConstraint("workspace_id", "key", name="uq_workspace_setting"),)

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    key: Mapped[str] = mapped_column(String(128))
    value: Mapped[dict] = mapped_column(JSON, default=dict)


class MonitoringGroup(Base):
    """Optional per-workspace Telegram group used purely for broadcast of
    stats/errors/activity (section 42) — never a control surface; all
    management commands are rejected here by the bot dispatcher.
    """

    __tablename__ = "monitoring_groups"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    chat_id: Mapped[str] = mapped_column(BigInteger)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
