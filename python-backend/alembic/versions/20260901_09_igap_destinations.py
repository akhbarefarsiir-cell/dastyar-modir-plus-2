"""Adds the iGap (آیگپ) internal-messenger destination table — same shape
as `rubika_destinations`/`bale_destinations`/`eitaa_destinations`/
`soroush_destinations`, reached from a Channel's own "🔄 اتصال به
پیام‌رسان‌های داخلی" screen. `channels.igap_destination_id` mirrors the
other four, independent of them all.

Revision ID: 20260901_09
Revises: 20260901_08
"""
from alembic import op
import sqlalchemy as sa

revision = "20260901_09"
down_revision = "20260901_08"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "igap_destinations",
        sa.Column("workspace_id", sa.String(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("igap_room_id", sa.String(length=64), nullable=False),
        sa.Column("bot_token_ref", sa.String(length=255), nullable=False),
        sa.Column("proxy_url", sa.String(length=255), nullable=True),
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_igap_destinations_workspace_id", "igap_destinations", ["workspace_id"])

    op.add_column("channels", sa.Column("igap_destination_id", sa.String(), nullable=True))
    op.create_foreign_key("fk_channels_igap_destination_id", "channels", "igap_destinations", ["igap_destination_id"], ["id"])


def downgrade() -> None:
    op.drop_constraint("fk_channels_igap_destination_id", "channels", type_="foreignkey")
    op.drop_column("channels", "igap_destination_id")

    op.drop_index("ix_igap_destinations_workspace_id", table_name="igap_destinations")
    op.drop_table("igap_destinations")
