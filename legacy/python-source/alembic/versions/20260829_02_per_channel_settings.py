"""Per-channel settings: signature template, watermark, Rubika link,
default publish queue mode, default-destination flag, and channel-scoped
caption cleanup rules.

Revision ID: 20260829_02
Revises: 20260829_01
"""
from alembic import op
import sqlalchemy as sa

revision = "20260829_02"
down_revision = "20260829_01"
branch_labels = None
depends_on = None

_schedule_mode_enum = sa.Enum(
    "IMMEDIATE", "SCHEDULED", "RECURRING", "MANUAL_APPROVAL",
    name="schedulemode", create_type=False,
)


def upgrade() -> None:
    op.add_column("channels", sa.Column("is_default_destination", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("channels", sa.Column("signature_template_id", sa.String(), nullable=True))
    op.add_column("channels", sa.Column("watermark_config", sa.JSON(), nullable=True))
    op.add_column("channels", sa.Column("rubika_destination_id", sa.String(), nullable=True))
    op.add_column("channels", sa.Column("default_schedule_mode", _schedule_mode_enum, nullable=False, server_default="IMMEDIATE"))
    op.add_column("channels", sa.Column("default_schedule_config", sa.JSON(), nullable=True))
    op.create_foreign_key("fk_channels_signature_template_id", "channels", "templates", ["signature_template_id"], ["id"])
    op.create_foreign_key("fk_channels_rubika_destination_id", "channels", "rubika_destinations", ["rubika_destination_id"], ["id"])

    op.add_column("formatting_rules", sa.Column("channel_id", sa.String(), nullable=True))
    op.create_index("ix_formatting_rules_channel_id", "formatting_rules", ["channel_id"])
    op.create_foreign_key("fk_formatting_rules_channel_id", "formatting_rules", "channels", ["channel_id"], ["id"])


def downgrade() -> None:
    op.drop_constraint("fk_formatting_rules_channel_id", "formatting_rules", type_="foreignkey")
    op.drop_index("ix_formatting_rules_channel_id", table_name="formatting_rules")
    op.drop_column("formatting_rules", "channel_id")

    op.drop_constraint("fk_channels_rubika_destination_id", "channels", type_="foreignkey")
    op.drop_constraint("fk_channels_signature_template_id", "channels", type_="foreignkey")
    op.drop_column("channels", "default_schedule_config")
    op.drop_column("channels", "default_schedule_mode")
    op.drop_column("channels", "rubika_destination_id")
    op.drop_column("channels", "watermark_config")
    op.drop_column("channels", "signature_template_id")
    op.drop_column("channels", "is_default_destination")
