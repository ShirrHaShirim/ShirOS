"""Idempotent repair for music schema drift on installations stamped past 0016.

Some installations report a revision that already includes 0016 while the physical
column is absent, which made every listening write fail with UndefinedColumn. Nothing
here edits an applied migration: this revision re-adds what the code depends on with
IF NOT EXISTS semantics, re-asserts the constraints that go with those columns, and then
verifies the whole music surface so any remaining drift fails loudly, by name.
"""

from alembic import op

revision = "0033_music_schema_repair"
down_revision = "0032_music_lifecycle"
branch_labels = None
depends_on = None

# (table, column) -> the DDL used when the column is absent. Re-running is a no-op.
COLUMNS = (
    (
        "music_object_records",
        "image_id",
        "ALTER TABLE music_object_records ADD COLUMN IF NOT EXISTS image_id uuid",
    ),
    (
        "music_object_records",
        "archived",
        "ALTER TABLE music_object_records ADD COLUMN IF NOT EXISTS archived boolean "
        "NOT NULL DEFAULT false",
    ),
    (
        "music_listening_events",
        "event_kind",
        "ALTER TABLE music_listening_events ADD COLUMN IF NOT EXISTS event_kind text "
        "NOT NULL DEFAULT 'unknown'",
    ),
    (
        "music_reviews",
        "rating_max",
        "ALTER TABLE music_reviews ADD COLUMN IF NOT EXISTS rating_max integer NOT NULL DEFAULT 5",
    ),
    (
        "music_reviews",
        "original_at",
        "ALTER TABLE music_reviews ADD COLUMN IF NOT EXISTS original_at timestamptz",
    ),
    (
        "music_reviews",
        "import_key",
        "ALTER TABLE music_reviews ADD COLUMN IF NOT EXISTS import_key varchar(64)",
    ),
    (
        "music_taxonomy",
        "deleted",
        "ALTER TABLE music_taxonomy ADD COLUMN IF NOT EXISTS deleted boolean "
        "NOT NULL DEFAULT false",
    ),
    (
        "music_taxonomy",
        "derived_only",
        "ALTER TABLE music_taxonomy ADD COLUMN IF NOT EXISTS derived_only boolean "
        "NOT NULL DEFAULT false",
    ),
    (
        "music_taxonomy",
        "music_class",
        "ALTER TABLE music_taxonomy ADD COLUMN IF NOT EXISTS music_class text NOT NULL DEFAULT ''",
    ),
    (
        "music_relation_details",
        "performance_role",
        "ALTER TABLE music_relation_details ADD COLUMN IF NOT EXISTS performance_role text "
        "NOT NULL DEFAULT ''",
    ),
)

# Relations the code reads. music_objects must exist as the active view.
TABLES = (
    "music_object_records",
    "music_objects",
    "music_profiles",
    "music_relation_details",
    "music_review_deletions",
    "music_lifecycle_redirects",
    "music_merge_operations",
    "music_catalog_assignments",
    "music_catalog_history",
    "music_catalog_redirects",
)

# Constraints whose definition must match what the service writes today.
CHECKS = (
    (
        "music_listening_events",
        "music_listening_kind_check",
        "event_kind IN ('unknown','manual','playback','external')",
    ),
    (
        "music_taxonomy",
        "music_taxonomy_namespace_check",
        "namespace IN ('tag','genre','identity')",
    ),
    (
        "music_relations",
        "music_relations_role_check",
        "role IN ('composer','arranger','conductor','performer','singer','ensemble','label',"
        "'work','recording','reissue_of','parent_work','parent_recording','publisher',"
        "'member','former_member','chief_conductor','suborganization','collaborator')",
    ),
    (
        "music_reviews",
        "music_reviews_rating_check",
        "rating_max IN (5,7) AND (rating IS NULL OR rating BETWEEN 1 AND rating_max)",
    ),
    (
        "music_reviews",
        "music_reviews_origin_check",
        "origin IN ('manual','douban','import','history_manual')",
    ),
    (
        "review_audit",
        "review_audit_action_check",
        "action IN ('stage','edit','approve','reject','revoke','hide','show','grant',"
        "'bootstrap','merge','delete')",
    ),
)

TRIGGERED = ("music_lifecycle_redirects", "music_merge_operations")


def _verify_block() -> str:
    # The literals are cast so the VALUES list has real text columns; without that the
    # concatenation below is ambiguous to the planner inside a DO block.
    columns = ",\n".join(f"    ('{table}'::text, '{column}'::text)" for table, column, _ in COLUMNS)
    tables = ",\n".join(f"    ('{table}'::text)" for table in TABLES)
    return f"""
DO $$
DECLARE
  missing text;
BEGIN
  SELECT string_agg(e.t || '.' || e.c, ', ')
  INTO missing
  FROM (VALUES
{columns}
  ) AS e(t, c)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns i
    WHERE i.table_schema = 'public' AND i.table_name = e.t AND i.column_name = e.c
  );
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'music schema drift: missing columns ' || missing;
  END IF;

  SELECT string_agg(e.t, ', ')
  INTO missing
  FROM (VALUES
{tables}
  ) AS e(t)
  WHERE to_regclass('public.' || e.t) IS NULL;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'music schema drift: missing relations ' || missing;
  END IF;
END $$;
"""


def upgrade() -> None:
    for _table, _column, statement in COLUMNS:
        op.execute(statement)
    for table, name, definition in CHECKS:
        # Drop-then-add makes this definition authoritative without having to know
        # whether a previous revision ever reached this installation.
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS {name}")
        op.execute(f"ALTER TABLE {table} ADD CONSTRAINT {name} CHECK ({definition})")
    # Re-assert the 0032 objects for installations whose stamp ran ahead of the DDL.
    op.execute(
        "CREATE INDEX IF NOT EXISTS music_lifecycle_redirect_target ON "
        "music_lifecycle_redirects(scope_id,target_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS music_lifecycle_redirect_action ON "
        "music_lifecycle_redirects(scope_id,action)"
    )
    for table in TRIGGERED:
        op.execute(f"DROP TRIGGER IF EXISTS immutable_history ON {table}")
        op.execute(
            f"CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION shiros_immutable_history()"
        )
    op.execute(_verify_block())


def downgrade() -> None:
    raise RuntimeError("Schema repair is forward-only; a restored backup is the rollback path.")
