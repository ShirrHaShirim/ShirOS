"""Independent event allocation, transaction batches and striped graph epochs."""

from alembic import op

revision = "0043_write_batches"
down_revision = "0042_search_graph"
branch_labels = None
depends_on = None


def _triggers(striped: bool) -> None:
    for table, relevant in (
        (
            "music_object_records",
            "ROW(o.scope_id,o.kind,o.archived) IS DISTINCT FROM ROW(n.scope_id,n.kind,n.archived)",
        ),
        (
            "music_relations",
            "ROW(o.scope_id,o.subject_id,o.object_id,o.role) IS DISTINCT FROM "
            "ROW(n.scope_id,n.subject_id,n.object_id,n.role)",
        ),
        (
            "music_tracks",
            "ROW(o.scope_id,o.release_id,o.active) IS DISTINCT FROM "
            "ROW(n.scope_id,n.release_id,n.active)",
        ),
    ):
        for event in ("INSERT", "UPDATE", "DELETE"):
            name = f"{table}_search_{event.lower()}"
            if event == "UPDATE":
                join = (
                    "n.subject_id=o.subject_id AND n.object_id=o.object_id AND n.role=o.role"
                    if table == "music_relations"
                    else "n.id=o.id"
                )
                scopes = (
                    f"SELECT o.scope_id FROM old_rows o FULL JOIN new_rows n ON {join} "
                    f"WHERE {relevant} UNION SELECT n.scope_id FROM old_rows o "
                    f"FULL JOIN new_rows n ON {join} WHERE {relevant}"
                )
            else:
                scopes = f"SELECT scope_id FROM {'new_rows' if event == 'INSERT' else 'old_rows'}"
            if striped:
                update = f"""INSERT INTO music_search_epochs(scope_id,stripe,version)
                    SELECT scope_id,(hashtextextended(pg_current_xact_id()::text,0) & 63)::integer,1
                    FROM ({scopes}) changed WHERE scope_id IS NOT NULL GROUP BY scope_id
                    ON CONFLICT(scope_id,stripe) DO UPDATE
                    SET version=music_search_epochs.version+1;"""
            else:
                update = f"""INSERT INTO music_search_epochs(scope_id,version)
                    SELECT scope_id,nextval('music_search_version') FROM ({scopes}) changed
                    WHERE scope_id IS NOT NULL GROUP BY scope_id
                    ON CONFLICT(scope_id) DO UPDATE SET version=EXCLUDED.version;"""
            op.execute(
                f"CREATE OR REPLACE FUNCTION {name}() RETURNS trigger LANGUAGE plpgsql "
                f"AS $$ BEGIN {update} RETURN NULL; END $$"
            )


def upgrade() -> None:
    op.execute("SELECT pg_advisory_xact_lock(73194021)")
    op.execute("LOCK TABLE events IN ACCESS EXCLUSIVE MODE")
    op.execute("CREATE SEQUENCE event_sequence AS bigint CACHE 1 NO CYCLE")
    op.execute(
        "SELECT setval('event_sequence', GREATEST(COALESCE("
        "(SELECT max(sequence) FROM events),0),"
        "(SELECT value FROM event_clock WHERE id=1))+1,false)"
    )
    op.execute("ALTER TABLE events ADD COLUMN batch_id text")
    # Older resident clients may not be restarted at the exact migration instant.
    # Their UPDATE ... RETURNING receives the same allocator as current clients.
    op.execute("""CREATE FUNCTION allocate_legacy_event_sequence() RETURNS trigger
        LANGUAGE plpgsql AS $$ BEGIN NEW.value=nextval('event_sequence'); RETURN NEW; END $$""")
    op.execute(
        "CREATE TRIGGER legacy_event_sequence BEFORE UPDATE ON event_clock "
        "FOR EACH ROW EXECUTE FUNCTION allocate_legacy_event_sequence()"
    )
    op.execute(
        "ALTER TABLE events ALTER COLUMN batch_id SET DEFAULT "
        "COALESCE(NULLIF(current_setting('shiros.batch_id',true),''),"
        "pg_current_xact_id()::text)"
    )
    op.execute(
        "CREATE INDEX ix_events_scope_batch ON events(scope_id,batch_id) WHERE batch_id IS NOT NULL"
    )
    op.execute(
        "ALTER TABLE music_search_epochs ADD COLUMN stripe integer NOT NULL DEFAULT 0 "
        "CHECK (stripe BETWEEN 0 AND 63)"
    )
    op.execute("ALTER TABLE music_search_epochs DROP CONSTRAINT music_search_epochs_pkey")
    op.execute("ALTER TABLE music_search_epochs ADD PRIMARY KEY(scope_id,stripe)")
    _triggers(True)


def downgrade() -> None:
    op.execute("SELECT pg_advisory_xact_lock(73194021)")
    op.execute("LOCK TABLE events IN ACCESS EXCLUSIVE MODE")
    op.execute("DROP TRIGGER legacy_event_sequence ON event_clock")
    op.execute("DROP FUNCTION allocate_legacy_event_sequence()")
    op.execute(
        "UPDATE event_clock SET value=GREATEST(value,"
        "COALESCE((SELECT max(sequence) FROM events),0)) WHERE id=1"
    )
    op.execute("DROP INDEX ix_events_scope_batch")
    op.execute("ALTER TABLE events DROP COLUMN batch_id")
    op.execute("DROP SEQUENCE event_sequence")
    op.execute("DELETE FROM music_search_epochs WHERE stripe<>0")
    op.execute("ALTER TABLE music_search_epochs DROP CONSTRAINT music_search_epochs_pkey")
    op.execute("ALTER TABLE music_search_epochs DROP COLUMN stripe")
    op.execute("ALTER TABLE music_search_epochs ADD PRIMARY KEY(scope_id)")
    op.execute("UPDATE music_search_epochs SET version=nextval('music_search_version')")
    _triggers(False)
