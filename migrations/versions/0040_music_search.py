"""Substring indexes for name-first music search, without a stale graph cache."""

from alembic import op

revision = "0040_music_search"
down_revision = "0039_art_objects"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    for name, table, expression, predicate in (
        ("music_search_title", "music_object_records", "title", " WHERE NOT archived"),
        ("music_search_aliases", "music_profiles", "(data->>'aliases')", ""),
        ("music_search_work_catalogue", "music_works", "catalogue", ""),
        ("music_search_release_catalogue", "music_releases", "catalogue", ""),
        ("music_search_barcode", "music_releases", "barcode", ""),
        ("music_search_taxonomy", "music_taxonomy", "name", " WHERE NOT deleted"),
    ):
        op.execute(
            f"CREATE INDEX {name} ON {table} USING gin ({expression} gin_trgm_ops){predicate}"
        )


def downgrade() -> None:
    for name in (
        "music_search_title",
        "music_search_aliases",
        "music_search_work_catalogue",
        "music_search_release_catalogue",
        "music_search_barcode",
        "music_search_taxonomy",
    ):
        op.execute(f"DROP INDEX {name}")
