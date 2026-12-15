"""Channel-level plain-text signature, set directly from the channel's
own امضا screen instead of requiring a pre-existing Template to pick from
(the old picker had no way to create a signature when the Workspace had
no Templates yet).

Revision ID: 20260831_02
Revises: 20260831_01
"""
from alembic import op
import sqlalchemy as sa

revision = "20260831_02"
down_revision = "20260831_01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("channels", sa.Column("signature_text", sa.String(length=1000), nullable=True))


def downgrade() -> None:
    op.drop_column("channels", "signature_text")
