"""Adds the Bale (بله) and Eitaa (ایتا) internal-messenger destinations —
same shape as `rubika_destinations`, reached from a Channel's own "🔄
اتصال به پیام‌رسان‌های داخلی" screen. `channels.bale_destination_id` /
`channels.eitaa_destination_id` mirror `channels.rubika_destination_id`,
independent of one another and of the Rubika link.

Revision ID: 20260901_05
Revises: 20260901_04
"""
from alembic import op
import sqlalchemy as sa

revision = "20260901_05"
down_revision = "20260901_04"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "bale_destinations",
        sa.Column("workspace_id", sa.String(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("bale_chat_id", sa.String(length=64), nullable=False),
        sa.Column("bot_token_ref", sa.String(length=255), nullable=False),
        sa.Column("proxy_url", sa.String(length=255), nullable=True),
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_bale_destinations_workspace_id", "bale_destinations", ["workspace_id"])

    op.create_table(
        "eitaa_destinations",
        sa.Column("workspace_id", sa.String(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("eitaa_chat_id", sa.String(length=64), nullable=False),
        sa.Column("bot_token_ref", sa.String(length=255), nullable=False),
        sa.Column("proxy_url", sa.String(length=255), nullable=True),
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_eitaa_destinations_workspace_id", "eitaa_destinations", ["workspace_id"])

    op.add_column("channels", sa.Column("bale_destination_id", sa.String(), nullable=True))
    op.add_column("channels", sa.Column("eitaa_destination_id", sa.String(), nullable=True))
    op.create_foreign_key("fk_channels_bale_destination_id", "channels", "bale_destinations", ["bale_destination_id"], ["id"])
    op.create_foreign_key("fk_channels_eitaa_destination_id", "channels", "eitaa_destinations", ["eitaa_destination_id"], ["id"])


def downgrade() -> None:
    op.drop_constraint("fk_channels_eitaa_destination_id", "channels", type_="foreignkey")
    op.drop_constraint("fk_channels_bale_destination_id", "channels", type_="foreignkey")
    op.drop_column("channels", "eitaa_destination_id")
    op.drop_column("channels", "bale_destination_id")

    op.drop_index("ix_eitaa_destinations_workspace_id", table_name="eitaa_destinations")
    op.drop_table("eitaa_destinations")

    op.drop_index("ix_bale_destinations_workspace_id", table_name="bale_destinations")
    op.drop_table("bale_destinations")
