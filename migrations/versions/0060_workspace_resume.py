"""One resumable desktop location per owner and scope."""

from alembic import op

revision = "0060_workspace_resume"
down_revision = "0059_rag_passages"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE workspace_resume (
            scope_id uuid NOT NULL,
            actor_id uuid NOT NULL REFERENCES local_identities(id),
            revision bigint NOT NULL,
            location jsonb,
            PRIMARY KEY (scope_id, actor_id)
        )
    """)


def downgrade() -> None:
    op.drop_table("workspace_resume")
