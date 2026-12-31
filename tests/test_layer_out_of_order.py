"""Committed revision identity, rather than a sequence cursor, drives layer work."""

import asyncio
from threading import Event as ThreadEvent
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy import Engine, text
from test_memory_persistence import ingest_approved, make_harness, make_memory_write, scope_count
from test_visibility import add_visibility_row

from shiros.adapters.database.records import insert_record
from shiros.adapters.providers import SummaryOutput
from shiros.adapters.providers.memory_mock import MockSummaryProvider
from shiros.core.records import Summary
from shiros.layers import MemoryLayerProcessor

pytestmark = pytest.mark.integration


@pytest.mark.parametrize("event_type", ["memory.created", "memory.revised"])
async def test_late_commit_below_checkpoint_is_processed_once(
    db_engine: Engine, event_type: str,
) -> None:
    scope, actor, reviewer, service, reviews = make_harness(db_engine)
    seeds = [
        await ingest_approved(
            service, reviews, actor, reviewer,
            make_memory_write(scope, text_value=f"Seed {index}"),
        )
        for index in range(2)
    ]
    processor = MemoryLayerProcessor(service, MockSummaryProvider())
    assert await processor.process(actor, scope) == 2

    # Reuse approved sources and entities; stage actual new revisions and events in two
    # independent transactions without the ingestion service's unrelated writer lock.
    memories = [
        seed.model_copy(update={
            "id": uuid4(),
            "memory_id": seed.memory_id if event_type == "memory.revised" else uuid4(),
            "revision": 2 if event_type == "memory.revised" else 1,
            "supersedes_id": seed.id if event_type == "memory.revised" else None,
            "text": f"Concurrent {index}",
        })
        for index, seed in enumerate(seeds)
    ]
    low, high = memories
    with db_engine.connect() as delayed:
        transaction = delayed.begin()
        try:
            delayed.execute(text("SET LOCAL statement_timeout='5s'"))
            insert_record(delayed, "memories", low)
            await service.append_event(delayed, low, event_type)
            low_sequence = delayed.scalar(
                text("SELECT sequence FROM events WHERE record_id=:id"), {"id": low.id}
            )
            with db_engine.begin() as fast:
                fast.execute(text("SET LOCAL statement_timeout='5s'"))
                insert_record(fast, "memories", high)
                await service.append_event(fast, high, event_type)
                high_sequence = fast.scalar(
                    text("SELECT sequence FROM events WHERE record_id=:id"), {"id": high.id}
                )
            assert low_sequence < high_sequence
            assert await asyncio.wait_for(processor.process(actor, scope, limit=1), 5) == 1
            with db_engine.connect() as observer:
                assert observer.scalar(
                    text("SELECT count(*) FROM memories WHERE id=:id"), {"id": low.id}
                ) == 0
                assert observer.scalar(
                    text("SELECT memory_revision_id FROM summaries WHERE memory_revision_id=:id"),
                    {"id": high.id},
                ) == high.id
                assert observer.scalar(
                    text("SELECT max(through_sequence) FROM checkpoints WHERE scope_id=:scope"),
                    {"scope": scope},
                ) == high_sequence
            transaction.commit()
        finally:
            if transaction.is_active:
                transaction.rollback()

    assert await processor.process(actor, scope, limit=1) == 1
    with db_engine.connect() as connection:
        for table in ("summaries", "snapshots"):
            rows = connection.execute(
                text(
                    f"SELECT memory_revision_id,from_sequence,through_sequence FROM {table} "
                    "WHERE memory_revision_id IN (:low,:high) ORDER BY from_sequence"
                ),
                {"low": low.id, "high": high.id},
            ).all()
            assert [tuple(row) for row in rows] == [
                (low.id, low_sequence, low_sequence), (high.id, high_sequence, high_sequence),
            ]
    before = [scope_count(db_engine, table, scope) for table in (
        "summaries", "snapshots", "events", "checkpoints",
    )]
    assert await processor.process(actor, scope) == 0
    assert before == [scope_count(db_engine, table, scope) for table in (
        "summaries", "snapshots", "events", "checkpoints",
    )]


async def test_hidden_audit_does_not_prevent_later_derivation(db_engine: Engine) -> None:
    scope, actor, reviewer, service, reviews = make_harness(db_engine)
    memory = await ingest_approved(
        service, reviews, actor, reviewer, make_memory_write(scope),
    )
    add_visibility_row(db_engine, scope, reviewer, memory.memory_id, True)
    processor = MemoryLayerProcessor(service, MockSummaryProvider())
    assert await processor.process(actor, scope) == 1
    assert await processor.process(actor, scope) == 0
    add_visibility_row(db_engine, scope, reviewer, memory.memory_id, False)
    assert await processor.process(actor, scope) == 1
    assert scope_count(db_engine, "summaries", scope) == 1
    assert scope_count(db_engine, "snapshots", scope) == 1
    assert scope_count(db_engine, "checkpoints", scope) == 1
    assert await processor.process(actor, scope) == 0


async def test_existing_summary_is_reused_when_snapshot_is_missing(db_engine: Engine) -> None:
    scope, actor, reviewer, service, reviews = make_harness(db_engine)
    memory = await ingest_approved(
        service, reviews, actor, reviewer, make_memory_write(scope),
    )
    with db_engine.begin() as connection:
        sequence = connection.scalar(
            text("SELECT sequence FROM events WHERE record_id=:id"), {"id": memory.id}
        )
        summary = Summary(
            scope_id=scope, provenance=memory.provenance, privacy=memory.privacy,
            memory_revision_id=memory.id, version=memory.revision, text="Existing summary",
            from_sequence=sequence, through_sequence=sequence,
        )
        insert_record(connection, "summaries", summary)
        await service.append_event(connection, memory, "summary.created", summary.id)
    processor = MemoryLayerProcessor(service, MockSummaryProvider())
    assert await processor.process(actor, scope) == 1
    assert scope_count(db_engine, "summaries", scope) == 1
    with db_engine.connect() as connection:
        assert connection.execute(
            text("SELECT summary_id,text FROM snapshots WHERE scope_id=:scope"), {"scope": scope}
        ).one() == (summary.id, "Existing summary")
    assert await processor.process(actor, scope) == 0


class GatedSummaryProvider:
    def __init__(self) -> None:
        self.entered = ThreadEvent()
        self.release = ThreadEvent()
        self.calls = 0

    async def summarize(self, content: str, sources: tuple[Any, ...]) -> SummaryOutput:
        self.calls += 1
        self.entered.set()
        if not await asyncio.to_thread(self.release.wait, 10):
            raise RuntimeError("synthetic.summary_gate_timeout")
        return SummaryOutput(text=content[:400], sources=sources)


async def test_processor_locks_only_its_scope_and_prevents_duplicate_work(
    db_engine: Engine,
) -> None:
    first = make_harness(db_engine)
    other = make_harness(db_engine)
    for scope, actor, reviewer, service, reviews in (first, other):
        await ingest_approved(service, reviews, actor, reviewer, make_memory_write(scope))
    scope, actor, _, service, _ = first
    other_scope, other_actor, _, other_service, _ = other
    gate = GatedSummaryProvider()
    processor = MemoryLayerProcessor(service, gate)
    active = asyncio.create_task(processor.process(actor, scope))
    duplicate = None
    try:
        assert await asyncio.to_thread(gate.entered.wait, 5)
        duplicate = asyncio.create_task(processor.process(actor, scope))
        independent = MemoryLayerProcessor(other_service, MockSummaryProvider())
        assert await asyncio.wait_for(independent.process(other_actor, other_scope), 5) == 1
        # Neither a different scope nor the old whole-library writer lock is held.
        with db_engine.begin() as connection:
            assert connection.scalar(text("SELECT pg_try_advisory_xact_lock(73194021)"))
        assert not duplicate.done()
    finally:
        gate.release.set()
        results = await asyncio.wait_for(
            asyncio.gather(active, *([duplicate] if duplicate is not None else [])), 10,
        )
    assert results == [1, 0]
    assert gate.calls == 1
    assert scope_count(db_engine, "summaries", scope) == 1
    assert scope_count(db_engine, "snapshots", scope) == 1
