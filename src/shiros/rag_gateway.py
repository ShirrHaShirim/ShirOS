"""Validated Agent passage requests and the memory evidence attached to cited passages."""

from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import Connection, text

from shiros.core.schemas import Provenance
from shiros.evidence_policy import label
from shiros.visibility import visible_memory

Source = Literal["memory", "knowledge"]
Mode = Literal["light", "medium", "deep", "keyword", "hybrid", "semantic", "auto", "research"]


class PassageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True, strict=True)

    sources: list[Source] = Field(default=["memory", "knowledge"], min_length=1, max_length=2)
    context_chars: int = Field(default=8000, ge=1, le=48000)


class PassageSearch(PassageRequest):
    query: str = Field(min_length=1, max_length=4000)
    limit: int = Field(default=8, ge=1, le=20)
    mode: Mode = "deep"
    backend: Literal["llama.cpp"] = "llama.cpp"
    history: str = Field("", max_length=24000)

    @field_validator("query")
    @classmethod
    def nonblank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("rag.invalid_query")
        return value.strip()


class PassageRead(PassageRequest):
    citation: str = Field(min_length=1, max_length=512)
    before: int = Field(default=1, ge=0, le=20)
    after: int = Field(default=1, ge=0, le=20)


def attach_evidence(connection: Connection, scope: UUID, items: list[dict[str, Any]]) -> None:
    """Keep each memory passage pinned to the visible revision and server evidence grade."""
    ids = {UUID(str(item["id"])) for item in items if item["source"] == "memory"}
    if not ids:
        return

    metadata = connection.execute(
        text(
            "SELECT m.memory_id, m.revision, m.id AS revision_id, m.source_id, m.observed_at, "
            "m.created_by, coalesce(es.fact_level,m.fact_level) AS level, "
            "coalesce(es.verified,m.verified) AS verified, "
            "coalesce(es.confidence,m.confidence) AS confidence, "
            "coalesce(es.stability,m.stability) AS stability "
            "FROM memories m JOIN sources s ON s.id=m.source_id AND s.scope_id=m.scope_id "
            "LEFT JOIN memory_evidence_state es ON es.memory_id=m.memory_id "
            "AND es.scope_id=m.scope_id WHERE m.scope_id=:scope "
            "AND m.memory_id=ANY(CAST(:ids AS uuid[])) AND m.persistence_allowed "
            "AND s.persistence_allowed AND m.confidentiality='standard' "
            "AND s.confidentiality='standard' "
            "AND NOT EXISTS (SELECT 1 FROM memories n WHERE n.supersedes_id=m.id) "
            "AND " + visible_memory()
        ),
        {"scope": scope, "ids": list(ids)},
    ).mappings()
    by_revision = {(str(row["memory_id"]), row["revision"]): row for row in metadata}
    kept: list[dict[str, Any]] = []
    for item in items:
        if item["source"] == "memory":
            row = by_revision.get((str(item["id"]), item["revision"]))
            if row is None:
                continue
            provenance = Provenance(
                source_id=row["source_id"],
                observed_at=row["observed_at"],
                created_by=str(row["created_by"]),
                level=row["level"],
                confidence=row["confidence"],
                verified=row["verified"],
            )
            item.update(
                revision_id=str(row["revision_id"]),
                provenance=provenance.model_dump(mode="json"),
                evidence=label(
                    provenance.level, provenance.verified, provenance.observed_at, row["stability"]
                ),
            )
        kept.append(item)
    items[:] = kept
