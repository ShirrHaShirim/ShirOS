"""Real transactions racing on synthetic objects in the dedicated concurrency database."""

from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from pathlib import Path
from threading import Barrier, Lock
from typing import Any, cast

import pytest
from sqlalchemy import Connection, Engine, event, text
from test_music import release_fixture, run, service
from test_music_image_framing import image_data
from test_music_merge_list_history import merge

from shiros.adapters.database.records import lock_resources
from shiros.domains import music, music_writes
from shiros.domains.music import MusicService

pytestmark = pytest.mark.integration

Result = dict[str, Any]


def _item(s: MusicService, action: str, **data: object) -> Result:
    return cast(Result, run(s, action, **data)["item"])


@pytest.fixture
def concurrent_music(db_engine: Engine, tmp_path: Path) -> Iterator[MusicService]:
    assert db_engine.url.database == "shiros_concurrency_test"

    def bounded_transaction(c: Connection) -> None:
        # Future timeouts alone do not stop a worker blocked in PostgreSQL, and
        # executor shutdown waits for running workers. Bound those waits too.
        c.execute(text("SET LOCAL statement_timeout='8s'"))
        c.execute(text("SET LOCAL lock_timeout='5s'"))

    event.listen(db_engine, "begin", bounded_transaction)
    try:
        yield service(db_engine, tmp_path)
    finally:
        event.remove(db_engine, "begin", bounded_transaction)


def _race(*operations: Callable[[], Result]) -> list[Result | ValueError]:
    assert len(operations) == 2
    start = Barrier(2)

    def invoke(operation: Callable[[], Result]) -> Result | ValueError:
        start.wait(timeout=4)
        try:
            return operation()
        except ValueError as exc:
            return exc

    pool = ThreadPoolExecutor(max_workers=2)
    futures = [pool.submit(invoke, operation) for operation in operations]
    try:
        return [future.result(timeout=12) for future in futures]
    finally:
        start.abort()
        pool.shutdown(wait=True, cancel_futures=True)


def _synchronize_requests(monkeypatch: pytest.MonkeyPatch) -> None:
    """Both transactions must enter the write gate before either takes its lock."""
    gate = Barrier(2)
    original = music_writes.lock_request

    def lock_request(*args: Any, **kwargs: Any) -> None:
        gate.wait(timeout=4)
        original(*args, **kwargs)

    monkeypatch.setattr(music_writes, "lock_request", lock_request)


def _one_winner(results: list[Result | ValueError], error: str) -> Result:
    winners = [result for result in results if isinstance(result, dict)]
    failures = [result for result in results if isinstance(result, ValueError)]
    assert len(winners) == 1, results
    assert len(failures) == 1, results
    assert str(failures[0]) == error
    return cast(Result, winners[0]["item"])


def test_unrelated_metadata_writes_meet_after_events_without_legacy_locks(
    concurrent_music: MusicService, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = concurrent_music
    people = [
        _item(s, "save", object={"kind": "person", "title": f"Synthetic independent {n}"})
        for n in range(2)
    ]
    rendezvous = Barrier(2)
    observations: list[tuple[int, int, str]] = []
    observation_lock = Lock()
    original = music._event

    def event_then_wait(c: Connection, *args: Any, **kwargs: Any) -> int:
        sequence = original(c, *args, **kwargs)
        row = c.execute(
            text("SELECT pg_backend_pid(), sequence, batch_id FROM events WHERE sequence=:q"),
            {"q": sequence},
        ).one()
        assert c.in_transaction()
        # This event exists in its writer but is still invisible to other sessions.
        with s.engine.connect() as observer:
            assert (
                observer.scalar(
                    text("SELECT count(*) FROM events WHERE sequence=:q"), {"q": sequence}
                )
                == 0
            )
        with observation_lock:
            observations.append((row[0], row[1], row[2]))
        rendezvous.wait(timeout=4)
        return sequence

    monkeypatch.setattr(music, "_event", event_then_wait)
    with s.engine.begin() as legacy_writer:
        legacy_writer.execute(text("SELECT value FROM event_clock WHERE id=1 FOR UPDATE")).one()
        results = _race(
            *[
                partial(
                    run,
                    s,
                    "save",
                    id=person["id"],
                    revision=person["revision"],
                    object={"description": f"Concurrent biography {n}"},
                )
                for n, person in enumerate(people)
            ]
        )
    assert all(isinstance(result, dict) for result in results), results
    assert len(observations) == 2
    assert len({pid for pid, _, _ in observations}) == 2
    assert len({sequence for _, sequence, _ in observations}) == 2
    assert all(batch for _, _, batch in observations)
    assert len({batch for _, _, batch in observations}) == 2
    for n, person in enumerate(people):
        fresh = _item(s, "detail", id=person["id"])
        assert fresh["description"] == f"Concurrent biography {n}"
        assert fresh["revision"] == person["revision"] + 1
    with s.engine.connect() as c:
        assert (
            c.scalar(
                text("SELECT count(*) FROM events WHERE scope_id=:s AND sequence=ANY(:qs)"),
                {"s": s.scope, "qs": [sequence for _, sequence, _ in observations]},
            )
            == 2
        )


def test_same_revision_has_one_committed_metadata_edit(
    concurrent_music: MusicService, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = concurrent_music
    person = _item(s, "save", object={"kind": "person", "title": "Synthetic contested person"})
    with s.engine.connect() as c:
        before_events = c.scalar(
            text("SELECT count(*) FROM events WHERE scope_id=:s"), {"s": s.scope}
        )
    _synchronize_requests(monkeypatch)
    results = _race(
        *[
            partial(
                run,
                s,
                "save",
                id=person["id"],
                revision=person["revision"],
                object={"description": f"Competing biography {n}"},
            )
            for n in range(2)
        ]
    )
    winner = _one_winner(results, "music.revision_conflict")
    fresh = _item(s, "detail", id=person["id"])
    assert fresh["revision"] == winner["revision"] == person["revision"] + 1
    assert fresh["description"] == winner["description"]
    assert fresh["description"] in {"Competing biography 0", "Competing biography 1"}
    assert fresh["title"] == person["title"]
    with s.engine.connect() as c:
        assert (
            c.scalar(text("SELECT count(*) FROM events WHERE scope_id=:s"), {"s": s.scope})
            == before_events + 1
        )


def test_tracks_racing_for_one_empty_position_preserve_references_and_revisions(
    concurrent_music: MusicService, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = concurrent_music
    fields = release_fixture(s, title="Synthetic contested programme")
    references = cast(list[Result], fields["relations"])
    release = _item(
        s,
        "save",
        object={
            **fields,
            "tracks": [
                {"title": f"Synthetic movement {n}", "position": n, "relations": references}
                for n in (1, 2)
            ],
        },
    )
    tracks = [_item(s, "detail", id=track["id"]) for track in release["tracks"]]
    assert len(tracks) == 2
    assert all(track["position"] != 3 for track in tracks)
    _synchronize_requests(monkeypatch)
    results = _race(
        *[
            partial(
                run,
                s,
                "track-save",
                id=track["id"],
                revision=track["revision"],
                # Omit release_revision: this race must reach position validation
                # after serializing, rather than fail on a stale Release revision.
                track={
                    "title": track["title"],
                    "disc": track["disc"],
                    "position": 3,
                    "relations": references,
                },
            )
            for track in tracks
        ]
    )
    winner = _one_winner(results, "music.duplicate_track_position")
    fresh_release = _item(s, "detail", id=release["id"])
    assert fresh_release["revision"] == release["revision"] + 1
    assert fresh_release["relations"] == release["relations"]
    assert {track["id"] for track in fresh_release["tracks"]} == {track["id"] for track in tracks}
    assert sum(track["position"] == 3 for track in fresh_release["tracks"]) == 1
    for before in tracks:
        fresh = _item(s, "detail", id=before["id"])
        won = before["id"] == winner["id"]
        assert fresh["revision"] == before["revision"] + int(won)
        assert fresh["position"] == (3 if won else before["position"])
        assert fresh["release_id"] == release["id"]
        assert fresh["title"] == before["title"]
        assert {(edge["object_id"], edge["role"]) for edge in fresh["relations"]} == {
            (edge["object_id"], edge["role"]) for edge in before["relations"]
        }
    recording = _item(s, "detail", id=references[0]["object_id"])
    assert recording["kind"] == "recording"
    assert recording["revision"] == 1


def test_concurrent_identical_image_uploads_deduplicate_without_losing_credits(
    concurrent_music: MusicService, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = concurrent_music
    people = [
        _item(s, "save", object={"kind": "person", "title": f"Synthetic image owner {n}"})
        for n in range(2)
    ]
    payload = image_data("green")
    gate = Barrier(2)
    original = lock_resources

    def image_lock(c: Connection, namespace: str, *args: Any, **kwargs: Any) -> None:
        if namespace == "music-image":
            gate.wait(timeout=4)
        original(c, namespace, *args, **kwargs)

    monkeypatch.setattr(music, "lock_resources", image_lock)
    results = _race(
        *[
            partial(
                run,
                s,
                "image-upload",
                id=person["id"],
                revision=person["revision"],
                image_data=payload,
                filename=f"synthetic-{n}.png",
                image_source_url=f"https://example.test/portrait/{n}",
                image_credit=f"Synthetic photographer {n}",
                image_license=f"Synthetic license {n}",
            )
            for n, person in enumerate(people)
        ]
    )
    assert all(isinstance(result, dict) for result in results), results
    fresh = [_item(s, "detail", id=person["id"]) for person in people]
    image_id = fresh[0]["image_id"]
    assert image_id is not None and image_id == fresh[1]["image_id"]
    for n, (before, after) in enumerate(zip(people, fresh, strict=True)):
        assert after["revision"] == before["revision"] + 1
        attribution = {
            "source_url": f"https://example.test/portrait/{n}",
            "credit": f"Synthetic photographer {n}",
            "license": f"Synthetic license {n}",
        }
        assert after["image_info"] == attribution
        assert after["image_attributions"][str(image_id)] == attribution
    assert run(s, "image-read", id=image_id)["data"]
    with s.engine.connect() as c:
        assert (
            c.scalar(text("SELECT count(*) FROM music_images WHERE scope_id=:s"), {"s": s.scope})
            == 1
        )


def test_new_recordings_sharing_work_and_performer_meet_after_events(
    concurrent_music: MusicService, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = concurrent_music
    work = _item(s, "save", object={"kind": "work", "title": "Synthetic shared work"})
    performer = _item(s, "save", object={"kind": "person", "title": "Synthetic shared performer"})
    references = [
        {"object_id": work["id"], "role": "work"},
        {"object_id": performer["id"], "role": "performer"},
    ]
    expected = {(edge["object_id"], edge["role"]) for edge in references}
    rendezvous = Barrier(2)
    observations: list[tuple[int, int, str]] = []
    observation_lock = Lock()
    original = music._event

    def event_then_wait(c: Connection, *args: Any, **kwargs: Any) -> int:
        sequence = original(c, *args, **kwargs)
        row = c.execute(
            text(
                "SELECT pg_backend_pid(), entity_id, batch_id FROM events "
                "WHERE scope_id=:s AND sequence=:q"
            ),
            {"s": s.scope, "q": sequence},
        ).one()
        assert c.in_transaction()
        edges = c.execute(
            text("SELECT object_id,role FROM music_relations WHERE scope_id=:s AND subject_id=:id"),
            {"s": s.scope, "id": row[1]},
        ).all()
        assert {(edge[0], edge[1]) for edge in edges} == expected
        with s.engine.connect() as observer:
            assert (
                observer.scalar(
                    text("SELECT count(*) FROM events WHERE sequence=:q"), {"q": sequence}
                )
                == 0
            )
        with observation_lock:
            observations.append((row[0], sequence, row[2]))
        # Both new subjects already have real edges and uncommitted events.
        # An exclusive graph guard or reference lock would strand the first here.
        rendezvous.wait(timeout=4)
        return sequence

    monkeypatch.setattr(music, "_event", event_then_wait)
    results = _race(
        *[
            partial(
                run,
                s,
                "save",
                object={
                    "kind": "recording",
                    "title": f"Synthetic concurrent recording {n}",
                    "relations": references,
                },
            )
            for n in range(2)
        ]
    )
    assert all(isinstance(result, dict) for result in results), results
    assert len(observations) == 2
    assert len({pid for pid, _, _ in observations}) == 2
    assert len({sequence for _, sequence, _ in observations}) == 2
    assert all(batch for _, _, batch in observations)
    assert len({batch for _, _, batch in observations}) == 2
    created = [cast(Result, result)["item"] for result in results]
    assert len({item["id"] for item in created}) == 2
    for item in created:
        fresh = _item(s, "detail", id=item["id"])
        assert fresh["kind"] == "recording" and fresh["revision"] == 1
        assert {(edge["object_id"], edge["role"]) for edge in fresh["relations"]} == expected
    for reference in (work, performer):
        fresh = _item(s, "detail", id=reference["id"])
        assert fresh["revision"] == reference["revision"]
        assert fresh["title"] == reference["title"]
    with s.engine.connect() as c:
        assert (
            c.scalar(
                text("SELECT count(*) FROM events WHERE scope_id=:s AND sequence=ANY(:qs)"),
                {"s": s.scope, "qs": [sequence for _, sequence, _ in observations]},
            )
            == 2
        )


def test_concurrent_listens_on_different_objects_control_natural_key_conflict(
    concurrent_music: MusicService, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = concurrent_music
    recordings = [
        _item(s, "save", object={"kind": "recording", "title": f"Synthetic listen owner {n}"})
        for n in range(2)
    ]
    gate = Barrier(2)
    original = lock_resources

    def listening_lock(c: Connection, namespace: str, *args: Any, **kwargs: Any) -> None:
        if namespace == "music-listening-event":
            # Both transactions have passed their independent object locks.
            gate.wait(timeout=4)
        original(c, namespace, *args, **kwargs)

    monkeypatch.setattr(music, "lock_resources", listening_lock)
    with s.engine.connect() as c:
        before_events = c.scalar(
            text("SELECT count(*) FROM events WHERE scope_id=:s"), {"s": s.scope}
        )
    results = _race(
        *[
            partial(
                run,
                s,
                "listen",
                id=recording["id"],
                revision=recording["revision"],
                started_at="2026-10-05T12:00:00+08:00",
                actual_seconds=180,
                completed=True,
                event_kind="external",
                platform="synthetic-player",
                source_event_id="synthetic-contested-play",
            )
            for recording in recordings
        ]
    )
    # _race only captures ValueError: an IntegrityError fails the test directly.
    winner = _one_winner(results, "music.event_identity_conflict")
    for recording in recordings:
        fresh = _item(s, "detail", id=recording["id"])
        won = recording["id"] == winner["id"]
        assert fresh["revision"] == recording["revision"] + int(won)
        assert len(fresh["listening"]) == int(won)
    with s.engine.connect() as c:
        rows = c.execute(
            text(
                "SELECT object_id,platform,source_event_id,actual_seconds,completed,event_kind "
                "FROM music_listening_events WHERE scope_id=:s"
            ),
            {"s": s.scope},
        ).all()
        assert [tuple(row) for row in rows] == [
            (winner["id"], "synthetic-player", "synthetic-contested-play", 180, True, "external")
        ]
        assert (
            c.scalar(text("SELECT count(*) FROM events WHERE scope_id=:s"), {"s": s.scope})
            == before_events + 1
        )


def test_listen_replay_after_two_merge_hops_uses_final_owner(
    concurrent_music: MusicService,
) -> None:
    s = concurrent_music
    first, middle, final = [
        _item(s, "save", object={"kind": "recording", "title": f"Synthetic replay hop {n}"})
        for n in range(3)
    ]
    payload: Result = {
        "started_at": "2026-10-05T12:00:00+08:00",
        "actual_seconds": 180,
        "platform": "synthetic-player",
        "source_event_id": "synthetic-two-hop-play",
        "event_kind": "external",
        "completed": True,
    }
    first = _item(s, "listen", id=first["id"], revision=first["revision"], **payload)
    middle = merge(s, middle, first)
    final = merge(s, final, middle)
    redirect = _item(s, "detail", id=first["id"])["lifecycle_redirect"]
    assert redirect["target_id"] == middle["id"]
    assert redirect["final_id"] == final["id"]
    with s.engine.connect() as c:
        before = (
            c.execute(
                text("SELECT * FROM music_listening_events WHERE scope_id=:s"), {"s": s.scope}
            )
            .mappings()
            .one()
        )
        assert before["object_id"] == first["id"]
        before_events = c.scalar(
            text("SELECT count(*) FROM events WHERE scope_id=:s"), {"s": s.scope}
        )
    replay = run(s, "listen", id=final["id"], revision=final["revision"], **payload)
    assert replay["duplicate"] is True
    fresh = _item(s, "detail", id=final["id"])
    assert fresh["revision"] == final["revision"]
    assert len(fresh["listening"]) == 1
    with s.engine.connect() as c:
        after = (
            c.execute(
                text("SELECT * FROM music_listening_events WHERE scope_id=:s"), {"s": s.scope}
            )
            .mappings()
            .one()
        )
        assert dict(after) == dict(before)
        assert (
            c.scalar(text("SELECT count(*) FROM events WHERE scope_id=:s"), {"s": s.scope})
            == before_events
        )
