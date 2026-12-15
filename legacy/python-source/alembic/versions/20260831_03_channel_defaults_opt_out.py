"""Opt-out flags for the platform-wide default signature and default
watermark that now apply to every channel unless a channel explicitly
turns one off (or sets its own custom signature/watermark, which already
takes priority).

Revision ID: 20260831_03
Revises: 20260831_02
"""
from alembic import op
import sqlalchemy as sa

revision = "20260831_03"
down_revision = "20260831_02"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("channels", sa.Column("signature_default_disabled", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("channels", sa.Column("watermark_default_disabled", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("channels", "watermark_default_disabled")
    op.drop_column("channels", "signature_default_disabled")
