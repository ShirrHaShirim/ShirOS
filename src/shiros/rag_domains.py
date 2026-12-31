"""Owner-side projections. Never broaden the default memory or MCP scope."""

from collections import Counter
from uuid import UUID

from pgvector import Vector
from sqlalchemy import text

from shiros.rag_chunks import split_passages
from shiros.rag_files import _CURRENT, _model
from shiros.rag_index import safe_document, visible_documents_sql
from shiros.rag_model import MODEL_ID, encode_passages, encode_query
from shiros.rag_retrieval import query_terms
from shiros.visibility import archive_kind, visible_memory

ARCHIVES = {
    "diary": ("diary", "ai_diary"),
    "person": ("person_note",),
    "conversation": ("conversation",),
}
EXTRA = (*ARCHIVES, "report", "art", "finance", "music")
ALL = ("knowledge", "memory", "file", *EXTRA)
LOCAL = MODEL_ID + "/domains-v1"


def projection(source):
    if source not in ALL:
        raise ValueError("unknown source")
    if source in ("memory", "knowledge"):
        live = visible_documents_sql((source,))
        return f"SELECT document_id AS id,revision,title,body,kind,fingerprint FROM ({live}) live"
    if source == "file":
        return (
            """SELECT f.id,f.revision,f.filename AS title,d.body,'file' AS kind,
                 md5(f.sha256||d.model_id||f.filename) AS fingerprint FROM library_files f
                 JOIN rag_file_documents d ON """
            + _CURRENT.replace(":model", ":file_model")
            + """
                 WHERE f.scope_id=:scope AND d.state IN ('ready','partial')"""
        )
    if source in ARCHIVES or source == "report":
        report = source == "report"
        where = visible_memory(include_archives=True, include_operational=report)
        if report:
            where += """ AND NOT coalesce((SELECT restored FROM operational_log_events ev
                    WHERE ev.log_id=o.id ORDER BY ev.id DESC LIMIT 1),false)"""
            join = "JOIN operational_logs o ON o.scope_id=m.scope_id AND o.memory_id=m.memory_id AND o.revision_id=m.id"
            fields = "o.id,m.revision,o.title,o.text AS body,o.category AS kind"
        else:
            where += (
                " AND "
                + archive_kind()
                + " IN ("
                + ",".join("'" + k + "'" for k in ARCHIVES[source])
                + ")"
            )
            join = ""
            fields = "m.memory_id AS id,m.revision,coalesce(md.title,s.title,'') AS title,m.text AS body,m.domain AS kind"
        base = f"""SELECT {fields} FROM memories m JOIN sources s ON m.scope_id=s.scope_id AND m.source_id=s.id
            LEFT JOIN memory_revision_metadata md ON md.scope_id=m.scope_id AND md.revision_id=m.id {join}
            WHERE m.scope_id=:scope AND m.persistence_allowed AND s.persistence_allowed
            AND m.confidentiality='standard' AND s.confidentiality='standard'
            AND NOT EXISTS (SELECT FROM memories n WHERE n.supersedes_id=m.id) AND {where}"""
    elif source == "art":
        base = """SELECT id,revision,title,concat_ws(' ',domain,data->>'summary',data->>'description',
            data->>'year',data->>'form',data->>'genres',data->>'language') AS body,domain AS kind
            FROM art_works WHERE scope_id=:scope AND NOT archived"""
    elif source == "finance":
        # Do not expose the numeric column or amounts duplicated in payment notes.
        base = r"""SELECT t.id,t.revision,t.category AS title,concat_ws(' ',t.occurred_on,t.kind,
            '[AMOUNT]',a.currency,t.counterparty,regexp_replace(t.note,
            '([$¥€￥]|(RMB|USD|CNY)\s*)\s*[+-]?[0-9][0-9,.]*|[0-9][0-9,.]*\s*元',
            '[AMOUNT]', 'gi')) AS body,t.kind FROM finance_transactions t
            JOIN finance_accounts a ON a.id=t.account_id AND a.scope_id=t.scope_id
            WHERE t.scope_id=:scope AND NOT t.deleted"""
    else:
        base = """SELECT o.id,o.revision,o.title,concat_ws(' ',o.kind,o.title,w.catalogue,
            r.recorded_on,r.location,l.catalogue,l.release_year) AS body,o.kind
            FROM music_objects o LEFT JOIN music_works w ON w.id=o.id
            LEFT JOIN music_recordings r ON r.id=o.id LEFT JOIN music_releases l ON l.id=o.id AND l.scope_id=o.scope_id
            LEFT JOIN music_tracks t ON t.id=o.id AND t.scope_id=o.scope_id
            WHERE o.scope_id=:scope AND NOT o.archived AND (o.kind<>'track' OR t.active)"""
    return f"SELECT d.*,md5(concat_ws('|',revision,title,body)) AS fingerprint FROM ({base}) d"


def bind(scope, source, model=LOCAL, **more):
    return dict(scope=scope, source=source, model=model, file_model=_model(), **more)


def allowed(source, row):
    return source == "knowledge" or safe_document("memory", row.title, row.body)


def read_docs(engine, scope, source, ids):
    if not ids:
        return {}
    with engine.connect() as c:
        rows = c.execute(
            text(f"SELECT * FROM ({projection(source)}) d WHERE id=ANY(CAST(:ids AS uuid[]))"),
            bind(scope, source, ids=[UUID(str(i)) for i in ids]),
        )
        return {str(r.id): r for r in rows if allowed(source, r)}


JOIN = """i.scope_id=:scope AND i.source=:source AND i.model_id=:model AND
          i.document_id=d.id AND i.fingerprint=d.fingerprint"""


def status(engine, scope, source, model=LOCAL):
    with engine.connect() as c:
        args = bind(scope, source, model)
        row = c.execute(
            text(f"""SELECT count(*) AS current,count(i.embedding) AS indexed,
          count(*) FILTER(WHERE i.document_id IS NULL) AS pending,
          count(*) FILTER(WHERE i.document_id IS NOT NULL AND i.embedding IS NULL) AS excluded
          FROM ({projection(source)}) d LEFT JOIN rag_domain_vectors i ON {JOIN} AND i.ordinal=0"""),
            args,
        ).one()
        job = c.execute(
            text("""SELECT failure,updated_at::text AS updated FROM rag_jobs
         WHERE scope_id=:scope AND source=:source AND model_id=:model"""),
            args,
        ).first()
        return dict(row._mapping, **(job._mapping if job else {}))


def index_batch(engine, scope, source, limit=96, runtime=None, after=None):
    model = runtime.space() if runtime else LOCAL
    if not runtime and source not in EXTRA:
        raise ValueError("native passage index")
    args = bind(scope, source, model, limit=limit, cursor=after or UUID(int=0))
    live = projection(source)
    try:
        with engine.begin() as c:
            if not c.scalar(
                text("SELECT pg_try_advisory_xact_lock(hashtextextended(:key,0))"),
                {"key": str(scope) + source + model},
            ):
                return 0, None
            if source == "music":
                c.execute(text("SET LOCAL jit=off"))
            rows = c.execute(
                text(f"""SELECT d.* FROM ({live}) d WHERE d.id>:cursor
              AND NOT EXISTS(SELECT FROM rag_domain_vectors i WHERE {JOIN} AND i.ordinal=0)
              ORDER BY d.id LIMIT :limit"""),
                args,
            ).all()
            if not rows:
                c.execute(
                    text(f"""DELETE FROM rag_domain_vectors i WHERE i.scope_id=:scope
                  AND i.source=:source AND i.model_id=:model AND NOT EXISTS
                  (SELECT FROM ({live}) d WHERE {JOIN})"""),
                    args,
                )
            batch = []
            inputs = []
            for row in rows:
                parts = split_passages(row.body) if allowed(source, row) else []
                pieces = [(p.ordinal, p.start, p.end, p.section) for p in parts]
                if len(parts) > 1:
                    pieces.append((-1, 0, len(row.body), ""))
                for ordinal, lo, hi, label in pieces or [(0, 0, 0, "")]:
                    item = dict(
                        scope=scope,
                        source=source,
                        model=model,
                        id=row.id,
                        fp=row.fingerprint,
                        ordinal=ordinal,
                        lo=lo,
                        hi=hi,
                        vector=None,
                    )
                    batch.append(item)
                    if hi:
                        value = row.body[lo:hi]
                        if ordinal == -1:
                            value = "\n".join(
                                row.body[p.start : p.start + 90]
                                for p in parts[:: max(1, len(parts) // 8)][:8]
                            )
                        inputs.append(
                            (
                                item,
                                (row.title + " " + label).strip() + "\n" + value
                                if source != "music"
                                else value,
                            )
                        )
            for start in range(0, len(inputs), 48):
                chunk = inputs[start : start + 48]
                values = [v for _, v in chunk]
                vectors = runtime.embed(values, {source}) if runtime else encode_passages(values)
                for (item, _), v in zip(chunk, vectors, strict=True):
                    item["vector"] = Vector(v).to_text()
            if batch:
                args["ids"] = [r.id for r in rows]
                fresh = dict(
                    c.execute(
                        text(
                            f"SELECT id,fingerprint FROM ({live}) d WHERE id=ANY(CAST(:ids AS uuid[]))"
                        ),
                        args,
                    ).all()
                )
                batch = [b for b in batch if fresh.get(b["id"]) == b["fp"]]
                c.execute(
                    text("""DELETE FROM rag_domain_vectors WHERE scope_id=:scope AND source=:source
                 AND model_id=:model AND document_id=ANY(CAST(:ids AS uuid[]))"""),
                    args,
                )
                if batch:
                    c.execute(
                        text("""INSERT INTO rag_domain_vectors VALUES
                        (:scope,:source,:id,:fp,:model,:ordinal,:lo,:hi,CAST(:vector AS vector))"""),
                        batch,
                    )
            c.execute(
                text("""INSERT INTO rag_jobs(scope_id,source,model_id,processed) VALUES(:scope,:source,:model,:n)
                ON CONFLICT(scope_id,source,model_id) DO UPDATE SET processed=rag_jobs.processed+:n,
                failure=NULL,updated_at=now()"""),
                dict(args, n=len(rows)),
            )
            return len(rows), rows[-1].id if rows else None
    except Exception as exc:
        with engine.begin() as c:
            c.execute(
                text("""INSERT INTO rag_jobs(scope_id,source,model_id,failure) VALUES(:scope,:source,:model,:failure)
                ON CONFLICT(scope_id,source,model_id) DO UPDATE SET failure=:failure,updated_at=now()"""),
                dict(args, failure=type(exc).__name__),
            )
        raise


def hit(source, r, lo=0, hi=None):
    hi = len(r.body) if hi is None else hi
    return dict(
        source=source,
        id=str(r.id),
        revision=r.revision,
        title=r.title,
        kind=r.kind,
        citation=f"shiros:domain:{source}:{r.id}:{r.fingerprint}:{lo}-{hi}",
        text=r.body[lo:hi],
        start=lo,
        end=hi,
        document_chars=len(r.body),
        fingerprint=r.fingerprint,
    )


def retrieve(engine, scope, source, q, mode, limit=16, runtime=None, kind=None):
    model = runtime.space() if runtime else LOCAL
    args = bind(
        scope, source, model, q=q.lower(), limit=limit, terms=query_terms(q)[:16], kind=kind
    )
    live = projection(source)
    ranked = Counter()
    info = {}

    def vote(row, channel, score, rank, lo=0, hi=None):
        if not allowed(source, row):
            return
        if row.id not in info:
            info[row.id] = hit(source, row, lo, hi)
        if channel not in info[row.id]:
            ranked[row.id] += 1 / (10 + rank)
            info[row.id][channel] = float(score)

    with engine.connect() as c:
        if mode != "semantic":
            rows = c.execute(
                text(f"""WITH live AS ({live}), lexical AS (
                SELECT d.*,CASE WHEN lower(d.title)=:q THEN 20 ELSE 0 END+
                CASE WHEN strpos(lower(d.body),:q)>0 OR strpos(lower(d.title),:q)>0 THEN 8 ELSE 0 END+
                (SELECT count(*) FROM unnest(CAST(:terms AS text[])) t
                   WHERE strpos(lower(d.body||' '||d.title),t)>0) AS score
                FROM live d WHERE (CAST(:kind AS text) IS NULL OR d.kind=:kind))
                SELECT * FROM lexical WHERE score>0 ORDER BY score DESC,length(title),id LIMIT :limit"""),
                args,
            )
            for n, r in enumerate(rows):
                pos = max(0, r.body.casefold().find(q.casefold()))
                if not pos and len(r.body) > 1600:
                    pos = max(
                        0,
                        min(
                            (r.body.lower().find(t) for t in args["terms"] if t in r.body.lower()),
                            default=0,
                        ),
                    )
                vote(
                    r, "lexical_score", r.score, n, max(0, pos - 320), min(len(r.body), pos + 1250)
                )
        if mode != "keyword":
            v = runtime.embed([q], {"query"})[0] if runtime else encode_query(q)
            args["v"] = Vector(v).to_text()
            # Restrict the candidate population before LIMIT for sparse music types.
            eligibility = (
                f"AND EXISTS (SELECT 1 FROM ({live}) e WHERE e.id=i.document_id "
                "AND e.fingerprint=i.fingerprint AND e.kind=:kind)"
                if kind
                else ""
            )
            rows = c.execute(
                text(f"""WITH nearest AS MATERIALIZED (
               SELECT document_id,fingerprint,lo,hi,1-(embedding <=> CAST(:v AS vector)) AS sim
               FROM rag_domain_vectors i WHERE scope_id=:scope AND model_id=:model AND source=:source
               AND embedding IS NOT NULL {eligibility} ORDER BY sim DESC LIMIT (:limit * 6))
               SELECT d.*,i.lo,i.hi,i.sim FROM nearest i JOIN ({live}) d ON d.id=i.document_id
               AND d.fingerprint=i.fingerprint WHERE (CAST(:kind AS text) IS NULL OR d.kind=:kind)
               ORDER BY sim DESC"""),
                args,
            )
            for n, r in enumerate(rows):
                vote(r, "semantic_score", r.sim, n, r.lo, min(r.lo + 1800, r.hi))
    return [dict(info[k], score=s) for k, s in ranked.most_common(limit)]


def restricted(live, filters):
    clauses = []
    for key in ("project", "tag_id", "cards"):
        if filters.get(key):
            if key == "project":
                clauses.append("project_id='" + str(UUID(str(filters[key]))) + "'")
            if key == "tag_id":
                clauses.append(
                    """source='memory' AND EXISTS (SELECT FROM memory_tag_links l
                JOIN memory_tags t ON t.id=l.tag_id AND t.scope_id=l.scope_id AND NOT t.deleted
                WHERE l.scope_id=d.scope_id AND l.memory_id=d.document_id AND t.id='"""
                    + str(UUID(str(filters[key])))
                    + "')"
                )
            if key == "cards":
                ids = ",".join("'" + str(UUID(str(i))) + "'" for i in filters[key])
                clauses.append("document_id IN (" + ids + ")")
    return f"SELECT * FROM ({live}) d WHERE " + (" AND ".join(clauses) or "true")


def neighbors(engine, scope, items, allowed_sources):
    # Existing edges stay typed. Resolve both endpoints through their live catalogues.
    out = []
    with engine.connect() as c:
        for source in ("music", "knowledge"):
            ids = [UUID(r["id"]) for r in items[:6] if r["source"] == source]
            if not ids:
                continue
            if source == "music":
                edges = c.execute(
                    text("""WITH links AS (
                  SELECT DISTINCT a.id AS subject,b.id AS object,r.role,
                     CASE WHEN a.id=ANY(:ids) THEN a.id ELSE b.id END AS seed
                  FROM music_relations r
                  JOIN music_objects a ON a.scope_id=r.scope_id AND a.id=r.subject_id
                  JOIN music_objects b ON b.scope_id=r.scope_id AND b.id=r.object_id
                  WHERE r.scope_id=:scope AND NOT a.archived AND NOT b.archived
                  AND (a.id=ANY(:ids) OR b.id=ANY(:ids)))
                  SELECT subject,object,role FROM links
                  ORDER BY row_number() OVER (PARTITION BY seed,role ORDER BY subject,object),
                     seed,role LIMIT 40"""),
                    dict(scope=scope, ids=ids),
                )
                for a, b, role in edges:
                    out.append(("music", b if a in ids else a, role, a if a in ids else b))
            else:
                edges = c.execute(
                    text("""SELECT entry_id,target_id,target_kind,role FROM kb_links
                  WHERE scope_id=:scope AND entry_id=ANY(:ids) AND target_id IS NOT NULL"""),
                    dict(scope=scope, ids=ids),
                )
                for a, b, kind, role in edges:
                    if kind == "file" and "file" in allowed_sources:
                        out.append(("file", b, role, a))
                typed = c.execute(
                    text("""SELECT source_entry_id,target_entry_id,relation_type
                    FROM kb_relations WHERE scope_id=:scope AND
                      (source_entry_id=ANY(:ids) OR target_entry_id=ANY(:ids))
                    ORDER BY relation_type,source_entry_id,target_entry_id LIMIT 40"""),
                    dict(scope=scope, ids=ids),
                )
                for a, b, role in typed:
                    out.append(("knowledge", b if a in ids else a, role, a if a in ids else b))
                live = visible_documents_sql(("knowledge",))
                edges = c.execute(
                    text(f"""WITH k AS MATERIALIZED ({live})
                 SELECT a.document_id,b.document_id FROM k a JOIN k b
                 ON b.code<>'' AND strpos(a.body,'[['||b.code||'|')>0
                 WHERE a.document_id=ANY(:ids) LIMIT 30"""),
                    dict(scope=scope, ids=ids),
                )
                for a, b in edges:
                    out.append(("knowledge", b, "reference", a))
    result = []
    for source in sorted({e[0] for e in out}):
        rows = read_docs(engine, scope, source, [e[1] for e in out if e[0] == source])
        for src, target, role, seed in out:
            if src == source and (r := rows.get(str(target))):
                result.append(
                    dict(hit(src, r, 0, min(len(r.body), 1300)), via=str(seed), relation=role)
                )
    return result
