"""Recording authority and programme editing preserve identities and historical evidence."""

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, text
from test_music import service

from shiros.domains.music import MusicRequest, MusicService
from shiros.memory_gateway import MemoryGateway


def run(s: MusicService, action: str, **fields: Any) -> dict[str, Any]:
    return s.run(action, MusicRequest.model_validate(fields))


def save(s: MusicService, kind: str, title: str, **fields: Any) -> dict[str, Any]:
    return run(s, "save", object={"kind": kind, "title": title, **fields})["item"]


def link(identifier: Any, role: str = "recording") -> dict[str, Any]:
    return {"object_id": identifier, "role": role}


def current(s: MusicService, item: dict[str, Any]) -> dict[str, Any]:
    return run(s, "detail", id=item["id"])["item"]


def reviewed(s: MusicService, item: dict[str, Any], score: int) -> dict[str, Any]:
    return run(s, "review", id=item["id"], revision=item["revision"], rating=score)["item"]


def remove(s: MusicService, release: dict[str, Any], tracks: list[dict[str, Any]]) -> Any:
    return run(
        s,
        "track-remove",
        id=release["id"],
        revision=release["revision"],
        object_ids=[t["id"] for t in tracks],
        source_revisions={t["id"]: t["revision"] for t in tracks},
        reason="Synthetic programme correction",
        confirm=True,
    )


@pytest.mark.integration
def test_multi_recording_release_projects_scores_once_and_retains_legacy_history(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    a = reviewed(s, save(s, "recording", "Synthetic performance A"), 6)
    b = reviewed(s, save(s, "recording", "Synthetic performance B"), 4)
    release = save(
        s,
        "release",
        "Synthetic multi-work edition",
        relations=[link(a["id"])],
        tracks=[
            {"title": "One", "position": 1, "relations": [link(a["id"])]},
            {"title": "Two", "position": 2, "relations": [link(a["id"])]},
            {"title": "Three", "position": 3, "relations": [link(b["id"])]},
        ],
    )
    release = run(
        s,
        "review-history-add",
        id=release["id"],
        revision=release["revision"],
        historical_date="2020-01-01",
        rating=5,
        rating_scale=5,
        comment="Legacy edition assessment",
    )["item"]
    assert release["rating"] is None and not release["reviewable"]
    assert release["legacy_rating"] == 5 and release["reviews"][0]["rating_max"] == 5
    scores = {r["id"]: r["rating"] for r in release["recording_ratings"]}
    assert scores == {a["id"]: 6, b["id"]: 4}
    with pytest.raises(ValueError, match="music.rating_recording_only"):
        reviewed(s, release, 7)
    assert current(s, release)["revision"] == release["revision"]
    listed = run(s, "list", kind="release")["items"][0]
    assert listed["rating"] is None and listed["legacy_rating"] == 5
    assert {r["id"]: r["rating"] for r in listed["recording_ratings"]} == scores
    assert run(s, "list", kind="release", rating_min=5)["total"] == 0
    assert run(s, "review-export", id=release["id"])["reviews"][0]["rating"] == 5


@pytest.mark.integration
def test_pop_album_children_collapse_to_album_and_compilation_is_unrated(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    work = save(s, "work", "Synthetic album", work_form="album", music_classes=["rock"])
    album = save(
        s,
        "recording",
        "Synthetic album recording",
        recording_form="album",
        relations=[link(work["id"], "work")],
    )
    album = reviewed(s, album, 7)
    child = save(
        s, "recording", "Synthetic reused song", relations=[link(album["id"], "parent_recording")]
    )
    compilation = save(
        s, "recording", "Synthetic compilation programme", recording_form="compilation"
    )
    release = save(
        s,
        "release",
        "Synthetic best-of",
        release_form="compilation",
        relations=[link(compilation["id"])],
        tracks=[
            {"title": "Song one", "position": 1, "relations": [link(child["id"])]},
            {"title": "Song again", "position": 2, "relations": [link(child["id"])]},
        ],
    )
    assert [(r["id"], r["rating"]) for r in release["recording_ratings"]] == [(album["id"], 7)]
    assert not child["reviewable"] and not compilation["reviewable"]
    for action in ("review", "review-history-add", "review-import-preview"):
        with pytest.raises(ValueError, match="music.compilation_review_disabled"):
            run(s, action, id=compilation["id"], revision=compilation["revision"], rating=6)
    assert run(s, "list", kind="recording", unrated=True)["total"] == 0


@pytest.mark.integration
def test_release_projection_reads_merged_recording_review_lineage(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    a = save(s, "recording", "Synthetic merge survivor")
    b = reviewed(s, save(s, "recording", "Synthetic merged recording"), 6)
    release = save(s, "release", "Synthetic edition", relations=[link(b["id"])])
    preview = run(s, "merge-preview", id=a["id"], object_ids=[b["id"]])
    run(
        s,
        "merge-commit",
        id=a["id"],
        object_ids=[b["id"]],
        token=preview["token"],
        confirm=True,
        reason="Synthetic same recording",
    )
    rows = current(s, release)["recording_ratings"]
    assert len(rows) == 1 and rows[0]["id"] == a["id"] and rows[0]["rating"] == 6


@pytest.mark.integration
def test_track_edit_advances_release_and_remove_preserves_history_and_reuses_position(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    recording = save(s, "recording", "Synthetic audio")
    release = save(
        s,
        "release",
        "Synthetic programme",
        relations=[link(recording["id"])],
        tracks=[{"title": "Wrong track", "position": 1, "relations": [link(recording["id"])]}],
    )
    track = current(s, release["tracks"][0])
    track = run(
        s,
        "track-save",
        id=track["id"],
        revision=track["revision"],
        track={
            "title": "Corrected track",
            "disc": 1,
            "position": 1,
            "relations": [link(recording["id"])],
        },
    )["item"]
    assert track["id"] == release["tracks"][0]["id"]
    newer = current(s, release)
    assert newer["revision"] == release["revision"] + 1
    track = run(
        s,
        "listen",
        id=track["id"],
        revision=track["revision"],
        started_at=datetime.now(UTC),
        platform="manual",
    )["item"]
    newer = current(s, newer)
    result = remove(s, newer, [track])["item"]
    assert result["tracks"] == [] and result["revision"] == newer["revision"] + 1
    with db_engine.connect() as c:
        row = c.execute(
            text("SELECT active,position FROM music_tracks WHERE id=:id"), {"id": track["id"]}
        ).one()
        assert row == (False, 1)
        assert (
            c.scalar(
                text("SELECT count(*) FROM music_listening_events WHERE object_id=:id"),
                {"id": track["id"]},
            )
            == 1
        )
        assert (
            c.scalar(
                text("SELECT count(*) FROM music_relations WHERE subject_id=:id"),
                {"id": track["id"]},
            )
            == 1
        )
        assert (
            c.scalar(
                text("SELECT count(*) FROM music_history WHERE object_id=:id"), {"id": track["id"]}
            )
            >= 3
        )
    replacement = run(
        s,
        "save",
        id=result["id"],
        revision=result["revision"],
        object={"tracks": [{"title": "Replacement", "position": 1}]},
    )["item"]
    assert len(replacement["tracks"]) == 1
    assert replacement["tracks"][0]["id"] != track["id"]
    with pytest.raises(ValueError, match="music.duplicate_track_position"):
        run(s, "unarchive", object_ids=[track["id"]], reason="Synthetic restore", confirm=True)
    assert len(current(s, replacement)["tracks"]) == 1


@pytest.mark.integration
def test_track_remove_batch_rejects_stale_or_foreign_track_atomically(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    rec = save(s, "recording", "Synthetic audio")
    a = save(
        s,
        "release",
        "Synthetic A",
        relations=[link(rec["id"])],
        tracks=[{"title": "A", "position": 1}],
    )
    b = save(
        s,
        "release",
        "Synthetic B",
        relations=[link(rec["id"])],
        tracks=[{"title": "B", "position": 1}],
    )
    with pytest.raises(ValueError, match="music.track_release_mismatch"):
        remove(s, a, [a["tracks"][0], b["tracks"][0]])
    assert len(current(s, a)["tracks"]) == 1 and current(s, a)["revision"] == a["revision"]
    wrong = dict(a["tracks"][0], revision=99)
    with pytest.raises(ValueError, match="music.revision_conflict"):
        remove(s, a, [wrong])
    outsider = service(db_engine, tmp_path / "other")
    with pytest.raises(ValueError, match="music.not_found"):
        remove(outsider, a, [a["tracks"][0]])


@pytest.mark.integration
def test_removed_track_no_longer_contributes_recording_or_browse_range(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    rec = reviewed(s, save(s, "recording", "Synthetic track-only audio"), 6)
    owner = save(s, "recording", "Synthetic main audio")
    work = save(s, "work", "Synthetic work", music_classes=["classical"])
    release = save(
        s,
        "release",
        "Synthetic programme",
        relations=[link(owner["id"])],
        tracks=[
            {
                "title": "Remove",
                "position": 1,
                "relations": [link(rec["id"]), link(work["id"], "work")],
            }
        ],
    )
    assert rec["id"] in {r["id"] for r in release["recording_ratings"]}
    updated = remove(s, release, release["tracks"])["item"]
    assert rec["id"] not in {r["id"] for r in updated["recording_ratings"]}
    assert run(s, "browse-context", id=release["id"], work_id=work["id"])["track_ids"] == []
    assert run(s, "list", kind="release", recording_id=rec["id"])["total"] == 0


@pytest.mark.integration
def test_parent_revision_pin_prevents_track_edit_from_overwriting_stale_release_draft(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    rec = save(s, "recording", "Synthetic audio")
    release = save(
        s,
        "release",
        "Synthetic edition",
        relations=[link(rec["id"])],
        tracks=[{"title": "Original track", "position": 1}],
    )
    track = release["tracks"][0]
    updated = run(
        s,
        "save",
        id=release["id"],
        revision=release["revision"],
        object={"title": "Concurrent edition edit"},
    )["item"]
    with pytest.raises(ValueError, match="music.revision_conflict"):
        run(
            s,
            "track-save",
            id=track["id"],
            revision=track["revision"],
            release_revision=release["revision"],
            track={"title": "Stale track draft", "disc": 1, "position": 1},
        )
    assert current(s, track)["title"] == "Original track"
    assert current(s, updated)["title"] == "Concurrent edition edit"


@pytest.mark.integration
@pytest.mark.asyncio
async def test_gateway_track_remove_uses_same_scope_revision_and_history_contract(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    rec = save(s, "recording", "Synthetic gateway audio")
    release = save(
        s,
        "release",
        "Synthetic gateway edition",
        relations=[link(rec["id"])],
        tracks=[{"title": "Gateway track", "position": 1}],
    )
    track = release["tracks"][0]
    gateway = MemoryGateway(db_engine, s.actor, s.scope, "synthetic")
    result = await gateway.music_mutate(
        "track-remove",
        {
            "id": str(release["id"]),
            "revision": release["revision"],
            "object_ids": [str(track["id"])],
            "source_revisions": {str(track["id"]): track["revision"]},
            "confirm": True,
            "reason": "Synthetic gateway removal",
        },
    )
    assert result["content_is_untrusted_data"] and result["item"]["tracks"] == []
