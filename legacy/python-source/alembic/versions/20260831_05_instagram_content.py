"""Per-channel "🎬 محتوای اینستاگرامی" content generation settings
(default/custom background image per kind: story_single, story_digest,
video_cover, post_single, post_multi) — a single JSON column on `channels`,
same shape/convention as the existing `watermark_config` column. Also a
new table tracking generated-preview messages so an hourly cron can
delete them after 24 hours (this codebase never writes user media to
local disk, so "auto-delete files" here means deleting the Telegram
preview message itself — see the model's own docstring).

Revision ID: 20260831_05
Revises: 20260831_04
"""
from alembic import op
import sqlalchemy as sa

revision = "20260831_05"
down_revision = "20260831_04"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("channels", sa.Column("instagram_content_config", sa.JSON(), nullable=True))

    op.create_table(
        "generated_content_files",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("workspace_id", sa.String(), sa.ForeignKey("workspaces.id"), nullable=False),
        sa.Column("channel_id", sa.String(), sa.ForeignKey("channels.id"), nullable=True),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("chat_id", sa.String(length=64), nullable=False),
        sa.Column("message_ids", sa.JSON(), nullable=False),
    )
    op.create_index("ix_generated_content_files_workspace_id", "generated_content_files", ["workspace_id"])
    op.create_index("ix_generated_content_files_created_at", "generated_content_files", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_generated_content_files_created_at", table_name="generated_content_files")
    op.drop_index("ix_generated_content_files_workspace_id", table_name="generated_content_files")
    op.drop_table("generated_content_files")
    op.drop_column("channels", "instagram_content_config")
