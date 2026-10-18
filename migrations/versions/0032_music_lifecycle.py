"""Merge and logical delete: immutable old-id mapping and idempotent operations."""

from alembic import op

revision = "0032_music_lifecycle"
down_revision = "0031_music_catalog_sort"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Lifecycle operations are audited exactly like every other owner-authorized
    # music edit, so the shared audit vocabulary gains the two new actions.
    op.execute("ALTER TABLE review_audit DROP CONSTRAINT review_audit_action_check")
    op.execute(
        "ALTER TABLE review_audit ADD CONSTRAINT review_audit_action_check "
        "CHECK(action IN ('stage','edit','approve','reject','revoke','hide','show',"
        "'grant','bootstrap','merge','delete'))"
    )
    # A superseded id is never reused and never loses its own history. This table is
    # the durable old-id mapping: 'merged' rows resolve to a surviving record,
    # 'deleted' rows are explicit tombstones with no target.
    op.execute("""CREATE TABLE music_lifecycle_redirects (
      old_id uuid PRIMARY KEY, scope_id uuid NOT NULL,
      kind text NOT NULL CHECK(kind IN ('release','work','recording','person','group',
      'organization','track')),
      action text NOT NULL CHECK(action IN ('merged','deleted')),
      target_id uuid, source_id uuid NOT NULL, reason text NOT NULL,
      snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      CHECK((action='merged')=(target_id IS NOT NULL)),
      FOREIGN KEY(old_id,scope_id) REFERENCES music_object_records(id,scope_id),
      FOREIGN KEY(target_id,scope_id) REFERENCES music_object_records(id,scope_id),
      FOREIGN KEY(source_id,scope_id) REFERENCES sources(id,scope_id)
    )""")
    # One row per committed merge. The preview token is the idempotency key: replaying
    # the same authorization returns the recorded outcome instead of applying twice.
    op.execute("""CREATE TABLE music_merge_operations (
      id uuid PRIMARY KEY, scope_id uuid NOT NULL, token text NOT NULL,
      kind text NOT NULL, target_id uuid NOT NULL, source_ids uuid[] NOT NULL,
      result jsonb NOT NULL, source_id uuid NOT NULL,
      created_by uuid NOT NULL REFERENCES local_identities(id),
      created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(scope_id,token),
      FOREIGN KEY(target_id,scope_id) REFERENCES music_object_records(id,scope_id),
      FOREIGN KEY(source_id,scope_id) REFERENCES sources(id,scope_id)
    )""")
    op.execute(
        "CREATE INDEX music_lifecycle_redirect_target ON "
        "music_lifecycle_redirects(scope_id,target_id)"
    )
    op.execute(
        "CREATE INDEX music_lifecycle_redirect_action ON "
        "music_lifecycle_redirects(scope_id,action)"
    )
    for table in ("music_lifecycle_redirects", "music_merge_operations"):
        op.execute(
            f"CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION shiros_immutable_history()"
        )


def downgrade() -> None:
    raise RuntimeError(
        "Restore a verified backup to retain merge mappings and deletion tombstones."
    )
