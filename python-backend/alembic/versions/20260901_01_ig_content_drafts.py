""""🕘 تولیدات اخیر" — the "🎬 محتوای اینستاگرامی" generated-preview table
(`generated_content_files`, added in 20260831_05) gains the fields needed
to actually re-render/re-edit a generation within its 24-hour window,
instead of only tracking a preview message for auto-delete:
- `status` ("draft" until sent to a channel, then "sent")
- `title`/`body`/`items` — the exact input a generation was made from, so
  "✏️ ویرایش" can re-collect and re-render it
- `file_ids` — the rendered slides' Telegram file ids, so reopening a
  draft from "🕘 تولیدات اخیر" can re-show it without regenerating

Revision ID: 20260901_01
Revises: 20260831_05
"""
from alembic import op
import sqlalchemy as sa

revision = "20260901_01"
down_revision = "20260831_05"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("generated_content_files", sa.Column("status", sa.String(length=16), nullable=False, server_default="sent"))
    op.add_column("generated_content_files", sa.Column("title", sa.String(length=200), nullable=False, server_default=""))
    op.add_column("generated_content_files", sa.Column("body", sa.String(length=2000), nullable=True))
    op.add_column("generated_content_files", sa.Column("items", sa.JSON(), nullable=True))
    op.add_column("generated_content_files", sa.Column("file_ids", sa.JSON(), nullable=False, server_default="[]"))


def downgrade() -> None:
    op.drop_column("generated_content_files", "file_ids")
    op.drop_column("generated_content_files", "items")
    op.drop_column("generated_content_files", "body")
    op.drop_column("generated_content_files", "title")
    op.drop_column("generated_content_files", "status")
