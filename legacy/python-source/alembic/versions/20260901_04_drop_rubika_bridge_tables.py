"""Removes the "🔄 Telegram → Rubika" external-source-monitoring bridge
(TelegramSource -> TransferRoute -> RubikaDestination, with TransferJob/
MessageMap bookkeeping) — confirmed by the user to be an unused
duplicate of the much simpler per-channel Rubika link
(`Channel.rubika_destination_id`, `bot/handlers/channel_settings.py`'s
"🔄 اتصال به پیام‌رسان‌های داخلی" screen), which stays untouched and
keeps using `rubika_destinations` on its own.

Revision ID: 20260901_04
Revises: 20260901_03
"""
from alembic import op
import sqlalchemy as sa

revision = "20260901_04"
down_revision = "20260901_03"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_index("ix_transfer_jobs_workspace_id", table_name="transfer_jobs")
    op.drop_index("ix_transfer_jobs_route_id", table_name="transfer_jobs")
    op.drop_table("transfer_jobs")

    op.drop_index("ix_message_maps_workspace_id", table_name="message_maps")
    op.drop_index("ix_message_maps_route_id", table_name="message_maps")
    op.drop_table("message_maps")

    op.drop_index("ix_transfer_routes_workspace_id", table_name="transfer_routes")
    op.drop_table("transfer_routes")

    op.drop_index("ix_telegram_sources_workspace_id", table_name="telegram_sources")
    op.drop_table("telegram_sources")


def downgrade() -> None:
    op.create_table(
        "telegram_sources",
        sa.Column("workspace_id", sa.String(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("telegram_channel", sa.String(length=255), nullable=False),
        sa.Column("chat_id", sa.String(length=64), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_telegram_sources_workspace_id", "telegram_sources", ["workspace_id"])

    op.create_table(
        "transfer_routes",
        sa.Column("workspace_id", sa.String(), nullable=False),
        sa.Column("source_id", sa.String(), nullable=False),
        sa.Column("destination_ids", sa.JSON(), nullable=False),
        sa.Column("content_rules", sa.JSON(), nullable=False),
        sa.Column("formatting_rules", sa.JSON(), nullable=False),
        sa.Column("schedule", sa.JSON(), nullable=False),
        sa.Column("retry_policy", sa.JSON(), nullable=False),
        sa.Column("dedup_enabled", sa.Boolean(), nullable=False),
        sa.Column("transfer_as_is", sa.Boolean(), nullable=False),
        sa.Column("template_id", sa.String(), nullable=True),
        sa.Column("status", sa.Enum("ACTIVE", "PAUSED", name="transferroutestatus"), nullable=False),
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["source_id"], ["telegram_sources.id"]),
        sa.ForeignKeyConstraint(["template_id"], ["templates.id"]),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_transfer_routes_workspace_id", "transfer_routes", ["workspace_id"])

    op.create_table(
        "message_maps",
        sa.Column("workspace_id", sa.String(), nullable=False),
        sa.Column("route_id", sa.String(), nullable=False),
        sa.Column("destination_id", sa.String(), nullable=False),
        sa.Column("source_message_id", sa.String(length=64), nullable=False),
        sa.Column("destination_message_id", sa.String(length=64), nullable=True),
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["destination_id"], ["rubika_destinations.id"]),
        sa.ForeignKeyConstraint(["route_id"], ["transfer_routes.id"]),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("route_id", "destination_id", "source_message_id", name="uq_message_map_route_destination_source"),
    )
    op.create_index("ix_message_maps_route_id", "message_maps", ["route_id"])
    op.create_index("ix_message_maps_workspace_id", "message_maps", ["workspace_id"])

    op.create_table(
        "transfer_jobs",
        sa.Column("workspace_id", sa.String(), nullable=False),
        sa.Column("route_id", sa.String(), nullable=False),
        sa.Column("source_message_id", sa.String(length=64), nullable=False),
        sa.Column("status", sa.Enum("PENDING", "PROCESSING", "PUBLISHED", "FAILED", "RETRYING", "DEAD", name="jobstatus"), nullable=False),
        sa.Column("retry_count", sa.Integer(), nullable=False),
        sa.Column("last_error", sa.String(length=2000), nullable=True),
        sa.Column("content_payload", sa.JSON(), nullable=False),
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["route_id"], ["transfer_routes.id"]),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_transfer_jobs_route_id", "transfer_jobs", ["route_id"])
    op.create_index("ix_transfer_jobs_workspace_id", "transfer_jobs", ["workspace_id"])
