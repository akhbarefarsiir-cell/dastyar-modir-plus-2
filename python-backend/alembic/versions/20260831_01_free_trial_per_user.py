"""Free trial: track one-time usage per User (Platform-level), not per
Workspace — a Workspace's Subscription history is wiped by
workspace_lifecycle_service.purge_workspace on data-purge, which let a
user reset their one-time trial just by abandoning a workspace and
starting a new one. Backfills users who already used it under the old
per-workspace check so nobody gets a second trial for free.

Revision ID: 20260831_01
Revises: 20260829_02
"""
from alembic import op
import sqlalchemy as sa

revision = "20260831_01"
down_revision = "20260829_02"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("free_trial_used_at", sa.DateTime(timezone=True), nullable=True))

    op.execute(
        """
        UPDATE users
        SET free_trial_used_at = earliest.used_at
        FROM (
            SELECT w.owner_user_id AS user_id, MIN(s.created_at) AS used_at
            FROM subscriptions s
            JOIN workspaces w ON w.id = s.workspace_id
            JOIN plans p ON p.id = s.plan_id
            WHERE p.key = 'free_trial'
            GROUP BY w.owner_user_id
        ) AS earliest
        WHERE users.id = earliest.user_id
        """
    )


def downgrade() -> None:
    op.drop_column("users", "free_trial_used_at")
