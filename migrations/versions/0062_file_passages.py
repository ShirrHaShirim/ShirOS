"""Revision-bound document retrieval and transactional passage invalidation."""

from alembic import op

revision = "0062_file_passages"
down_revision = "0061_kb_lectures"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
    CREATE TABLE rag_file_documents(
        file_id uuid PRIMARY KEY REFERENCES library_files(id) ON DELETE CASCADE,
        scope_id uuid NOT NULL, revision integer NOT NULL, sha256 text NOT NULL,
        model_id text NOT NULL, state text NOT NULL, body text NOT NULL,
        missing_pages integer[] NOT NULL, passage_count integer NOT NULL,
        indexed_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE rag_file_passages(
        file_id uuid REFERENCES rag_file_documents(file_id) ON DELETE CASCADE,
        ordinal integer, page integer, section text NOT NULL,
        lo integer NOT NULL, hi integer NOT NULL, parent_lo integer NOT NULL,
        parent_hi integer NOT NULL, passage text NOT NULL, tf jsonb NOT NULL,
        length integer NOT NULL, embedding vector(384) NOT NULL,
        PRIMARY KEY(file_id, ordinal),
        CHECK(parent_lo <= lo AND lo < hi AND hi <= parent_hi)
    );
    CREATE INDEX rag_file_terms ON rag_file_passages USING gin(tf);
    CREATE INDEX rag_file_vectors ON rag_file_passages USING hnsw(embedding vector_cosine_ops);
    CREATE FUNCTION invalidate_file_passages() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
        DELETE FROM rag_file_documents WHERE file_id=OLD.id;
        RETURN NULL;
    END $$;
    CREATE TRIGGER invalidate_file AFTER UPDATE OF revision,sha256,filename,scope_id,content
        ON library_files FOR EACH ROW EXECUTE FUNCTION invalidate_file_passages();

    CREATE FUNCTION invalidate_passages() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
        PERFORM pg_advisory_xact_lock(7208122473314392);
        IF TG_TABLE_NAME='kb_entries' THEN
            DELETE FROM rag_documents WHERE source='knowledge' AND document_id=OLD.id;
        ELSIF TG_TABLE_NAME='kb_projects' THEN
            DELETE FROM rag_documents d USING kb_entries e WHERE d.source='knowledge'
                AND d.document_id=e.id AND e.project_id=OLD.id;
        ELSIF TG_TABLE_NAME='revocations' THEN
            DELETE FROM rag_documents d WHERE d.source='memory' AND d.scope_id=NEW.scope_id
                AND ((NEW.kind='memory' AND d.document_id=NEW.target_id) OR
                    (NEW.kind='source' AND EXISTS (SELECT FROM memories m
                        WHERE m.memory_id=d.document_id AND m.source_id=NEW.target_id)));
        ELSE
            DELETE FROM rag_documents WHERE source='memory'
                AND scope_id=NEW.scope_id AND document_id=NEW.memory_id;
        END IF;
        RETURN NULL;
    END $$;
    CREATE TRIGGER invalidate_card AFTER UPDATE OR DELETE ON kb_entries
        FOR EACH ROW EXECUTE FUNCTION invalidate_passages();
    CREATE TRIGGER invalidate_project AFTER UPDATE OF deleted OR DELETE ON kb_projects
        FOR EACH ROW EXECUTE FUNCTION invalidate_passages();
    CREATE TRIGGER invalidate_revocation AFTER INSERT ON revocations
        FOR EACH ROW EXECUTE FUNCTION invalidate_passages();
    CREATE TRIGGER invalidate_revision AFTER INSERT OR UPDATE ON memories
        FOR EACH ROW EXECUTE FUNCTION invalidate_passages();
    CREATE TRIGGER invalidate_visibility AFTER INSERT OR UPDATE ON memory_visibility
        FOR EACH ROW EXECUTE FUNCTION invalidate_passages();
    CREATE TRIGGER invalidate_evidence AFTER INSERT OR UPDATE ON memory_evidence_state
        FOR EACH ROW EXECUTE FUNCTION invalidate_passages();
    CREATE TRIGGER invalidate_operational AFTER INSERT ON operational_logs
        FOR EACH ROW EXECUTE FUNCTION invalidate_passages();
    """)


def downgrade() -> None:
    op.execute("""
        DROP FUNCTION invalidate_passages() CASCADE;
        DROP FUNCTION invalidate_file_passages() CASCADE;
        DROP TABLE rag_file_passages, rag_file_documents;
    """)
