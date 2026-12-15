"""Optional cap on how many Subscriptions may be ACTIVE on a Plan at once
(Platform Admin can set it per plan in the plans screen) — nullable, with
None meaning unlimited, so every existing Plan keeps behaving exactly as
before this existed.

Revision ID: 20260919_01
Revises: 20260901_09
"""
from alembic import op
import sqlalchemy as sa

revision = "20260919_01"
down_revision = "20260901_09"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("plans", sa.Column("max_subscribers", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("plans", "max_subscribers")
