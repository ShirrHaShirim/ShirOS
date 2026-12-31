"""Converge file provenance columns for resident runtimes upgraded during rollout."""

from alembic import op

revision = "0054_file_origin_columns"
down_revision = "0053_file_provenance"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
      ALTER TABLE library_file_versions ADD COLUMN IF NOT EXISTS
        origin text NOT NULL DEFAULT 'user_file';
      ALTER TABLE library_file_versions ADD COLUMN IF NOT EXISTS
        source_locator text NOT NULL DEFAULT '';
    """)


def downgrade() -> None:
    pass
