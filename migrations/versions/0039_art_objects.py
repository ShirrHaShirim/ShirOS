"""Actor-owned collections and viewing state for the shared art catalogue."""

from alembic import op

revision = "0039_art_objects"
down_revision = "0038_art_literature"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""CREATE TABLE art_personal_states (
      scope_id uuid NOT NULL, actor_id uuid NOT NULL REFERENCES local_identities(id),
      work_id uuid NOT NULL, data jsonb NOT NULL DEFAULT '{}',
      updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(scope_id,actor_id,work_id),
      FOREIGN KEY(work_id,scope_id) REFERENCES art_works(id,scope_id)
    )""")
    op.execute("CREATE INDEX art_work_parent ON art_works(scope_id,(data->>'parent_id'))")
    op.execute("CREATE INDEX art_work_credits ON art_works USING gin ((data->'credits'))")


def downgrade() -> None:
    op.execute("DROP INDEX art_work_credits")
    op.execute("DROP INDEX art_work_parent")
    op.execute("DROP TABLE art_personal_states")
