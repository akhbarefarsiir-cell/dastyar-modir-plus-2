"""Per-channel override for the six named "🧹 پاکسازی پیش‌فرض متن" default
cleanup rules (telegram_id/hashtag/external_link/internal_link/
external_hyperlink/internal_hyperlink) — a single JSON column on
`channels`, same shape/convention as the existing `watermark_config`/
`instagram_content_config`/`instagram_font_config` columns. Keyed by rule
key; a missing key falls through to the platform-wide default for that
rule (`template_service.get_effective_cleanup_rules_config`).

Revision ID: 20260901_07
Revises: 20260901_06
"""
from alembic import op
import sqlalchemy as sa

revision = "20260901_07"
down_revision = "20260901_06"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("channels", sa.Column("cleanup_rules_config", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("channels", "cleanup_rules_config")
