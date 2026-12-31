"""Regression coverage for bounded restoration of lost Track profile keys."""

import json
from pathlib import Path

import pytest
from sqlalchemy import Engine, text
from test_content_review import change_mode
from test_music import run, service

from shiros.content_reviewer import changed_fields
from shiros.domains.music import TRACK_EMPTY_PROFILE_RECOVERY, MusicService


def test_review_delta_distinguishes_missing_and_null() -> None:
    assert changed_fields({"profile_restore": {}}, {"profile_restore": {"born_on": None}}) == {
        "profile_restore": {"born_on": None}
    }
    assert changed_fields({"x": None}, {"x": None}) == {}


def fixture_track(engine: Engine, root: Path):
    s = service(engine, root)
    recording = run(s, "save", object={"kind": "recording", "title": "Recovery audio"})["item"]
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Recovery release",
            "relations": [{"object_id": recording["id"], "role": "recording"}],
            "tracks": [{"title": "Recovery track", "position": 1}],
        },
    )["item"]
    track = run(s, "detail", id=release["tracks"][0]["id"])["item"]
    # Generate immutable history normally, then simulate the old profile key loss.
    with engine.begin() as c:
        c.execute(
            text("UPDATE music_profiles SET data=data || CAST(:data AS jsonb) WHERE id=:id"),
            {"id": track["id"], "data": json.dumps(TRACK_EMPTY_PROFILE_RECOVERY)},
        )
    track = run(
        s,
        "track-save",
        id=track["id"],
        revision=track["revision"],
        track={"title": track["title"], "position": 1},
    )["item"]
    with engine.begin() as c:
        c.execute(
            text("UPDATE music_profiles SET data=data - CAST(:keys AS text[]) WHERE id=:id"),
            {"id": track["id"], "keys": list(TRACK_EMPTY_PROFILE_RECOVERY)},
        )
    track = run(
        s,
        "track-save",
        id=track["id"],
        revision=track["revision"],
        track={"title": track["title"], "position": 1},
    )["item"]
    return s, track, release


def request(track):
    return {
        "id": track["id"],
        "revision": track["revision"],
        "history_revision": 2,
        "profile_restore": dict(TRACK_EMPTY_PROFILE_RECOVERY),
        "reason": "Restore original empty profile fields",
        "confirm": True,
    }


def raw(engine, track):
    with engine.connect() as c:
        return c.scalar(text("SELECT data FROM music_profiles WHERE id=:id"), {"id": track["id"]})


@pytest.mark.integration
def test_restore_requires_evidence_permission_and_no_existing_key(
    db_engine: Engine, tmp_path: Path
):
    s, track, release = fixture_track(db_engine, tmp_path)
    before = raw(db_engine, track)
    payload = request(track)
    with pytest.raises(ValueError, match="revision_conflict"):
        run(s, "track-profile-restore", **{**payload, "revision": 1})
    with pytest.raises(ValueError, match="invalid_profile_restore"):
        run(s, "track-profile-restore", **{**payload, "profile_restore": {"roles": []}})
    with pytest.raises(ValueError, match="snapshot_mismatch"):
        run(s, "track-profile-restore", **{**payload, "history_revision": 1})
    reader = service(db_engine, tmp_path / "reader", role="reader")
    restricted = MusicService(db_engine, reader.actor, s.scope)
    with pytest.raises(PermissionError):
        run(restricted, "track-profile-restore", **payload)
    assert raw(db_engine, track) == before
    result = run(s, "track-profile-restore", **payload)
    assert result["history_revision"] == 2
    assert result["restored_profile_keys"] == sorted(TRACK_EMPTY_PROFILE_RECOVERY)
    assert result["item"]["revision"] == track["revision"] + 1
    assert raw(db_engine, track) == {**before, **TRACK_EMPTY_PROFILE_RECOVERY}
    assert run(s, "detail", id=release["id"])["item"]["revision"] == release["revision"] + 3
    with pytest.raises(ValueError, match="profile_restore_conflict"):
        run(s, "track-profile-restore", **{**payload, "revision": result["item"]["revision"]})


@pytest.mark.integration
def test_review_pending_rolls_back_restore(db_engine: Engine, tmp_path: Path, monkeypatch):
    s, track, _ = fixture_track(db_engine, tmp_path)
    before = raw(db_engine, track)
    seen = []

    def reject(c, old, proposed):
        seen.append((old, proposed))
        return {"reviewer": "synthetic", "verdict": "needs_human", "reason_code": "review"}

    change_mode(db_engine, s, "art", "local_ai")
    monkeypatch.setattr("shiros.content_review.local_review", reject)
    receipt = run(s, "track-profile-restore", **request(track))
    assert receipt["status"] == "pending"
    assert raw(db_engine, track) == before
    assert run(s, "detail", id=track["id"])["item"]["revision"] == track["revision"]
    assert seen[0][1]["profile_restore"] == TRACK_EMPTY_PROFILE_RECOVERY
    assert seen[0][0]["profile_restore"] == {}

@pytest.mark.integration
async def test_gateway_uses_authorized_restore_path(db_engine: Engine, tmp_path: Path):
    from shiros.memory_gateway import MemoryGateway

    s, track, _ = fixture_track(db_engine, tmp_path)
    before = raw(db_engine, track)
    gateway = MemoryGateway(db_engine, s.actor, s.scope, "synthetic")
    result = await gateway.music_mutate("track-profile-restore", request(track))
    assert result["restored_profile_keys"] == sorted(TRACK_EMPTY_PROFILE_RECOVERY)
    assert raw(db_engine, track) == {**before, **TRACK_EMPTY_PROFILE_RECOVERY}
