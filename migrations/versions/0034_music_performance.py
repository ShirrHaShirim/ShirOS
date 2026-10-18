"""Indexes for cross-library paging, membership history and shared image content."""

from alembic import op

revision = "0034_music_performance"
down_revision = "0033_music_schema_repair"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "CREATE INDEX music_object_all_page ON music_object_records "
        "(scope_id,created_at DESC,id) WHERE NOT archived"
    )
    op.execute(
        "CREATE INDEX music_membership_latest ON music_memberships "
        "(scope_id,library,object_id,sequence DESC) INCLUDE(active)"
    )
    op.execute("CREATE INDEX music_image_content ON music_images (scope_id,sha256)")


def downgrade() -> None:
    for name in ("music_image_content", "music_membership_latest", "music_object_all_page"):
        op.execute(f"DROP INDEX {name}")
