"""Store one-time password reset tokens as hashes.

Revision ID: 0014_password_reset_tokens
Revises: 0013_uploaded_documents
"""
from alembic import op
import sqlalchemy as sa

revision = "0014_password_reset_tokens"
down_revision = "0013_uploaded_documents"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "passwordresettoken",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False, unique=True),
        sa.Column("expires_at", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["user.id"], ondelete="CASCADE"),
    )
    op.create_index("ix_passwordresettoken_user_id", "passwordresettoken", ["user_id"])
    op.create_index("ix_passwordresettoken_token_hash", "passwordresettoken", ["token_hash"], unique=True)


def downgrade():
    op.drop_index("ix_passwordresettoken_token_hash", table_name="passwordresettoken")
    op.drop_index("ix_passwordresettoken_user_id", table_name="passwordresettoken")
    op.drop_table("passwordresettoken")
