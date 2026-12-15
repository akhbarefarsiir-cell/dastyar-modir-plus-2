"""`published_messages.sender_user_id` — who actually submitted the
content that led to a given send (copied from `Content.created_by` at
record time), backing "📊 گزارش‌ها → گزارش پیشرفته"'s per-admin filter
alongside its existing time-range filter.

Revision ID: 20260901_03
Revises: 20260901_02
"""
from alembic import op
import sqlalchemy as sa

revision = "20260901_03"
down_revision = "20260901_02"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("published_messages", sa.Column("sender_user_id", sa.String(), sa.ForeignKey("users.id"), nullable=True))
    op.create_index("ix_published_messages_sender_user_id", "published_messages", ["sender_user_id"])


def downgrade() -> None:
    op.drop_index("ix_published_messages_sender_user_id", table_name="published_messages")
    op.drop_column("published_messages", "sender_user_id")
