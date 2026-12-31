"""Tiered ranking over candidates selected by a domain's own authorized read operation."""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from itertools import islice, zip_longest
from math import sumprod
from typing import Any

from shiros.rag_gemma import LOCAL_MODEL, GemmaUnavailable, expand_query
from shiros.rag_model import RagModelUnavailable, encode_passages, encode_query
from shiros.rag_reranker import score_pairs
from shiros.rag_retrieval import query_terms

DOMAIN_POOL_LIMIT = 96
_RERANK_LIMIT = 48


@dataclass(frozen=True)
class DomainCandidate:
    identity: str
    title: str
    text: str
    item: dict[str, Any]


def _add_votes(scores: list[float], values: Sequence[float], weight: float) -> None:
    """Fuse rankings on different scales; equal scores contribute equally."""
    last_value = None
    vote = 0.0
    for position, i in enumerate(sorted(range(len(values)), key=values.__getitem__, reverse=True)):
        if values[i] != last_value:
            last_value = values[i]
            vote = weight / (4 + position)
        scores[i] += vote


def _fallback_terms(query: str) -> list[str]:
    terms = sorted(query_terms(query), key=len, reverse=True)
    selected: list[str] = []
    for term in terms:
        if term != query.casefold() and not any(term in prior for prior in selected):
            selected.append(term)
            if len(selected) == 3:
                break
    return selected


def search_domain(
    query: str,
    mode: str,
    recall: Callable[[str, int], Sequence[DomainCandidate]],
    *,
    limit: int,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Return a page of original domain items, ranked inside a fixed candidate window.

    The callback applies the same visibility, entity-kind and structured filters to every
    branch. It must bound its native query before materializing the result.
    """
    query = query.strip()
    if mode not in ("light", "medium", "deep") or not 1 <= len(query) <= 4000:
        raise ValueError("search.invalid_request")
    if limit < 1 or offset < 0:
        raise ValueError("search.invalid_pagination")

    branches = [recall(query, DOMAIN_POOL_LIMIT)]
    queries = [query]
    meta: dict[str, Any] = {"requested_mode": mode, "mode": "keyword"}
    if mode == "deep":
        expansion = {"model": LOCAL_MODEL, "status": "unchanged"}
        try:
            extra = expand_query(query)
        except GemmaUnavailable:
            expansion["status"] = "unavailable"
        else:
            if extra and extra.casefold() != query.casefold():
                queries.append(extra)
                branches.append(recall(extra, DOMAIN_POOL_LIMIT))
                expansion.update(status="applied", query=extra)
        meta["query_expansion"] = expansion
    if not branches[0]:
        terms = _fallback_terms(query)
        branches.extend(recall(term, DOMAIN_POOL_LIMIT) for term in terms if term not in queries)

    # Interleave before capping so that a full native result cannot crowd out a rewrite.
    unique: dict[str, DomainCandidate] = {}
    for row in zip_longest(*(islice(branch, DOMAIN_POOL_LIMIT) for branch in branches)):
        for candidate in row:
            if candidate is not None:
                unique.setdefault(candidate.identity, candidate)
                if len(unique) == DOMAIN_POOL_LIMIT:
                    break
        if len(unique) == DOMAIN_POOL_LIMIT:
            break
    candidates = list(unique.values())
    meta["candidate_count"] = len(candidates)
    if not candidates:
        return [], meta

    passages = [(c.title[:256] + "\n" + c.text[:768]).strip() for c in candidates]
    titles = [c.title.strip().casefold() for c in candidates]
    folded = [p.casefold() for p in passages]
    scores = [0.15 / (4 + i) for i in range(len(candidates))]
    for i, question in enumerate(queries):
        terms = query_terms(question)
        coverage = [
            sum((term in body) + (term in title) for term in terms)
            for body, title in zip(folded, titles, strict=True)
        ]
        _add_votes(scores, coverage, 1.0 if i == 0 else 0.55)

    try:
        vectors = encode_passages(passages)
        for i, question in enumerate(queries):
            q_vector = encode_query(question)
            similarities = [sumprod(q_vector, v) for v in vectors]
            _add_votes(scores, similarities, 1.0 if i == 0 else 0.55)
        meta["mode"] = "light"
    except RagModelUnavailable:
        meta["warning"] = "rag.model_unavailable"

    exact = [title == query.casefold() for title in titles]
    order = sorted(range(len(scores)), key=lambda i: (exact[i], scores[i]), reverse=True)
    if mode != "light" and meta["mode"] == "light":
        head = order[:_RERANK_LIMIT]
        try:
            logits = score_pairs(query, [passages[i] for i in head])
        except RagModelUnavailable:
            meta["warning"] = "rag.reranker_unavailable"
        else:
            combined = [0.65 / (4 + pos) for pos in range(len(head))]
            _add_votes(combined, logits, 1.0)
            positions = sorted(
                range(len(head)), key=lambda j: (exact[head[j]], combined[j]), reverse=True
            )
            order[:len(head)] = [head[j] for j in positions]
            meta["mode"] = "deep" if len(queries) > 1 else "medium"
    return [candidates[i].item for i in order[offset:offset + limit]], meta
