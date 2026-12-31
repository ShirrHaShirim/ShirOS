"""Allow independent mathematical claims and pinned global conventions."""

from alembic import op

revision = "0058_kb_card_kinds"
down_revision = "0057_file_audit_actions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE kb_entries DROP CONSTRAINT kb_entries_kind_check;
        ALTER TABLE kb_entries ADD CONSTRAINT kb_entries_kind_check CHECK(kind IN (
          'concept','definition','axiom','lemma','proposition','theorem','corollary',
          'conjecture','proof','example','counterexample','remark','problem','method',
          'paper','reading_note','work_note','design_doc','decision','idea','claim','convention'
        ));
    """)


def downgrade() -> None:
    raise RuntimeError("Existing claim and convention cards require a forward migration")
