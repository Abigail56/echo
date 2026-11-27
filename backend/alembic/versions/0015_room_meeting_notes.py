"""Store room meeting summaries and hash room invitation codes."""
from alembic import op
import sqlalchemy as sa
import hashlib
import secrets

revision = "0015_room_meeting_notes"
down_revision = "0014_password_reset_tokens"
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column(
        "worldroom", "access_code",
        existing_type=sa.String(length=20), type_=sa.String(length=64),
        existing_nullable=False,
    )
    bind = op.get_bind()
    worldroom = sa.table(
        "worldroom",
        sa.column("id", sa.Uuid()),
        sa.column("access_code", sa.String(length=64)),
    )
    rows = bind.execute(sa.select(worldroom.c.id, worldroom.c.access_code)).all()
    for room_id, access_code in rows:
        hashed_code = hashlib.sha256(access_code.encode("utf-8")).hexdigest()
        bind.execute(worldroom.update().where(worldroom.c.id == room_id).values(access_code=hashed_code))
    op.create_table(
        "roommeetingnote",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("room_id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("summary", sa.String(length=8000), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["room_id"], ["worldroom.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["owner_id"], ["user.id"], ondelete="CASCADE"),
    )
    op.create_index("ix_roommeetingnote_room_id", "roommeetingnote", ["room_id"])
    op.create_index("ix_roommeetingnote_owner_id", "roommeetingnote", ["owner_id"])


def downgrade():
    op.drop_index("ix_roommeetingnote_owner_id", table_name="roommeetingnote")
    op.drop_index("ix_roommeetingnote_room_id", table_name="roommeetingnote")
    op.drop_table("roommeetingnote")
    bind = op.get_bind()
    worldroom = sa.table(
        "worldroom",
        sa.column("id", sa.Uuid()),
        sa.column("access_code", sa.String(length=64)),
    )
    rows = bind.execute(sa.select(worldroom.c.id)).all()
    for (room_id,) in rows:
        bind.execute(worldroom.update().where(worldroom.c.id == room_id).values(access_code=secrets.token_urlsafe(9)))
    op.alter_column(
        "worldroom", "access_code",
        existing_type=sa.String(length=64), type_=sa.String(length=20),
        existing_nullable=False,
    )
