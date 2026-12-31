"""Read-only, local tools for ShirCode. Source grants come from the owning job."""

import math
import re
from collections import Counter
from collections.abc import Sequence
from typing import Any
from uuid import UUID

from sqlalchemy import Engine

from shiros import rag_domains as domains
from shiros.identity import DatabasePermissions
from shiros.rag_gateway import attach_evidence
from shiros.rag_model import RagModelUnavailable
from shiros.rag_reranker import score_pairs
from shiros.rag_retrieval import parse_citation, query_terms
from shiros.unified_search import combined, evidence


def _require(engine: Engine, actor: UUID, scope: UUID) -> None:
    # Queued jobs may outlive the grants in effect when the owner submitted them.
    with engine.connect() as connection:
        DatabasePermissions(connection).require(actor, scope, "read")


def _sources(sources: Sequence[str]) -> list[str]:
    if isinstance(sources, str) or any(s not in domains.ALL for s in sources):
        raise ValueError("invalid sources")
    return list(dict.fromkeys(sources))


def _excerpt(
    source: str, row: Any, number: int, anchor: int, limit: int, lo: int, hi: int
) -> dict[str, Any]:
    if type(anchor) is not int or not lo <= anchor < hi:
        raise ValueError("stale_anchor")
    start = max(lo, min(anchor - limit // 4, hi - limit))
    end = min(hi, start + limit)
    result: dict[str, Any] = domains.hit(source, row, start, end)
    result.update(
        n=number, anchor=anchor, hit_start=anchor, full=start == 0 and end == len(row.body)
    )
    return result


def _current(hit: dict[str, Any], row: Any) -> bool:
    if row is None or hit["revision"] != row.revision or hit["title"] != row.title:
        return False
    fingerprint = hit.get("fingerprint")
    if not fingerprint and hit["source"] in ("knowledge", "memory"):
        # Passage hits carry the edition hash inside their versioned citation.
        try:
            source, ident, revision, fingerprint, *_ = parse_citation(hit["citation"])
        except (KeyError, ValueError):
            return False
        if source != hit["source"] or str(ident) != hit["id"] or revision != row.revision:
            return False
    lo, hi = hit["start"], hit["end"]
    return bool(
        (not fingerprint or fingerprint == row.fingerprint)
        and 0 <= lo < hi <= len(row.body)
        and row.body[lo:hi] == hit["text"]
    )


def search(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    sources: Sequence[str],
    query: str,
    limit: int = 5,
    *,
    trace: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Retrieve only within explicit grants, preserving rank and live citation offsets."""
    warnings: list[str] = []
    if trace is not None:
        trace.update(warnings=warnings, channels={}, ms=0)
    allowed = _sources(sources)
    if not allowed:
        return []
    if type(limit) is not int or not 1 <= limit <= 20:
        raise ValueError("invalid limit")
    if not isinstance(query, str) or not query.strip() or "\x00" in query:
        raise ValueError("invalid query")
    _require(engine, actor, scope)
    q = query.strip()
    if len(q) > 4000:
        q = q[:2000] + "\n" + q[-1999:]
        warnings.append("query.head_and_tail")
    # No owner runtime is passed. Light uses built-in E5 and lexical retrieval only.
    result = combined(engine, scope, q, allowed, "light", limit=limit, background_index=False)
    if trace is not None:
        details = result["trace"]
        warnings.extend(w for w in details["warnings"] if isinstance(w, str))
        # Keep public execution metrics only, never the query, plan, or snippets.
        trace["ms"] = details["ms"]
        trace["channels"] = {
            key: {
                k: channel[k]
                for k in ("count", "actual_mode", "channels", "models", "index_scan")
                if k in channel
            }
            for key, channel in details["channels"].items()
            if isinstance(channel, dict)
        }
    if result["evidence"]["status"] == "insufficient":
        return []
    hits = [hit for hit in result["results"] if hit["source"] in allowed]
    documents = {}
    for source in dict.fromkeys(hit["source"] for hit in hits):
        ids = [hit["id"] for hit in hits if hit["source"] == source]
        documents[source] = domains.read_docs(engine, scope, source, ids)
    valid = [hit for hit in hits if _current(hit, documents[hit["source"]].get(hit["id"]))]
    if len(valid) != len(hits):
        warnings.append("evidence.stale")
    if evidence(q, valid)["status"] == "insufficient":
        return []
    refs = []
    for number, hit in enumerate(valid[:limit], 1):
        source, lo, hi = hit["source"], hit["start"], hit["end"]
        row = documents[source][hit["id"]]
        anchor = hit.get("hit_start", hit.get("lo", lo))
        if match := re.search(re.escape(q), hit["text"], re.IGNORECASE):
            anchor = lo + match.start()
        ref = _excerpt(source, row, number, max(lo, min(anchor, hi - 1)), 1200, lo, hi)
        if "evidence" in hit:
            ref["evidence"] = hit["evidence"]
        refs.append(ref)
    _require(engine, actor, scope)
    return refs


def best_anchor(body: str, query: str, fallback: int, warnings: list[str] | None = None) -> int:
    """Prefer a dense group of distinct terms over the first incidental mention."""
    if not query or len(body) < 600 or len(body) > 2_000_000:
        return fallback
    terms = [term for term in query_terms(query[:4000]) if 1 < len(term) <= 80]
    if not terms:
        return fallback
    weights = {key: min(len(key), 8) for key in terms}
    options = []
    frequency: Counter[str] = Counter()
    # Overlap windows to retain matches across headings and paragraph boundaries.
    for offset in range(0, len(body), 160):
        window = body[offset : offset + 360].lower()
        matches = [key for key in weights if key in window]
        # Include windows without exact matches when the complete document fits.
        if not matches and len(body) > 6000:
            continue
        frequency.update(matches)
        options.append((matches, offset))
    # Downweight document-wide headings and recurring names. Keep the retrieval
    # anchor as an independent semantic candidate even if term coverage is zero.
    scores = {
        offset: sum(weights[key] * math.log1p(len(options) / frequency[key]) for key in hits)
        for hits, offset in options
    }
    starts = [max(0, fallback - 160)]
    for offset in sorted(scores, key=lambda offset: -scores[offset]):
        if all(abs(offset - i) >= 140 for i in starts):
            starts.append(offset)
        if len(starts) >= 24:
            break
    try:
        logits = score_pairs(query[:450], [body[i : i + 360] for i in starts])
    except RagModelUnavailable:
        if warnings is not None:
            warnings.append("rag.reranker_unavailable")
        return fallback
    # Evidence coverage and the cross-encoder are complementary signals, not probabilities.
    peak = max(scores.values(), default=0) or 1
    order = sorted(range(len(logits)), key=logits.__getitem__, reverse=True)
    coverage = [scores.get(i, 0) / peak for i in starts]
    best = max(order, key=lambda i: coverage[i] + 1 - order.index(i) / len(order))
    return min(starts[best] + 160, len(body) - 1)


def read(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    sources: Sequence[str],
    ref: dict[str, Any],
    limit: int = 2600,
    *,
    query: str = "",
    warnings: list[str] | None = None,
) -> dict[str, Any]:
    """Re-read the visible edition around the hit. Never use a model-supplied excerpt."""
    source = ref.get("source")
    if source not in _sources(sources):
        raise PermissionError("permission.denied")
    if type(limit) is not int or not 1 <= limit <= 16000:
        raise ValueError("invalid limit")
    _require(engine, actor, scope)
    ident = str(UUID(str(ref.get("id"))))
    revision, fingerprint = ref.get("revision"), ref.get("fingerprint")
    number = ref.get("n", 1)
    if type(number) is not int or number < 1:
        raise ValueError("invalid reference")
    row = domains.read_docs(engine, scope, source, [ident]).get(ident)
    if (
        row is None
        or (revision is None and not fingerprint)
        or (revision is not None and (type(revision) is not int or revision != row.revision))
        or (fingerprint and fingerprint != row.fingerprint)
    ):
        raise ValueError("stale citation")
    anchor = ref.get("anchor", ref.get("hit_start", ref.get("start", 0)))
    if type(anchor) is not int or not 0 <= anchor < len(row.body):
        raise ValueError("stale_anchor")
    anchor = best_anchor(row.body, query, anchor, warnings)
    item = _excerpt(source, row, number, anchor, limit, 0, len(row.body))
    if source == "memory":
        live = [item]
        with engine.connect() as connection:
            attach_evidence(connection, scope, live)
        if not live:
            raise ValueError("stale citation")
        item.pop("provenance", None)
    _require(engine, actor, scope)
    return item
