"""New table tracking every message actually posted to a Channel by the
Publishing worker (`PublishedMessage`) — `publishing_jobs.channel_ids`
only ever recorded target channels, never the resulting sent-message
references, so there was no way to list/edit/delete an individual
published post. Backs "📊 گزارش‌ها → آخرین پیام‌های منتشرشده".

Revision ID: 20260901_02
Revises: 20260901_01
"""
from alembic import op
import sqlalchemy as sa

revision = "20260901_02"
down_revision = "20260901_01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "published_messages",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("workspace_id", sa.String(), sa.ForeignKey("workspaces.id"), nullable=False),
        sa.Column("channel_id", sa.String(), sa.ForeignKey("channels.id"), nullable=False),
        sa.Column("job_id", sa.String(), sa.ForeignKey("publishing_jobs.id"), nullable=True),
        sa.Column("content_type", sa.String(length=32), nullable=False),
        sa.Column("chat_id", sa.String(length=64), nullable=False),
        sa.Column("message_id", sa.Integer(), nullable=False),
        sa.Column("caption", sa.String(length=4096), nullable=True),
    )
    op.create_index("ix_published_messages_workspace_id", "published_messages", ["workspace_id"])
    op.create_index("ix_published_messages_channel_id", "published_messages", ["channel_id"])
    op.create_index("ix_published_messages_created_at", "published_messages", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_published_messages_created_at", table_name="published_messages")
    op.drop_index("ix_published_messages_channel_id", table_name="published_messages")
    op.drop_index("ix_published_messages_workspace_id", table_name="published_messages")
    op.drop_table("published_messages")
