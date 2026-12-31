"""Index current, visible knowledge and memory passages using local semantic embeddings."""

from collections.abc import Sequence
from uuid import UUID

from pgvector import Vector
from sqlalchemy import Engine, text

from shiros.core.privacy import PrivacyInput, RuleBasedPrivacyPolicy
from shiros.rag_chunks import split_passages
from shiros.rag_model import MODEL_ID, encode_passages
from shiros.visibility import visible_memory

SOURCES = ("knowledge", "memory")
_PRIVACY = RuleBasedPrivacyPolicy()
_KEYS = "scope_id, source, document_id"
_VERSION_KEYS = _KEYS + ", revision, fingerprint"
# Serialize index writers, including separate MCP processes and the administrative CLI.
_INDEX_LOCK = 7208122473314391
# Bump when canonical text, splitting, privacy, or embedding prefixes change.
_PASSAGE_FORMAT = "passage-format-v1"


def safe_document(source: str, title: str, body: str) -> bool:
    if source == "knowledge":
        return True
    if source != "memory":
        return False
    for value in (title, body):
        decision = _PRIVACY.evaluate(PrivacyInput(text=value, reviewed=True))
        if not decision.persistence_allowed or decision.safe_text != value:
            return False
    return True


def visible_documents_sql(sources: Sequence[str], *, all_scopes: bool = False) -> str:
    """Project current source text. Default requires an exact server-bound :scope."""
    if not sources or set(sources) - set(SOURCES):
        raise ValueError("rag.invalid_sources")
    queries = []
    if "knowledge" in sources:
        queries.append(
            """
            SELECT e.scope_id, 'knowledge'::text AS source, e.id AS document_id,
                e.revision, e.title,
                coalesce(nullif(concat_ws(E'\\n\\n', nullif(e.body,''),
                    CASE WHEN e.summary<>'' AND strpos(e.body,e.summary)=0
                        THEN E'## 摘要\\n\\n' || e.summary END,
                    CASE WHEN e.lean_code<>'' AND strpos(e.body,e.lean_code)=0
                        THEN E'## Lean 4\\n\\n' || e.lean_code END
                ),''),e.title) AS body,
                e.project_id, e.kind, e.code, e.english_name
            FROM kb_entries e
            WHERE NOT e.deleted AND (e.project_id IS NULL OR EXISTS (
                SELECT 1 FROM kb_projects kp WHERE kp.id=e.project_id
                AND kp.scope_id=e.scope_id AND NOT kp.deleted
            ))
        """
            + ("" if all_scopes else " AND e.scope_id=:scope")
        )
    if "memory" in sources:
        # These two lookups have unique indexes. Keep PostgreSQL from pulling
        # them into nested joins that rescan the entire revision history once
        # per candidate when the visibility predicates underestimate its size.
        queries.append(
            """
            SELECT m.scope_id, 'memory'::text AS source, m.memory_id AS document_id,
                m.revision, coalesce(md.title,s.title,'') AS title, m.text AS body,
                NULL::uuid AS project_id, m.domain AS kind, ''::text AS code,
                ''::text AS english_name
            FROM memories m JOIN sources s ON s.id=m.source_id AND s.scope_id=m.scope_id
            LEFT JOIN LATERAL (
                SELECT md.title FROM memory_revision_metadata md
                WHERE md.revision_id=m.id AND md.scope_id=m.scope_id OFFSET 0
            ) md ON true
            WHERE m.persistence_allowed AND m.confidentiality='standard'
            AND s.persistence_allowed AND s.confidentiality='standard'
            AND NOT EXISTS (SELECT 1 FROM memories n WHERE n.supersedes_id=m.id OFFSET 0)
            AND """
            + visible_memory()
            + ("" if all_scopes else " AND m.scope_id=:scope")
        )
    # Match editions even if a local data repair changed an immutable field in place.
    return (
        f"SELECT d.*, md5('{_PASSAGE_FORMAT}' || CASE WHEN strpos(d.body,'|')>0 AND strpos(d.body,'---')>0 THEN 'tables-v2' ELSE '' END || md5(d.title) || md5(d.code) "
        "|| md5(d.english_name) "
        "|| md5(d.body)) AS fingerprint FROM (" + " UNION ALL ".join(queries) + ") d"
    )


def index_status(
    engine: Engine, *, scope: UUID | None = None, sources: Sequence[str] = SOURCES
) -> dict[str, dict[str, int]]:
    visible = visible_documents_sql(sources, all_scopes=scope is None)
    query = text(f"""
        SELECT d.source, count(*) AS current,
            count(*) FILTER (WHERE i.passage_count > 0) AS indexed,
            count(*) FILTER (WHERE i.passage_count = 0) AS excluded,
            count(*) FILTER (WHERE i.document_id IS NULL) AS pending,
            coalesce(sum(i.passage_count),0) AS passages
        FROM ({visible}) d LEFT JOIN rag_documents i
        ON i.scope_id=d.scope_id AND i.source=d.source AND i.document_id=d.document_id
        AND i.revision=d.revision AND i.fingerprint=d.fingerprint AND i.model_id=:model
        GROUP BY d.source
    """)
    with engine.connect() as conn:
        rows = conn.execute(query, {"scope": scope, "model": MODEL_ID}).mappings()
        columns = ("current", "indexed", "excluded", "pending", "passages")
        status = {source: dict.fromkeys(columns, 0) for source in sources}
        for row in rows:
            status[row["source"]] = {key: int(row[key]) for key in columns}
        return status


def index_pending(
    engine: Engine, *, scope: UUID | None = None, sources: Sequence[str] = SOURCES, limit: int = 32
) -> dict[str, int | bool]:
    """Process one atomic batch. Reconcile against live rows to cover every writer."""
    if not 1 <= limit <= 1024:
        raise ValueError("rag.invalid_index_batch")
    visible = visible_documents_sql(sources, all_scopes=scope is None)
    params = {"scope": scope, "model": MODEL_ID, "limit": limit, "sources": list(sources)}
    result = {"busy": False, "documents_processed": 0, "passages_written": 0, "obsolete_removed": 0}
    with engine.begin() as conn:
        if not conn.scalar(text("SELECT pg_try_advisory_xact_lock(:lock)"), {"lock": _INDEX_LOCK}):
            return {**result, "busy": True}
        pending = (
            conn.execute(
                text(f"""
            SELECT d.* FROM ({visible}) d WHERE NOT EXISTS (
                SELECT 1 FROM rag_documents i WHERE i.scope_id=d.scope_id AND i.source=d.source
                AND i.document_id=d.document_id AND i.revision=d.revision
                AND i.fingerprint=d.fingerprint AND i.model_id=:model)
            ORDER BY d.document_id, d.scope_id, d.source LIMIT :limit
        """),
                params,
            )
            .mappings()
            .all()
        )
        if not pending:
            # Also erase old derived data for documents that were hidden, deleted or revoked.
            only_scope = "" if scope is None else " AND i.scope_id=:scope "
            removed = conn.execute(
                text(f"""
                WITH live AS MATERIALIZED (SELECT scope_id,source,document_id FROM ({visible}) d)
                DELETE FROM rag_documents i WHERE i.source=ANY(CAST(:sources AS text[]))
                {only_scope} AND NOT EXISTS (SELECT 1 FROM live d WHERE d.scope_id=i.scope_id
                    AND d.source=i.source AND d.document_id=i.document_id)
            """),
                params,
            )
            result["obsolete_removed"] = removed.rowcount
            return result

        documents, passages, inputs = [], [], []
        for row in pending:
            ident = {
                key: row[key]
                for key in ("scope_id", "source", "document_id", "revision", "fingerprint")
            }
            pieces = (
                split_passages(row["body"])
                if safe_document(row["source"], row["title"], row["body"])
                else []
            )
            documents.append({**ident, "model_id": MODEL_ID, "passage_count": len(pieces)})
            for piece in pieces:
                body = row["body"][piece.start : piece.end]
                passages.append(
                    {
                        **ident,
                        "model_id": MODEL_ID,
                        "ordinal": piece.ordinal,
                        "char_start": piece.start,
                        "char_end": piece.end,
                        "section": piece.section,
                        "passage_text": body,
                    }
                )
                context = " ".join(
                    filter(None, (row["code"], row["title"], row["english_name"], piece.section))
                )
                inputs.append(context[:96] + "\n" + body)
        if inputs:
            vectors = encode_passages(inputs)
            if len(inputs) != len(vectors):
                raise ValueError("rag.invalid_embedding_count")
            for passage, vector in zip(passages, vectors, strict=True):
                passage["embedding"] = Vector(vector).to_text()

        # Recheck visibility/revisions after inference. Reads also enforce the same live join.
        conn.execute(text("SELECT pg_advisory_xact_lock(7208122473314392)"))
        live = conn.execute(
            text(f"""
            SELECT {_VERSION_KEYS} FROM ({visible}) d WHERE document_id=ANY(CAST(:ids AS uuid[]))
        """),
            {**params, "ids": [doc["document_id"] for doc in documents]},
        ).mappings()
        key_fields = ("scope_id", "source", "document_id", "revision", "fingerprint")
        current = {tuple(row[k] for k in key_fields) for row in live}
        documents = [d for d in documents if tuple(d[k] for k in key_fields) in current]
        passages = [p for p in passages if tuple(p[k] for k in key_fields) in current]
        if not documents:
            return {**result, "busy": True}
        conn.execute(
            text("""
            DELETE FROM rag_documents WHERE scope_id=:scope_id AND source=:source
            AND document_id=:document_id
        """),
            documents,
        )
        conn.execute(
            text("""
            INSERT INTO rag_documents(scope_id,source,document_id,revision,fingerprint,
                model_id,passage_count) VALUES (:scope_id,:source,:document_id,:revision,
                :fingerprint,:model_id,:passage_count)
        """),
            documents,
        )
        if passages:
            conn.execute(
                text("""
                INSERT INTO rag_passages(scope_id,source,document_id,revision,fingerprint,
                    model_id,ordinal,char_start,char_end,section,passage_text,embedding)
                VALUES (:scope_id,:source,:document_id,:revision,:fingerprint,
                    :model_id,:ordinal,:char_start,:char_end,:section,:passage_text,
                    CAST(:embedding AS vector))
            """),
                passages,
            )
        result.update(documents_processed=len(documents), passages_written=len(passages))
    return result
