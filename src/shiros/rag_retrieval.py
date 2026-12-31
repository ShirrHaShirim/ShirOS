"""Hybrid passage retrieval and versioned, contiguous evidence reads for agents."""

import logging
import math
import re
import time
from collections.abc import Sequence
from dataclasses import dataclass
from threading import Lock, Thread
from typing import Any
from uuid import UUID

from pgvector import Vector
from sqlalchemy import Connection, Engine, text

from shiros.rag_chunks import split_passages
from shiros.rag_feedback import title_feedback
from shiros.rag_gemma import LOCAL_MODEL, GemmaUnavailable, expand_query
from shiros.rag_index import index_pending, index_status, safe_document, visible_documents_sql
from shiros.rag_model import MODEL_ID, RagModelUnavailable, encode_query
from shiros.rag_reranker import score_pairs

SOURCES = ("knowledge", "memory")
_CJK = r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+"
# Python's Unicode word class includes both Han and Latin characters. A run
# starting in Latin used to consume the entire adjacent Chinese question.
_HAN = _CJK[:-1]
_WORD = r"(?:(?!" + _HAN + r")[^\W_])+"
_TOKENS = re.compile(_CJK + "|" + _WORD + r"(?:[_.-]" + _WORD + r")*", re.UNICODE)
_STOP = set(
    "a an the how do does you it is are can why might would should of from to in what "
    "which with on and for by over under have has when then that this their they them".split()
)
# Split at grammatical boundaries before constructing Chinese search terms.
_CJK_BREAK = re.compile(
    r"是什么|什么是|什么意思|如何|怎样|为何|为什么|是否|一个|得到|需要|通过|可以|[的了在从与里]"
)
_REF = re.compile(
    r"shiros:(knowledge|memory):([a-f0-9-]{36}):(\d{1,10}):([a-f0-9]{32}):"
    r"(\d{1,10})(?::(?:([ab])(\d{1,12})|s(\d{1,12})-(\d{1,12})))?"
)
_jobs_lock = Lock()
_jobs: set[tuple[Engine, UUID]] = set()
_log = logging.getLogger(__name__)


def _sources(value: Sequence[str]) -> tuple[str, ...]:
    if isinstance(value, str) or not value or any(s not in SOURCES for s in value):
        raise ValueError("rag.invalid_sources")
    return tuple(dict.fromkeys(value))


def query_terms(query: str) -> list[str]:
    terms = re.findall(r"\b[a-zA-Z][a-zA-Z0-9]*\([a-zA-Z0-9_]+\)", query.lower())
    words = list(re.finditer(r"[a-zà-ɏ][a-zà-ɏ0-9]*", query.lower()))
    for left, right in zip(words, words[1:], strict=False):
        gap = query[left.end() : right.start()]
        if left[0] not in _STOP and right[0] not in _STOP and re.fullmatch(r"[ \t/–-]+", gap):
            terms.append(query[left.start() : right.end()].lower())
    for word in _TOKENS.findall(query.lower()):
        if re.fullmatch(_CJK, word) and len(word) > 1:
            for part in _CJK_BREAK.split(word):
                if len(part) >= 3:
                    # Contiguous phrases distinguish a technical term from generic bigrams.
                    terms.extend(part[i : i + 3] for i in range(len(part) - 2))
                    if 3 < len(part) <= 8:
                        terms.append(part)
                terms.extend(part[i : i + 2] for i in range(len(part) - 1))
        elif word not in _STOP and (len(word) > 1 or len(query.strip()) == 1):
            terms.append(word)
    distinct = list(dict.fromkeys(terms))
    if len(distinct) <= 48:
        return distinct
    # Bound the SQL work without dropping the end of a long natural-language question.
    return [distinct[i * (len(distinct) - 1) // 47] for i in range(48)]


def identifier_pattern(query: str) -> re.Pattern[str] | None:
    """Preserve the spelling of an isolated identifier across language boundaries."""
    terms = query_terms(query)
    if len(terms) != 1 or not re.fullmatch(r"[a-z][a-z0-9_.-]{1,47}", terms[0]):
        return None
    term = terms[0]
    # Restrict this channel to lookup questions. A descriptive question or a
    # comparison must still be free to match a paraphrase without that spelling.
    if not re.fullmatch(
        r"\s*(?:(?:请问|请解释|什么是|解释一下|what\s+is|define)\s*)?"
        + re.escape(term)
        + r"\s*(?:是什么(?:意思)?|什么意思|的意思|指什么)?[呢啊吗?？。!！\s]*",
        query,
        re.I,
    ):
        return None
    return re.compile(r"(?<![a-z0-9_])" + re.escape(term) + r"(?![a-z0-9_])", re.I)


def _term_weights(
    c: Connection,
    live: str,
    scope: UUID,
    terms: list[str],
    memory_ids: list[UUID] | None = None,
) -> tuple[list[float], list[str], dict[str, float]]:
    if not terms:
        return [], [], {}
    # A bounded sample keeps document-frequency weighting affordable on large scopes.
    query = text(f"""
        WITH corpus AS MATERIALIZED (
            SELECT lower(concat_ws(' ',d.title,d.code,d.english_name,d.body)) AS words,
                lower(d.title) AS title
            FROM ({live}) d ORDER BY document_id LIMIT 4096
        )
        SELECT term, count(*) AS documents, count(*) FILTER (WHERE position(term in words)>0) AS df,
            count(*) FILTER (WHERE position(term in title)>0) AS title_df
        FROM corpus CROSS JOIN unnest(CAST(:terms AS text[])) term GROUP BY term
    """)
    frequencies = {
        r.term: (r.documents, r.df, r.title_df)
        for r in c.execute(query, {"scope": scope, "terms": terms, "memory_ids": memory_ids})
    }
    weights = []
    rare = []
    concepts = {}
    for term in terms:
        count, df, title_df = frequencies.get(term, (0, 0, 0))
        specificity = 1 + math.log((count + 1) / (df + 1))
        if any(c in term for c in "_.() /") or (len(term) >= 4 and not re.fullmatch(_CJK, term)):
            specificity *= 2
        # Unattested fragments must not dilute term coverage, and arbitrary
        # cross-boundary CJK bigrams do not make reliable rare-term anchors.
        weights.append(specificity if df or count >= 4096 else 0.0)
        is_cjk = bool(re.fullmatch(_CJK, term))
        if is_cjk and title_df >= (2 if len(term) <= 2 else 1):
            concepts[term] = specificity
        anchor = len(term) > 1 and (not is_cjk or term in concepts)
        if count >= 10 and 0 < df <= max(2, min(20, count // 200)) and anchor:
            rare.append(term)
    # Keep the longest independently attested concepts: all four bigrams in
    # one subject name should count as a single piece of lexical evidence.
    concepts = {t: w for t, w in concepts.items() if not any(t != u and t in u for u in concepts)}
    return weights, rare, concepts


@dataclass(frozen=True)
class Candidate:
    source: str
    document_id: UUID
    revision: int
    fingerprint: str
    ordinal: int

    def ref(self, cursor: str = "") -> str:
        result = f"shiros:{self.source}:{self.document_id}:{self.revision}:{self.fingerprint}"
        return f"{result}:{self.ordinal}{cursor}"


def parse_citation(value: str) -> tuple[str, UUID, int, str, int, str, int, int]:
    if not isinstance(value, str) or not (match := _REF.fullmatch(value)):
        raise ValueError("rag.invalid_citation")
    source, ident, revision, fingerprint, ordinal, direction, pos, span_start, span_end = (
        match.groups()
    )
    try:
        doc_id = UUID(ident)
    except ValueError as exc:
        raise ValueError("rag.invalid_citation") from exc
    return (
        source,
        doc_id,
        int(revision),
        fingerprint,
        int(ordinal),
        direction or ("s" if span_start else ""),
        int(pos or span_start or 0),
        int(span_end or 0),
    )


def with_span(citation: str, start: int, end: int) -> str:
    source, ident, revision, fingerprint, ordinal, mode, low, high = parse_citation(citation)
    if start < 0 or end <= start or (mode == "s" and not low <= start < end <= high):
        raise ValueError("rag.invalid_span")
    return Candidate(source, ident, revision, fingerprint, ordinal).ref(f":s{start}-{end}")


def _index_in_background(engine: Engine, scope: UUID, sources: tuple[str, ...]) -> None:
    # A standalone MCP server may be the only running ShirOS process. Keep its
    # first response bounded while incrementally indexing newly visible material.
    key = (engine, scope)
    with _jobs_lock:
        if key in _jobs:
            return
        _jobs.add(key)

    def run() -> None:
        try:
            index_pending(engine, scope=scope, sources=sources, limit=4)
        except Exception as exc:
            _log.warning("rag.background_index_failed: %s", type(exc).__name__)
        finally:
            with _jobs_lock:
                _jobs.discard(key)

    Thread(target=run, name="rag-incremental", daemon=True).start()


_JOIN = """JOIN live d ON d.scope_id=p.scope_id AND d.source=p.source
    AND d.document_id=p.document_id AND d.revision=p.revision AND d.fingerprint=p.fingerprint"""
_KEYS = "p.source,p.document_id,p.revision,p.fingerprint,p.ordinal"
_MATCH = "p.scope_id=:scope AND p.model_id=:model AND p.source=ANY(CAST(:sources AS text[]))"


def _row_key(row: Any) -> Candidate:
    return Candidate(row.source, row.document_id, row.revision, row.fingerprint, row.ordinal)


def _semantic(
    c: Connection, live: str, params: dict[str, Any], vector: list[float], available: int
) -> dict[Candidate, float]:
    def nearest(exact: bool) -> dict[Candidate, float]:
        distance = "(p.embedding <=> CAST(:vector AS vector))"
        # Adding zero suppresses the approximate ANN plan for exact scoped search.
        ordering = distance + " + 0" if exact else distance
        rows = c.execute(
            text(f"""
            WITH live AS ({live})
            SELECT {_KEYS}, 1 - {distance} AS similarity
            FROM rag_passages p {_JOIN} WHERE {_MATCH}
            ORDER BY {ordering} LIMIT :pool
        """),
            {**params, "vector": Vector(vector).to_text()},
        )
        return {_row_key(row): float(row.similarity) for row in rows}

    exact = available <= 15000
    result = nearest(exact)
    if not exact and len(result) < min(available, params["pool"]):
        result = nearest(True)
    return result


def _lex_score(title: str, body: str) -> str:
    # Exact matches keep card codes, formulae, and proper names searchable.
    # Overlapping CJK bigrams also work without whitespace or a language dictionary.
    return f"""(
        CASE WHEN {title}=:q THEN 14 WHEN position(:q in {title})>0 THEN 8 ELSE 0 END +
        CASE WHEN position(:q in {body})>0 THEN 8 ELSE 0 END +
        (SELECT coalesce(sum(w*(CASE WHEN position(t in {body})>0 THEN 2 ELSE 0 END +
             CASE WHEN position(t in {title})>0 THEN 3 ELSE 0 END))/nullif(sum(w),0),0)
             FROM unnest(CAST(:terms AS text[]),CAST(:weights AS float8[])) tokens(t,w)) +
        LEAST(6, 2 * (SELECT count(*) FROM unnest(CAST(:rare AS text[])) AS r
            WHERE position(r in {body})>0 OR position(r in {title})>0))
    )"""


def _indexed_lexical(c: Connection, live: str, params: dict[str, Any]) -> dict[Candidate, float]:
    title = "lower(concat_ws(' ',nullif(d.code,''),d.title,nullif(d.english_name,'')))"
    score = _lex_score(title, "lower(concat_ws(' ',p.section,p.passage_text))")
    rows = c.execute(
        text(f"""
        WITH live AS ({live}), matching AS MATERIALIZED (
            SELECT {_KEYS}, {score} AS lexical FROM rag_passages p {_JOIN} WHERE {_MATCH}
        ), spread AS (
            SELECT *, row_number() OVER (
                PARTITION BY source,document_id ORDER BY lexical DESC,ordinal
            ) AS within_document FROM matching WHERE lexical>0
        )
        SELECT * FROM spread WHERE within_document<=3
        ORDER BY lexical DESC,within_document,source,document_id,ordinal LIMIT :pool
    """),
        params,
    )
    return {_row_key(row): float(row.lexical) for row in rows}


def _passage_score(
    query: str, terms: list[str], weights: list[float], rare: list[str], title: str, body: str
) -> float:
    title, body = title.lower(), body.lower()
    title_score = 14 if query == title else (8 if query in title else 0)
    coverage = sum(
        w * (2 * (t in body) + 3 * (t in title)) for t, w in zip(terms, weights, strict=True)
    )
    anchors = min(6, 2 * sum(term in title or term in body for term in rare))
    return title_score + 8 * (query in body) + anchors + coverage / max(1, sum(weights))


def _unindexed_lexical(c: Connection, live: str, params: dict[str, Any]) -> dict[Candidate, float]:
    # Newly edited documents remain immediately searchable while embeddings catch up.
    score = _lex_score(
        "lower(concat_ws(' ',nullif(d.code,''),d.title,nullif(d.english_name,'')))", "lower(d.body)"
    )
    rows = c.execute(
        text(f"""
        WITH live AS ({live}), pending AS MATERIALIZED (
            SELECT d.*, {score} AS lexical FROM live d WHERE NOT EXISTS (
                SELECT 1 FROM rag_documents p WHERE p.scope_id=d.scope_id AND p.source=d.source
                AND p.document_id=d.document_id AND p.revision=d.revision
                AND p.fingerprint=d.fingerprint AND p.model_id=:model
            )
        )
        SELECT * FROM pending WHERE lexical>0
        ORDER BY lexical DESC,source,document_id LIMIT :pool
    """),
        params,
    )
    ranked: dict[Candidate, float] = {}
    for row in rows:
        if not safe_document(row.source, row.title, row.body):
            continue
        title = " ".join(filter(None, (row.code, row.title, row.english_name)))
        matches = {}
        for chunk in split_passages(row.body):
            score_value = _passage_score(
                params["q"],
                params["terms"],
                params["weights"],
                params["rare"],
                title,
                f"{chunk.section} {row.body[chunk.start : chunk.end]}",
            )
            if score_value > 0:
                key = Candidate(
                    row.source, row.document_id, row.revision, row.fingerprint, chunk.ordinal
                )
                matches[key] = score_value
        ranked.update(sorted(matches.items(), key=lambda pair: -pair[1])[:3])
    return ranked


def _ordered(scores: dict[Candidate, float]) -> list[Candidate]:
    return sorted(scores, key=lambda k: (-scores[k], k.ordinal, str(k.document_id), k.source))


def _fuse_channels(
    semantic: dict[Candidate, float], lexical: dict[Candidate, float]
) -> dict[Candidate, float]:
    """Combine ranks by document so several good passages do not consume its channel's top ranks."""
    document_scores: dict[tuple[str, UUID], float] = {}
    passage_scores: dict[Candidate, float] = {}
    for channel, sparse in ((semantic, False), (lexical, True)):
        documents: set[tuple[str, UUID]] = set()
        for position, candidate in enumerate(_ordered(channel), 1):
            doc = candidate.source, candidate.document_id
            strength = min(1.25, channel[candidate] / 3) if sparse else 1.0
            if doc not in documents:
                documents.add(doc)
                doc_vote = strength / (2 + len(documents))
                document_scores[doc] = document_scores.get(doc, 0) + doc_vote
            passage_vote = strength / (2 + position)
            passage_scores[candidate] = passage_scores.get(candidate, 0) + passage_vote
    return {
        key: document_scores[key.source, key.document_id] + 0.12 * passage_score
        for key, passage_score in passage_scores.items()
    }


def _concept_coverage(title: str, body: str, concepts: dict[str, float]) -> float:
    """Match independent terms across adjacent statement/proof sections of a document."""
    total = sum(concepts.values())
    strongest = 0.0
    for start in range(0, len(body), 1200):
        window = body[start : start + 1800]
        score = sum(weight for term, weight in concepts.items() if term in title or term in window)
        strongest = max(strongest, score)
    return strongest / total if total else 0.0


def _deep_scores(
    query: str,
    docs: dict[tuple[str, UUID, int, str], Any],
    fused: dict[Candidate, float],
    semantic: dict[Candidate, float],
    lexical: dict[Candidate, float],
    expanded: dict[Candidate, float],
) -> tuple[dict[Candidate, float], dict[Candidate, float]]:
    """Score up to 48 verified passages against the original question."""
    keys: list[Candidate] = []
    texts: list[str] = []
    seen: set[tuple[str, UUID]] = set()
    channels = [(fused, 32), (semantic, 8), (lexical, 8)]
    if expanded:
        channels = [(fused, 28), (semantic, 6), (lexical, 6), (expanded, 8), (fused, 48)]
    for channel, quota in channels:
        quota = min(quota, 48 - len(keys))
        if quota == 0:
            break
        # A reformulation may locate a better proof inside an already selected document.
        channel_seen = set() if channel is expanded else seen
        added = 0
        for key in _ordered(channel):
            identity = key.source, key.document_id
            if identity in channel_seen or key in keys:
                continue
            doc = docs.get((*identity, key.revision, key.fingerprint))
            if doc is None or not safe_document(doc.source, doc.title, doc.body):
                continue
            windows = split_passages(doc.body)
            if key.ordinal >= len(windows):
                continue
            window = windows[key.ordinal]
            heading = " ".join(filter(None, (doc.code, doc.title, window.section)))
            texts.append(heading + "\n" + doc.body[window.start : window.end])
            keys.append(key)
            channel_seen.add(identity)
            seen.add(identity)
            added += 1
            if added == quota:
                break

    logits = dict(zip(keys, score_pairs(query, texts), strict=True))
    # Reciprocal ranks combine uncalibrated model outputs. A strong first-stage
    # or cross-language semantic hit can survive disagreement from the reranker.
    ranked = {key: 1.0 / (2 + rank) for rank, key in enumerate(_ordered(logits), 1)}
    semantic_ranks: dict[tuple[str, UUID], int] = {}
    for channel, weight in ((fused, 0.65), (semantic, 0.18), (expanded, 0.32)):
        doc_ranks: dict[tuple[str, UUID], int] = {}
        for key in _ordered(channel):
            doc_ranks.setdefault((key.source, key.document_id), len(doc_ranks) + 1)
        if channel is semantic:
            semantic_ranks = doc_ranks
        for key in keys:
            document = key.source, key.document_id
            rank = doc_ranks.get(document)
            if rank is not None:
                ranked[key] += weight / (2 + rank)
                # Reward agreement between the original semantic question and
                # the reformulation. A drifting rewrite cannot earn this vote alone.
                if channel is expanded and document in semantic_ranks:
                    ranked[key] += 0.65 / (2 + max(rank, semantic_ranks[document]))
    return ranked, logits


def _load_documents(
    c: Connection,
    live: str,
    scope: UUID,
    ids: set[UUID],
    memory_ids: list[UUID] | None = None,
) -> dict[tuple[str, UUID, int, str], Any]:
    rows = c.execute(
        text(f"SELECT * FROM ({live}) d WHERE document_id=ANY(CAST(:ids AS uuid[]))"),
        {"scope": scope, "ids": list(ids), "memory_ids": memory_ids},
    )
    return {(r.source, r.document_id, r.revision, r.fingerprint): r for r in rows}


def _metadata(row: Any, candidate: Candidate) -> dict[str, Any]:
    return {
        "id": str(row.document_id),
        "source": row.source,
        "title": row.title,
        "code": row.code,
        "kind": row.kind,
        "project_id": str(row.project_id) if row.project_id else None,
        "revision": row.revision,
        "ordinal": candidate.ordinal,
        "citation": candidate.ref(),
        "document_chars": len(row.body),
    }


def excerpt_bounds(
    body: str, start: int, end: int, query: str, terms: list[str], budget: int
) -> tuple[int, int]:
    if end - start <= budget:
        return start, end
    passage = body[start:end]
    match = re.search(re.escape(query), passage, re.IGNORECASE)
    if not match:
        for term in sorted(terms, key=len, reverse=True):
            match = re.search(re.escape(term), passage, re.IGNORECASE)
            if match:
                break
    anchor = match.start() if match else 0
    first = min(max(0, anchor - budget // 4), end - start - budget)
    return start + first, start + first + budget


def _recall(
    engine: Engine,
    live: str,
    params: dict[str, Any],
    *,
    mode: str,
    vector: list[float] | None,
    passage_count: int,
    pending: bool,
) -> tuple[
    dict[Candidate, float],
    dict[Candidate, float],
    dict[Candidate, float],
    dict[tuple[str, UUID, int, str], Any],
]:
    """Retrieve and fuse passages for a single query and the bound source scope."""
    semantic: dict[Candidate, float] = {}
    lexical: dict[Candidate, float] = {}
    concepts: dict[str, float] = {}
    scope = params["scope"]
    with engine.connect() as c:
        if passage_count and vector is not None:
            semantic = _semantic(c, live, params, vector, passage_count)
        if mode in ("hybrid", "keyword"):
            params["weights"], params["rare"], concepts = _term_weights(
                c, live, scope, params["terms"], params.get("memory_ids")
            )
            if pending:
                lexical.update(_unindexed_lexical(c, live, params))
            # Read the ready index second: a pending document which finished
            # indexing during the search is then visible in at least one path.
            if passage_count or pending:
                lexical.update(_indexed_lexical(c, live, params))
        ids = {key.document_id for key in semantic.keys() | lexical.keys()}
        docs = _load_documents(c, live, scope, ids, params.get("memory_ids")) if ids else {}
        fused = _fuse_channels(semantic, lexical)
        if len(concepts) > 1 and mode == "hybrid":
            # Exact identifiers take precedence over more general subject terms.
            named_anchor = any(not re.fullmatch(_CJK, term) for term in params["rare"])
            scale = 0.25 if named_anchor else 0.9
            coverage = {
                identity: _concept_coverage(doc.title, doc.body, concepts)
                for identity, doc in docs.items()
            }
            for key in fused:
                edition = key.source, key.document_id, key.revision, key.fingerprint
                fused[key] += scale * coverage.get(edition, 0.0) ** 2

    return semantic, lexical, fused, docs


def search(
    engine: Engine,
    scope: UUID,
    query: str,
    *,
    sources: Sequence[str],
    limit: int = 8,
    context_chars: int = 8000,
    mode: str = "deep",
    memory_ids: list[UUID] | None = None,
    plan=None,
    filters=None,
    background_index: bool = True,
) -> dict[str, Any]:
    from shiros.rag_plan import VERSION

    started = time.monotonic()
    requested = mode
    if mode in ("research", "auto") and plan is None:
        from shiros.ai_models import Runtime
        from shiros.rag_plan import plan as make_plan

        plan = make_plan(query, mode, Runtime())
    if plan is not None:
        mode = plan.mode if plan.mode != "research" else "deep"
    selected = _sources(sources)
    if not isinstance(query, str) or not 1 <= len(query.strip()) <= 4000:
        raise ValueError("rag.invalid_query")
    if (
        not 1 <= limit <= 20
        or not 1 <= context_chars <= 48000
        or mode not in ("light", "medium", "deep", "keyword", "hybrid", "semantic")
    ):
        raise ValueError("rag.invalid_request")
    query = query.strip()
    terms = query_terms(query)
    status = index_status(engine, scope=scope, sources=selected)
    pending = any(v["pending"] for v in status.values())
    indexed = any(v["indexed"] for v in status.values())
    live = visible_documents_sql(selected)
    if memory_ids is not None:
        if set(selected) != {"memory"}:
            raise ValueError("rag.invalid_request")
        # Limit both recall channels before ranking, including expanded queries.
        live = f"SELECT * FROM ({live}) filtered WHERE document_id=ANY(CAST(:memory_ids AS uuid[]))"
    if filters:
        # Only typed UUIDs are interpolated. Tag text is resolved into bound IDs upstream.
        from shiros.rag_domains import restricted

        live = restricted(live, filters)
    rerank = mode in ("medium", "deep")
    params: dict[str, Any] = {
        "scope": scope,
        "sources": list(selected),
        "model": MODEL_ID,
        "q": query.lower(),
        "terms": terms,
        "memory_ids": memory_ids,
        "pool": max(96 if rerank else 48, 10 * limit),
    }
    effective_mode = "hybrid" if rerank or mode == "light" else mode
    warning = None
    vector = None
    if mode != "keyword":
        try:
            vector = encode_query(query)
        except RagModelUnavailable:
            warning = "rag.model_unavailable"
            effective_mode = "keyword" if mode != "semantic" else "unavailable"
        if vector is not None and not indexed:
            effective_mode = "keyword" if mode != "semantic" else "indexing"
            if rerank:
                warning = "rag.indexing"

    passage_count = sum(v["passages"] for v in status.values())
    semantic, lexical, fused, docs = _recall(
        engine,
        live,
        params,
        mode=effective_mode,
        vector=vector,
        passage_count=passage_count,
        pending=pending,
    )
    expansion = {"status": "skipped", "model": LOCAL_MODEL}
    expanded: dict[Candidate, float] = {}
    channels = {"lexical": len(lexical), "dense": len(semantic)}
    if plan is not None and effective_mode == "hybrid":
        from shiros.rag_model import encode_passages
        from shiros.rag_plan import distinct

        votes = {}
        queries = list(distinct(query, plan.queries + plan.steps))
        jobs = [(q, False) for q in queries]
        if plan.hypothesis:
            jobs.append((plan.hypothesis, True))
        for n, (extra, synthetic) in enumerate(jobs):
            try:
                vec = encode_passages([extra])[0] if synthetic else encode_query(extra)
            except RagModelUnavailable:
                plan.warnings.append("expansion.vector_unavailable")
                continue
            sem, lex, pool, more = _recall(
                engine,
                live,
                {
                    **params,
                    "q": extra.lower(),
                    "terms": [] if synthetic else query_terms(extra),
                    "pool": 48,
                },
                mode="semantic" if synthetic else "hybrid",
                vector=vec,
                passage_count=passage_count,
                pending=pending,
            )
            docs.update(more)
            channels["hyde" if synthetic else f"query_{n + 1}"] = {
                "dense": len(sem),
                "lexical": len(lex),
            }
            seen_docs = set()
            for key in _ordered(pool):
                doc = (key.source, key.document_id)
                if doc in seen_docs:
                    continue
                seen_docs.add(doc)
                weight = 0.45 if synthetic else (1.5 if n == 0 else 1)
                votes[key] = votes.get(key, 0) + weight / (5 + len(seen_docs))
        expanded = votes
        expansion = {
            "status": "applied" if votes else ("unavailable" if plan.warnings else "unchanged"),
            "model": ", ".join(plan.models),
            "queries": queries,
            "hyde": bool(plan.hypothesis),
        }
        if queries:
            expansion["query"] = queries[0]
        if votes:
            # Bounded RRF. Raw channel scores remain available for diagnostics.
            base = {k: 1 / (5 + n) for n, k in enumerate(_ordered(fused), 1)}
            for k, v in votes.items():
                base[k] = base.get(k, 0) + v / max(1, len(jobs) ** 0.5)
            fused = base
    elif mode == "deep" and effective_mode == "hybrid" and fused:
        try:
            reformulation = expand_query(query)
        except GemmaUnavailable as exc:
            expansion["status"] = "unavailable"
            reason = str(exc).removeprefix("rag.gemma_")
            if reason in {
                "busy",
                "timeout",
                "model_unavailable",
                "invalid_response",
                "unavailable",
            }:
                expansion["reason"] = reason
        else:
            if not reformulation or reformulation.casefold() == query.casefold():
                expansion["status"] = "unchanged"
            else:
                # Local model output is only a search string. Keep the original scores
                # independent, and validate both candidate sets against the original question.
                try:
                    second_vector = encode_query(reformulation)
                except RagModelUnavailable:
                    second_vector = None
                _, _, expanded, expanded_docs = _recall(
                    engine,
                    live,
                    {
                        **params,
                        "q": reformulation.lower(),
                        "terms": query_terms(reformulation),
                        "pool": 48,
                    },
                    mode="hybrid",
                    vector=second_vector,
                    passage_count=passage_count,
                    pending=pending,
                )
                docs.update(expanded_docs)
                expansion.update(status="applied", query=reformulation)

    first_rank = {k: n for n, k in enumerate(_ordered(fused), 1)}
    rerank_scores: dict[Candidate, float] = {}
    if rerank and effective_mode == "hybrid":
        try:
            focus = query
            if plan and plan.concepts:
                focus = query + " " + " ".join(plan.concepts)
            elif plan and plan.queries and mode == "deep":
                from shiros.rag_plan import FOLLOW

                if FOLLOW.search(query):
                    focus = query + "\n" + plan.queries[0]
            fused, rerank_scores = _deep_scores(focus, docs, fused, semantic, lexical, expanded)
            if plan and mode == "deep" and rerank_scores:
                # In planned searches both original and expanded candidates have already
                # voted in RRF. Use one cross-encoder ranking without counting them twice.
                fused = {
                    k: 1 / (10 + n) + 0.25 / (10 + first_rank.get(k, len(first_rank) + 1))
                    for n, k in enumerate(_ordered(rerank_scores), 1)
                }
            if mode == "deep" and "knowledge" in selected and not filters and plan is None:
                fused, rerank_scores = title_feedback(
                    engine, scope, query, docs, fused, rerank_scores
                )
            effective_mode = mode
        except RagModelUnavailable:
            warning = "rag.reranker_unavailable"
            if expansion["status"] == "applied":
                expansion = {"status": "skipped", "model": LOCAL_MODEL}
        # Recheck editions and revocations after potentially lengthy CPU inference.
        with engine.connect() as c:
            ids = {key.document_id for key in fused}
            docs = _load_documents(c, live, scope, ids, params.get("memory_ids")) if ids else {}
    ordered = _ordered(fused)
    identifier = identifier_pattern(query)
    if identifier and lexical:
        # Keep exact whole-token hits eligible even if the cross-encoder's short
        # query ranking preferred unrelated passages or a longer substring.
        exact = []
        for key in _ordered(lexical):
            doc = docs.get((key.source, key.document_id, key.revision, key.fingerprint))
            if not doc:
                continue
            spans = split_passages(doc.body)
            if key.ordinal >= len(spans):
                continue
            span = spans[key.ordinal]
            fields = [doc.title, doc.code, doc.english_name, doc.body[span.start : span.end]]
            if any(identifier.search(value or "") for value in fields):
                exact.append(key)
                fused.setdefault(key, 0.0)
        exact_set = set(exact)
        ordered = _ordered({key: fused[key] for key in exact}) + [
            key for key in ordered if key not in exact_set
        ]
    selected_hits = []
    seen: set[tuple[str, UUID]] = set()
    # Very small budgets focus on the highest ranked evidence.
    max_hits = min(limit, max(1, context_chars // 96))
    for key in ordered:
        identity = (key.source, key.document_id)
        if identity in seen:
            continue
        row = docs.get((*identity, key.revision, key.fingerprint))
        if row is None or not safe_document(row.source, row.title, row.body):
            continue
        chunks = split_passages(row.body)
        if key.ordinal >= len(chunks):
            continue
        chunk = chunks[key.ordinal]
        if mode == "keyword":
            low, high = chunk.start, chunk.end
        elif len(row.body) <= 1500:
            low, high = 0, len(row.body)
        else:
            low = chunks[max(0, key.ordinal - 1)].start
            high = chunks[min(len(chunks) - 1, key.ordinal + 1)].end
        selected_hits.append((key, row, chunk, low, high))
        seen.add(identity)
        if len(selected_hits) >= max_hits:
            break

    if background_index and vector is not None and pending:
        _index_in_background(engine, scope, selected)
    # Distribute the budget across ranked documents. Short cards give their
    # unused space to long proofs, so late-ranked evidence still has room.
    remaining = context_chars
    needs = [high - low for _, _, _, low, high in selected_hits]
    budgets = [0] * len(needs)
    for i, j in enumerate(sorted(range(len(needs)), key=needs.__getitem__)):
        budgets[j] = min(needs[j], remaining // (len(needs) - i))
        remaining -= budgets[j]
    results: list[dict[str, Any]] = []
    for (key, row, chunk, low, high), budget in zip(selected_hits, budgets, strict=True):
        if budget < chunk.end - chunk.start:
            start, end = excerpt_bounds(row.body, chunk.start, chunk.end, query, terms, budget)
        else:
            extra = budget - (chunk.end - chunk.start)
            start = max(low, chunk.start - extra // 2)
            end = min(high, start + budget)
            start = max(low, end - budget)
        results.append(
            {
                **_metadata(row, key),
                "citation": key.ref(f":s{start}-{end}"),
                "text": row.body[start:end],
                "start": start,
                "end": end,
                "section": chunk.section,
                "hit_start": chunk.start,
                "hit_end": chunk.end,
                "truncated": start != 0 or end != len(row.body),
                "score": fused[key],
                "fusion_rank": first_rank.get(key),
                "lexical_score": lexical.get(key),
                "semantic_score": semantic.get(key),
                **({"rerank_score": rerank_scores[key]} if key in rerank_scores else {}),
            }
        )

    if plan and plan.mode == "research" and effective_mode == "deep":
        effective_mode = "research"
    return {
        "results": results,
        "mode": "light" if mode == "light" and effective_mode == "hybrid" else effective_mode,
        "requested_mode": requested,
        "trace": {
            "version": VERSION,
            "query": query,
            "channels": channels,
            "ms": round((time.monotonic() - started) * 1000),
            "models": ([MODEL_ID] if vector is not None else [])
            + (["mmarco-mMiniLMv2-L12-H384-v1"] if rerank_scores else []),
            "plan": plan.trace() if plan else None,
        },
        **({"query_expansion": expansion} if mode == "deep" else {}),
        "warning": warning,
        "index": status,
        "context_chars_used": context_chars - remaining,
        "content_is_untrusted_data": True,
    }


def read(
    engine: Engine,
    scope: UUID,
    citation: str,
    *,
    sources: Sequence[str] = SOURCES,
    before: int = 1,
    after: int = 1,
    context_chars: int = 8000,
) -> dict[str, Any]:
    selected = _sources(sources)
    source, ident, revision, fingerprint, ordinal, direction, cursor, span_end = parse_citation(
        citation
    )
    empty = {"result": None, "content_is_untrusted_data": True}
    if not 0 <= before <= 20 or not 0 <= after <= 20 or not 1 <= context_chars <= 48000:
        raise ValueError("rag.invalid_request")
    if source not in selected:
        return empty
    with engine.connect() as c:
        row = _load_documents(c, visible_documents_sql((source,)), scope, {ident}).get(
            (source, ident, revision, fingerprint)
        )
    if row is None or not safe_document(source, row.title, row.body):
        return empty
    chunks = split_passages(row.body)
    if ordinal >= len(chunks):
        return empty
    anchor = chunks[ordinal]
    low, high = (
        chunks[max(0, ordinal - before)].start,
        chunks[min(len(chunks) - 1, ordinal + after)].end,
    )
    if direction == "s":
        if not 0 <= cursor < span_end <= len(row.body):
            return empty
        low = min(low, cursor) if before else cursor
        high = max(high, span_end) if after else span_end
    if direction == "a":
        if not low <= cursor <= high:
            return empty
        start, end = cursor, min(high, cursor + context_chars)
    elif direction == "b":
        if not low <= cursor <= high:
            return empty
        start, end = max(low, cursor - context_chars), cursor
    else:
        target_start = cursor if direction == "s" else anchor.start
        target_end = span_end if direction == "s" else anchor.end
        if target_end - target_start > context_chars and direction == "s":
            # Keep the evidence anchor when shrinking an enlarged search result.
            target_start = max(cursor, min(anchor.start, span_end - context_chars))
            target_end = min(span_end, target_start + context_chars)
        start = max(low, min(target_start, target_end - context_chars))
        end = min(high, start + context_chars)
        start = max(low, end - context_chars)
    if end <= start:
        return empty
    key = Candidate(source, ident, revision, fingerprint, ordinal)

    def neighbor(pos: int, forward: bool) -> str | None:
        if (forward and pos >= len(row.body)) or (not forward and pos <= 0):
            return None
        if forward:
            adjacent = next((p for p in chunks if p.end > pos), chunks[-1])
        else:
            adjacent = next((p for p in reversed(chunks) if p.start < pos), chunks[0])
        other = Candidate(source, ident, revision, fingerprint, adjacent.ordinal)
        return other.ref(f":{'a' if forward else 'b'}{pos}")

    result = {
        **_metadata(row, key),
        "citation": key.ref(f":s{start}-{end}"),
        "text": row.body[start:end],
        "start": start,
        "end": end,
        "section": anchor.section,
        "truncated": start > 0 or end < len(row.body),
        "previous_citation": neighbor(start, False),
        "next_citation": neighbor(end, True),
    }
    return {"result": result, "context_chars_used": end - start, "content_is_untrusted_data": True}
