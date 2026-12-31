"""Scoped core writers coexist with music and other scopes, while serializing peers."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError
from test_memory_persistence import ingest_approved, make_harness, make_memory_write, scope_count
from test_music import service

from shiros.adapters.database.records import lock_writes
from shiros.domains.music import MusicRequest

pytestmark = pytest.mark.integration


def test_music_save_completes_while_same_scope_core_gate_is_held(
    db_engine: Engine, tmp_path: Path,
) -> None:
    music = service(db_engine, tmp_path)
    with ThreadPoolExecutor(max_workers=1) as pool:
        with db_engine.begin() as holder:
            lock_writes(holder, music.scope)
            future = pool.submit(
                music.run, "save",
                MusicRequest(object={"kind": "person", "title": "Synthetic concurrent artist"}),
            )
            saved = future.result(timeout=5)
        detail = music.run("detail", MusicRequest(id=saved["item"]["id"]))
        assert detail["item"]["title"] == "Synthetic concurrent artist"


async def test_core_ingest_completes_while_other_scope_core_gate_is_held(
    db_engine: Engine,
) -> None:
    scope, actor, reviewer, memory, reviews = make_harness(db_engine)
    with db_engine.begin() as holder:
        lock_writes(holder, uuid4())
        with db_engine.begin() as writer:
            writer.execute(text("SET LOCAL lock_timeout='250ms'"))
            request = make_memory_write(scope)
            approval = reviews.approve(reviewer, actor, request)
            result = await memory._ingest(actor, request, approval, connection=writer)
            assert result.scope_id == scope
    assert scope_count(db_engine, "memories", scope) == 1


async def test_same_scope_core_ingest_waits_and_succeeds_after_release(
    db_engine: Engine,
) -> None:
    scope, actor, reviewer, memory, reviews = make_harness(db_engine)
    request = make_memory_write(scope)
    approval = reviews.approve(reviewer, actor, request)
    with db_engine.begin() as holder:
        lock_writes(holder, scope)
        # Reentry by nested calls on the same connection must not upgrade the old gate.
        lock_writes(holder, scope)
        with pytest.raises(DBAPIError) as failure:
            with db_engine.begin() as writer:
                writer.execute(text("SET LOCAL lock_timeout='150ms'"))
                await memory._ingest(actor, request, approval, connection=writer)
        assert getattr(failure.value.orig, "sqlstate", None) == "55P03"
        assert scope_count(db_engine, "memories", scope) == 0
    result = await ingest_approved(memory, reviews, actor, reviewer, request)
    assert result.scope_id == scope
    assert scope_count(db_engine, "memories", scope) == 1


def test_legacy_global_gate_still_excludes_scoped_core_writers(db_engine: Engine) -> None:
    with db_engine.begin() as holder:
        lock_writes(holder)
        with pytest.raises(DBAPIError) as failure:
            with db_engine.begin() as writer:
                writer.execute(text("SET LOCAL lock_timeout='150ms'"))
                lock_writes(writer, uuid4())
        assert getattr(failure.value.orig, "sqlstate", None) == "55P03"
