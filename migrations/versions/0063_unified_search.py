"""Additional derived search vectors, owner model settings and private AI sessions."""

from alembic import op

revision = "0063_unified_search"
down_revision = "0062_file_passages"
branch_labels = depends_on = None


def upgrade():
    op.execute("""
    CREATE TABLE rag_domain_vectors(
        scope_id uuid NOT NULL, source text NOT NULL, document_id uuid NOT NULL,
        fingerprint text NOT NULL, model_id text NOT NULL, ordinal integer NOT NULL,
        lo integer NOT NULL, hi integer NOT NULL, embedding vector,
        PRIMARY KEY(scope_id,source,model_id,document_id,ordinal));
    CREATE TABLE rag_jobs(
        scope_id uuid, source text, model_id text, updated_at timestamptz DEFAULT now(),
        processed bigint NOT NULL DEFAULT 0, failure text, PRIMARY KEY(scope_id,source,model_id));
    CREATE TABLE assistant_settings(
        scope_id uuid, actor_id uuid, settings jsonb NOT NULL,
        PRIMARY KEY(scope_id,actor_id));
    CREATE TABLE assistant_threads(
        scope_id uuid, actor_id uuid, id uuid, title text NOT NULL,
        created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
        PRIMARY KEY(scope_id,actor_id,id));
    CREATE TABLE assistant_turns(
        scope_id uuid, actor_id uuid, thread_id uuid, id uuid,
        question text NOT NULL, answer text NOT NULL, metadata jsonb NOT NULL,
        created_at timestamptz DEFAULT now(),
        PRIMARY KEY(scope_id,actor_id,thread_id,id),
        FOREIGN KEY(scope_id,actor_id,thread_id) REFERENCES assistant_threads ON DELETE CASCADE);
    CREATE INDEX assistant_history ON assistant_turns(scope_id,actor_id,thread_id,created_at);
    """)


def downgrade():
    op.execute(
        "DROP TABLE assistant_turns,assistant_threads,assistant_settings,rag_jobs,rag_domain_vectors"
    )
