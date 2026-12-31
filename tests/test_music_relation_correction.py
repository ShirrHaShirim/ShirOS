"""Incorrect edges can be removed without inventing a replacement recording."""

from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import Engine, text
from test_music import run, service


def fixture(s):
    person = run(s, "save", object={"kind": "person", "title": "Synthetic player"})["item"]
    work = run(s, "save", object={"kind": "work", "title": "Synthetic work"})["item"]
    recording = run(s, "save", object={"kind": "recording", "title": "Synthetic wrong session"})[
        "item"
    ]
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Synthetic edition",
            "status": "listened",
            "personal_notes": "Keep this annotation",
            "source_notes": "Original catalogue source",
            "relations": [
                {"role": "recording", "object_id": recording["id"]},
                {"role": "work", "object_id": work["id"], "source_text": "Retain work evidence"},
                {
                    "role": "performer",
                    "object_id": person["id"],
                    "source_text": "Keep player evidence",
                },
            ],
            "tracks": [
                {
                    "title": "Synthetic track",
                    "position": 1,
                    "duration_seconds": 32,
                    "source_notes": "Track evidence",
                    "relations": [
                        {"role": "performer", "object_id": person["id"]},
                        {"role": "work", "object_id": work["id"]},
                    ],
                }
            ],
        },
    )["item"]
    return person, work, recording, release


@pytest.mark.integration
def test_correction_can_expose_missing_recording_and_preserve_other_data(
    db_engine: Engine, tmp_path: Path
):
    s = service(db_engine, tmp_path)
    person, work, recording, release = fixture(s)
    result = run(
        s,
        "relation-remove",
        id=release["id"],
        revision=release["revision"],
        relations=[{"role": "recording", "object_id": recording["id"]}],
        reason="Synthetic source proves this session belongs to another edition",
        confirm=True,
    )
    after = run(s, "detail", id=release["id"])["item"]
    assert len(result["removed"]) == 1
    assert after["recording_ids"] == []
    assert after["revision"] == release["revision"] + 1
    for key in ("title", "status", "personal_notes", "source_notes", "tracks", "image_id"):
        assert after[key] == release[key]
    kept = [r for r in release["relations"] if r["role"] != "recording"]
    assert after["relations"] == kept
    with db_engine.connect() as c:
        assert (
            c.scalar(
                text("SELECT count(*) FROM music_objects WHERE id=:id"), {"id": recording["id"]}
            )
            == 1
        )
    assert after["history"][0]["action"] == "relations.corrected"


@pytest.mark.integration
@pytest.mark.parametrize(
    "failure", ["confirmation", "reason", "revision", "missing_edge", "hierarchy"]
)
def test_invalid_correction_is_atomic(db_engine: Engine, tmp_path: Path, failure: str):
    s = service(db_engine, tmp_path)
    _, _, recording, release = fixture(s)
    request = dict(
        id=release["id"],
        revision=release["revision"],
        confirm=True,
        reason="Synthetic reviewed correction",
        relations=[{"role": "recording", "object_id": recording["id"]}],
    )
    if failure == "confirmation":
        request["confirm"] = False
    elif failure == "reason":
        request["reason"] = ""
    elif failure == "revision":
        request["revision"] += 1
    elif failure == "missing_edge":
        request["relations"].append({"role": "recording", "object_id": uuid4()})
    else:
        request["relations"].append({"role": "parent_recording", "object_id": recording["id"]})
    with pytest.raises(ValueError):
        run(s, "relation-remove", **request)
    after = run(s, "detail", id=release["id"])["item"]
    assert after["revision"] == release["revision"]
    assert after["relations"] == release["relations"]


@pytest.mark.integration
def test_track_relation_correction_does_not_rewrite_programme_or_profile(
    db_engine: Engine, tmp_path: Path
):
    s = service(db_engine, tmp_path)
    person, _, _, release = fixture(s)
    track = run(s, "detail", id=release["tracks"][0]["id"])["item"]
    run(
        s,
        "relation-remove",
        id=track["id"],
        revision=track["revision"],
        confirm=True,
        reason="Synthetic performer attribution is incorrect",
        relations=[{"role": "performer", "object_id": person["id"]}],
    )
    after = run(s, "detail", id=track["id"])["item"]
    for key in ("title", "disc", "position", "duration_seconds", "source_notes"):
        assert after[key] == track[key]
    assert [r["role"] for r in after["relations"]] == ["work"]


@pytest.mark.integration
def test_correction_preserves_legacy_fields_that_fail_full_save(db_engine: Engine, tmp_path: Path):
    s = service(db_engine, tmp_path)
    person, _, recording, _ = fixture(s)
    recording = run(
        s,
        "save",
        id=recording["id"],
        revision=recording["revision"],
        object={"relations": [{"role": "performer", "object_id": person["id"]}]},
    )["item"]
    with db_engine.begin() as c:
        c.execute(
            text("UPDATE music_objects SET title=:t WHERE id=:id"),
            {"id": recording["id"], "t": "Legacy " * 80},
        )
        c.execute(
            text("UPDATE music_recordings SET location=NULL WHERE id=:id"), {"id": recording["id"]}
        )
    run(
        s,
        "relation-remove",
        id=recording["id"],
        revision=recording["revision"],
        confirm=True,
        reason="Synthetic legacy incorrect edge",
        relations=[{"role": "performer", "object_id": person["id"]}],
    )
    after = run(s, "detail", id=recording["id"])["item"]
    assert after["title"] == "Legacy " * 80
    assert after["location"] is None
    assert after["relations"] == []


@pytest.mark.integration
def test_initialize_bare_recording_preserves_identity_and_is_idempotent(
    db_engine: Engine, tmp_path: Path
):
    s = service(db_engine, tmp_path)
    _, _, recording, _ = fixture(s)
    with db_engine.begin() as c:
        c.execute(text("DELETE FROM music_recordings WHERE id=:id"), {"id": recording["id"]})
    result = run(
        s,
        "recording-initialize",
        id=recording["id"],
        revision=recording["revision"],
        confirm=True,
        reason="Legacy import omitted the recording subtype row",
    )
    after = result["item"]
    assert result["initialized"] is True
    assert after["id"] == recording["id"]
    assert after["title"] == recording["title"]
    assert after["recorded_on"] is None
    assert after["location"] == ""
    again = run(
        s,
        "recording-initialize",
        id=after["id"],
        revision=after["revision"],
        confirm=True,
        reason="Retry initialization",
    )
    assert again["initialized"] is False
    assert again["item"]["revision"] == after["revision"]


@pytest.mark.integration
def test_patch_accepts_legacy_edges_without_optional_detail_rows(db_engine: Engine, tmp_path: Path):
    s = service(db_engine, tmp_path)
    _, _, _, release = fixture(s)
    with db_engine.begin() as c:
        c.execute(
            text("DELETE FROM music_relation_details WHERE subject_id=:id"), {"id": release["id"]}
        )
    before = run(s, "detail", id=release["id"])["item"]
    after = run(
        s, "save", id=release["id"], revision=release["revision"], object={"medium": "Synthetic CD"}
    )["item"]
    assert after["medium"] == "Synthetic CD"
    assert after["relations"] == before["relations"]
    assert after["source_notes"] == before["source_notes"]


@pytest.mark.integration
def test_retired_tracks_do_not_force_a_fake_recording_on_metadata_edit(
    db_engine: Engine, tmp_path: Path
):
    s = service(db_engine, tmp_path)
    recording = run(s, "save", object={"kind": "recording", "title": "Foreign session"})["item"]
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Wrongly enriched edition",
            "relations": [{"role": "recording", "object_id": recording["id"]}],
            "tracks": [
                {
                    "title": "Foreign track",
                    "position": 1,
                    "relations": [{"role": "recording", "object_id": recording["id"]}],
                }
            ],
        },
    )["item"]
    track = run(s, "detail", id=release["tracks"][0]["id"])["item"]
    release = run(
        s,
        "track-remove",
        id=release["id"],
        revision=release["revision"],
        object_ids=[track["id"]],
        source_revisions={track["id"]: track["revision"]},
        reason="Foreign-edition tracks",
        confirm=True,
    )["item"]
    release = run(
        s,
        "relation-remove",
        id=release["id"],
        revision=release["revision"],
        relations=[{"role": "recording", "object_id": recording["id"]}],
        reason="Foreign-edition recording",
        confirm=True,
    )["item"]
    after = run(
        s, "save", id=release["id"], revision=release["revision"], object={"barcode": None}
    )["item"]
    assert after["recording_ids"] == []
    assert after["tracks"] == []


@pytest.mark.integration
@pytest.mark.parametrize("include_nulls", [False, True])
def test_release_relation_patch_preserves_missing_legacy_detail(db_engine, tmp_path, include_nulls):
    s = service(db_engine, tmp_path)
    label = run(s, "save", object={"kind": "organization", "title": "Synthetic label"})["item"]
    recording = run(s, "save", object={"kind": "recording", "title": "Synthetic recording"})["item"]
    work = run(s, "save", object={"kind": "work", "title": "Synthetic work"})["item"]
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Synthetic edition",
            "personal_notes": "preserve note",
            "relations": [
                {"object_id": recording["id"], "role": "recording", "source_text": "keep evidence"},
                {"object_id": label["id"], "role": "label"},
            ],
        },
    )["item"]
    with db_engine.begin() as c:
        c.execute(
            text(
                "DELETE FROM music_relation_details WHERE subject_id=:s "
                "AND object_id=:o AND role='label'"
            ),
            {"s": release["id"], "o": label["id"]},
        )
    label_edge = {"object_id": label["id"], "role": "label"}
    if include_nulls:
        label_edge.update(
            {"started_on": None, "ended_on": None, "source_text": None, "performance_role": None}
        )
    updated = run(
        s,
        "save",
        id=release["id"],
        revision=release["revision"],
        object={
            "relations": [
                {"object_id": recording["id"], "role": "recording"},
                label_edge,
                {"object_id": work["id"], "role": "work"},
            ]
        },
    )["item"]
    with db_engine.connect() as c:
        exists = c.scalar(
            text(
                "SELECT count(*) FROM music_relation_details WHERE subject_id=:s "
                "AND object_id=:o AND role='label'"
            ),
            {"s": release["id"], "o": label["id"]},
        )
    assert exists == 0
    label_after = next(r for r in updated["relations"] if r["role"] == "label")
    assert label_after["source_text"] is None and label_after["performance_role"] is None
    rec_after = next(r for r in updated["relations"] if r["role"] == "recording")
    assert rec_after["source_text"] == "keep evidence"
    assert updated["personal_notes"] == "preserve note"
    assert updated["rating"] == release["rating"] and updated["reviews"] == release["reviews"]


@pytest.mark.integration
def test_relation_details_omission_clear_and_unrepresentable_null_are_distinct(db_engine, tmp_path):
    s = service(db_engine, tmp_path)
    label = run(s, "save", object={"kind": "organization", "title": "Label details"})["item"]
    rec = run(s, "save", object={"kind": "recording", "title": "Recording details"})["item"]
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Details edition",
            "relations": [
                {"object_id": rec["id"], "role": "recording"},
                {"object_id": label["id"], "role": "label", "source_text": "original evidence"},
            ],
        },
    )["item"]

    def save(item, edge):
        return run(
            s,
            "save",
            id=item["id"],
            revision=item["revision"],
            object={"relations": [{"object_id": rec["id"], "role": "recording"}, edge]},
        )["item"]

    unchanged = save(release, {"object_id": label["id"], "role": "label"})
    assert (
        next(r for r in unchanged["relations"] if r["role"] == "label")["source_text"]
        == "original evidence"
    )
    with pytest.raises(ValueError, match="music.invalid_relation_details"):
        save(unchanged, {"object_id": label["id"], "role": "label", "source_text": None})
    cleared = save(unchanged, {"object_id": label["id"], "role": "label", "source_text": ""})
    assert next(r for r in cleared["relations"] if r["role"] == "label")["source_text"] == ""


@pytest.mark.integration
def test_track_relation_save_preserves_missing_detail_row(db_engine, tmp_path):
    s = service(db_engine, tmp_path)
    rec = run(s, "save", object={"kind": "recording", "title": "Track recording"})["item"]
    person = run(s, "save", object={"kind": "person", "title": "Track artist"})["item"]
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Track edition",
            "relations": [{"object_id": rec["id"], "role": "recording"}],
            "tracks": [
                {
                    "title": "Track",
                    "position": 1,
                    "relations": [{"object_id": person["id"], "role": "performer"}],
                }
            ],
        },
    )["item"]
    track = run(s, "detail", id=release["tracks"][0]["id"])["item"]
    with db_engine.begin() as c:
        c.execute(
            text("DELETE FROM music_relation_details WHERE subject_id=:id AND object_id=:o"),
            {"id": track["id"], "o": person["id"]},
        )
    updated = run(
        s,
        "track-save",
        id=track["id"],
        revision=track["revision"],
        track={
            "title": "Track",
            "position": 1,
            "relations": [
                {
                    "object_id": person["id"],
                    "role": "performer",
                    "source_text": None,
                    "performance_role": None,
                }
            ],
        },
    )["item"]
    assert updated["relations"][0]["source_text"] is None
    with db_engine.connect() as c:
        assert (
            c.scalar(
                text("SELECT count(*) FROM music_relation_details WHERE subject_id=:id"),
                {"id": track["id"]},
            )
            == 0
        )


@pytest.mark.integration
def test_missing_relation_detail_explicit_clear_or_conflict(db_engine, tmp_path):
    s = service(db_engine, tmp_path)
    label = run(s, "save", object={"kind": "organization", "title": "Missing detail label"})["item"]
    rec = run(s, "save", object={"kind": "recording", "title": "Missing detail audio"})["item"]
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Missing detail release",
            "relations": [
                {"object_id": rec["id"], "role": "recording"},
                {"object_id": label["id"], "role": "label"},
            ],
        },
    )["item"]
    with db_engine.begin() as c:
        c.execute(
            text("DELETE FROM music_relation_details WHERE subject_id=:id AND object_id=:label"),
            {"id": release["id"], "label": label["id"]},
        )

    def update(edge):
        return run(
            s,
            "save",
            id=release["id"],
            revision=release["revision"],
            object={"relations": [{"object_id": rec["id"], "role": "recording"}, edge]},
        )["item"]

    with pytest.raises(ValueError, match="music.invalid_relation_details"):
        update(
            {
                "object_id": label["id"],
                "role": "label",
                "source_text": None,
                "started_on": "2001-01-01",
            }
        )
    with db_engine.connect() as c:
        assert (
            c.scalar(
                text(
                    "SELECT count(*) FROM music_relation_details "
                    "WHERE subject_id=:id AND object_id=:label"
                ),
                {"id": release["id"], "label": label["id"]},
            )
            == 0
        )
    result = update({"object_id": label["id"], "role": "label", "source_text": ""})
    assert next(r for r in result["relations"] if r["role"] == "label")["source_text"] == ""


@pytest.mark.integration
async def test_gateway_relation_save_retains_missing_detail(db_engine, tmp_path):
    from shiros.memory_gateway import MemoryGateway

    s = service(db_engine, tmp_path)
    label = run(s, "save", object={"kind": "organization", "title": "Gateway label"})["item"]
    rec = run(s, "save", object={"kind": "recording", "title": "Gateway audio"})["item"]
    work = run(s, "save", object={"kind": "work", "title": "Gateway work"})["item"]
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Gateway release",
            "relations": [
                {"object_id": rec["id"], "role": "recording"},
                {"object_id": label["id"], "role": "label"},
            ],
        },
    )["item"]
    with db_engine.begin() as c:
        c.execute(
            text("DELETE FROM music_relation_details WHERE subject_id=:id AND object_id=:label"),
            {"id": release["id"], "label": label["id"]},
        )
    gateway = MemoryGateway(db_engine, s.actor, s.scope, "synthetic")
    result = await gateway.music_mutate(
        "save",
        {
            "id": str(release["id"]),
            "revision": release["revision"],
            "object": {
                "relations": [
                    {"object_id": str(rec["id"]), "role": "recording"},
                    {
                        "object_id": str(label["id"]),
                        "role": "label",
                        "source_text": None,
                        "performance_role": None,
                    },
                    {"object_id": str(work["id"]), "role": "work"},
                ]
            },
        },
    )
    edge = next(r for r in result["item"]["relations"] if r["role"] == "label")
    assert edge["source_text"] is None and edge["performance_role"] is None


@pytest.mark.integration
def test_recording_can_add_all_null_relation_without_losing_legacy_edges(db_engine, tmp_path):
    s = service(db_engine, tmp_path)
    artist = run(s, "save", object={"kind": "person", "title": "Legacy performer"})["item"]
    oldwork = run(s, "save", object={"kind": "work", "title": "Legacy collection"})["item"]
    newwork = run(s, "save", object={"kind": "work", "title": "New movement"})["item"]
    rec = run(
        s,
        "save",
        object={
            "kind": "recording",
            "title": "Legacy recording",
            "relations": [
                {"object_id": artist["id"], "role": "performer"},
                {"object_id": oldwork["id"], "role": "work"},
            ],
        },
    )["item"]
    with db_engine.begin() as c:
        c.execute(
            text("DELETE FROM music_relation_details WHERE subject_id=:id"), {"id": rec["id"]}
        )

    def edge(item, role):
        return {
            "object_id": item["id"],
            "role": role,
            "source_text": None,
            "performance_role": None,
            "started_on": None,
            "ended_on": None,
        }

    updated = run(
        s,
        "save",
        id=rec["id"],
        revision=rec["revision"],
        object={
            "title": "Corrected recording",
            "relations": [edge(artist, "performer"), edge(oldwork, "work"), edge(newwork, "work")],
        },
    )["item"]
    assert len(updated["relations"]) == 3
    assert all(
        row["source_text"] is None and row["performance_role"] is None
        for row in updated["relations"]
    )
    with db_engine.connect() as c:
        assert (
            c.scalar(
                text("SELECT count(*) FROM music_relation_details WHERE subject_id=:id"),
                {"id": rec["id"]},
            )
            == 0
        )
