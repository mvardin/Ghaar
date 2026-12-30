"""add renewal_plans and renewal_logs tables

Revision ID: c8d9e0f1a2b3
Revises: b7c8d9e0f1a2
Create Date: 2026-12-30 11:15:00.000000

"""
from datetime import datetime

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'c8d9e0f1a2b3'
down_revision = 'b7c8d9e0f1a2'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'renewal_plans',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(length=64), nullable=False),
        sa.Column('data_limit_gb', sa.Float(), nullable=False),
        sa.Column('monthly_price', sa.BigInteger(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('data_limit_gb'),
    )

    op.create_table(
        'renewal_logs',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=True),
        sa.Column('username', sa.String(length=34), nullable=False),
        sa.Column('admin_id', sa.Integer(), nullable=True),
        sa.Column('admin_username', sa.String(length=34), nullable=True),
        sa.Column('plan_id', sa.Integer(), nullable=True),
        sa.Column('plan_name', sa.String(length=64), nullable=True),
        sa.Column('data_limit', sa.BigInteger(), nullable=True),
        sa.Column('months', sa.Integer(), nullable=False),
        sa.Column('amount', sa.BigInteger(), nullable=False),
        sa.Column('old_expire', sa.Integer(), nullable=True),
        sa.Column('new_expire', sa.Integer(), nullable=True),
        sa.Column('used_traffic_reset', sa.BigInteger(), nullable=False, server_default='0'),
        sa.Column('note', sa.String(length=255), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['admin_id'], ['admins.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['plan_id'], ['renewal_plans.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_renewal_logs_user_id'), 'renewal_logs', ['user_id'], unique=False)
    op.create_index(op.f('ix_renewal_logs_username'), 'renewal_logs', ['username'], unique=False)
    op.create_index(op.f('ix_renewal_logs_admin_id'), 'renewal_logs', ['admin_id'], unique=False)
    op.create_index(op.f('ix_renewal_logs_created_at'), 'renewal_logs', ['created_at'], unique=False)

    now = datetime.utcnow()
    renewal_plans_table = sa.table(
        'renewal_plans',
        sa.column('name', sa.String),
        sa.column('data_limit_gb', sa.Float),
        sa.column('monthly_price', sa.BigInteger),
        sa.column('created_at', sa.DateTime),
        sa.column('updated_at', sa.DateTime),
    )
    op.bulk_insert(
        renewal_plans_table,
        [
            {
                'name': '5 گیگ',
                'data_limit_gb': 5.0,
                'monthly_price': 200000,
                'created_at': now,
                'updated_at': now,
            },
            {
                'name': '10 گیگ',
                'data_limit_gb': 10.0,
                'monthly_price': 250000,
                'created_at': now,
                'updated_at': now,
            },
            {
                'name': '20 گیگ',
                'data_limit_gb': 20.0,
                'monthly_price': 300000,
                'created_at': now,
                'updated_at': now,
            },
        ],
    )


def downgrade() -> None:
    op.drop_index(op.f('ix_renewal_logs_created_at'), table_name='renewal_logs')
    op.drop_index(op.f('ix_renewal_logs_admin_id'), table_name='renewal_logs')
    op.drop_index(op.f('ix_renewal_logs_username'), table_name='renewal_logs')
    op.drop_index(op.f('ix_renewal_logs_user_id'), table_name='renewal_logs')
    op.drop_table('renewal_logs')
    op.drop_table('renewal_plans')
