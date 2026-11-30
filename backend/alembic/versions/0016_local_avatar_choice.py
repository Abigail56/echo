"""Store a curated local avatar choice on each ECHO identity."""
from alembic import op
import sqlalchemy as sa

revision = "0016_local_avatar_choice"
down_revision = "0015_room_meeting_notes"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "echo",
        sa.Column(
            "local_avatar_id",
            sa.String(length=16),
            server_default="alex",
            nullable=False,
        ),
    )


def downgrade():
    op.drop_column("echo", "local_avatar_id")
