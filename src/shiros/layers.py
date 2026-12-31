"""Incremental per-memory L0/L1 versions and checkpoints commit atomically."""

import asyncio
from uuid import UUID

from sqlalchemy import text

from shiros.adapters.database.records import (
    PostgresMemoryRepository,
    get_record,
    insert_record,
    lock_resources,
)
from shiros.adapters.providers import SummaryProvider
from shiros.core.records import Checkpoint, Snapshot, Summary
from shiros.memory_service import MemoryService
from shiros.visibility import memory_visible, visible_memory


class MemoryLayerProcessor:
    def __init__(self, memory: MemoryService, summaries: SummaryProvider) -> None:
        self.memory = memory
        self.summaries = summaries

    async def process(self, actor_id: UUID, scope_id: UUID, limit: int = 100) -> int:
        if not 1 <= limit <= 100:
            raise ValueError("processor.invalid_limit")
        self.memory.require(actor_id, scope_id, "execute")
        self.memory.require(actor_id, scope_id, "read")
        self.memory.require(actor_id, scope_id, "persist")
        return await asyncio.to_thread(lambda: asyncio.run(self._process(scope_id, limit)))

    async def _process(self, scope_id: UUID, limit: int) -> int:
        with self.memory.engine.begin() as connection:
            lock_resources(connection, "memory-layers", [scope_id])
            last: int = connection.execute(
                text(
                    "SELECT coalesce(max(through_sequence),0) FROM checkpoints "
                    "WHERE scope_id=:scope AND processor='memory-layers-v1'"
                ),
                {"scope": scope_id},
            ).scalar_one()
            rows = list(
                connection.execute(
                    text(
                        "SELECT e.sequence,e.record_id,s.id AS summary_id FROM events e "
                        "JOIN memories m ON m.id=e.record_id AND m.scope_id=e.scope_id "
                        "LEFT JOIN summaries s ON s.memory_revision_id=e.record_id "
                        "AND s.scope_id=e.scope_id AND s.processor_version='extractive-v1' "
                        "WHERE e.scope_id=:scope "
                        "AND e.event_type IN ('memory.created','memory.revised') "
                        "AND NOT EXISTS (SELECT 1 FROM snapshots sn "
                        "WHERE sn.memory_revision_id=e.record_id AND sn.scope_id=e.scope_id "
                        "AND sn.processor_version='extractive-v1' AND sn.summary_id=s.id) "
                        "AND " + visible_memory() + " ORDER BY e.sequence LIMIT :limit"
                    ),
                    {"scope": scope_id, "limit": limit},
                ).mappings()
            )
            # Hidden events only contribute to the legacy skip count/audit. The checkpoint
            # never filters visible work, including revisions committed below an earlier audit.
            skipped = list(
                connection.execute(
                    text(
                        "SELECT e.sequence FROM events e "
                        "JOIN memories m ON m.id=e.record_id AND m.scope_id=e.scope_id "
                        "WHERE e.scope_id=:scope AND e.sequence>:last "
                        "AND e.event_type IN ('memory.created','memory.revised') "
                        "AND NOT (" + visible_memory() + ") ORDER BY e.sequence LIMIT :limit"
                    ),
                    {"scope": scope_id, "last": last, "limit": limit - len(rows)},
                ).mappings()
            )
            for row in rows:
                if not memory_visible(connection, row["record_id"]):
                    continue
                memory = await PostgresMemoryRepository(connection).revision(row["record_id"])
                if memory is None:
                    raise ValueError("processor.missing_memory")
                if row["summary_id"] is not None:
                    summary = Summary.model_validate(
                        get_record(connection, "summaries", row["summary_id"])
                    )
                else:
                    clean, _ = self.memory.sanitize(memory.text)
                    source_provenance = (memory.provenance,)
                    result = await self.summaries.summarize(clean, source_provenance)
                    if result.sources != source_provenance:
                        raise ValueError("summary.invalid_provenance")
                    summary_text, _ = self.memory.sanitize(result.text)
                    summary = Summary(
                        scope_id=scope_id,
                        provenance=memory.provenance,
                        privacy=memory.privacy,
                        memory_revision_id=memory.id,
                        version=memory.revision,
                        text=summary_text,
                        from_sequence=row["sequence"],
                        through_sequence=row["sequence"],
                    )
                    insert_record(connection, "summaries", summary)
                    await self.memory.append_event(
                        connection, memory, "summary.created", summary.id
                    )
                snapshot_text, _ = self.memory.sanitize(summary.text[:160])
                snapshot = Snapshot(
                    scope_id=scope_id,
                    provenance=memory.provenance,
                    privacy=memory.privacy,
                    memory_revision_id=memory.id,
                    version=memory.revision,
                    text=snapshot_text,
                    from_sequence=row["sequence"],
                    through_sequence=row["sequence"],
                    summary_id=summary.id,
                )
                insert_record(connection, "snapshots", snapshot)
                await self.memory.append_event(connection, memory, "snapshot.created", snapshot.id)
            audited = rows + skipped
            if audited:
                through = max(row["sequence"] for row in audited)
                # A previously hidden revision may become visible after its audit already
                # exists. Reuse that audit rather than violating its unique constraint.
                exists = connection.execute(
                    text(
                        "SELECT 1 FROM checkpoints WHERE scope_id=:scope "
                        "AND processor='memory-layers-v1' AND through_sequence=:through"
                    ),
                    {"scope": scope_id, "through": through},
                ).first()
                if exists is None:
                    insert_record(
                        connection,
                        "checkpoints",
                        Checkpoint(scope_id=scope_id, through_sequence=through),
                    )
            return len(audited)
