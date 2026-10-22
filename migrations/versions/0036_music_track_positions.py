"""Preserve removed Tracks while freeing their positions for active programme edits."""

from alembic import op

revision = "0036_music_track_positions"
down_revision = "0035_art_appearance"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE music_tracks ADD COLUMN active boolean NOT NULL DEFAULT true")
    op.execute(
        "UPDATE music_tracks t SET active=NOT o.archived FROM music_object_records o "
        "WHERE o.id=t.id AND o.scope_id=t.scope_id"
    )
    op.execute("ALTER TABLE music_tracks DROP CONSTRAINT music_tracks_release_id_disc_position_key")
    op.execute(
        "CREATE UNIQUE INDEX music_tracks_active_position ON "
        "music_tracks(release_id,disc,position) WHERE active"
    )
    op.execute("""CREATE FUNCTION shiros_track_visibility() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_TABLE_NAME='music_tracks' THEN
        SELECT NOT archived INTO NEW.active FROM music_object_records
        WHERE id=NEW.id AND scope_id=NEW.scope_id;
      ELSE
        UPDATE music_tracks SET active=NOT NEW.archived WHERE id=NEW.id AND scope_id=NEW.scope_id;
      END IF;
      RETURN NEW;
    END $$""")
    op.execute(
        "CREATE TRIGGER track_visibility BEFORE INSERT OR UPDATE OF active ON music_tracks "
        "FOR EACH ROW EXECUTE FUNCTION shiros_track_visibility()"
    )
    op.execute(
        "CREATE TRIGGER track_visibility AFTER UPDATE OF archived ON music_object_records "
        "FOR EACH ROW WHEN(OLD.archived IS DISTINCT FROM NEW.archived) "
        "EXECUTE FUNCTION shiros_track_visibility()"
    )


def downgrade() -> None:
    raise RuntimeError("Removed track identities and position reuse require a forward migration.")
