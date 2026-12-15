"""Transfer bots (Transfer Protocol v1): a Workspace's paired standalone
transfer bots and each Channel's destinations on them. New tables only;
the older per-messenger `*_destination_id` columns are untouched.

Revision ID: 20261004_01
Revises: 20260919_01
"""
from alembic import op
import sqlalchemy as sa

revision = "20261004_01"
down_revision = "20260919_01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "transfer_connections",
        sa.Column("workspace_id", sa.String(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("base_url", sa.String(length=255), nullable=False),
        sa.Column("service_kind", sa.String(length=64), nullable=False),
        sa.Column("remote_client_id", sa.String(length=64), nullable=False),
        sa.Column("api_key_enc", sa.Text(), nullable=False),
        sa.Column("webhook_secret_enc", sa.Text(), nullable=False),
        sa.Column("last_error", sa.String(length=500), nullable=True),
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_transfer_connections_workspace_id", "transfer_connections", ["workspace_id"])

    op.create_table(
        "channel_transfer_links",
        sa.Column("workspace_id", sa.String(), nullable=False),
        sa.Column("channel_id", sa.String(), nullable=False),
        sa.Column("connection_id", sa.String(), nullable=False),
        sa.Column("remote_destination_id", sa.String(length=64), nullable=False),
        sa.Column("destination_name", sa.String(length=255), nullable=False),
        sa.Column("messenger", sa.String(length=32), nullable=False),
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"]),
        sa.ForeignKeyConstraint(["channel_id"], ["channels.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["connection_id"], ["transfer_connections.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("channel_id", "connection_id", "remote_destination_id", name="uq_channel_transfer_link"),
    )
    op.create_index("ix_channel_transfer_links_workspace_id", "channel_transfer_links", ["workspace_id"])
    op.create_index("ix_channel_transfer_links_channel_id", "channel_transfer_links", ["channel_id"])
    op.create_index("ix_channel_transfer_links_connection_id", "channel_transfer_links", ["connection_id"])


def downgrade() -> None:
    op.drop_index("ix_channel_transfer_links_connection_id", table_name="channel_transfer_links")
    op.drop_index("ix_channel_transfer_links_channel_id", table_name="channel_transfer_links")
    op.drop_index("ix_channel_transfer_links_workspace_id", table_name="channel_transfer_links")
    op.drop_table("channel_transfer_links")
    op.drop_index("ix_transfer_connections_workspace_id", table_name="transfer_connections")
    op.drop_table("transfer_connections")
