"""Batch identity and graph freshness when transactions commit out of order."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Engine, text
from test_music import run as music_run
from test_music import service

from shiros.adapters.database.records import next_sequence
from shiros.domains import music_browse, music_search
from shiros.domains.music import MusicRequest, MusicService

pytestmark = pytest.mark.integration


def run(s: MusicService, action: str, **data: object) -> dict[str, Any]:
    return music_run(s, action, **data)


def test_caller_batch_groups_independent_transactions(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    batch = uuid4()
    people = [
        run(s, "save", batch_id=batch, object={"kind": "person", "title": f"Batch {i}"})["item"]
        for i in range(2)
    ]
    other = run(s, "save", object={"kind": "person", "title": "Other batch"})["item"]
    with db_engine.connect() as c:
        batches: dict[UUID, str | None] = dict(
            c.execute(
                text(
                    "SELECT entity_id,batch_id FROM events "
                    "WHERE entity_id=ANY(CAST(:ids AS uuid[]))"
                ),
                {"ids": [p["id"] for p in people] + [other["id"]]},
            ).all()
        )
    assert all(batches[p["id"]] == str(batch) for p in people)
    assert batches[other["id"]] and batches[other["id"]] != str(batch)


def test_event_allocator_does_not_wait_for_uncommitted_older_id(db_engine: Engine) -> None:
    with db_engine.connect() as slow:
        transaction = slow.begin()
        first = next_sequence(slow)
        try:

            def allocate() -> tuple[int, int]:
                with db_engine.begin() as fast:
                    fast.execute(text("SET LOCAL statement_timeout='2s'"))
                    current = next_sequence(fast)
                    legacy = fast.scalar(
                        text("UPDATE event_clock SET value=value+1 WHERE id=1 RETURNING value")
                    )
                    return current, legacy

            with ThreadPoolExecutor(max_workers=1) as pool:
                current, legacy = pool.submit(allocate).result(timeout=4)
            assert first < current < legacy
        finally:
            transaction.rollback()


def test_late_graph_commit_invalidates_a_newer_cached_graph(
    db_engine: Engine,
    tmp_path: Path,
) -> None:
    s = service(db_engine, tmp_path)
    with db_engine.connect() as slow, db_engine.connect() as fast:
        low = slow.begin()
        high = fast.begin()
        try:
            slow.execute(text("SET LOCAL statement_timeout='3s'"))
            stripe = slow.scalar(text("SELECT hashtextextended(pg_current_xact_id()::text,0) & 63"))
            # Different transaction stripes prove the counter does not rely on
            # sequence or transaction-id commit order.
            while (
                fast.scalar(text("SELECT hashtextextended(pg_current_xact_id()::text,0) & 63"))
                == stripe
            ):
                high.rollback()
                high = fast.begin()
            fast.execute(text("SET LOCAL statement_timeout='3s'"))
            a = s._run(
                slow,
                "save",
                MusicRequest(
                    object={
                        "kind": "person",
                        "title": "Delayed graph node",
                    }
                ),
            )["item"]
            b = s._run(
                fast,
                "save",
                MusicRequest(
                    object={
                        "kind": "person",
                        "title": "Visible graph node",
                    }
                ),
            )["item"]
            high.commit()
            with db_engine.connect() as observer:
                before = music_search._graph(observer, s.scope)
                coverage_before = music_browse._state(observer, s.scope, b["id"])
            assert b["id"] in before.index and a["id"] not in before.index
            low.commit()
            with db_engine.connect() as observer:
                after = music_search._graph(observer, s.scope)
                coverage_after = music_browse._state(observer, s.scope, b["id"])
            assert after.version != before.version
            assert coverage_before != coverage_after
            assert a["id"] in after.index and b["id"] in after.index
        finally:
            if low.is_active:
                low.rollback()
            if high.is_active:
                high.rollback()


def test_concurrent_parent_updates_cannot_create_a_cycle(
    db_engine: Engine,
    tmp_path: Path,
) -> None:
    s = service(db_engine, tmp_path)
    works = [
        run(s, "save", object={"kind": "work", "title": f"Tree {i}"})["item"] for i in range(2)
    ]

    def connect(i: int) -> str:
        try:
            run(
                s,
                "save",
                id=works[i]["id"],
                revision=works[i]["revision"],
                object={
                    "relations": [{"role": "parent_work", "object_id": works[1 - i]["id"]}],
                },
            )
            return "saved"
        except ValueError as exc:
            return str(exc)

    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = [pool.submit(connect, i) for i in range(2)]
        results = [job.result(timeout=6) for job in jobs]
    assert sorted(results) == ["music.work_cycle", "saved"]
