"""Named folders organize archived files without changing stored bytes."""

from alembic import op

revision = "0050_library_folders"
down_revision = "0049_evidence_and_ops_logs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE library_folders (
            id uuid PRIMARY KEY,
            scope_id uuid NOT NULL,
            parent_id uuid REFERENCES library_folders(id),
            name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
            created_by uuid NOT NULL REFERENCES local_identities(id),
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CHECK (parent_id IS NULL OR parent_id <> id)
        );
        CREATE INDEX library_folders_scope
            ON library_folders(scope_id, parent_id, name);
        ALTER TABLE library_files
            ADD COLUMN folder_id uuid REFERENCES library_folders(id) ON DELETE SET NULL;
        CREATE INDEX library_files_folder
            ON library_files(scope_id, folder_id, updated_at DESC);
        ALTER TABLE file_audit DROP CONSTRAINT file_audit_action_check;
        ALTER TABLE file_audit ADD CONSTRAINT file_audit_action_check CHECK (
            action IN (
                'file.upload','file.conversation-import','file.delete','file.move',
                'folder.create','folder.rename','folder.delete','folder.move'
            )
        );
    """)


def downgrade() -> None:
    raise RuntimeError("File folders contain user organization; use a forward migration")
