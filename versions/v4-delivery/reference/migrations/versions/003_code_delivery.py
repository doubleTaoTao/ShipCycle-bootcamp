"""code_delivery

Revision ID: 003
Revises: 002
Create Date: 2026-12-27
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '003'
down_revision: str | None = '002'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table('runs', schema=None) as batch_op:
        batch_op.add_column(sa.Column('pr_url', sa.String(length=512), nullable=True))
        batch_op.add_column(sa.Column('head_sha', sa.String(length=64), nullable=True))
        batch_op.add_column(sa.Column('ci_ref', sa.JSON(), nullable=True))

    op.create_table('code_changes',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('run_id', sa.String(length=40), nullable=False),
    sa.Column('cycle_seq', sa.Integer(), nullable=False),
    sa.Column('branch', sa.String(length=128), nullable=False),
    sa.Column('commit_hash', sa.String(length=64), nullable=False),
    sa.Column('files_changed', sa.JSON(), nullable=False),
    sa.Column('patch', sa.Text(), nullable=False),
    sa.Column('diff_url', sa.String(length=512), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('CURRENT_TIMESTAMP'), nullable=False),
    sa.ForeignKeyConstraint(['run_id'], ['runs.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('code_changes', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_code_changes_run_id'), ['run_id'], unique=False)


def downgrade() -> None:
    with op.batch_alter_table('code_changes', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_code_changes_run_id'))

    op.drop_table('code_changes')
    with op.batch_alter_table('runs', schema=None) as batch_op:
        batch_op.drop_column('ci_ref')
        batch_op.drop_column('head_sha')
        batch_op.drop_column('pr_url')
