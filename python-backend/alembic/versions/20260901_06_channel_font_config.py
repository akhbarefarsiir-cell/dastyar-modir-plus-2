"""Per-channel font override for "🎴 تولید محتوای تصویری" (story/post
generation) — a single JSON column on `channels`, same shape/convention
as the existing `watermark_config`/`instagram_content_config` columns.
Keyed by weight (bold/medium/regular); a missing weight falls through to
the platform-wide default font for that weight
(`content_font_service.resolve_font_bytes_for_channel`).

Revision ID: 20260901_06
Revises: 20260901_05
"""
from alembic import op
import sqlalchemy as sa

revision = "20260901_06"
down_revision = "20260901_05"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("channels", sa.Column("instagram_font_config", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("channels", "instagram_font_config")
