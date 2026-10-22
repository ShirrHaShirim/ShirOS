"""Persistent literary works, original/translated texts and personal reading history."""

from alembic import op

revision = "0038_art_literature"
down_revision = "0037_music_track_lookup"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Existing music people retain their canonical record. A reference row never
    # copies their editable facts, and new literary people do not enter music_objects.
    op.execute("""CREATE TABLE art_parties (
      id uuid PRIMARY KEY, scope_id uuid NOT NULL, kind text NOT NULL,
      music_id uuid, title text NOT NULL DEFAULT '', data jsonb NOT NULL DEFAULT '{}',
      revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(id,scope_id), CHECK(kind IN ('person','group','organization')),
      CHECK(music_id IS NULL OR music_id=id), CHECK(music_id IS NOT NULL OR length(trim(title))>0),
      FOREIGN KEY(id,scope_id) REFERENCES entities(id,scope_id),
      FOREIGN KEY(music_id,scope_id) REFERENCES entities(id,scope_id)
    )""")
    op.execute("""CREATE TABLE art_works (
      id uuid PRIMARY KEY, scope_id uuid NOT NULL, domain text NOT NULL,
      title text NOT NULL CHECK(length(trim(title))>0), author_id uuid,
      data jsonb NOT NULL DEFAULT '{}', revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(id,scope_id), FOREIGN KEY(id,scope_id) REFERENCES entities(id,scope_id),
      FOREIGN KEY(author_id,scope_id) REFERENCES art_parties(id,scope_id)
    )""")
    op.execute("""CREATE TABLE art_texts (
      id uuid PRIMARY KEY, scope_id uuid NOT NULL, work_id uuid NOT NULL,
      kind text NOT NULL CHECK(kind IN ('original','translation')),
      language text NOT NULL CHECK(length(trim(language))>0), translator_id uuid,
      sections jsonb NOT NULL, revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(id,scope_id,work_id), FOREIGN KEY(work_id,scope_id) REFERENCES art_works(id,scope_id),
      FOREIGN KEY(translator_id,scope_id) REFERENCES art_parties(id,scope_id),
      CHECK((kind='original' AND translator_id IS NULL) OR
            (kind='translation' AND translator_id IS NOT NULL))
    )""")
    op.execute("CREATE UNIQUE INDEX art_one_original ON art_texts(work_id) WHERE kind='original'")
    op.execute("CREATE INDEX art_texts_work ON art_texts(scope_id,work_id,created_at,id)")
    op.execute("""CREATE TABLE art_reading_states (
      scope_id uuid NOT NULL, actor_id uuid NOT NULL REFERENCES local_identities(id),
      work_id uuid NOT NULL, read_completed boolean NOT NULL DEFAULT false,
      reading_intent text NOT NULL DEFAULT '' CHECK(reading_intent IN ('','wishlist')),
      updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(scope_id,actor_id,work_id),
      FOREIGN KEY(work_id,scope_id) REFERENCES art_works(id,scope_id)
    )""")
    op.execute("CREATE SEQUENCE art_bookmark_order")
    op.execute("""CREATE TABLE art_bookmarks (
      id uuid PRIMARY KEY, scope_id uuid NOT NULL,
      actor_id uuid NOT NULL REFERENCES local_identities(id),
      work_id uuid NOT NULL, text_id uuid NOT NULL, section_id text NOT NULL,
      paragraph_index integer NOT NULL CHECK(paragraph_index>=0),
      text_offset integer NOT NULL CHECK(text_offset>=0),
      saved_sequence bigint NOT NULL DEFAULT nextval('art_bookmark_order'),
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(scope_id,actor_id,text_id,section_id,paragraph_index,text_offset),
      FOREIGN KEY(text_id,scope_id,work_id) REFERENCES art_texts(id,scope_id,work_id)
    )""")
    op.execute(
        "CREATE INDEX art_bookmark_recent ON art_bookmarks(scope_id,actor_id,saved_sequence DESC)"
    )
    op.execute("CREATE INDEX art_bookmark_work ON art_bookmarks(scope_id,actor_id,work_id)")
    op.execute("""CREATE TABLE art_reviews (
      sequence bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      id uuid NOT NULL UNIQUE, scope_id uuid NOT NULL,
      actor_id uuid NOT NULL REFERENCES local_identities(id), work_id uuid NOT NULL,
      rating integer CHECK(rating BETWEEN 1 AND 7), comment text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY(work_id,scope_id) REFERENCES art_works(id,scope_id)
    )""")
    op.execute(
        "CREATE INDEX art_reviews_latest ON art_reviews(scope_id,actor_id,work_id,sequence DESC)"
    )
    op.execute("""CREATE TABLE art_history (
      sequence bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, scope_id uuid NOT NULL,
      entity_id uuid NOT NULL, actor_id uuid NOT NULL REFERENCES local_identities(id),
      revision integer NOT NULL, action text NOT NULL, payload jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY(entity_id,scope_id) REFERENCES entities(id,scope_id)
    )""")
    op.execute("CREATE INDEX art_history_entity ON art_history(scope_id,entity_id,sequence)")
    for table in ("art_history", "art_reviews"):
        op.execute(
            f"CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION shiros_immutable_history()"
        )
    op.execute("CREATE INDEX art_works_browse ON art_works(scope_id,domain,created_at DESC,id)")
    op.execute("CREATE INDEX art_works_author ON art_works(scope_id,author_id)")
    op.execute("CREATE INDEX art_texts_translator ON art_texts(scope_id,translator_id)")


def downgrade() -> None:
    for table in (
        "art_history",
        "art_reviews",
        "art_bookmarks",
        "art_reading_states",
        "art_texts",
        "art_works",
        "art_parties",
    ):
        op.execute(f"DROP TABLE {table}")
    op.execute("DROP SEQUENCE art_bookmark_order")
