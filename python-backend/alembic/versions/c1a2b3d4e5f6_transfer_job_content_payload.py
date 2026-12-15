"""transfer job content payload

Revision ID: c1a2b3d4e5f6
Revises: 9dd70521ea00
Create Date: 2026-08-25 09:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c1a2b3d4e5f6'
down_revision: Union[str, None] = '9dd70521ea00'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('transfer_jobs', sa.Column('content_payload', sa.JSON(), nullable=False, server_default='{}'))
    with op.batch_alter_table('transfer_jobs') as batch_op:
        batch_op.alter_column('content_payload', server_default=None)

    # message_maps was keyed only by (route_id, source_message_id), which
    # breaks the moment a route fans out to more than one Rubika
    # destination (a second destination's row would violate that unique
    # constraint) and gives edit-propagation no way to tell destinations
    # apart. Existing rows have no destination on record, so they're
    # backfilled to the first destination of their route — the only
    # correct guess available for data written before this column existed.
    op.add_column('message_maps', sa.Column('destination_id', sa.String(), nullable=True))
    connection = op.get_bind()

    # Read/write destination_ids through SQLAlchemy Core's JSON type
    # instead of a raw SQL JSON-path expression — sqlite's json_extract()
    # and Postgres's ->/->> operators are different, unrelated syntaxes,
    # so a single hand-written query can't target both. This way the same
    # Python code runs on either backend.
    route_table = sa.table('transfer_routes', sa.column('id', sa.String()), sa.column('destination_ids', sa.JSON()))
    message_map_table = sa.table(
        'message_maps', sa.column('id', sa.String()), sa.column('route_id', sa.String()), sa.column('destination_id', sa.String()),
    )
    route_first_destination = {
        row.id: row.destination_ids[0]
        for row in connection.execute(sa.select(route_table.c.id, route_table.c.destination_ids))
        if row.destination_ids
    }
    for row in connection.execute(sa.select(message_map_table.c.id, message_map_table.c.route_id)):
        destination_id = route_first_destination.get(row.route_id)
        if destination_id is not None:
            connection.execute(
                message_map_table.update().where(message_map_table.c.id == row.id).values(destination_id=destination_id)
            )
    connection.execute(message_map_table.delete().where(message_map_table.c.destination_id.is_(None)))

    with op.batch_alter_table('message_maps') as batch_op:
        batch_op.alter_column('destination_id', existing_type=sa.String(), nullable=False)
        batch_op.drop_constraint('uq_message_map_route_source', type_='unique')
        batch_op.create_foreign_key('fk_message_maps_destination_id', 'rubika_destinations', ['destination_id'], ['id'])
        batch_op.create_unique_constraint('uq_message_map_route_destination_source', ['route_id', 'destination_id', 'source_message_id'])


def downgrade() -> None:
    with op.batch_alter_table('message_maps') as batch_op:
        batch_op.drop_constraint('uq_message_map_route_destination_source', type_='unique')
        batch_op.drop_constraint('fk_message_maps_destination_id', type_='foreignkey')
        batch_op.create_unique_constraint('uq_message_map_route_source', ['route_id', 'source_message_id'])
        batch_op.drop_column('destination_id')
    op.drop_column('transfer_jobs', 'content_payload')
