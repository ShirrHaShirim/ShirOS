"""Refine the ordering of visible knowledge cards using names in the first results."""

from __future__ import annotations

import math
import re
import unicodedata
from typing import TYPE_CHECKING, Any
from uuid import UUID

from sqlalchemy import Connection, Engine, text
from sqlalchemy.exc import SQLAlchemyError

from shiros.rag_chunks import split_passages
from shiros.rag_index import safe_document, visible_documents_sql
from shiros.rag_model import RagModelUnavailable
from shiros.rag_reranker import score_pairs

if TYPE_CHECKING:
    from shiros.rag_retrieval import Candidate

_DEFINITION_QUERY = re.compile(
    r"叫什么|称[作为什么]|怎么称呼|[哪何]种|什么(?:类型|关系|空间|结构)|定义|"
    r"what (?:is .* called|kind of|type of)|how (?:is|are).{1,32} called",
    re.I,
)
_OPEN = re.compile(r"[（(]")
_PARENTHETICAL = re.compile(r"[（(]([^()（）]*)[)）]")
_NON_ALNUM = re.compile(r"[\W_]+")


def _normal(value: str) -> str:
    return _NON_ALNUM.sub("", unicodedata.normalize("NFKC", value).casefold())


def _aliases(title: str, english_name: str) -> set[str]:
    before = _OPEN.split(title, 1)[0]
    parts = [title, before, english_name, *_PARENTHETICAL.findall(title)]
    return {alias for term in parts if len(alias := _normal(term)) >= 2}


def _suggest(
    conn: Connection, scope: UUID, initial: list[Any], live: str, lookup: tuple[str, ...] = ()
) -> list[tuple[UUID, int]]:
    snippets = [(_normal(doc.title), _normal(doc.body[:1024])) for doc in initial]
    initial_ids = {doc.document_id for doc in initial}
    requested = {_normal(term) for term in lookup}
    # Track collisions for seed-title mentions and explicitly requested terms.
    matched: dict[str, tuple[UUID, int] | None] = {}
    metadata = conn.execution_options(yield_per=1000).execute(
        text(f"SELECT document_id,revision,title,english_name FROM ({live}) d"), {"scope": scope}
    )
    with metadata:
        for entry in metadata:
            for name in _aliases(entry.title, entry.english_name or ""):
                if name in matched:
                    matched[name] = None
                elif name in requested or any(name in title for title, _ in snippets):
                    matched[name] = (entry.document_id, entry.revision)
    votes: dict[tuple[UUID, int], float] = {}
    for name, edition in matched.items():
        if edition is None or edition[0] in initial_ids:
            continue
        mentions = sum(
            (2 * (name in title) + (name in excerpt)) / math.log2(2 + pos)
            for pos, (title, excerpt) in enumerate(snippets)
        )
        votes[edition] = max(votes.get(edition, 0), mentions * math.log1p(len(name)))
    suggested = sorted(votes, key=lambda edition: (-votes[edition], str(edition[0])))[:8]
    named = [edition for name in sorted(requested) if (edition := matched.get(name)) is not None]
    return list(dict.fromkeys([*suggested, *named]))


def _merge_slots(original: list[Candidate], knowledge: list[Candidate]) -> list[Candidate]:
    """Keep every memory result at its original index, including its passage key."""
    cards = iter(knowledge)
    merged = [next(cards) if item.source == "knowledge" else item for item in original]
    merged.extend(cards)
    return merged


def _slot_scores(
    original: list[Candidate], merged: list[Candidate], scores: dict[Candidate, float]
) -> dict[Candidate, float]:
    result = {}
    previous = math.inf
    for pos, key in enumerate(merged):
        # Extra cards follow all original slots. Preserve the numerical score
        # in every existing slot unless a tie would reorder its new occupants.
        value = scores[original[pos]] if pos < len(original) else previous / 2
        if value >= previous and pos:
            prior = merged[pos - 1]
            if value > previous or (key.ordinal, str(key.document_id), key.source) < (
                prior.ordinal,
                str(prior.document_id),
                prior.source,
            ):
                value = math.nextafter(previous, -math.inf)
        result[key] = value
        previous = value
    return result


def title_feedback(
    engine: Engine,
    scope: UUID,
    query: str,
    docs: dict[tuple[str, UUID, int, str], Any],
    scores: dict[Candidate, float],
    logits: dict[Candidate, float],
) -> tuple[dict[Candidate, float], dict[Candidate, float]]:
    from shiros.rag_retrieval import Candidate, _load_documents, _ordered

    original: dict[tuple[str, UUID], Candidate] = {}
    for key in _ordered(scores):
        original.setdefault((key.source, key.document_id), key)
    best = {i: k for (source, i), k in original.items() if source == "knowledge"}
    if not best:
        return scores, logits
    heads = list(best)[:16]
    initial = heads[:8]
    known = {i: docs[(k.source, i, k.revision, k.fingerprint)] for i, k in best.items()}
    live = visible_documents_sql(("knowledge",))
    try:
        with engine.connect().execution_options(isolation_level="REPEATABLE READ") as conn:
            fresh = _load_documents(conn, live, scope, set(initial))
            seeds = []
            for i in initial:
                k = best[i]
                current = fresh.get((k.source, i, k.revision, k.fingerprint))
                if current is None or not safe_document(
                    current.source, current.title, current.body
                ):
                    return scores, logits
                seeds.append(current)
            suggestions = _suggest(conn, scope, seeds, live)
            missing = {i for i, _ in suggestions if i not in known}
            added = _load_documents(conn, live, scope, missing) if missing else {}
    except SQLAlchemyError:
        # The outer search still verifies every result against live visibility.
        return scores, logits
    added = {k: row for k, row in added.items() if safe_document(row.source, row.title, row.body)}
    known.update((row.document_id, row) for row in added.values())
    valid = [i for i, rev in suggestions if i in known and known[i].revision == rev]
    pool = list(dict.fromkeys([*initial, *valid, *heads[8:]]))
    first: dict[UUID, float] = {}
    pending: list[Candidate] = []
    texts = []
    for i in pool:
        row = known[i]
        windows = split_passages(row.body)
        if not windows:
            continue
        key = Candidate(row.source, i, row.revision, row.fingerprint, 0)
        best.setdefault(i, key)
        if key in logits:
            first[i] = logits[key]
            continue
        w = windows[0]
        heading = " ".join(filter(None, (row.code, row.title, w.section)))
        texts.append(heading + "\n" + row.body[w.start : w.end])
        pending.append(key)
    try:
        extra = dict(zip(pending, score_pairs(query, texts), strict=True))
    except RagModelUnavailable:
        return scores, logits
    for key, value in extra.items():
        first[key.document_id] = value
    neural = sorted(first, key=lambda i: (-first[i], pool.index(i)))
    definition_ranks = {}
    if _DEFINITION_QUERY.search(query):
        definitions = [i for i in neural if known[i].body.lstrip().startswith(":::definition")]
        definition_ranks = {i: n for n, i in enumerate(definitions)}
    ranked = {}
    for n, i in enumerate(neural):
        vote = 1.5 / (3 + n)
        if i in initial:
            vote += 1 / (3 + initial.index(i))
        if i in definition_ranks:
            vote += 2 / (3 + definition_ranks[i])
        ranked[best[i]] = vote
    # Include all remaining original cards in order for larger limit requests.
    tail = min(ranked.values(), default=1.0)
    for n, key in enumerate(best.values()):
        if key not in ranked:
            ranked[key] = tail / (2 + n)
    docs.update(added)
    mixed = any(source == "memory" for source, _ in original)
    if mixed:
        slots = list(original.values())
        merged = _merge_slots(slots, _ordered(ranked))
        ranked = _slot_scores(slots, merged, scores)
    return ranked, {**logits, **extra}
