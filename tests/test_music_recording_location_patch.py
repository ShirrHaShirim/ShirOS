"""Recording patches must preserve the typed location, including SQL NULL."""

import json
from pathlib import Path

import pytest
from sqlalchemy import Engine, text
from test_music import run, service


@pytest.mark.integration
@pytest.mark.parametrize("location", [None, "", "Synthetic Hall"])
@pytest.mark.parametrize("conflicting_profile", [False, True])
def test_recording_location_patch_preserves_typed_value_and_related_data(
    db_engine: Engine, tmp_path: Path, location: str | None, conflicting_profile: bool
) -> None:
    s = service(db_engine, tmp_path)
    work = run(s, "save", object={"kind": "work", "title": "Location work"})["item"]
    rec = run(
        s,
        "save",
        object={
            "kind": "recording",
            "title": "Before",
            "relations": [{"object_id": work["id"], "role": "work", "source_text": "evidence"}],
        },
    )["item"]
    rec = run(
        s,
        "review-history-add",
        id=rec["id"],
        revision=rec["revision"],
        rating=5,
        comment="retain",
        historical_date="2026-01-01",
    )["item"]
    with db_engine.begin() as c:
        c.execute(
            text(
                "UPDATE music_recordings SET location=:location, "
                "recorded_on='2001-02-03' WHERE id=:id"
            ),
            {"id": rec["id"], "location": location},
        )
        if conflicting_profile:
            c.execute(
                text("UPDATE music_profiles SET data=data || CAST(:extra AS jsonb) WHERE id=:id"),
                {
                    "id": rec["id"],
                    "extra": json.dumps(
                        {"location": "stale profile", "recorded_on": "1999-01-01", "legacy": None}
                    ),
                },
            )
        profile = c.scalar(text("SELECT data FROM music_profiles WHERE id=:id"), {"id": rec["id"]})
    updated = run(s, "save", id=rec["id"], revision=rec["revision"], object={"title": "After"})[
        "item"
    ]
    with db_engine.connect() as c:
        row = c.execute(
            text("SELECT location, recorded_on FROM music_recordings WHERE id=:id"),
            {"id": rec["id"]},
        ).one()
        assert row.location == location
        assert str(row.recorded_on) == "2001-02-03"
        assert (
            c.scalar(text("SELECT data FROM music_profiles WHERE id=:id"), {"id": rec["id"]})
            == profile
        )
    assert updated["relations"] == rec["relations"]
    assert updated["reviews"] == rec["reviews"]
    assert updated["rating"] == rec["rating"]


@pytest.mark.integration
@pytest.mark.parametrize("location", [None, "", "New Hall"])
def test_recording_location_explicit_value_is_written(
    db_engine: Engine, tmp_path: Path, location: str | None
) -> None:
    s = service(db_engine, tmp_path)
    rec = run(s, "save", object={"kind": "recording", "title": "Explicit", "location": "Old Hall"})[
        "item"
    ]
    run(s, "save", id=rec["id"], revision=rec["revision"], object={"location": location})
    with db_engine.connect() as c:
        assert (
            c.scalar(text("SELECT location FROM music_recordings WHERE id=:id"), {"id": rec["id"]})
            == location
        )
