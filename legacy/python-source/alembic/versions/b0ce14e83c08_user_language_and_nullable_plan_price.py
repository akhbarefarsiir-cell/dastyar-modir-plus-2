"""user language and nullable plan price

Revision ID: b0ce14e83c08
Revises: 73a25e042240
Create Date: 2026-08-24 12:44:28.728586

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b0ce14e83c08'
down_revision: Union[str, None] = '73a25e042240'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # batch_alter_table so this also works on SQLite (used for local/dev
    # runs without Postgres) — it recreates the table under the hood there,
    # while emitting a plain ALTER TABLE on Postgres.
    with op.batch_alter_table('plans') as batch_op:
        batch_op.alter_column('price', existing_type=sa.FLOAT(), nullable=True)

    # Unlike a plain top-level op.add_column(), batch_alter_table's ADD
    # COLUMN path does not emit the enum's own CREATE TYPE DDL on Postgres
    # first — it just references the type by name, which fails with
    # "type userlanguage does not exist" against a real (non-SQLite)
    # database. Create the type explicitly first; checkfirst=True makes
    # this a safe no-op on SQLite, which has no native enum type at all.
    user_language = sa.Enum('FA', 'AR', 'EN', name='userlanguage')
    user_language.create(op.get_bind(), checkfirst=True)

    # server_default backfills existing rows at ALTER TABLE time; dropped
    # right after so future inserts rely on the ORM-side default instead.
    with op.batch_alter_table('users') as batch_op:
        batch_op.add_column(sa.Column(
            'language', user_language, nullable=False, server_default='FA',
        ))
    with op.batch_alter_table('users') as batch_op:
        batch_op.alter_column('language', server_default=None)


def downgrade() -> None:
    with op.batch_alter_table('users') as batch_op:
        batch_op.drop_column('language')
    with op.batch_alter_table('plans') as batch_op:
        batch_op.alter_column('price', existing_type=sa.FLOAT(), nullable=False)

    sa.Enum(name='userlanguage').drop(op.get_bind(), checkfirst=True)
