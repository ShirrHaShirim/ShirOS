"""Select citable passages, compact memory layers and explicit sources within a byte budget."""

import asyncio
from typing import Literal
from uuid import UUID

from sqlalchemy import text

from shiros.core.context import ContextBundle, ContextItem, ContextRequest
from shiros.core.retrieval import SearchRequest
from shiros.core.schemas import Provenance
from shiros.evidence_policy import freshness, rank_of
from shiros.retrieval import RetrievalService


def estimated_size(item: ContextItem) -> int:
    """Conservative UTF-8 byte estimate of content AND provenance/selection metadata.

    This is not a model-specific tokenizer; bundle envelope metadata is excluded.
    """
    return len(item.model_dump_json().encode("utf-8"))


def _shorten(item: ContextItem, length: int, query: str) -> ContextItem:
    if item.citation is None or item.start is None:
        return item.model_copy(update={"text": item.text[:length], "truncated": True})
    from shiros.rag_retrieval import excerpt_bounds, query_terms, with_span

    lo, hi = excerpt_bounds(item.text, 0, len(item.text), query, query_terms(query), length)
    return item.model_copy(
        update={
            "text": item.text[lo:hi],
            "citation": with_span(item.citation, item.start + lo, item.start + hi),
            "start": item.start + lo,
            "end": item.start + hi,
            "truncated": True,
        }
    )


def _compact_range(passage: str, compact: str | None) -> tuple[int, int] | None:
    """A compact layer must contain every part of the selected evidence."""
    if not compact:
        return None
    if passage in compact:
        return 0, len(passage)
    # Repeated text may be longer than a snapshot without adding any information.
    # Return the exact occurrence in this passage so its source offsets stay valid.
    first = passage.find(compact)
    if first >= 0:
        second = passage.find(compact, first + 1)
        period = second - first
        if 0 < period <= len(compact) and passage[period:] == passage[:-period]:
            return first, first + len(compact)
    return None


class SharedContextCompiler:
    def __init__(self, retrieval: RetrievalService) -> None:
        self.retrieval = retrieval

    async def _layer_candidates(
        self, request: ContextRequest, search: SearchRequest
    ) -> list[ContextItem]:
        candidates: list[ContextItem] = []
        layers: tuple[Literal["snapshot", "summary"], ...] = ("snapshot", "summary")
        for layer in layers:
            for index, hit in enumerate(
                await self.retrieval.layers(request.actor_id, search, layer), 1
            ):
                candidates.append(
                    ContextItem(
                        text=hit.record.text,
                        provenance=hit.record.provenance,
                        record_id=hit.record.id,
                        memory_id=hit.memory_id,
                        layer=layer,
                        rank=index,
                        score=hit.score,
                    )
                )
        search_hits = await self.retrieval.search(request.actor_id, search)
        has_higher = any(
            rank_of(h.memory.provenance.level, h.memory.provenance.verified) >= 1
            for h in search_hits
        )
        ordered_hits = sorted(
            (
                h
                for h in search_hits
                if not has_higher
                or rank_of(h.memory.provenance.level, h.memory.provenance.verified) >= 1
            ),
            key=lambda h: (
                h.memory.superseded_by is None,
                rank_of(h.memory.provenance.level, h.memory.provenance.verified),
                freshness(h.memory.stability, h.memory.provenance.observed_at) == "fresh",
                h.score,
                -h.rank,
            ),
            reverse=True,
        )
        for search_hit in ordered_hits:
            candidates.append(
                ContextItem(
                    text=search_hit.memory.text,
                    provenance=search_hit.memory.provenance,
                    record_id=search_hit.memory.id,
                    memory_id=search_hit.memory.memory_id,
                    layer="memory",
                    rank=search_hit.rank,
                    score=search_hit.score,
                )
            )
        return candidates

    def _passage_candidates(
        self, request: ContextRequest, scopes: tuple[UUID, ...]
    ) -> tuple[list[ContextItem], int]:
        from shiros.rag_index import visible_documents_sql
        from shiros.rag_retrieval import parse_citation, search, with_span

        memory = self.retrieval.memory
        query, _ = memory.sanitize(request.task)
        if not query.strip():
            return [], 0
        ranked: list[tuple[int, bool, ContextItem]] = []
        duplicates = 0
        for scope in scopes:
            result = search(
                memory.engine, scope, query, sources=("memory",), limit=16, mode=request.search_mode
            )
            hits = result["results"]
            if not hits or not self.retrieval.allowed_scopes(request.actor_id, (scope,)):
                continue
            # Use current evidence, including re-grading, and immutable revision identity.
            # Rejoin live visibility before associating any metadata with retrieved passages.
            visible = visible_documents_sql(("memory",))
            stmt = text(f"""
                SELECT d.document_id, d.revision, d.fingerprint, m.id, m.source_id,
                    m.observed_at, m.created_by, coalesce(e.fact_level,m.fact_level) AS level,
                    coalesce(e.verified,m.verified) AS verified,
                    coalesce(e.confidence,m.confidence) AS confidence,
                    coalesce(e.stability,m.stability) AS stability,
                    sn.id AS snapshot_id, sn.text AS snapshot,
                    su.id AS summary_id, su.text AS summary
                FROM ({visible}) d
                JOIN memories m ON m.scope_id=d.scope_id AND m.memory_id=d.document_id
                               AND m.revision=d.revision
                LEFT JOIN memory_evidence_state e ON e.scope_id=m.scope_id
                    AND e.memory_id=m.memory_id
                LEFT JOIN snapshots sn ON sn.scope_id=m.scope_id AND sn.memory_revision_id=m.id
                    AND sn.persistence_allowed AND sn.confidentiality='standard'
                LEFT JOIN summaries su ON su.scope_id=m.scope_id AND su.memory_revision_id=m.id
                    AND su.persistence_allowed AND su.confidentiality='standard'
                WHERE d.document_id=ANY(CAST(:ids AS uuid[]))
            """)
            with memory.engine.connect() as c:
                rows = {
                    str(r["document_id"]): r
                    for r in c.execute(
                        stmt, {"scope": scope, "ids": [UUID(h["id"]) for h in hits]}
                    ).mappings()
                }
            for rank, hit in enumerate(hits, 1):
                ident = hit["id"]
                row = rows.get(ident)
                if (
                    row is None
                    or row["fingerprint"] != parse_citation(hit["citation"])[3]
                    or row["revision"] != hit["revision"]
                ):
                    continue
                start = max(hit["start"], hit["hit_start"])
                end = min(hit["end"], hit["hit_end"])
                excerpt = hit["text"][start - hit["start"] : end - hit["start"]]
                provenance = Provenance(
                    source_id=row["source_id"],
                    observed_at=row["observed_at"],
                    created_by=str(row["created_by"]),
                    level=row["level"],
                    verified=row["verified"],
                    confidence=row["confidence"],
                )
                layer: Literal["snapshot", "summary", "memory"] = "memory"
                compact_layers: tuple[Literal["snapshot", "summary"], ...] = ("snapshot", "summary")
                for candidate_layer in compact_layers:
                    bounds = _compact_range(excerpt, row[candidate_layer])
                    if bounds is not None:
                        lo, hi = bounds
                        excerpt = excerpt[lo:hi]
                        start, end = start + lo, start + hi
                        layer = candidate_layer
                        break
                duplicates += int(bool(row["snapshot"])) + int(bool(row["summary"]))
                item = ContextItem(
                    text=excerpt,
                    provenance=provenance,
                    record_id=row["id"] if layer == "memory" else row[f"{layer}_id"],
                    memory_id=row["document_id"],
                    layer=layer,
                    rank=rank,
                    score=hit["score"],
                    citation=with_span(hit["citation"], start, end),
                    start=start,
                    end=end,
                )
                evidence = rank_of(provenance.level, provenance.verified)
                fresh = freshness(row["stability"], provenance.observed_at) == "fresh"
                ranked.append((evidence, fresh, item))
        ranked.sort(key=lambda r: (r[0], r[1], r[2].score, -r[2].rank), reverse=True)
        has_higher = bool(ranked and ranked[0][0] >= 1)
        return [item for evidence, _, item in ranked if not has_higher or evidence >= 1], duplicates

    async def compile(self, request: ContextRequest) -> ContextBundle:
        scopes = tuple(
            dict.fromkeys(
                (*request.scope_ids, *((request.project_id,) if request.project_id else ()))
            )
        )
        scopes = tuple(self.retrieval.allowed_scopes(request.actor_id, scopes))
        if not scopes:
            return ContextBundle(token_count=0, token_budget=request.token_budget)
        search = SearchRequest(
            scope_ids=scopes,
            query=request.task,
            entity_ids=request.related_entities,
            domain=request.domain,
            limit=16,
        )
        if (
            request.task.strip()
            and not request.related_entities
            and request.domain is None
            and isinstance(self.retrieval, RetrievalService)
        ):
            candidates, duplicates = await asyncio.to_thread(
                self._passage_candidates, request, scopes
            )
        else:
            candidates = await self._layer_candidates(request, search)
            duplicates = 0
        for source_id in request.exact_source_ids[:16]:
            for scope in scopes:
                source = await self.retrieval.source(request.actor_id, scope, source_id)
                if source:
                    candidates.append(
                        ContextItem(
                            text=source.text,
                            provenance=source.provenance,
                            record_id=source.id,
                            layer="source",
                            score=1,
                        )
                    )
                    break
        selected = []
        seen_ids = set()
        seen_text = set()
        used = 0
        trimmed = False
        for item in candidates:
            identity = item.citation or item.memory_id or item.record_id
            canonical = " ".join(item.text.split())
            if identity in seen_ids or canonical in seen_text:
                duplicates += 1
                continue
            remaining = request.token_budget - used
            if estimated_size(item) > remaining:
                trimmed = True
                low, high = 0, len(item.text)
                while low < high:
                    middle = (low + high + 1) // 2
                    trial = _shorten(item, middle, request.task)
                    if estimated_size(trial) <= remaining:
                        low = middle
                    else:
                        high = middle - 1
                if low == 0:
                    continue
                item = _shorten(item, low, request.task)
            selected.append(item)
            used += estimated_size(item)
            seen_ids.add(identity)
            seen_text.add(canonical)
        return ContextBundle(
            items=tuple(selected),
            token_count=used,
            token_budget=request.token_budget,
            trimmed=trimmed,
            deduplicated=duplicates,
            stages=("snapshot", "summary", "search", "exact"),
        )
