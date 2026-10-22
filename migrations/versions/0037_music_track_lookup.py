"""Keep release lookups indexed independently of the active-position constraint."""

from alembic import op

revision = "0037_music_track_lookup"
down_revision = "0036_music_track_positions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Existing graph traversals and older clients do not all predicate on active.
    # A partial uniqueness index cannot serve those release_id lookups.
    op.execute(
        "CREATE INDEX music_tracks_programme_lookup ON "
        "music_tracks(release_id,disc,position) INCLUDE(id,scope_id)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX music_tracks_programme_lookup")
