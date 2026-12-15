"""Track which Workspace member actually submitted a Payment (manual
"هماهنگی با مدیر" request or card-to-card receipt) — needed so the
reviewing Platform Admin can see the requester's username on the payment
detail screen, not just the workspace.

Revision ID: 20260831_04
Revises: 20260831_03
"""
from alembic import op
import sqlalchemy as sa

revision = "20260831_04"
down_revision = "20260831_03"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("payments", sa.Column("requester_user_id", sa.String(), nullable=True))
    op.create_foreign_key(
        "fk_payments_requester_user_id", "payments", "users", ["requester_user_id"], ["id"]
    )


def downgrade() -> None:
    op.drop_constraint("fk_payments_requester_user_id", "payments", type_="foreignkey")
    op.drop_column("payments", "requester_user_id")
