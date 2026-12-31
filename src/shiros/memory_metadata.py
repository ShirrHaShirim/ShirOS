"""Memory-specific labels/references; immutable original sources remain intact."""

import json
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, text

from shiros.core.memory import Memory
from shiros.core.schemas import UtcTimestamp
from shiros.evidence_policy import label


class SourceRecord(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    id: UUID | None = None
    kind: Literal["note", "conversation", "document", "report", "import", "other"] = "note"
    title: str = Field(min_length=1, max_length=250)
    text: str = Field(min_length=1, max_length=20000)
    locator: str | None = Field(default=None, max_length=2000)
    observed_at: UtcTimestamp | None = None


def store_initial_canonical_title(
    connection: Connection,
    memory: Memory,
    safe_title: str,
    source_records: list[dict[str, Any]] | None = None,
) -> None:
    """Keep canonical display separators separately from normalized immutable sources."""
    parts = [part.strip() for part in safe_title.replace("｜", "|").split("|")]
    records = list(source_records or [])
    if (len(parts) == 3 and all(parts)) or records:
        title = "｜".join(parts) if (len(parts) == 3 and all(parts)) else safe_title
        connection.execute(
            text(
                "INSERT INTO memory_revision_metadata(revision_id,scope_id,title,source_records) "
                "VALUES (:id,:s,:t,CAST(:records AS jsonb)) ON CONFLICT(revision_id) DO NOTHING"
            ),
            {
                "id": memory.id,
                "s": memory.scope_id,
                "t": title,
                "records": json.dumps(records, ensure_ascii=False),
            },
        )


def details(
    connection: Connection, memory: Memory, *, include_sources: bool = True
) -> dict[str, Any]:
    row = (
        connection.execute(
            text(
                "SELECT title,"
                + ("source_records" if include_sources else "'[]'::jsonb AS source_records")
                + " FROM memory_revision_metadata "
                "WHERE revision_id=:id AND scope_id=:s"
            ),
            {"id": memory.id, "s": memory.scope_id},
        )
        .mappings()
        .first()
    )
    if row:
        title = row["title"]
        records = row["source_records"]
    else:
        title = (
            connection.scalar(
                text("SELECT title FROM sources WHERE id=:id AND scope_id=:s"),
                {"id": memory.provenance.source_id, "s": memory.scope_id},
            )
            or ""
        )
        records = []
    info: dict[str, Any] = {
        "title": title,
        "source_records": records,
        "evidence": label(
            memory.provenance.level,
            memory.provenance.verified,
            memory.provenance.observed_at,
            memory.stability,
            memory.superseded_by,
        ),
    }
    log_cat = connection.scalar(
        text(
            "SELECT ol.category FROM operational_logs ol "
            "WHERE ol.scope_id=:s AND ol.memory_id=:m "
            "AND NOT coalesce((SELECT restored FROM operational_log_events ole "
            "WHERE ole.log_id=ol.id ORDER BY ole.id DESC LIMIT 1),false)"
        ),
        {"s": memory.scope_id, "m": memory.memory_id},
    )
    if log_cat:
        info["operational_log"] = True
        info["log_category"] = log_cat
    return info
