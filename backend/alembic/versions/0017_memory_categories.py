"""Add categories to ECHO memories."""
from alembic import op
import sqlalchemy as sa

revision = "0017_memory_categories"
down_revision = "0016_local_avatar_choice"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "memory",
        sa.Column("category", sa.String(length=20), nullable=False, server_default="general"),
    )


def downgrade():
    op.drop_column("memory", "category")
