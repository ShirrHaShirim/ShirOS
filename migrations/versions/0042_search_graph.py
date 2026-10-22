"""Transactional versions for fresh, bounded in-memory music adjacency indexes."""

from alembic import op

revision = "0042_search_graph"
down_revision = "0041_art_agent"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE SEQUENCE music_search_version")
    op.execute(
        "CREATE TABLE music_search_epochs (scope_id uuid PRIMARY KEY, version bigint NOT NULL)"
    )
    # Statement transition tables invalidate only graph edits, not ratings or title edits.
    # A single epoch update covers an entire bulk statement.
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
                referencing = "OLD TABLE AS old_rows NEW TABLE AS new_rows"
            else:
                alias = "new_rows" if event == "INSERT" else "old_rows"
                scopes = f"SELECT scope_id FROM {alias}"
                referencing = ("NEW" if event == "INSERT" else "OLD") + f" TABLE AS {alias}"
            op.execute(f"""CREATE FUNCTION {name}() RETURNS trigger LANGUAGE plpgsql AS $$
              BEGIN
                INSERT INTO music_search_epochs(scope_id,version)
                SELECT scope_id,nextval('music_search_version') FROM ({scopes}) changed
                WHERE scope_id IS NOT NULL GROUP BY scope_id
                ON CONFLICT(scope_id) DO UPDATE SET version=EXCLUDED.version;
                RETURN NULL;
              END $$""")
            op.execute(
                f"CREATE TRIGGER {name} AFTER {event} ON {table} REFERENCING {referencing} FOR "
                f"EACH STATEMENT EXECUTE FUNCTION {name}()"
            )


def downgrade() -> None:
    for table in ("music_object_records", "music_relations", "music_tracks"):
        for event in ("insert", "update", "delete"):
            name = f"{table}_search_{event}"
            op.execute(f"DROP TRIGGER {name} ON {table}")
            op.execute(f"DROP FUNCTION {name}()")
    op.execute("DROP TABLE music_search_epochs")
    op.execute("DROP SEQUENCE music_search_version")
