"""Independent lecture manuscripts with ordered, repeatable card references."""
from alembic import op

revision = "0061_kb_lectures"
down_revision = "0060_workspace_resume"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE kb_lectures (
            id uuid PRIMARY KEY,
            scope_id uuid NOT NULL,
            title text NOT NULL CHECK (btrim(title) <> ''),
            body text NOT NULL,
            entry_ids uuid[] NOT NULL,
            revision integer NOT NULL DEFAULT 1,
            created_by uuid NOT NULL REFERENCES local_identities(id),
            updated_by uuid NOT NULL REFERENCES local_identities(id),
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            deleted boolean NOT NULL DEFAULT false
        );
        CREATE INDEX kb_lectures_browse ON kb_lectures(scope_id, updated_at DESC, id)
            WHERE NOT deleted;
        CREATE INDEX kb_lectures_references ON kb_lectures USING gin(entry_ids)
            WHERE NOT deleted;
    """)


def downgrade() -> None:
    op.drop_table("kb_lectures")
