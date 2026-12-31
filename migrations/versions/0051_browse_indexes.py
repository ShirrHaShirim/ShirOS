"""Indexed hierarchy and latest visibility lookups for library browsing."""

from alembic import op

revision = "0051_browse_indexes"
down_revision = "0050_library_folders"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "CREATE INDEX music_hierarchy_outgoing ON music_relations "
        "(scope_id,role,subject_id,object_id) "
        "WHERE role IN ('parent_work','parent_recording')"
    )
    op.execute(
        "CREATE INDEX memory_visibility_latest ON memory_visibility "
        "(scope_id,memory_id,id DESC) INCLUDE (hidden)"
    )


def downgrade() -> None:
    op.drop_index("memory_visibility_latest", table_name="memory_visibility")
    op.drop_index("music_hierarchy_outgoing", table_name="music_relations")
