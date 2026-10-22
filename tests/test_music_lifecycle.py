"""Entity lifecycle: atomic merge, old-id mapping, audit, idempotency and rollback."""

from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Engine, text
from test_music import run, service

from shiros.adapters.mcp.server import create_server
from shiros.domains import music_lifecycle
from shiros.memory_gateway import MemoryGateway


def recording(s: Any, title: str) -> dict[str, Any]:
    return run(s, "save", object={"kind": "recording", "title": title})["item"]


def person(s: Any, title: str, **fields: Any) -> dict[str, Any]:
    return run(s, "save", object={"kind": "person", "title": title, **fields})["item"]


def work(s: Any, title: str, **fields: Any) -> dict[str, Any]:
    return run(s, "save", object={"kind": "work", "title": title, **fields})["item"]


def album(s: Any, title: str, recordings: list[dict[str, Any]], **fields: Any) -> dict[str, Any]:
    return run(
        s,
        "save",
        object={
            "kind": "release",
            "title": title,
            "relations": [{"object_id": item["id"], "role": "recording"} for item in recordings],
            **fields,
        },
    )["item"]


def preview(
    s: Any, target: dict[str, Any], sources: list[dict[str, Any]], **extra: Any
) -> dict[str, Any]:
    return run(
        s,
        "merge-preview",
        id=target["id"],
        object_ids=[item["id"] for item in sources],
        **extra,
    )["preview"]


def commit(
    s: Any, target: dict[str, Any], sources: list[dict[str, Any]], token: str, **extra: Any
) -> dict[str, Any]:
    return run(
        s,
        "merge-commit",
        id=target["id"],
        object_ids=[item["id"] for item in sources],
        token=token,
        reason="Synthetic duplicate cleanup",
        confirm=True,
        **extra,
    )


def count(engine: Engine, scope: UUID, sql: str, **params: Any) -> int:
    with engine.connect() as c:
        return int(c.scalar(text(sql), {"s": scope, **params}) or 0)


def add_history(s: Any, item: dict[str, Any], rating: int = 6) -> dict[str, Any]:
    """Attach every kind of owner material one merge has to carry forward."""
    item = run(
        s,
        "review" if item["kind"] == "recording" else "review-history-add",
        id=item["id"],
        revision=item["revision"],
        rating=rating,
        comment="Synthetic duplicate rating",
        **({} if item["kind"] == "recording" else {"historical_date": "2026-01-01"}),
    )["item"]
    item = run(
        s,
        "membership",
        id=item["id"],
        revision=item["revision"],
        library="featured",
        reason="Synthetic duplicate favourite",
    )["item"]
    item = run(
        s,
        "listen",
        id=item["id"],
        revision=item["revision"],
        started_at="2026-10-05T12:00:00+08:00",
        actual_seconds=180,
        source_event_id="synthetic-merge-event",
    )["item"]
    return run(
        s,
        "source",
        id=item["id"],
        revision=item["revision"],
        url="https://example.test/synthetic",
        platform="synthetic",
    )["item"]


@pytest.mark.integration
def test_merge_preview_is_read_only_and_reports_the_plan(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    kept = recording(s, "Synthetic take")
    duplicate = recording(s, "Synthetic take duplicate")
    plan = preview(s, kept, [duplicate])
    assert plan["kind"] == "recording"
    assert plan["target"]["id"] == kept["id"]
    assert [item["id"] for item in plan["sources"]] == [duplicate["id"]]
    assert plan["blocking"] is False
    assert plan["token"] and plan["transfer"]["relations_out"] == 0
    assert plan["transfer"]["relations_in"] == 0
    assert plan["transfer"]["child_recordings"] == 0
    assert plan["renumber_tracks"] is False
    assert "item" not in plan
    # A preview must not touch anything.
    assert run(s, "detail", id=kept["id"])["item"]["revision"] == kept["revision"]
    assert run(s, "detail", id=duplicate["id"])["item"]["revision"] == duplicate["revision"]
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_lifecycle_redirects WHERE scope_id=:s",
        )
        == 0
    )
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_merge_operations WHERE scope_id=:s",
        )
        == 0
    )


@pytest.mark.integration
def test_merge_commit_moves_favourites_history_and_maps_the_old_id(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    composer = person(s, "Synthetic merge composer")
    programme = work(
        s,
        "Synthetic merge work",
        relations=[{"object_id": composer["id"], "role": "composer"}],
    )
    audio = recording(s, "Synthetic merge audio")
    audio = run(
        s,
        "save",
        id=audio["id"],
        revision=audio["revision"],
        object={"relations": [{"object_id": programme["id"], "role": "work"}]},
    )["item"]
    kept = album(
        s,
        "Synthetic kept album",
        [audio],
        tracks=[
            {
                "title": "Kept track",
                "position": 1,
                "relations": [{"object_id": audio["id"], "role": "recording"}],
            }
        ],
    )
    duplicate = album(
        s,
        "Synthetic duplicate album",
        [audio],
        description="Synthetic duplicate description",
        source_notes="Synthetic duplicate source",
        tracks=[
            {
                "title": "Duplicate track",
                "position": 2,
                "relations": [{"object_id": audio["id"], "role": "recording"}],
            }
        ],
    )
    duplicate = add_history(s, duplicate)
    plan = preview(s, kept, [duplicate])
    assert plan["blocking"] is False
    assert plan["transfer"]["reviews"] == 1
    assert plan["transfer"]["memberships"] == 1
    assert plan["transfer"]["listening"] == 1
    assert plan["transfer"]["tracks"] == 1
    result = commit(s, kept, [duplicate], plan["token"])
    assert result["duplicate"] is False
    assert result["merged"] == [str(duplicate["id"])]
    item = result["item"]
    assert item["id"] == kept["id"]
    assert [row["title"] for row in item["tracks"]] == ["Kept track", "Duplicate track"]
    assert [(row["disc"], row["position"]) for row in item["tracks"]] == [(1, 1), (1, 2)]
    assert [row["rating"] for row in item["reviews"]] == [6]
    assert item["rating"] is None and item["legacy_rating"] == 6
    assert [row["library"] for row in item["memberships"]] == ["featured"]
    assert [row["actual_seconds"] for row in item["listening"]] == [180]
    assert [row["url"] for row in item["sources"]] == ["https://example.test/synthetic"]
    assert item["description"] == "Synthetic duplicate description"
    assert item["source_notes"] == "Synthetic duplicate source"
    assert {(row["object_id"], row["role"]) for row in item["relations"]} == {
        (audio["id"], "recording")
    }
    assert item["recording_ids"] == [audio["id"]]
    # The superseded record keeps its own reviews, and only its visibility changed.
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_reviews WHERE scope_id=:s AND object_id=:id",
            id=duplicate["id"],
        )
        == 1
    )
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_lifecycle_redirects WHERE scope_id=:s "
            "AND old_id=:old AND target_id=:target AND action='merged'",
            old=duplicate["id"],
            target=kept["id"],
        )
        == 1
    )
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM review_audit WHERE scope_id=:s AND subject_id=:id "
            "AND action='merge'",
            id=duplicate["id"],
        )
        == 1
    )
    exported = run(s, "export")["tables"]
    assert len(exported["music_lifecycle_redirects"]) == 1
    assert len(exported["music_merge_operations"]) == 1


@pytest.mark.integration
def test_merge_moves_incoming_credits_to_the_survivor(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    programme = work(s, "Synthetic reroute work")
    kept = recording(s, "Synthetic reroute master")
    duplicate = recording(s, "Synthetic reroute duplicate")
    item = album(s, "Synthetic reroute album", [kept])
    item = run(
        s,
        "save",
        id=item["id"],
        revision=item["revision"],
        object={
            "relations": [
                {"object_id": kept["id"], "role": "recording"},
                {"object_id": duplicate["id"], "role": "recording"},
            ],
            "tracks": [
                {
                    "title": "Rerouted track",
                    "position": 1,
                    "relations": [
                        {"object_id": programme["id"], "role": "work"},
                        {"object_id": duplicate["id"], "role": "recording"},
                    ],
                }
            ],
        },
    )["item"]
    assert set(item["recording_ids"]) == {kept["id"], duplicate["id"]}
    plan = preview(s, kept, [duplicate])
    assert plan["transfer"]["relations_in"] == 2
    # The album already credited the survivor under the same role, so that edge collapses.
    assert plan["transfer"]["relation_duplicates"] == 1
    assert plan["blocking"] is False
    result = commit(s, kept, [duplicate], plan["token"])
    assert result["item"]["id"] == kept["id"]
    # The album resolves through both the direct credit and the rerouted track credit.
    assert run(s, "detail", id=item["id"])["item"]["recording_ids"] == [kept["id"]]
    # Every edge that named the superseded id now names the survivor.
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_relations WHERE scope_id=:s AND object_id=:id",
            id=duplicate["id"],
        )
        == 0
    )
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_relations WHERE scope_id=:s AND object_id=:id",
            id=kept["id"],
        )
        == 2
    )
    assert run(s, "list", kind="release", recording_id=kept["id"])["total"] == 1


@pytest.mark.integration
def test_merge_resolves_an_old_id_through_detail(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    kept = recording(s, "Synthetic mapped master")
    duplicate = recording(s, "Synthetic mapped duplicate")
    plan = preview(s, kept, [duplicate])
    commit(s, kept, [duplicate], plan["token"])
    resolved = run(s, "detail", id=duplicate["id"])["item"]
    assert resolved["id"] == kept["id"]
    assert resolved["lifecycle_redirect"]["old_id"] == duplicate["id"]
    assert resolved["lifecycle_redirect"]["action"] == "merged"
    assert resolved["lifecycle_redirect"]["target_id"] == kept["id"]
    assert resolved["lifecycle_redirect"]["reason"] == "Synthetic duplicate cleanup"
    # The old id is no longer a mergeable entity of its own.
    with pytest.raises(ValueError, match="music.not_found"):
        preview(s, kept, [duplicate])


@pytest.mark.integration
def test_merge_replay_is_idempotent_and_a_stale_token_is_rejected(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    kept = recording(s, "Synthetic replay master")
    duplicate = recording(s, "Synthetic replay duplicate")
    plan = preview(s, kept, [duplicate])
    first = commit(s, kept, [duplicate], plan["token"])
    replayed = commit(s, kept, [duplicate], plan["token"])
    assert replayed["duplicate"] is True
    assert replayed["target_id"] == first["target_id"]
    assert str(replayed["item"]["id"]) == str(first["item"]["id"])
    assert replayed["item"]["revision"] == first["item"]["revision"]
    assert run(s, "detail", id=kept["id"])["item"]["revision"] == first["item"]["revision"]
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_merge_operations WHERE scope_id=:s",
        )
        == 1
    )
    # The same token with another payload is never silently accepted.
    unrelated = recording(s, "Synthetic unrelated target")
    with pytest.raises(ValueError, match="music.merge_token_conflict"):
        commit(s, unrelated, [duplicate], plan["token"])
    # A preview taken before an unrelated edit can no longer authorize a merge.
    other_kept = recording(s, "Synthetic stale master")
    other_duplicate = recording(s, "Synthetic stale duplicate")
    stale = preview(s, other_kept, [other_duplicate])
    run(
        s,
        "save",
        id=other_kept["id"],
        revision=other_kept["revision"],
        object={"description": "Synthetic later edit"},
    )
    with pytest.raises(ValueError, match="music.merge_stale_preview"):
        commit(s, other_kept, [other_duplicate], stale["token"])
    assert run(s, "detail", id=other_duplicate["id"])["item"]["kind"] == "recording"
    assert run(s, "detail", id=other_kept["id"])["item"]["description"] == "Synthetic later edit"
    # A merge without any authorization token is refused outright.
    with pytest.raises(ValueError, match="music.merge_token_required"):
        run(
            s,
            "merge-commit",
            id=other_kept["id"],
            object_ids=[other_duplicate["id"]],
            reason="Synthetic duplicate cleanup",
            confirm=True,
        )


@pytest.mark.integration
def test_merge_commit_enforces_explicit_revision_pins(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    kept = recording(s, "Synthetic pinned master")
    duplicate = recording(s, "Synthetic pinned duplicate")
    plan = preview(s, kept, [duplicate])
    payload = {
        "id": kept["id"],
        "object_ids": [duplicate["id"]],
        "token": plan["token"],
        "reason": "Synthetic duplicate cleanup",
        "confirm": True,
    }
    # A fresh token paired with a stale expectation is refused, so the pin is a real check.
    with pytest.raises(ValueError, match="music.revision_conflict"):
        run(s, "merge-commit", **{**payload, "revision": kept["revision"] + 7})
    with pytest.raises(ValueError, match="music.revision_conflict"):
        run(
            s,
            "merge-commit",
            **{**payload, "source_revisions": {duplicate["id"]: duplicate["revision"] + 7}},
        )
    assert run(s, "detail", id=duplicate["id"])["item"]["revision"] == duplicate["revision"]
    # Matching pins are accepted.
    pinned = {
        **payload,
        "revision": kept["revision"],
        "source_revisions": {duplicate["id"]: duplicate["revision"]},
    }
    assert run(s, "merge-commit", **pinned)["duplicate"] is False
    # A replay answers from the recorded outcome before any pin is compared, so a retry
    # that still carries the pre-merge revisions stays idempotent instead of conflicting.
    replayed = run(s, "merge-commit", **pinned)
    assert replayed["duplicate"] is True
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_merge_operations WHERE scope_id=:s",
        )
        == 1
    )
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_lifecycle_redirects WHERE scope_id=:s",
        )
        == 1
    )


@pytest.mark.integration
@pytest.mark.asyncio
async def test_mcp_reaches_archive_and_unarchive_with_owner_authorization(
    db_engine: Engine, tmp_path: Path
) -> None:
    """The mutate allowlist must expose every owner-authorized lifecycle action."""
    s = service(db_engine, tmp_path)
    audio = recording(s, "Synthetic mcp archive audio")
    server = create_server(MemoryGateway(db_engine, s.actor, s.scope, "synthetic"))
    archived = await server.call_tool(
        "music_mutate",
        {
            "action": "archive",
            "payload": {"object_ids": [str(audio["id"])], "reason": "Synthetic archive"},
        },
    )
    assert not archived.is_error and "error" not in archived.structured_content
    assert archived.structured_content["archived"] == 1
    assert archived.structured_content["history_retained"] is True
    with pytest.raises(ValueError, match="music.not_found"):
        run(s, "detail", id=audio["id"])
    restored = await server.call_tool(
        "music_mutate",
        {
            "action": "unarchive",
            "payload": {
                "object_ids": [str(audio["id"])],
                "reason": "Synthetic restore",
                "confirm": True,
            },
        },
    )
    assert not restored.is_error and "error" not in restored.structured_content
    assert restored.structured_content["restored"] == 1
    assert run(s, "detail", id=audio["id"])["item"]["id"] == audio["id"]


@pytest.mark.integration
def test_merge_never_doubles_the_owners_listening_statistics(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    kept = recording(s, "Synthetic stats master")
    duplicate = recording(s, "Synthetic stats duplicate")
    duplicate = run(
        s,
        "listen",
        id=duplicate["id"],
        revision=duplicate["revision"],
        started_at="2026-10-05T12:00:00+08:00",
        actual_seconds=180,
        source_event_id="synthetic-stats-event",
    )["item"]
    before_stats = run(s, "stats")["listening"]
    before_history = run(s, "listening")
    plan = preview(s, kept, [duplicate])
    result = commit(s, kept, [duplicate], plan["token"])
    after_stats = run(s, "stats")["listening"]
    after_history = run(s, "listening")
    # One session was recorded, so every scope-wide total must still say one.
    assert after_stats == before_stats
    assert after_stats["events"] == 1 and after_stats["actual_seconds"] == 180
    assert len(after_history["items"]) == len(before_history["items"]) == 1
    assert after_history["daily"] == before_history["daily"]
    assert after_history["monthly"] == before_history["monthly"]
    # The single row is re-attributed to the survivor rather than copied or lost.
    assert after_history["items"][0]["object_id"] == kept["id"]
    assert after_history["items"][0]["title"] == kept["title"]
    assert next(row for row in after_history["entities"] if row["id"] == kept["id"])["events"] == 1
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_listening_events WHERE scope_id=:s",
        )
        == 1
    )
    # The survivor's own detail still shows the session, and the row was not duplicated.
    assert [row["actual_seconds"] for row in result["item"]["listening"]] == [180]


@pytest.mark.integration
def test_chained_merge_projects_the_whole_lineage_once(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    first = recording(s, "Synthetic chain one")
    second = recording(s, "Synthetic chain two")
    last = recording(s, "Synthetic chain three")
    for item, day in ((first, "01"), (second, "02")):
        run(
            s,
            "listen",
            id=item["id"],
            revision=item["revision"],
            started_at=f"2026-10-{day}T12:00:00+08:00",
            actual_seconds=60,
        )
    step_one = preview(s, second, [first])
    commit(s, second, [first], step_one["token"])
    step_two = preview(s, last, [second])
    commit(s, last, [second], step_two["token"])
    # Two sessions were recorded across two hops and the lineage resolves both.
    assert run(s, "stats")["listening"]["events"] == 2
    assert len(run(s, "listening")["items"]) == 2
    assert [
        row["actual_seconds"] for row in run(s, "detail", id=last["id"])["item"]["listening"]
    ] == [
        60,
        60,
    ]
    assert run(s, "detail", id=first["id"])["item"]["id"] == last["id"]
    assert run(s, "detail", id=second["id"])["item"]["id"] == last["id"]
    assert (
        count(
            db_engine,
            last["scope_id"],
            "SELECT count(*) FROM music_listening_events WHERE scope_id=:s",
        )
        == 2
    )


@pytest.mark.integration
def test_replayed_external_listening_event_is_a_duplicate_after_a_merge(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    kept = recording(s, "Synthetic replay stats master")
    duplicate = recording(s, "Synthetic replay stats duplicate")
    duplicate = run(
        s,
        "listen",
        id=duplicate["id"],
        revision=duplicate["revision"],
        started_at="2026-10-05T12:00:00+08:00",
        actual_seconds=180,
        source_event_id="synthetic-external-event",
    )["item"]
    plan = preview(s, kept, [duplicate])
    commit(s, kept, [duplicate], plan["token"])
    current = run(s, "detail", id=kept["id"])["item"]
    # The same external event sent to the survivor is recognised as already recorded,
    # even though the stored row still names the superseded id.
    replay = run(
        s,
        "listen",
        id=kept["id"],
        revision=current["revision"],
        started_at="2026-10-05T12:00:00+08:00",
        actual_seconds=180,
        source_event_id="synthetic-external-event",
    )
    assert replay["duplicate"] is True
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_listening_events WHERE scope_id=:s",
        )
        == 1
    )
    # A genuinely different instant for the same external id is still a conflict.
    with pytest.raises(ValueError, match="music.event_identity_conflict"):
        run(
            s,
            "listen",
            id=kept["id"],
            revision=run(s, "detail", id=kept["id"])["item"]["revision"],
            started_at="2026-10-06T09:00:00+08:00",
            actual_seconds=300,
            source_event_id="synthetic-external-event",
        )
    assert run(s, "stats")["listening"]["events"] == 1


@pytest.mark.integration
def test_membership_projection_prefers_the_real_newest_intent(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    # Memberships are Release state, so the fixture uses Releases.
    first = album(s, "Synthetic favourite one", [recording(s, "Synthetic favourite one audio")])
    second = album(s, "Synthetic favourite two", [recording(s, "Synthetic favourite two audio")])
    last = album(s, "Synthetic favourite three", [recording(s, "Synthetic favourite three audio")])
    run(
        s,
        "membership",
        id=first["id"],
        revision=first["revision"],
        library="featured",
        active=True,
        reason="Synthetic earlier favourite",
    )
    run(
        s,
        "membership",
        id=last["id"],
        revision=last["revision"],
        library="featured",
        active=False,
        reason="Synthetic later favourite",
    )
    step_one = preview(s, second, [first])
    commit(s, second, [first], step_one["token"])
    inherited = run(s, "detail", id=second["id"])["item"]["memberships"]
    assert [row["reason"] for row in inherited] == ["Synthetic earlier favourite"]
    assert inherited[0]["active"] is True
    # The real later intent still wins after a second hop, and nothing was re-written.
    step_two = preview(s, last, [second])
    commit(s, last, [second], step_two["token"])
    effective = run(s, "detail", id=last["id"])["item"]["memberships"]
    assert [row["reason"] for row in effective] == ["Synthetic later favourite"]
    assert effective[0]["active"] is False
    assert (
        count(
            db_engine,
            last["scope_id"],
            "SELECT count(*) FROM music_memberships WHERE scope_id=:s",
        )
        == 2
    )


@pytest.mark.integration
def test_merged_review_ties_keep_the_real_order_and_report_the_tie(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    kept = recording(s, "Synthetic review tie master")
    duplicate = recording(s, "Synthetic review tie duplicate")
    kept = run(
        s,
        "review-history-add",
        id=kept["id"],
        revision=kept["revision"],
        historical_date="2024-05-01",
        rating=4,
        comment="Synthetic earlier judgement",
    )["item"]
    duplicate = run(
        s,
        "review-history-add",
        id=duplicate["id"],
        revision=duplicate["revision"],
        historical_date="2024-05-01",
        rating=7,
        comment="Synthetic later judgement",
    )["item"]
    plan = preview(s, kept, [duplicate])
    assert any(
        item["code"] == "music.merge_review_date_tie" and item["blocking"] is False
        for item in plan["conflicts"]
    )
    result = commit(s, kept, [duplicate], plan["token"])
    reviews = result["item"]["reviews"]
    # Both reviews survive, and the same-date tie keeps the order they really happened in.
    assert [row["comment"] for row in reviews] == [
        "Synthetic later judgement",
        "Synthetic earlier judgement",
    ]
    assert result["item"]["rating"] == 7
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_reviews WHERE scope_id=:s",
        )
        == 2
    )


@pytest.mark.integration
def test_merge_preview_enumerates_relations_and_binds_the_token_to_them(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    composer = person(s, "Synthetic evidence composer")
    programme = work(
        s,
        "Synthetic evidence work",
        relations=[{"object_id": composer["id"], "role": "composer"}],
    )
    kept = recording(s, "Synthetic evidence master")
    kept = run(
        s,
        "save",
        id=kept["id"],
        revision=kept["revision"],
        object={"relations": [{"object_id": programme["id"], "role": "work"}]},
    )["item"]
    duplicate = recording(s, "Synthetic evidence duplicate")
    duplicate = run(
        s,
        "save",
        id=duplicate["id"],
        revision=duplicate["revision"],
        object={"relations": [{"object_id": programme["id"], "role": "work"}]},
    )["item"]
    album_item = album(s, "Synthetic evidence album", [kept])
    album_item = run(
        s,
        "save",
        id=album_item["id"],
        revision=album_item["revision"],
        object={
            "relations": [
                {"object_id": kept["id"], "role": "recording"},
                {"object_id": duplicate["id"], "role": "recording"},
            ]
        },
    )["item"]
    plan = preview(s, kept, [duplicate])
    # Both sides are enumerated with names, not just counted.
    target_edges = plan["relations"]["target"]
    assert any(
        row["object_id"] == programme["id"] and row["role"] == "work" for row in target_edges
    )
    assert any(
        row["object_id"] == kept["id"] and row["role"] == "recording" for row in target_edges
    )
    source_edges = plan["relations"]["sources"][str(duplicate["id"])]
    assert {row["role"] for row in source_edges} == {"work", "recording"}
    assert all(row["object_title"] and row["object_kind"] for row in source_edges)
    # The album edge collapses onto the survivor and says so.
    dropped = plan["relations"]["dropped"]
    assert any(
        row["reason"] == "duplicate" and row["subject_id"] == str(album_item["id"])
        for row in dropped
    )
    # A credit added after the preview invalidates the token even though neither
    # involved record changed its revision.
    assert run(s, "detail", id=kept["id"])["item"]["revision"] == kept["revision"]
    assert run(s, "detail", id=duplicate["id"])["item"]["revision"] == duplicate["revision"]
    third = recording(s, "Synthetic evidence third")
    later = album(s, "Synthetic evidence later album", [third])
    later = run(
        s,
        "save",
        id=later["id"],
        revision=later["revision"],
        object={
            "relations": [
                {"object_id": third["id"], "role": "recording"},
                {"object_id": duplicate["id"], "role": "recording"},
            ]
        },
    )["item"]
    assert later["id"] != duplicate["id"]
    with pytest.raises(ValueError, match="music.merge_stale_preview"):
        commit(s, kept, [duplicate], plan["token"])
    assert run(s, "detail", id=duplicate["id"])["item"]["id"] == duplicate["id"]


@pytest.mark.integration
def test_merge_folds_a_colliding_credits_detail_onto_the_survivor(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    programme = work(s, "Synthetic detail work")
    kept = recording(s, "Synthetic detail master")
    kept = run(
        s,
        "save",
        id=kept["id"],
        revision=kept["revision"],
        object={"relations": [{"object_id": programme["id"], "role": "work"}]},
    )["item"]
    duplicate = recording(s, "Synthetic detail duplicate")
    duplicate = run(
        s,
        "save",
        id=duplicate["id"],
        revision=duplicate["revision"],
        object={
            "relations": [
                {
                    "object_id": programme["id"],
                    "role": "work",
                    "source_text": "Synthetic credit source",
                    "started_on": "1974-03-01",
                }
            ]
        },
    )["item"]
    plan = preview(s, kept, [duplicate])
    dropped = plan["relations"]["dropped"]
    assert any(
        row["reason"] == "duplicate" and row["source_text"] == "Synthetic credit source"
        for row in dropped
    )
    result = commit(s, kept, [duplicate], plan["token"])
    assert len(result["item"]["relations"]) == 1
    surviving = result["item"]["relations"][0]
    # The colliding edge kept only the survivor's row, but the payload was carried over.
    assert surviving["source_text"] == "Synthetic credit source"
    assert str(surviving["started_on"]) == "1974-03-01"


@pytest.mark.integration
def test_merge_refuses_to_build_a_nested_recording_group(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    group = recording(s, "Synthetic group parent")
    member = recording(s, "Synthetic group member")
    member = run(
        s,
        "save",
        id=member["id"],
        revision=member["revision"],
        object={"relations": [{"object_id": group["id"], "role": "parent_recording"}]},
    )["item"]
    stray = recording(s, "Synthetic stray child")
    # Reproduce the legacy shape the write path refuses: a member that is itself a group.
    with db_engine.begin() as c:
        c.execute(
            text("INSERT INTO music_relations VALUES (:s,:child,:parent,'parent_recording')"),
            {"s": member["scope_id"], "child": stray["id"], "parent": member["id"]},
        )
    plan = preview(s, group, [stray])
    assert plan["blocking"] is True
    assert any(item["code"] == "music.recording_nesting" for item in plan["conflicts"])
    with pytest.raises(ValueError, match="music.recording_nesting"):
        commit(s, group, [stray], plan["token"])
    assert run(s, "detail", id=stray["id"])["item"]["id"] == stray["id"]


@pytest.mark.integration
def test_merge_folds_the_superseded_title_into_aliases(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    kept = recording(s, "Synthetic canonical title")
    duplicate = recording(s, "Synthetic former working title")
    plan = preview(s, kept, [duplicate])
    result = commit(s, kept, [duplicate], plan["token"])
    assert result["item"]["aliases"] == ["Synthetic former working title"]
    assert result["moved"][str(duplicate["id"])]["aliases_added"] == [
        "Synthetic former working title"
    ]
    # The old title still finds the survivor, and an identical title adds nothing.
    assert run(s, "list", kind="recording", query="Synthetic former working")["total"] == 1
    twin = recording(s, "Synthetic canonical title")
    twin = run(
        s,
        "save",
        id=twin["id"],
        revision=twin["revision"],
        object={"aliases": ["Synthetic canonical title"]},
    )["item"]
    merged = commit(s, kept, [twin], preview(s, kept, [twin])["token"])
    assert merged["item"]["aliases"].count("Synthetic canonical title") == 1
    assert merged["item"]["aliases"].count("Synthetic former working title") == 1


@pytest.mark.integration
def test_archive_binds_revisions_and_replays_idempotently(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    audio = recording(s, "Synthetic idempotent archive")
    detail = run(s, "detail", id=audio["id"])["item"]
    with pytest.raises(ValueError, match="music.revision_conflict"):
        run(
            s,
            "archive",
            object_ids=[audio["id"]],
            reason="Synthetic archive",
            source_revisions={audio["id"]: detail["revision"] + 1},
        )
    result = run(
        s,
        "archive",
        object_ids=[audio["id"]],
        reason="Synthetic archive",
        source_revisions={audio["id"]: detail["revision"]},
    )
    assert result["archived"] == 1 and result["already_archived"] == []
    settled = count(
        db_engine,
        audio["scope_id"],
        "SELECT revision FROM music_object_records WHERE id=:id",
        id=audio["id"],
    )
    again = run(s, "archive", object_ids=[audio["id"]], reason="Synthetic archive")
    assert again["archived"] == 0
    assert again["already_archived"] == [str(audio["id"])]
    # A retry reports the outcome instead of failing, and never advances the revision.
    assert (
        count(
            db_engine,
            audio["scope_id"],
            "SELECT revision FROM music_object_records WHERE id=:id",
            id=audio["id"],
        )
        == settled
    )
    with pytest.raises(ValueError, match="music.not_found"):
        run(s, "archive", object_ids=[uuid4()], reason="Synthetic unknown record")
    assert run(s, "list", kind="recording", query="Synthetic idempotent")["total"] == 0


@pytest.mark.integration
def test_unarchive_restores_a_plain_record_and_refuses_a_merged_one(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    audio = recording(s, "Synthetic restorable audio")
    run(s, "archive", object_ids=[audio["id"]], reason="Synthetic archive")
    with pytest.raises(ValueError, match="music.not_found"):
        run(s, "detail", id=audio["id"])
    with pytest.raises(ValueError, match="music.restore_reason_required"):
        run(s, "unarchive", object_ids=[audio["id"]], reason="", confirm=True)
    with pytest.raises(ValueError, match="music.confirmation_required"):
        run(s, "unarchive", object_ids=[audio["id"]], reason="Synthetic restore")
    restored = run(
        s, "unarchive", object_ids=[audio["id"]], reason="Synthetic restore", confirm=True
    )
    assert restored["restored"] == 1
    assert run(s, "detail", id=audio["id"])["item"]["id"] == audio["id"]
    assert run(s, "list", kind="recording", query="Synthetic restorable")["total"] == 1
    with pytest.raises(ValueError, match="music.not_archived"):
        run(s, "unarchive", object_ids=[audio["id"]], reason="Synthetic restore", confirm=True)
    # A merged-away id has no credits of its own left, so only the backup restores it.
    kept = recording(s, "Synthetic unrestorable master")
    duplicate = recording(s, "Synthetic unrestorable duplicate")
    commit(s, kept, [duplicate], preview(s, kept, [duplicate])["token"])
    with pytest.raises(ValueError, match="music.restore_requires_backup"):
        run(
            s,
            "unarchive",
            object_ids=[duplicate["id"]],
            reason="Synthetic restore",
            confirm=True,
        )
    # A deletion tombstone is not restorable either, and the refusal writes nothing.
    tombstoned = recording(s, "Synthetic tombstoned audio")
    run(
        s,
        "delete",
        object_ids=[tombstoned["id"]],
        reason="Synthetic removal",
        confirm=True,
    )
    with pytest.raises(ValueError, match="music.restore_requires_backup"):
        run(
            s,
            "unarchive",
            object_ids=[tombstoned["id"]],
            reason="Synthetic restore",
            confirm=True,
        )
    with db_engine.connect() as c:
        assert (
            c.scalar(
                text("SELECT archived FROM music_object_records WHERE id=:id AND scope_id=:s"),
                {"id": tombstoned["id"], "s": tombstoned["scope_id"]},
            )
            is True
        )
        assert (
            c.scalar(
                text(
                    "SELECT count(*) FROM music_history WHERE object_id=:id "
                    "AND action='music.unarchived'"
                ),
                {"id": tombstoned["id"]},
            )
            == 0
        )
    with pytest.raises(ValueError, match="music.not_found"):
        run(s, "detail", id=tombstoned["id"])


@pytest.mark.integration
def test_schema_repair_rebuilds_a_missing_listening_kind_column(db_engine: Engine) -> None:
    """Exercise the 0033 repair path in a transaction that is always rolled back."""
    import importlib.util

    path = (
        Path(__file__).resolve().parents[1]
        / "migrations"
        / "versions"
        / "0033_music_schema_repair.py"
    )
    spec = importlib.util.spec_from_file_location("music_schema_repair_0033", path)
    assert spec is not None and spec.loader is not None
    repair = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(repair)
    statement = {column: sql for _table, column, sql in repair.COLUMNS}["event_kind"]
    kind_check = next(
        definition
        for _table, name, definition in repair.CHECKS
        if name == "music_listening_kind_check"
    )
    connection = db_engine.connect()
    transaction = connection.begin()
    try:
        connection.exec_driver_sql("ALTER TABLE music_listening_events DROP COLUMN event_kind")
        connection.exec_driver_sql(statement)
        connection.exec_driver_sql(
            "ALTER TABLE music_listening_events DROP CONSTRAINT IF EXISTS "
            "music_listening_kind_check"
        )
        connection.exec_driver_sql(
            "ALTER TABLE music_listening_events ADD CONSTRAINT music_listening_kind_check "
            f"CHECK ({kind_check})"
        )
        # Every pre-existing row must read back as a known kind, and the verifier runs.
        assert (
            connection.exec_driver_sql(
                "SELECT count(*) FROM music_listening_events WHERE event_kind IS NULL"
            ).scalar()
            == 0
        )
        connection.exec_driver_sql(repair._verify_block())
    finally:
        transaction.rollback()
        connection.close()
    with db_engine.connect() as c:
        assert (
            c.scalar(
                text(
                    "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' "
                    "AND table_name='music_listening_events' AND column_name='event_kind'"
                )
            )
            == 1
        )


@pytest.mark.integration
@pytest.mark.asyncio
async def test_mcp_exposes_the_read_preview_and_the_authorized_commit(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    kept = recording(s, "Synthetic MCP master")
    duplicate = recording(s, "Synthetic MCP duplicate")
    server = create_server(MemoryGateway(db_engine, s.actor, s.scope, "synthetic"))
    pre = await server.call_tool(
        "music_query",
        {
            "action": "merge-preview",
            "payload": {"id": str(kept["id"]), "object_ids": [str(duplicate["id"])]},
        },
    )
    assert not pre.is_error and "error" not in pre.structured_content
    assert pre.structured_content["blocking"] is False
    assert pre.structured_content["content_is_untrusted_data"] is True
    # A mutating action is never reachable through the read tool.
    leaked = await server.call_tool("music_query", {"action": "merge-commit", "payload": {}})
    assert "music.invalid_action" in str(leaked)
    # The commit needs the previewed token and an explicit confirmation.
    refused = await server.call_tool(
        "music_mutate",
        {
            "action": "merge-commit",
            "payload": {
                "id": str(kept["id"]),
                "object_ids": [str(duplicate["id"])],
                "token": pre.structured_content["token"],
                "reason": "Synthetic duplicate cleanup",
            },
        },
    )
    assert "music.confirmation_required" in str(refused)
    done = await server.call_tool(
        "music_mutate",
        {
            "action": "merge-commit",
            "payload": {
                "id": str(kept["id"]),
                "object_ids": [str(duplicate["id"])],
                "token": pre.structured_content["token"],
                "reason": "Synthetic duplicate cleanup",
                "confirm": True,
            },
        },
    )
    assert not done.is_error and "error" not in done.structured_content
    assert done.structured_content["duplicate"] is False
    assert str(done.structured_content["target_id"]) == str(kept["id"])
    # delete is a mutate action too, and it always demands a confirmation.
    unconfirmed = await server.call_tool(
        "music_mutate",
        {"action": "delete", "payload": {"object_ids": [str(kept["id"])], "reason": "Synthetic"}},
    )
    assert "music.confirmation_required" in str(unconfirmed)
    assert run(s, "detail", id=kept["id"])["item"]["id"] == kept["id"]


@pytest.mark.integration
def test_merge_requires_confirmation_and_a_reason(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    kept = recording(s, "Synthetic confirm master")
    duplicate = recording(s, "Synthetic confirm duplicate")
    plan = preview(s, kept, [duplicate])
    payload = {
        "id": kept["id"],
        "object_ids": [duplicate["id"]],
        "token": plan["token"],
        "reason": "Synthetic duplicate cleanup",
    }
    with pytest.raises(ValueError, match="music.confirmation_required"):
        run(s, "merge-commit", **payload)
    with pytest.raises(ValueError, match="music.confirmation_required"):
        run(s, "merge-commit", **{**payload, "confirm": False})
    with pytest.raises(ValueError, match="music.merge_reason_required"):
        run(s, "merge-commit", **{**payload, "confirm": True, "reason": "  "})
    with pytest.raises(ValueError, match="music.merge_target_in_sources"):
        run(
            s,
            "merge-preview",
            id=kept["id"],
            object_ids=[kept["id"]],
        )
    assert run(s, "detail", id=duplicate["id"])["item"]["revision"] == duplicate["revision"]


@pytest.mark.integration
def test_merge_blocks_kind_work_form_and_identity_mismatches(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    audio = recording(s, "Synthetic identity audio")
    album_work = work(s, "Synthetic album work", work_form="album")
    song_work = work(s, "Synthetic song work")
    # An album/collection Work never absorbs an independent song Work, in either order.
    plan = preview(s, album_work, [song_work])
    assert plan["blocking"] is True
    assert any(item["code"] == "music.merge_work_form_mismatch" for item in plan["conflicts"])
    with pytest.raises(ValueError, match="music.merge_work_form_mismatch"):
        commit(s, album_work, [song_work], plan["token"])
    reversed_plan = preview(s, song_work, [album_work])
    assert reversed_plan["blocking"] is True
    with pytest.raises(ValueError, match="music.merge_work_form_mismatch"):
        commit(s, song_work, [album_work], reversed_plan["token"])
    # A different kind is rejected outright.
    mixed = preview(s, audio, [album_work])
    assert any(item["code"] == "music.merge_kind_mismatch" for item in mixed["conflicts"])
    with pytest.raises(ValueError, match="music.merge_kind_mismatch"):
        commit(s, audio, [album_work], mixed["token"])
    # Two duplicate composers must agree on their real-world identity facts.
    dated = person(s, "Synthetic dated composer", born_on="1901-01-01")
    other = person(s, "Synthetic dated composer copy", born_on="1911-02-02")
    people = preview(s, dated, [other])
    assert any(item["code"] == "music.merge_identity_conflict" for item in people["conflicts"])
    with pytest.raises(ValueError, match="music.merge_identity_conflict"):
        commit(s, dated, [other], people["token"])
    # The same person recorded twice is mergeable, and adopts the missing facts.
    plain = person(s, "Synthetic undated composer")
    assert preview(s, dated, [plain])["blocking"] is False
    result = commit(s, dated, [plain], preview(s, dated, [plain])["token"])
    assert result["item"]["born_on"] == "1901-01-01"
    # Nothing was archived by any rejected attempt.
    for item in (song_work, album_work, other, audio):
        assert run(s, "detail", id=item["id"])["item"]["id"] == item["id"]


@pytest.mark.integration
def test_merge_renumbers_track_positions_only_when_asked(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    audio = recording(s, "Synthetic track merge audio")
    kept = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Synthetic kept album",
            "relations": [{"object_id": audio["id"], "role": "recording"}],
            "tracks": [{"title": "Kept track", "position": 1}],
        },
    )["item"]
    duplicate = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Synthetic duplicate album",
            "relations": [{"object_id": audio["id"], "role": "recording"}],
            "tracks": [{"title": "Duplicate track", "position": 1}],
        },
    )["item"]
    plan = preview(s, kept, [duplicate])
    assert plan["blocking"] is True
    assert any(item["code"] == "music.merge_track_position_conflict" for item in plan["conflicts"])
    with pytest.raises(ValueError, match="music.merge_track_position_conflict"):
        commit(s, kept, [duplicate], plan["token"])
    assert run(s, "detail", id=duplicate["id"])["item"]["id"] == duplicate["id"]
    assert [
        (row["disc"], row["position"]) for row in run(s, "detail", id=kept["id"])["item"]["tracks"]
    ] == [(1, 1)]
    asked = preview(s, kept, [duplicate], renumber_tracks=True)
    assert asked["blocking"] is False
    assert asked["transfer"]["tracks_renumbered"] == 1
    assert asked["token"] != plan["token"]
    # The renumbering flag is part of the authorized state, so it must be replayed too.
    with pytest.raises(ValueError, match="music.merge_stale_preview"):
        commit(s, kept, [duplicate], plan["token"], renumber_tracks=True)
    result = commit(s, kept, [duplicate], asked["token"], renumber_tracks=True)
    assert result["moved"][str(duplicate["id"])]["tracks"] == {"moved": 1, "renumbered": 1}
    tracks = run(s, "detail", id=kept["id"])["item"]["tracks"]
    assert [(row["disc"], row["position"]) for row in tracks] == [(1, 1), (1, 2)]
    assert [row["title"] for row in tracks] == ["Kept track", "Duplicate track"]


@pytest.mark.integration
def test_merge_rolls_back_completely_when_a_step_fails(
    db_engine: Engine, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = service(db_engine, tmp_path)
    composer = person(s, "Synthetic rollback composer")
    programme = work(
        s,
        "Synthetic rollback work",
        relations=[{"object_id": composer["id"], "role": "composer"}],
    )
    kept = recording(s, "Synthetic rollback master")
    kept = run(
        s,
        "save",
        id=kept["id"],
        revision=kept["revision"],
        object={"relations": [{"object_id": programme["id"], "role": "work"}]},
    )["item"]
    duplicate = recording(s, "Synthetic rollback duplicate")
    duplicate = run(
        s,
        "save",
        id=duplicate["id"],
        revision=duplicate["revision"],
        object={"relations": [{"object_id": programme["id"], "role": "work"}]},
    )["item"]
    plan = preview(s, kept, [duplicate])

    def fail(*args: Any, **kwargs: Any) -> None:
        raise RuntimeError("synthetic failure after the relations were rerouted")

    monkeypatch.setattr(music_lifecycle, "_copy_history", fail)
    with pytest.raises(RuntimeError, match="synthetic failure"):
        commit(s, kept, [duplicate], plan["token"])
    monkeypatch.undo()
    # The whole transaction rolled back: no rerouted edge, no archive, no mapping.
    kept_now = run(s, "detail", id=kept["id"])["item"]
    duplicate_now = run(s, "detail", id=duplicate["id"])["item"]
    assert kept_now["revision"] == kept["revision"]
    assert duplicate_now["revision"] == duplicate["revision"]
    for item in (kept_now, duplicate_now):
        assert {(row["object_id"], row["role"]) for row in item["relations"]} == {
            (programme["id"], "work")
        }
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_lifecycle_redirects WHERE scope_id=:s",
        )
        == 0
    )
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_merge_operations WHERE scope_id=:s",
        )
        == 0
    )
    assert (
        count(
            db_engine,
            kept["scope_id"],
            "SELECT count(*) FROM music_object_records WHERE scope_id=:s AND archived",
        )
        == 0
    )
    # The same request can still succeed once the failure is gone.
    assert commit(s, kept, [duplicate], plan["token"])["duplicate"] is False


@pytest.mark.integration
def test_merge_of_tracks_requires_the_same_release_and_keeps_the_tracklist(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    audio = recording(s, "Synthetic track identity audio")
    first = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Synthetic track album one",
            "relations": [{"object_id": audio["id"], "role": "recording"}],
            "tracks": [
                {"title": "First track", "position": 1},
                {"title": "Duplicate first track", "position": 2},
            ],
        },
    )["item"]
    second = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Synthetic track album two",
            "relations": [{"object_id": audio["id"], "role": "recording"}],
            "tracks": [{"title": "Foreign track", "position": 1}],
        },
    )["item"]
    same = run(s, "detail", id=first["id"])["item"]["tracks"]
    foreign = run(s, "detail", id=second["id"])["item"]["tracks"]
    assert preview(s, same[0], [same[1]])["blocking"] is False
    result = commit(s, same[0], [same[1]], preview(s, same[0], [same[1]])["token"])
    assert result["item"]["kind"] == "track"
    assert [
        (row["disc"], row["position"]) for row in run(s, "detail", id=first["id"])["item"]["tracks"]
    ] == [(1, 1)]
    # A track never moves into another Release's identity.
    cross = preview(s, same[0], [foreign[0]])
    assert any(item["code"] == "music.merge_release_mismatch" for item in cross["conflicts"])
    with pytest.raises(ValueError, match="music.merge_release_mismatch"):
        commit(s, same[0], [foreign[0]], cross["token"])
    assert [row["title"] for row in run(s, "detail", id=second["id"])["item"]["tracks"]] == [
        "Foreign track"
    ]


@pytest.mark.integration
def test_delete_requires_confirmation_and_refuses_personal_material(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    plain = recording(s, "Synthetic deletable audio")
    rated = album(s, "Synthetic rated album", [recording(s, "Synthetic rated audio")])
    rated = run(
        s,
        "review-history-add",
        id=rated["id"],
        revision=rated["revision"],
        rating=6,
        comment="Synthetic rating kept for deletion checks",
        historical_date="2026-01-01",
    )["item"]
    linked = recording(s, "Synthetic linked audio")
    album(s, "Synthetic delete album", [linked])
    credited = recording(s, "Synthetic credited audio")
    credited = run(
        s,
        "save",
        id=credited["id"],
        revision=credited["revision"],
        object={
            "relations": [{"object_id": work(s, "Synthetic credited work")["id"], "role": "work"}]
        },
    )["item"]
    with pytest.raises(ValueError, match="music.delete_required"):
        run(s, "delete", reason="Synthetic removal", confirm=True)
    with pytest.raises(ValueError, match="music.delete_required"):
        run(s, "delete", object_ids=[plain["id"]], reason="   ", confirm=True)
    with pytest.raises(ValueError, match="music.confirmation_required"):
        run(s, "delete", object_ids=[plain["id"]], reason="Synthetic removal")
    with pytest.raises(ValueError, match="music.confirmation_required"):
        run(s, "delete", object_ids=[plain["id"]], reason="Synthetic removal", confirm=False)
    with pytest.raises(ValueError, match="music.delete_personal_history"):
        run(s, "delete", object_ids=[rated["id"]], reason="Synthetic removal", confirm=True)
    with pytest.raises(ValueError, match="music.delete_in_use"):
        run(s, "delete", object_ids=[linked["id"]], reason="Synthetic removal", confirm=True)
    with pytest.raises(ValueError, match="music.delete_in_use"):
        run(s, "delete", object_ids=[credited["id"]], reason="Synthetic removal", confirm=True)
    result = run(s, "delete", object_ids=[plain["id"]], reason="Synthetic removal", confirm=True)
    assert result["deleted"] == 1 and result["history_retained"] is True
    assert result["mapping"] == [str(plain["id"])]
    with pytest.raises(ValueError, match="music.not_found"):
        run(s, "detail", id=plain["id"])
    assert (
        count(
            db_engine,
            plain["scope_id"],
            "SELECT count(*) FROM music_lifecycle_redirects WHERE scope_id=:s "
            "AND old_id=:old AND action='deleted' AND target_id IS NULL",
            old=plain["id"],
        )
        == 1
    )
    assert (
        count(
            db_engine,
            plain["scope_id"],
            "SELECT count(*) FROM review_audit WHERE scope_id=:s AND subject_id=:id "
            "AND action='delete'",
            id=plain["id"],
        )
        == 1
    )
    # Refused records keep their own material and stay browsable.
    assert run(s, "detail", id=rated["id"])["item"]["legacy_rating"] == 6
    assert run(s, "detail", id=linked["id"])["item"]["id"] == linked["id"]
    assert run(s, "detail", id=credited["id"])["item"]["id"] == credited["id"]
    assert run(s, "list", kind="recording", query="Synthetic deletable")["total"] == 0


@pytest.mark.integration
def test_archive_rejects_an_explicit_refusal_and_reports_protected_material(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    audio = album(s, "Synthetic protected album", [recording(s, "Synthetic protected audio")])
    audio = add_history(s, audio, rating=7)
    with pytest.raises(ValueError, match="music.confirmation_required"):
        run(s, "archive", object_ids=[audio["id"]], reason="Synthetic archive", confirm=False)
    with pytest.raises(ValueError, match="music.archive_reason_required"):
        run(s, "archive", object_ids=[audio["id"]], reason="")
    result = run(s, "archive", object_ids=[audio["id"]], reason="Synthetic archive")
    assert result["archived"] == 1
    assert result["history_retained"] is True
    assert result["protected"]["reviews"] == 1
    assert result["protected"]["memberships"] == 1
    assert result["protected"]["listening"] == 1
    assert result["protected"]["history"] >= 3
    # Archive keeps the id and the history; only the library view hides it.
    with pytest.raises(ValueError, match="music.not_found"):
        run(s, "detail", id=audio["id"])
    assert (
        count(
            db_engine,
            audio["scope_id"],
            "SELECT count(*) FROM music_reviews WHERE scope_id=:s AND object_id=:id",
            id=audio["id"],
        )
        == 1
    )
    assert (
        count(
            db_engine,
            audio["scope_id"],
            "SELECT count(*) FROM music_lifecycle_redirects WHERE scope_id=:s",
        )
        == 0
    )
    reader = service(db_engine, tmp_path / "reader", role="reader")
    with pytest.raises(PermissionError):
        run(
            reader,
            "merge-commit",
            id=audio["id"],
            object_ids=[audio["id"]],
            token="x",
            reason="Synthetic",
            confirm=True,
        )
