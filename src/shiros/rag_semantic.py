"""Group already indexed children into topical parent spans at read time."""

from statistics import median
from uuid import UUID

from sqlalchemy import text

from shiros.rag_domains import LOCAL
from shiros.rag_files import _model
from shiros.rag_model import MODEL_ID


def topic_span(rows, anchor, max_chars):
    """Greedily include similar adjacent passages inside a page and heading."""
    center = next((i for i, row in enumerate(rows) if row.lo == anchor), None)
    if center is None:
        center = next((i for i, row in enumerate(rows) if row.lo <= anchor < row.hi), None)
    if center is None or len(rows) < 2:
        return None
    distances = [
        row.gap
        for i, row in enumerate(rows)
        if i and row.gap is not None and row.section == rows[i - 1].section
    ]
    if not distances:
        return None
    # Use the local distribution. Absolute E5 cosine scales vary across documents.
    threshold = median(distances)
    left = right = center
    while True:
        choices = []
        for index, a, b in ((left, left - 1, right), (right + 1, left, right + 1)):
            if a < 0 or b >= len(rows) or rows[b].hi - rows[a].lo > max_chars:
                continue
            gap = rows[index].gap
            if (
                gap is not None
                and gap <= threshold
                and rows[index].section == rows[index - 1].section
                and rows[index].ordinal == rows[index - 1].ordinal + 1
            ):
                choices.append((gap, a, b))
        if not choices:
            break
        _, left, right = min(choices)
    return rows[left].lo, rows[right].hi


def read_topic(engine, scope, hit, anchor, max_chars):
    source = hit["source"]
    params = dict(
        scope=scope,
        source=source,
        id=UUID(hit["id"]),
        fp=hit["fingerprint"],
        revision=hit["revision"],
        anchor=anchor,
        model=MODEL_ID,
    )
    if source in {"memory", "knowledge"}:
        children = """SELECT ordinal,char_start AS lo,char_end AS hi,section,embedding
          FROM rag_passages WHERE scope_id=:scope AND document_id=:id AND source=:source
            AND fingerprint=:fp AND revision=:revision AND model_id=:model"""
    elif source == "file":
        params["model"] = _model()
        children = """SELECT ordinal,lo,hi,concat_ws('/',page,section) AS section,embedding
          FROM rag_file_passages p JOIN rag_file_documents d ON d.file_id=p.file_id
          WHERE d.scope_id=:scope AND d.file_id=:id AND d.revision=:revision AND d.model_id=:model"""
    else:
        params["model"] = LOCAL
        children = """SELECT ordinal,lo,hi,'' AS section,embedding
          FROM rag_domain_vectors WHERE scope_id=:scope AND source=:source AND document_id=:id
            AND model_id=:model AND fingerprint=:fp AND ordinal>=0 AND embedding IS NOT NULL"""
    with engine.connect() as c:
        rows = c.execute(
            text(f"""WITH children AS ({children})
            SELECT ordinal,lo,hi,section,embedding <=> lag(embedding) OVER (ORDER BY ordinal) AS gap
            FROM children WHERE hi>=:anchor - 8000 AND lo<=:anchor + 8000 ORDER BY ordinal"""),
            params,
        ).all()
    return topic_span(rows, anchor, max_chars)
