"""Add owner-scoped private chat conversations."""
from uuid import uuid4

from alembic import op
import sqlalchemy as sa
import sqlmodel

revision = "0019_chat_conversations"
down_revision = "0018_tasks"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "chatconversation",
        sa.Column("id", sa.Uuid(), nullable=False, primary_key=True),
        sa.Column("echo_id", sa.Uuid(), sa.ForeignKey("echo.id"), nullable=False),
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("user.id"), nullable=False),
        sa.Column("title", sqlmodel.sql.sqltypes.AutoString(length=120), nullable=False, server_default="New chat"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_chatconversation_echo_id", "chatconversation", ["echo_id"])
    op.create_index("ix_chatconversation_owner_id", "chatconversation", ["owner_id"])
    op.create_index("ix_chatconversation_updated_at", "chatconversation", ["updated_at"])
    with op.batch_alter_table("chatturn") as batch:
        batch.add_column(sa.Column("conversation_id", sa.Uuid(), nullable=True))
        batch.create_foreign_key(
            "fk_chatturn_conversation_id_chatconversation",
            "chatconversation",
            ["conversation_id"],
            ["id"],
        )
    op.create_index("ix_chatturn_conversation_id", "chatturn", ["conversation_id"])

    connection = op.get_bind()
    chatturn = sa.table(
        "chatturn",
        sa.column("id", sa.Uuid()),
        sa.column("echo_id", sa.Uuid()),
        sa.column("owner_id", sa.Uuid()),
        sa.column("user_message", sa.String()),
        sa.column("created_at", sa.DateTime(timezone=True)),
        sa.column("conversation_id", sa.Uuid()),
    )
    chatconversation = sa.table(
        "chatconversation",
        sa.column("id", sa.Uuid()),
        sa.column("echo_id", sa.Uuid()),
        sa.column("owner_id", sa.Uuid()),
        sa.column("title", sa.String(length=120)),
        sa.column("created_at", sa.DateTime(timezone=True)),
        sa.column("updated_at", sa.DateTime(timezone=True)),
    )
    groups = connection.execute(
        sa.select(chatturn.c.echo_id, chatturn.c.owner_id)
        .group_by(chatturn.c.echo_id, chatturn.c.owner_id)
    ).all()
    for echo_id, owner_id in groups:
        first_turn = connection.execute(
            sa.select(chatturn.c.id, chatturn.c.user_message, chatturn.c.created_at)
            .where(chatturn.c.echo_id == echo_id, chatturn.c.owner_id == owner_id)
            .order_by(chatturn.c.created_at, chatturn.c.id)
            .limit(1)
        ).first()
        if first_turn is None:
            continue
        conversation_id = uuid4()
        created_at = first_turn.created_at
        title = first_turn.user_message.strip()[:120] or "New chat"
        connection.execute(
            chatconversation.insert().values(
                id=conversation_id,
                echo_id=echo_id,
                owner_id=owner_id,
                title=title,
                created_at=created_at,
                updated_at=created_at,
            )
        )
        connection.execute(
            chatturn.update()
            .where(chatturn.c.echo_id == echo_id, chatturn.c.owner_id == owner_id)
            .values(conversation_id=conversation_id)
        )


def downgrade():
    op.drop_index("ix_chatturn_conversation_id", table_name="chatturn")
    with op.batch_alter_table("chatturn") as batch:
        batch.drop_constraint(
            "fk_chatturn_conversation_id_chatconversation",
            type_="foreignkey",
        )
        batch.drop_column("conversation_id")
    op.drop_index("ix_chatconversation_updated_at", table_name="chatconversation")
    op.drop_index("ix_chatconversation_owner_id", table_name="chatconversation")
    op.drop_index("ix_chatconversation_echo_id", table_name="chatconversation")
    op.drop_table("chatconversation")
