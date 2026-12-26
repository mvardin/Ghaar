"""add user_sessions table

Revision ID: a1b2c3d4e5f6
Revises: 2b231de97dc3
Create Date: 2026-12-26 13:05:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'a1b2c3d4e5f6'
down_revision = '2b231de97dc3'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'user_sessions',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('username', sa.String(length=34), nullable=False),
        sa.Column('node_id', sa.Integer(), nullable=True),
        sa.Column('ip_address', sa.String(length=45), nullable=True),
        sa.Column('inbound_tag', sa.String(length=256), nullable=True),
        sa.Column('outbound_tag', sa.String(length=256), nullable=True),
        sa.Column('protocol', sa.String(length=32), nullable=True),
        sa.Column('network', sa.String(length=16), nullable=True),
        sa.Column('destination', sa.String(length=256), nullable=True),
        sa.Column('client_user_agent', sa.String(length=512), nullable=True),
        sa.Column('used_traffic', sa.BigInteger(), nullable=False, server_default='0'),
        sa.Column('is_online', sa.Boolean(), nullable=False, server_default=sa.text('1')),
        sa.Column('connected_at', sa.DateTime(), nullable=False),
        sa.Column('last_seen_at', sa.DateTime(), nullable=False),
        sa.Column('disconnected_at', sa.DateTime(), nullable=True),
        sa.Column('duration_seconds', sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(['node_id'], ['nodes.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_user_sessions_connected_at'), 'user_sessions', ['connected_at'], unique=False)
    op.create_index(op.f('ix_user_sessions_ip_address'), 'user_sessions', ['ip_address'], unique=False)
    op.create_index(op.f('ix_user_sessions_is_online'), 'user_sessions', ['is_online'], unique=False)
    op.create_index(op.f('ix_user_sessions_last_seen_at'), 'user_sessions', ['last_seen_at'], unique=False)
    op.create_index(op.f('ix_user_sessions_node_id'), 'user_sessions', ['node_id'], unique=False)
    op.create_index(op.f('ix_user_sessions_user_id'), 'user_sessions', ['user_id'], unique=False)
    op.create_index(op.f('ix_user_sessions_username'), 'user_sessions', ['username'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_user_sessions_username'), table_name='user_sessions')
    op.drop_index(op.f('ix_user_sessions_user_id'), table_name='user_sessions')
    op.drop_index(op.f('ix_user_sessions_node_id'), table_name='user_sessions')
    op.drop_index(op.f('ix_user_sessions_last_seen_at'), table_name='user_sessions')
    op.drop_index(op.f('ix_user_sessions_is_online'), table_name='user_sessions')
    op.drop_index(op.f('ix_user_sessions_ip_address'), table_name='user_sessions')
    op.drop_index(op.f('ix_user_sessions_connected_at'), table_name='user_sessions')
    op.drop_table('user_sessions')
