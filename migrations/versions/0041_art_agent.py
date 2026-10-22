"""Scoped art delegation, reversible deletion and identity-preserving merges."""

from alembic import op

revision = "0041_art_agent"
down_revision = "0040_music_search"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE client_capability_grants DROP CONSTRAINT "
        "client_capability_grants_capability_check"
    )
    op.execute(
        "ALTER TABLE client_capability_grants ADD CHECK (capability IN ('music_write','art_write'))"
    )
    for table, records in (("art_works", "art_work_records"), ("art_parties", "art_party_records")):
        op.execute(f"ALTER TABLE {table} ADD COLUMN archived boolean NOT NULL DEFAULT false")
        op.execute(f"ALTER TABLE {table} RENAME TO {records}")
        op.execute(
            f"CREATE VIEW {table} AS SELECT * FROM {records} "
            "WHERE NOT archived WITH LOCAL CHECK OPTION"
        )
    op.execute("""CREATE TABLE art_redirects (
      scope_id uuid NOT NULL, old_id uuid PRIMARY KEY, target_id uuid NOT NULL,
      entity_type text NOT NULL CHECK(entity_type IN ('work','person')),
      actor_id uuid NOT NULL REFERENCES local_identities(id),
      created_at timestamptz NOT NULL DEFAULT now(), CHECK(old_id<>target_id),
      FOREIGN KEY(old_id,scope_id) REFERENCES entities(id,scope_id),
      FOREIGN KEY(target_id,scope_id) REFERENCES entities(id,scope_id)
    )""")
    op.execute("CREATE INDEX art_redirect_target ON art_redirects(scope_id,target_id)")
    # Original review rows and IDs are immutable. Reads project the canonical Work.
    op.execute("""CREATE VIEW art_effective_reviews AS
      SELECT r.sequence,r.id,r.scope_id,r.actor_id,
        coalesce(m.target_id,r.work_id) AS work_id,r.rating,r.comment,r.created_at,
        r.work_id AS original_work_id
      FROM art_reviews r LEFT JOIN art_redirects m
      ON m.old_id=r.work_id AND m.scope_id=r.scope_id AND m.entity_type='work'
    """)
    op.execute(
        "ALTER TABLE art_bookmarks ALTER CONSTRAINT art_bookmarks_text_id_scope_id_work_id_fkey"
        " DEFERRABLE"
    )


def downgrade() -> None:
    raise RuntimeError(
        "Use a forward migration to retain art merge history and archived identities."
    )
