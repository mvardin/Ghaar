"""improve user_sessions tracking and clean ghost rows

Revision ID: b7c8d9e0f1a2
Revises: a1b2c3d4e5f6
Create Date: 2026-12-26 16:30:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'b7c8d9e0f1a2'
down_revision = 'a1b2c3d4e5f6'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('user_sessions', sa.Column('destinations', sa.Text(), nullable=True))
    op.add_column(
        'user_sessions',
        sa.Column('connection_count', sa.Integer(), nullable=False, server_default='0'),
    )

    user_sessions = sa.table(
        'user_sessions',
        sa.column('is_online', sa.Boolean),
        sa.column('duration_seconds', sa.Integer),
        sa.column('used_traffic', sa.BigInteger),
        sa.column('ip_address', sa.String),
        sa.column('inbound_tag', sa.String),
        sa.column('destination', sa.String),
    )
    op.execute(
        user_sessions.delete().where(
            sa.and_(
                user_sessions.c.is_online.is_(False),
                sa.or_(
                    user_sessions.c.duration_seconds.is_(None),
                    user_sessions.c.duration_seconds <= 0,
                ),
                user_sessions.c.used_traffic < 1024,
                user_sessions.c.ip_address.is_(None),
                user_sessions.c.inbound_tag.is_(None),
                user_sessions.c.destination.is_(None),
            )
        )
    )


def downgrade() -> None:
    op.drop_column('user_sessions', 'connection_count')
    op.drop_column('user_sessions', 'destinations')
