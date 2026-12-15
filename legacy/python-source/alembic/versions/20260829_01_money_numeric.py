"""Use exact NUMERIC for subscription prices and payment amounts.

Revision ID: 20260829_01
Revises: c1a2b3d4e5f6
"""
from alembic import op
import sqlalchemy as sa

revision = "20260829_01"
down_revision = "c1a2b3d4e5f6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # PostgreSQL: existing floating-point values are converted explicitly.
    op.alter_column(
        "plans",
        "price",
        existing_type=sa.Float(),
        type_=sa.Numeric(18, 2),
        existing_nullable=True,
        postgresql_using="price::numeric(18,2)",
    )
    op.alter_column(
        "payments",
        "amount",
        existing_type=sa.Float(),
        type_=sa.Numeric(18, 2),
        postgresql_using="amount::numeric(18,2)",
    )


def downgrade() -> None:
    op.alter_column(
        "payments",
        "amount",
        existing_type=sa.Numeric(18, 2),
        type_=sa.Float(),
        existing_nullable=False,
        postgresql_using="amount::double precision",
    )
    op.alter_column(
        "plans",
        "price",
        existing_type=sa.Numeric(18, 2),
        type_=sa.Float(),
        existing_nullable=True,
        postgresql_using="price::double precision",
    )
