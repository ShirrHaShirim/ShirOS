"""Revision-bound local semantic passage index for knowledge cards and memory."""

from alembic import op

revision = "0059_rag_passages"
down_revision = "0058_kb_card_kinds"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE rag_documents (
            scope_id uuid NOT NULL,
            source text NOT NULL CHECK (source IN ('knowledge','memory')),
            document_id uuid NOT NULL,
            revision integer NOT NULL CHECK (revision > 0),
            fingerprint text NOT NULL,
            model_id text NOT NULL,
            passage_count integer NOT NULL CHECK (passage_count >= 0),
            PRIMARY KEY (scope_id, source, document_id)
        );
        CREATE TABLE rag_passages (
            scope_id uuid NOT NULL,
            source text NOT NULL,
            document_id uuid NOT NULL,
            revision integer NOT NULL CHECK (revision > 0),
            fingerprint text NOT NULL,
            model_id text NOT NULL,
            ordinal integer NOT NULL CHECK (ordinal >= 0),
            char_start integer NOT NULL CHECK (char_start >= 0),
            char_end integer NOT NULL CHECK (char_end > char_start),
            section text NOT NULL,
            passage_text text NOT NULL CHECK (char_length(passage_text) = char_end - char_start),
            embedding vector(384) NOT NULL,
            PRIMARY KEY (scope_id, source, document_id, ordinal),
            FOREIGN KEY (scope_id, source, document_id)
                REFERENCES rag_documents(scope_id, source, document_id) ON DELETE CASCADE
        );
        CREATE INDEX rag_passages_cosine ON rag_passages USING hnsw (embedding vector_cosine_ops);
    """)


def downgrade() -> None:
    op.execute("DROP TABLE rag_passages, rag_documents")
