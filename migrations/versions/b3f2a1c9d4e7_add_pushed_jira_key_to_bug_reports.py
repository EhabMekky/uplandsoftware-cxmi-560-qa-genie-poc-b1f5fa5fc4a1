"""add_pushed_jira_key_to_bug_reports

Revision ID: b3f2a1c9d4e7
Revises: 940f10f6e543
Create Date: 2026-04-29 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b3f2a1c9d4e7'
down_revision: Union[str, Sequence[str], None] = '940f10f6e543'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add pushed_jira_key column to bug_reports table."""
    op.add_column(
        'bug_reports',
        sa.Column('pushed_jira_key', sa.String(length=50), nullable=True),
    )


def downgrade() -> None:
    """Remove pushed_jira_key column from bug_reports table."""
    op.drop_column('bug_reports', 'pushed_jira_key')

