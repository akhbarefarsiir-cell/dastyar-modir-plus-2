"""Adds the Soroush Plus (سروش پلاس) internal-messenger destination table —
same shape as `rubika_destinations`/`bale_destinations`/`eitaa_destinations`,
reached from a Channel's own "🔄 اتصال به پیام‌رسان‌های داخلی" screen.
`channels.soroush_destination_id` mirrors the other three, independent of
them all.

Revision ID: 20260901_08
Revises: 20260901_07
"""
from alembic import op
import sqlalchemy as sa

revision = "20260901_08"
down_revision = "20260901_07"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "soroush_destinations",
        sa.Column("workspace_id", sa.String(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("soroush_chat_id", sa.String(length=64), nullable=False),
        sa.Column("bot_token_ref", sa.String(length=255), nullable=False),
        sa.Column("proxy_url", sa.String(length=255), nullable=True),
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_soroush_destinations_workspace_id", "soroush_destinations", ["workspace_id"])

    op.add_column("channels", sa.Column("soroush_destination_id", sa.String(), nullable=True))
    op.create_foreign_key("fk_channels_soroush_destination_id", "channels", "soroush_destinations", ["soroush_destination_id"], ["id"])


def downgrade() -> None:
    op.drop_constraint("fk_channels_soroush_destination_id", "channels", type_="foreignkey")
    op.drop_column("channels", "soroush_destination_id")

    op.drop_index("ix_soroush_destinations_workspace_id", table_name="soroush_destinations")
    op.drop_table("soroush_destinations")
