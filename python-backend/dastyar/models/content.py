import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, String
from sqlalchemy.orm import Mapped, mapped_column

from dastyar.db.base import Base
from dastyar.models.enums import ContentStatus, ContentType, FormattingRuleKind, JobStatus, ScheduleMode


class Template(Base):
    """A user-defined template (section 35). `config` carries type-specific
    parameters (e.g. exclusive-content mode 1-4, story layout/fonts/colors)
    ported from `story_generator.py`/`exclusive_content.py` so those
    formerly hard-coded modes become just data.
    """

    __tablename__ = "templates"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[ContentType] = mapped_column()
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class FormattingRule(Base):
    """One caption/formatting rule, ported from `clean_caption.py` +
    `content_rules_manager.py`. Unlike the old bot, `workspace_id` (and
    optionally `template_id`) scope every rule — no more global rules
    shared across unrelated tenants.

    `channel_id` (nullable) scopes a rule to one specific Channel instead
    of the whole Workspace (redesign spec's per-channel caption cleanup) —
    NULL keeps the original Workspace-wide behavior; a rule with
    `channel_id` set only applies when publishing to that Channel.
    """

    __tablename__ = "formatting_rules"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    channel_id: Mapped[str | None] = mapped_column(ForeignKey("channels.id"), nullable=True, index=True)
    template_id: Mapped[str | None] = mapped_column(ForeignKey("templates.id"), nullable=True)
    kind: Mapped[FormattingRuleKind] = mapped_column()
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class Content(Base):
    """A single piece of content submitted either directly by a user or
    produced by the Telegram->Rubika transfer engine, before it is turned
    into one or more `PublishingJob`s (section 34 - both intake paths meet
    here).
    """

    __tablename__ = "contents"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    created_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    content_type: Mapped[ContentType] = mapped_column()
    raw_payload: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[ContentStatus] = mapped_column(default=ContentStatus.DRAFT)


class PublishingJob(Base):
    """A scheduled/queued publish of one `Content` to one or more
    `Channel`s. `next_run_at` is indexed so the `scheduling_tick` worker can
    poll due jobs cheaply (section 38-39).
    """

    __tablename__ = "publishing_jobs"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    content_id: Mapped[str] = mapped_column(ForeignKey("contents.id"))
    channel_ids: Mapped[list] = mapped_column(JSON, default=list)
    template_id: Mapped[str | None] = mapped_column(ForeignKey("templates.id"), nullable=True)
    schedule_mode: Mapped[ScheduleMode] = mapped_column(default=ScheduleMode.IMMEDIATE)
    run_at: Mapped[datetime.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    recurrence: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    status: Mapped[JobStatus] = mapped_column(default=JobStatus.PENDING)
    retry_count: Mapped[int] = mapped_column(Integer, default=0)
    next_run_at: Mapped[datetime.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    last_error: Mapped[str | None] = mapped_column(String(2000), nullable=True)


class GeneratedContentFile(Base):
    """One "🎬 محتوای اینستاگرامی" generation — created the moment its
    preview is rendered and sent to the admin's own chat, `status="draft"`.
    Two things can happen to it from there:

    - "📝 تعیین کپشن و ارسال در کانال" flips it to `status="sent"` and
      posts it to the channel — it drops out of "🕘 تولیدات اخیر" from
      then on, but the row (and its preview message) still lives out its
      24h window below.
    - "💾 نیازی به ارسال در کانال نیست" just ends the wizard here — the
      row was already a draft, so there's nothing else to do; it shows up
      in "🕘 تولیدات اخیر" until it expires.

    "✏️ ویرایش" (available on every screen this produces — fresh preview
    or a reopened draft) re-collects title/body/items and re-renders,
    UPDATING this same row (new `message_ids`/`file_ids`, same `id` and
    `created_at`) rather than creating a new one — editing never resets
    or extends the 24-hour window it was created with.

    This codebase deliberately never writes user-facing media to local
    disk — every image already lives on Telegram's own servers (a
    `file_id`, or here, the chat+message the freshly-rendered preview was
    posted as) — so replicating the base bot's "حذف فایل‌ها پس از ۲۴
    ساعت" rule (and, by the same 24h clock, "🕘 تولیدات اخیر"'s editing
    window) means *deleting that preview message* once the window is up,
    not a local file. `workers/tasks.py::cleanup_generated_content_previews`
    (an hourly cron, same pattern as `check_pending_gateway_payments`)
    finds rows older than 24h, calls `telegram_api.delete_message` for
    each `message_id`, then removes the row either way. Never the source
    of truth for a channel's own settings (losing a row just means that
    one preview/draft outlives its 24h window until found some other
    way), so no FK cascade concerns.
    """

    __tablename__ = "generated_content_files"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    channel_id: Mapped[str | None] = mapped_column(ForeignKey("channels.id"), nullable=True)
    kind: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16), default="draft")
    title: Mapped[str] = mapped_column(String(200), default="")
    body: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    # `items`: the up-to-5 headlines for a `story_digest` draft; None for
    # every other kind (they use `body` instead).
    items: Mapped[list | None] = mapped_column(JSON, nullable=True)
    chat_id: Mapped[str] = mapped_column(String(64))
    # A multi-slide preview (e.g. `post_multi`) sends several photos —
    # every message id/file id from that one generation travels together.
    message_ids: Mapped[list] = mapped_column(JSON, default=list)
    file_ids: Mapped[list] = mapped_column(JSON, default=list)


class PublishedMessage(Base):
    """One message actually posted to a Channel by `_publish_job_content`
    (`workers/tasks.py`), captured the moment `_send_content` returns
    Telegram's own `message_id` for it. `PublishingJob.channel_ids` only
    ever recorded the *target* channels, never what was actually sent
    where — this is the piece that was missing for "📊 گزارش‌ها → آخرین
    پیام‌های منتشرشده" to be able to list/edit/delete individual posts.

    `caption` mirrors the exact per-channel text `_build_channel_caption`
    rendered for this send (not `Content.raw_payload`'s raw input), so
    editing pre-fills with what the channel is actually showing right now.
    `content_type` decides which Telegram edit call applies: TEXT uses
    `editMessageText`, everything else (photo/video/file/voice) has no
    text of its own to edit — only its caption — so it uses
    `editMessageCaption`. Deleting here means deleting the channel post
    itself first (`telegram_api.delete_channel_message`, the raising
    counterpart of the silent `delete_message` the 24h-preview cron uses)
    and only then removing this row — never the source of truth for
    anything else, so losing a row just means that one post drops out of
    the list a bit early.

    `sender_user_id` (nullable — copied from `Content.created_by` at
    record time) is who actually submitted the content that led to this
    send, backing "📊 گزارش‌ها → گزارش پیشرفته"'s per-admin filter. Only
    ever set for sends that went through the Publishing worker (direct
    content, auto-publish, scheduled/recurring jobs); the Story/Instagram
    generators send straight to a channel without a `PublishingJob` at
    all, so those never create a `PublishedMessage` row in the first
    place — out of scope for this table.
    """

    __tablename__ = "published_messages"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id"), index=True)
    channel_id: Mapped[str] = mapped_column(ForeignKey("channels.id"), index=True)
    job_id: Mapped[str | None] = mapped_column(ForeignKey("publishing_jobs.id"), nullable=True)
    sender_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    content_type: Mapped[ContentType] = mapped_column()
    chat_id: Mapped[str] = mapped_column(String(64))
    message_id: Mapped[int] = mapped_column(Integer)
    caption: Mapped[str | None] = mapped_column(String(4096), nullable=True)
