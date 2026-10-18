"""A merge may not absorb a record that is provably a different entity.

Only the survivor's own values survive, so a disagreement a merge would hide has to
block it: two sessions or two pressings are not duplicates. The old-id mapping is
resolved through every hop, because a survivor can itself be merged later.
"""

from pathlib import Path
from typing import Any, cast
from uuid import uuid4

import pytest
from sqlalchemy import Engine, text
from test_music import run, service
from test_music_lifecycle import album, commit, person, preview, recording, work

from shiros.domains import music_lifecycle


def blocked(s: Any, target: dict[str, Any], sources: list[dict[str, Any]], code: str) -> None:
    """The preview reports one identity conflict and the commit refuses to apply it."""
    plan = preview(s, target, sources)
    assert plan["blocking"] is True
    assert any(item["code"] == code for item in plan["conflicts"]), [
        item["code"] for item in plan["conflicts"]
    ]
    with pytest.raises(ValueError, match=code):
        commit(s, target, sources, plan["token"])


def saved(s: Any, **fields: Any) -> dict[str, Any]:
    return cast(dict[str, Any], run(s, "save", object=fields)["item"])


def item_of(result: dict[str, Any]) -> dict[str, Any]:
    return cast(dict[str, Any], result["item"])


@pytest.mark.integration
def test_recordings_with_a_different_session_or_venue_do_not_merge(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    master = saved(
        s,
        kind="recording",
        title="Identity master",
        recorded_on="1971-01-01",
        location="Studio One",
    )
    other = saved(
        s,
        kind="recording",
        title="Identity other session",
        recorded_on="1999-12-31",
        location="Hall Two",
    )
    blocked(s, master, [other], "music.merge_recording_identity_conflict")
    # A different venue on another day is the same evidence, and so is another venue.
    same_day = saved(
        s,
        kind="recording",
        title="Identity same day",
        recorded_on="1971-01-01",
        location="Hall Two",
    )
    blocked(s, master, [same_day], "music.merge_recording_identity_conflict")
    # One session recorded twice is the same recording.
    twin = saved(
        s,
        kind="recording",
        title="Identity twin",
        recorded_on="1971-01-01",
        location="Studio One",
    )
    plan = preview(s, master, [twin])
    assert plan["blocking"] is False
    commit(s, master, [twin], plan["token"])
    # A fact only one side declares still nothing to disagree with, so it is adopted.
    plain = recording(s, "Identity plain")
    dated = saved(
        s,
        kind="recording",
        title="Identity dated",
        recorded_on="1971-01-01",
        location="Studio One",
    )
    plan = preview(s, plain, [dated])
    assert plan["blocking"] is False
    result = commit(s, plain, [dated], plan["token"])
    survivor = item_of(result)
    assert str(survivor["recorded_on"]) == "1971-01-01"
    assert survivor["location"] == "Studio One"


@pytest.mark.integration
def test_releases_with_a_different_pressing_do_not_merge(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    audio = recording(s, "Identity release audio")
    first = album(
        s,
        "Identity release first",
        [audio],
        catalogue="ABC-001",
        barcode="1234567890123",
        medium="CD",
    )
    second = album(
        s,
        "Identity release second",
        [audio],
        catalogue="XYZ-999",
        barcode="9999999999999",
        medium="LP",
    )
    blocked(s, first, [second], "music.merge_release_identity_conflict")
    # A different medium or edition alone is a different release.
    reissued = album(
        s,
        "Identity release reissued",
        [audio],
        catalogue="ABC-001",
        barcode="1234567890123",
        medium="LP",
    )
    blocked(s, first, [reissued], "music.merge_release_identity_conflict")
    # A fact only one side declares cannot disagree, so it is adopted instead.
    plain = album(
        s,
        "Identity release plain",
        [audio],
        catalogue="ABC-001",
        barcode="1234567890123",
        medium="CD",
    )
    assert preview(s, plain, [first])["blocking"] is False
    remastered = album(
        s,
        "Identity release remastered",
        [audio],
        catalogue="ABC-001",
        barcode="1234567890123",
        medium="CD",
        edition="Remastered",
    )
    other_edition = album(
        s,
        "Identity release original edition",
        [audio],
        catalogue="ABC-001",
        barcode="1234567890123",
        medium="CD",
        edition="Original",
    )
    blocked(s, remastered, [other_edition], "music.merge_release_identity_conflict")
    # The release date is the same kind of evidence when both sides declare one.
    dated = album(
        s,
        "Identity release dated",
        [audio],
        catalogue="ABC-001",
        barcode="1234567890123",
        medium="CD",
        released_on="1971-03-01",
    )
    redated = album(
        s,
        "Identity release redated",
        [audio],
        catalogue="ABC-001",
        barcode="1234567890123",
        medium="CD",
        released_on="1999-12-31",
    )
    blocked(s, dated, [redated], "music.merge_release_identity_conflict")
    # …while a release that declares none adopts the date it is missing.
    assert preview(s, first, [redated])["blocking"] is False
    # A release that declares nothing disagrees with nothing, so it still merges.
    bare = album(s, "Identity release bare", [audio])
    plan = preview(s, first, [bare])
    assert plan["blocking"] is False
    result = commit(s, first, [bare], plan["token"])
    assert item_of(result)["catalogue"] == "ABC-001"


@pytest.mark.integration
def test_works_with_disjoint_composers_do_not_merge(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    first = person(s, "Identity composer first")
    second = person(s, "Identity composer second")
    left = work(s, "Identity work left", relations=[{"object_id": first["id"], "role": "composer"}])
    right = work(
        s, "Identity work right", relations=[{"object_id": second["id"], "role": "composer"}]
    )
    blocked(s, left, [right], "music.merge_work_composer_conflict")
    # A shared composer is the same Work, and the extra credit survives the merge.
    shared = work(
        s,
        "Identity work shared",
        relations=[
            {"object_id": first["id"], "role": "composer"},
            {"object_id": second["id"], "role": "composer"},
        ],
    )
    plan = preview(s, left, [shared])
    assert plan["blocking"] is False
    result = commit(s, left, [shared], plan["token"])
    contributors = cast(list[dict[str, Any]], item_of(result)["contributors"])
    composers = {row["id"] for row in contributors if row["kind"] == "person"}
    assert {first["id"], second["id"]} <= composers
    # An uncredited duplicate has nothing to disagree with.
    silent = work(s, "Identity work uncredited")
    assert preview(s, left, [silent])["blocking"] is False


@pytest.mark.integration
def test_work_classes_compare_the_list_and_the_legacy_scalar_together(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    classical = work(s, "Identity classical work", music_classes=["classical"])
    jazz = work(s, "Identity jazz work", music_classes=["jazz"])
    blocked(s, classical, [jazz], "music.merge_class_mismatch")
    # The list and the legacy scalar are one declaration, so these agree either way.
    scalar = work(s, "Identity scalar classical", music_class="classical")
    assert preview(s, classical, [scalar])["blocking"] is False
    scalar_jazz = work(s, "Identity scalar jazz", music_class="jazz")
    blocked(s, classical, [scalar_jazz], "music.merge_class_mismatch")


@pytest.mark.integration
def test_an_id_superseded_twice_resolves_to_the_final_record(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    first = recording(s, "Identity chain first")
    second = recording(s, "Identity chain second")
    final = recording(s, "Identity chain final")
    for target, source in ((second, first), (final, second)):
        plan = preview(s, target, [source])
        assert plan["blocking"] is False
        commit(s, target, [source], plan["token"])
    resolved = item_of(run(s, "detail", id=first["id"]))
    assert resolved["id"] == final["id"]
    payload = cast(dict[str, Any], resolved["lifecycle_redirect"])
    # The caller's own mapping is still reported as it was written.
    assert payload["old_id"] == first["id"]
    assert payload["target_id"] == second["id"]
    assert payload["action"] == "merged"
    # …and the id that is actually live is resolved through the chain.
    assert payload["final_id"] == final["id"]
    assert payload["depth"] == 1
    with db_engine.connect() as c:
        mapping = music_lifecycle.redirect(c, s.scope, first["id"])
        assert mapping is not None
        assert mapping["final_id"] == final["id"]
        assert mapping["chain"] == [second["id"]]
        assert mapping["cycle"] is False
        assert music_lifecycle.redirect(c, s.scope, final["id"]) is None
        assert music_lifecycle.redirect(c, s.scope, uuid4()) is None


@pytest.mark.integration
def test_a_redirect_loop_is_reported_instead_of_followed(db_engine: Engine, tmp_path: Path) -> None:
    """The merge path cannot write a loop, so the mapping is corrupted by hand."""
    s = service(db_engine, tmp_path)
    left = recording(s, "Identity loop left")
    right = recording(s, "Identity loop right")
    with db_engine.begin() as c:
        source = c.scalar(text("SELECT id FROM sources WHERE scope_id=:s LIMIT 1"), {"s": s.scope})
        for old, target in ((left["id"], right["id"]), (right["id"], left["id"])):
            c.execute(
                text(
                    "INSERT INTO music_lifecycle_redirects(old_id,scope_id,kind,action,"
                    "target_id,source_id,reason,snapshot) VALUES (:old,:s,'recording',"
                    "'merged',:target,:source,:reason,CAST(:snapshot AS jsonb))"
                ),
                {
                    "old": old,
                    "s": s.scope,
                    "target": target,
                    "source": source,
                    "reason": "Synthetic redirect loop",
                    "snapshot": "{}",
                },
            )
    with db_engine.connect() as c:
        mapping = music_lifecycle.redirect(c, s.scope, left["id"])
    assert mapping is not None
    assert mapping["cycle"] is True
    assert mapping["final_id"] is None
    assert mapping["depth"] >= 1
