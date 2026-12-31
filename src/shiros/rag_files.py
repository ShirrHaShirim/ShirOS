"""Local-only, revision-bound file retrieval. Never include files in memory searches."""

import hashlib
import io
import json
import math
import os
import re
import subprocess
from collections import Counter
from pathlib import Path
from uuid import UUID

from pgvector import Vector
from sqlalchemy import Engine, text

from shiros.core.privacy import PrivacyInput, RuleBasedPrivacyPolicy
from shiros.file_access import MAX_DOCUMENT_BYTES, MAX_EXTRACTED_CHARS, _document_text
from shiros.rag_chunks import split_passages
from shiros.rag_index import safe_document
from shiros.rag_model import MODEL_ID, RagModelUnavailable, encode_passages, encode_query
from shiros.rag_reranker import score_pairs

_ELIGIBLE = "lower(f.filename) ~ '[.](pdf|txt|md|markdown|docx|csv)$'"
_CURRENT = """d.file_id=f.id AND d.scope_id=f.scope_id AND d.revision=f.revision
    AND d.sha256=f.sha256 AND d.model_id=:model"""
_LIVE = f"""FROM library_files f JOIN rag_file_documents d ON {_CURRENT}
    JOIN rag_file_passages p ON p.file_id=f.id WHERE f.scope_id=:scope"""
_LOCK = 7208122473314393


def _model():
    command = os.getenv("SHIROS_FILE_OCR", "")
    return MODEL_ID + "/file-v2/" + hashlib.sha256(("tables-v2:" + command).encode()).hexdigest()[:16]


def _ocr(page):
    """Optional local adapter takes a one-page PDF on stdin and returns UTF-8 text."""
    command = os.getenv("SHIROS_FILE_OCR")
    if not command:
        return ""
    from pypdf import PdfWriter

    if not Path(command).is_absolute():
        raise ValueError("files.invalid_ocr_path")
    pdf = PdfWriter()
    pdf.add_page(page)
    data = io.BytesIO()
    pdf.write(data)
    return subprocess.run(
        [command],
        input=data.getvalue(),
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        timeout=45,
        check=True,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ).stdout.decode("utf-8-sig")


def _extract(raw, name):
    if not name.lower().endswith(".pdf"):
        return [(None, _document_text(raw, name)[0])], []
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(raw))
    if reader.is_encrypted or len(reader.pages) > 200:
        raise ValueError("files.unsupported_pdf")
    pages, missing = [], []
    total = 0
    for i, page in enumerate(reader.pages, 1):
        body = page.extract_text() or ""
        if not body.strip():
            try:
                body = _ocr(page)
            except (OSError, subprocess.SubprocessError, ValueError):
                body = ""
            if not body.strip():
                missing.append(i)
        total += len(body)
        if total > MAX_EXTRACTED_CHARS:
            raise ValueError("files.too_large")
        pages.append((i, body.replace("\x00", "\ufffd")))
    return pages, missing


def _tokens(value):
    for token in re.findall(r"[\u3400-\u9fff]+|[^\W_]+", value.casefold()):
        if "\u3400" <= token[0] <= "\u9fff":
            yield from token
            yield from (token[i : i + 2] for i in range(len(token) - 1))
        else:
            yield token[:96]


def _chunks(pages):
    """Page > outline > token-aware children. Extend parents only within a section."""
    parts, rows = [], []
    offset = 0
    for page, value in pages:
        prefix = (("\n" if parts else "") + f"\n[Page {page}]\n") if page else ""
        parts.extend((prefix, value))
        offset += len(prefix)
        children = split_passages(value) if value.strip() else []
        for i, child in enumerate(children):
            passage = value[child.start : child.end]
            if not passage.strip():
                continue
            left = right = i
            for step in (1, 2):
                if (
                    left == i - step + 1
                    and i >= step
                    and children[i - step].section == child.section
                ):
                    if children[right].end - children[i - step].start <= 2600:
                        left = i - step
                if (
                    right == i + step - 1
                    and i + step < len(children)
                    and children[i + step].section == child.section
                ):
                    if children[i + step].end - children[left].start <= 2600:
                        right = i + step
            tf = Counter(_tokens(passage))
            rows.append(
                dict(
                    ordinal=len(rows),
                    page=page,
                    section=child.section,
                    lo=offset + child.start,
                    hi=offset + child.end,
                    parent_lo=offset + children[left].start,
                    parent_hi=offset + children[right].end,
                    passage=passage,
                    tf=json.dumps(tf, ensure_ascii=False),
                    length=sum(tf.values()),
                )
            )
            if len(rows) > 6000:
                raise ValueError("files.too_many_chunks")
        offset += len(value)
    return "".join(parts), rows


def _prepare(file):
    if file.size > MAX_DOCUMENT_BYTES:
        return "oversize", "", [], []
    try:
        pages, missing = _extract(bytes(file.content), file.filename)
        if sum(len(v) for _, v in pages) > MAX_EXTRACTED_CHARS:
            return "oversize", "", [], []
        if any("\x00" in v for _, v in pages):
            raise ValueError("files.invalid_text")
        title = RuleBasedPrivacyPolicy().evaluate(PrivacyInput(text=file.filename, reviewed=True))
        if not title.persistence_allowed or not safe_document(
            "memory", "", "\n".join(v for _, v in pages)
        ):
            return "excluded", "", [], []
        body, rows = _chunks(pages)
    except Exception:
        # Corrupt third-party documents must not stall the remaining queue.
        return "error", "", [], []
    if not rows:
        return ("needs_ocr" if missing else "empty"), "", missing, []
    name = file.filename if title.safe_text == file.filename else ""
    for start in range(0, len(rows), 32):
        batch = rows[start : start + 32]
        inputs = [(name + " " + p["section"])[:96] + "\n" + p["passage"] for p in batch]
        for row, vector in zip(batch, encode_passages(inputs), strict=True):
            row.update(file_id=file.id, embedding=Vector(vector).to_text())
    return ("partial" if missing else "ready"), body, missing, rows


def retry_files(engine, scope=None):
    """Clear only incomplete derivatives so the next pass can retry extraction."""
    cond = " AND scope_id=:scope" if scope else ""
    with engine.begin() as c:
        c.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": _LOCK})
        c.execute(
            text(
                """DELETE FROM rag_file_documents
            WHERE state IN ('error','partial','needs_ocr')"""
                + cond
            ),
            dict(scope=scope),
        )


def index_files(engine: Engine, scope: UUID | None = None, limit=4):
    cond = " AND f.scope_id=:scope" if scope else ""
    params = dict(scope=scope, model=_model(), limit=limit, cap=MAX_DOCUMENT_BYTES)
    with engine.begin() as c:
        if not c.scalar(text("SELECT pg_try_advisory_xact_lock(:k)"), {"k": _LOCK}):
            return -1
        files = c.execute(
            text(f"""
            SELECT f.id,f.scope_id,f.filename,f.sha256,f.revision,f.size,
                CASE WHEN f.size<=:cap THEN f.content END AS content
            FROM library_files f LEFT JOIN rag_file_documents d ON {_CURRENT}
            WHERE {_ELIGIBLE} AND d.file_id IS NULL {cond}
            ORDER BY f.size,f.id LIMIT :limit"""),
            params,
        ).all()
        prepared = [(file, _prepare(file)) for file in files]
        for file, (state, body, missing, rows) in prepared:
            data = dict(
                id=file.id,
                scope=file.scope_id,
                rev=file.revision,
                sha=file.sha256,
                name=file.filename,
                model=params["model"],
                state=state,
                body=body,
                missing=missing,
                n=len(rows),
            )
            if not c.scalar(
                text("""SELECT 1 FROM library_files WHERE id=:id AND scope_id=:scope
                AND revision=:rev AND sha256=:sha AND filename=:name FOR SHARE"""),
                data,
            ):
                continue
            c.execute(text("DELETE FROM rag_file_documents WHERE file_id=:id"), data)
            c.execute(
                text("""INSERT INTO rag_file_documents
                (file_id,scope_id,revision,sha256,model_id,state,body,missing_pages,passage_count)
                VALUES(:id,:scope,:rev,:sha,:model,:state,:body,:missing,:n)"""),
                data,
            )
            if rows:
                c.execute(
                    text("""INSERT INTO rag_file_passages
                    (file_id,ordinal,page,section,lo,hi,parent_lo,parent_hi,passage,tf,length,embedding)
                    VALUES(:file_id,:ordinal,:page,:section,:lo,:hi,:parent_lo,:parent_hi,
                    :passage,CAST(:tf AS jsonb),:length,CAST(:embedding AS vector))"""),
                    rows,
                )
        return len(files)


def file_status(engine, scope=None):
    cond = " AND f.scope_id=:scope" if scope else ""
    result = dict.fromkeys(
        (
            "ready",
            "partial",
            "needs_ocr",
            "pending",
            "error",
            "oversize",
            "empty",
            "excluded",
            "passages",
        ),
        0,
    )
    with engine.connect() as c:
        for state, n, count in c.execute(
            text(f"""
            SELECT coalesce(d.state,'pending'),count(*),sum(d.passage_count)
            FROM library_files f LEFT JOIN rag_file_documents d ON {_CURRENT}
            WHERE {_ELIGIBLE} {cond} GROUP BY 1"""),
            dict(scope=scope, model=_model()),
        ):
            result[state] = n
            result["passages"] += int(count or 0)
    return result


def search_files(engine, scope, query, limit=8, *, mode="medium", folder=None):
    query = query.strip()
    if not query or len(query) > 250 or not 1 <= limit <= 12:
        raise ValueError("files.invalid_query")
    terms = list(dict.fromkeys(_tokens(query)))
    terms = ([t for t in terms if len(t) > 1] or terms)[:64]
    params = dict(scope=scope, model=_model(), terms=terms)
    live = _LIVE
    if folder:
        live += " AND f.folder_id=:folder"
        params["folder"] = UUID(str(folder))
    try:
        vector = Vector(encode_query(query)).to_text() if mode != "keyword" else None
    except RagModelUnavailable:
        vector = None
    scores = Counter()
    lexical = set()
    bm = {}
    sims = {}
    logits_by_key = {}
    with engine.connect() as c:
        total, avg = c.execute(text("SELECT count(*),avg(p.length) " + live), params).one()
        if not total:
            return {"results": [], "semantic": bool(vector), "reranked": False}
        avg = max(1, float(avg))
        keys = "f.id,f.revision,f.sha256,p.ordinal"
        if terms and mode != "semantic":
            rows = c.execute(
                text(f"""SELECT {keys},p.length,
                ARRAY(SELECT coalesce((p.tf->>term)::int,0)
                    FROM unnest(CAST(:terms AS text[])) AS term) {live}
                AND p.tf ?| CAST(:terms AS text[])"""),
                params,
            ).all()
            df = [sum(row[-1][i] > 0 for row in rows) for i in range(len(terms))]
            idf = [math.log(1 + (total - n + 0.5) / (n + 0.5)) for n in df]

            def bm25(row):
                norm = 1.2 * (0.25 + 0.75 * row[-2] / avg)
                return sum(w * tf * 2.2 / (tf + norm) for w, tf in zip(idf, row[-1], strict=True))

            for rank, row in enumerate(sorted(rows, key=bm25, reverse=True)[:80]):
                bm[tuple(row[:4])] = bm25(row)
                lexical.add(tuple(row[:4]))
                scores[tuple(row[:4])] += 1 / (40 + rank)
        if vector:
            # Scope filtering before top-k prevents ANN starvation across different libraries.
            hits = c.execute(
                text(f"""WITH scoped AS MATERIALIZED
                (SELECT {keys},p.embedding {live})
                SELECT id,revision,sha256,ordinal,1-(embedding <=> CAST(:vector AS vector)) AS sim FROM scoped
                ORDER BY embedding <=> CAST(:vector AS vector) LIMIT 80"""),
                {**params, "vector": vector},
            )
            for rank, row in enumerate(hits):
                sims[tuple(row[:4])] = float(row.sim)
                scores[tuple(row[:4])] += 1 / (40 + rank)

    def fetch(keys, context=False):
        if not keys:
            return {}
        bind = dict(params, ids=[k[0] for k in keys], ords=[k[3] for k in keys])
        extra = (
            ",substring(d.body FROM p.parent_lo+1 FOR p.parent_hi-p.parent_lo) AS context"
            if context
            else ""
        )
        with engine.connect() as c:
            rows = c.execute(
                text(f"""SELECT f.id AS file_id,f.filename,f.revision,
                f.sha256,p.ordinal,p.section,p.page,p.lo,p.hi,p.parent_lo,p.passage{extra}
                {live} AND (f.id,p.ordinal) IN (SELECT * FROM unnest(
                CAST(:ids AS uuid[]),CAST(:ords AS int[])))"""),
                bind,
            ).mappings()
            return {(r.file_id, r.revision, r.sha256, r.ordinal): dict(r) for r in rows}

    top = [k for k, _ in scores.most_common(36)]
    candidates = fetch(top)
    ranked = [k for k in top if k in candidates]
    reranked = False
    if ranked and mode not in ("keyword", "light", "semantic"):
        try:
            logits = score_pairs(query, [candidates[k]["passage"] for k in ranked])
            logits_by_key = dict(zip(ranked, logits, strict=True))
            for rank, (_, k) in enumerate(sorted(zip(logits, ranked, strict=True), reverse=True)):
                scores[k] += 1 / (8 + rank)
            reranked = True
        except RagModelUnavailable:
            pass
    selected = []
    per_file = Counter()
    for k in sorted(ranked, key=scores.get, reverse=True):
        row = candidates[k]
        exact = query.casefold() in row["passage"].casefold()
        if not exact:
            if reranked and logits_by_key[k] < (-2.5 if k in lexical else 0):
                continue
            if not reranked and k not in lexical and mode not in ("light", "semantic"):
                continue
        if per_file[k[0]] >= 3 or any(
            other[0] == k[0] and candidates[other]["parent_lo"] == row["parent_lo"]
            for other in selected
        ):
            continue
        selected.append(k)
        per_file[k[0]] += 1
        if len(selected) >= limit:
            break
    current = fetch(selected, True)
    results = []
    for k in selected:
        if k in current:
            row = current[k]
            row["citation"] = _citation(row)
            row["lexical_match"] = k in lexical
            row["rerank_score"] = logits_by_key.get(k)
            row.update(lexical_score=bm.get(k), semantic_score=sims.get(k), score=scores[k])
            results.append(row)
    return dict(results=results, semantic=bool(vector), reranked=reranked)


def _citation(row):
    return (
        f"shiros:file:{row['file_id']}:{row['revision']}:{row['sha256']}:"
        f"{_model().split('/')[-1]}:{row['ordinal']}"
    )


def read_citation(engine, scope, citation):
    try:
        scheme, kind, ident, revision, sha, version, ordinal = citation.split(":")
        params = dict(
            scope=scope,
            id=UUID(ident),
            rev=int(revision),
            sha=sha,
            ordinal=int(ordinal),
            model=_model(),
        )
    except (ValueError, TypeError):
        raise ValueError("files.invalid_citation") from None
    if (scheme, kind, version) != ("shiros", "file", _model().split("/")[-1]):
        raise ValueError("files.invalid_citation")
    with engine.connect() as c:
        row = (
            c.execute(
                text(f"""SELECT f.id AS file_id,f.filename,f.revision,f.sha256,
            p.ordinal,p.page,p.section,p.lo,p.hi,p.parent_lo,p.passage,
            substring(d.body FROM p.parent_lo+1 FOR p.parent_hi-p.parent_lo) AS context
            {_LIVE} AND f.id=:id AND f.revision=:rev AND f.sha256=:sha AND p.ordinal=:ordinal
            """),
                params,
            )
            .mappings()
            .first()
        )
    if not row or _citation(row) != citation:
        raise ValueError("files.stale_citation")
    return dict(row, citation=citation)


def file_issues(engine, scope):
    with engine.connect() as c:
        return [
            dict(r)
            for r in c.execute(
                text(f"""
            SELECT f.filename,d.state,d.missing_pages
            FROM library_files f JOIN rag_file_documents d ON {_CURRENT}
            WHERE f.scope_id=:scope AND d.state<>'ready'
            ORDER BY d.state,f.filename LIMIT 100"""),
                dict(scope=scope, model=_model()),
            ).mappings()
        ]
