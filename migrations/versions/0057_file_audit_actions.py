"""Add file.edit, file.rename, and file.restore actions to file_audit."""

from alembic import op

revision = "0057_file_audit_actions"
down_revision = "0056_knowledge_base_lean"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE file_audit DROP CONSTRAINT file_audit_action_check;
        ALTER TABLE file_audit ADD CONSTRAINT file_audit_action_check CHECK (
            action IN (
                'file.upload','file.conversation-import','file.delete','file.move',
                'file.edit','file.rename','file.restore',
                'folder.create','folder.rename','folder.delete','folder.move'
            )
        );
    """)


def downgrade() -> None:
    raise RuntimeError("File audit history is immutable; use a forward migration")
