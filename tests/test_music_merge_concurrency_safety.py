"""Whole-batch merge validation against the dedicated concurrency database."""

from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, text
from test_music import run, service
from test_music_lifecycle import add_history, album, commit, person, preview, recording, work

pytestmark = pytest.mark.integration


def protected_state(engine: Engine, scope: Any) -> dict[str, Any]:
    """Include provenance and events so preview cannot hide incidental writes."""
    assert engine.url.database and engine.url.database.endswith("_test")
    tables = (
        "music_object_records",
        "music_profiles",
        "music_relations",
        "music_relation_details",
        "music_tracks",
        "music_reviews",
        "music_review_deletions",
        "music_memberships",
        "music_listening_events",
        "music_playback_sources",
        "music_history",
        "music_lifecycle_redirects",
        "music_merge_operations",
        "music_catalog_assignments",
        "music_catalog_history",
        "entities",
        "sources",
        "events",
        "review_audit",
    )
    with engine.connect() as c:
        return {
            table: list(
                c.scalars(
                    text(
                        f"SELECT to_jsonb(t) FROM {table} t "
                        "WHERE scope_id=:s ORDER BY to_jsonb(t)::text"
                    ),
                    {"s": scope},
                )
            )
            for table in tables
        }


def protect_history(s: Any, source: dict[str, Any]) -> None:
    """Keep actual reviews, favourites and listening on a related Release."""
    if source["kind"] == "release":
        release = source
    else:
        if source["kind"] == "recording":
            audio = source
        else:
            audio = run(
                s,
                "save",
                object={
                    "kind": "recording",
                    "title": "Batch safety audio",
                    "relations": [
                        {
                            "object_id": source["id"],
                            "role": "work" if source["kind"] == "work" else "performer",
                        }
                    ],
                },
            )["item"]
        release = album(s, "Batch safety history", [audio])
    add_history(s, release)


def assert_rejected(
    s: Any, target: dict[str, Any], sources: list[dict[str, Any]], code: str
) -> None:
    before = protected_state(s.engine, s.scope)
    plan = preview(s, target, sources)
    assert plan["blocking"] is True
    assert any(row["code"] == code and row["blocking"] for row in plan["conflicts"])
    assert protected_state(s.engine, s.scope) == before
    # Input order must not change the plan or allow a formerly blocked batch.
    assert preview(s, target, list(reversed(sources)))["token"] == plan["token"]
    with pytest.raises(ValueError, match=code):
        commit(s, target, sources, plan["token"])
    assert protected_state(s.engine, s.scope) == before


@pytest.mark.parametrize("whole_batch_only", [False, True])
def test_merge_rejects_a_parent_work_cycle_after_the_complete_mapping(
    db_engine: Engine, tmp_path: Path, whole_batch_only: bool
) -> None:
    assert db_engine.url.database and db_engine.url.database.endswith("_test")
    s = service(db_engine, tmp_path)
    leaf = work(s, "Batch safety leaf", personal_notes="Keep leaf notes")
    middle = work(
        s,
        "Batch safety middle",
        personal_notes="Keep middle notes",
        relations=[{"object_id": leaf["id"], "role": "parent_work"}],
    )
    branch = work(
        s,
        "Batch safety branch",
        personal_notes="Keep branch notes",
        relations=[{"object_id": middle["id"], "role": "parent_work"}],
    )
    if whole_batch_only:
        target = work(s, "Batch safety survivor", personal_notes="Keep target notes")
        sources = [branch, leaf]
        # Each source alone is safe; only collapsing both ends closes the path.
        for source in sources:
            assert preview(s, target, [source])["blocking"] is False
    else:
        target, sources = branch, [leaf]
    protect_history(s, leaf)
    assert_rejected(s, target, sources, "music.work_cycle")


def test_merge_drops_a_collapsed_direct_parent_edge_without_a_false_cycle(
    db_engine: Engine, tmp_path: Path
) -> None:
    assert db_engine.url.database and db_engine.url.database.endswith("_test")
    s = service(db_engine, tmp_path)
    target = work(s, "Batch safety direct target", personal_notes="Keep target notes")
    parent = work(s, "Batch safety direct parent")
    child = work(
        s,
        "Batch safety direct child",
        relations=[{"object_id": parent["id"], "role": "parent_work"}],
    )
    plan = preview(s, target, [parent, child])
    assert plan["blocking"] is False
    result = commit(s, target, [parent, child], plan["token"])
    assert result["item"]["personal_notes"] == "Keep target notes"
    with db_engine.connect() as c:
        assert (
            c.scalar(
                text(
                    "SELECT count(*) FROM music_relations WHERE scope_id=:s AND role='parent_work'"
                ),
                {"s": s.scope},
            )
            == 0
        )


@pytest.mark.parametrize(
    ("kind", "first", "second", "code"),
    [
        ("person", {"country": "GB"}, {"country": "DE"}, "music.merge_identity_conflict"),
        (
            "release",
            {"barcode": "1234567890123"},
            {"barcode": "9999999999999"},
            "music.merge_release_identity_conflict",
        ),
        (
            "release",
            {"edition": "First pressing"},
            {"edition": "Revised pressing"},
            "music.merge_release_identity_conflict",
        ),
        (
            "recording",
            {"recorded_on": "1971-01-01"},
            {"recorded_on": "1999-12-31"},
            "music.merge_recording_identity_conflict",
        ),
        (
            "work",
            {"music_classes": ["classical"]},
            {"music_classes": ["jazz"]},
            "music.merge_class_mismatch",
        ),
        ("work", {}, {}, "music.merge_work_composer_conflict"),
    ],
    ids=["person-country", "release-barcode", "release-edition", "session", "classes", "composers"],
)
def test_merge_rejects_conflicting_sources_when_the_target_has_no_identity_facts(
    db_engine: Engine,
    tmp_path: Path,
    kind: str,
    first: dict[str, Any],
    second: dict[str, Any],
    code: str,
) -> None:
    assert db_engine.url.database and db_engine.url.database.endswith("_test")
    s = service(db_engine, tmp_path)
    audio = recording(s, "Batch safety pressing audio") if kind == "release" else None
    values = [{}, dict(first), dict(second)]
    if code == "music.merge_work_composer_conflict":
        for index in (1, 2):
            composer = person(s, f"Batch safety composer {index}")
            values[index]["relations"] = [{"object_id": composer["id"], "role": "composer"}]
    items = []
    for index, fields in enumerate(values):
        fields["personal_notes"] = f"Keep personal notes {index}"
        if kind == "release":
            assert audio is not None
            item = album(s, f"Batch safety pressing {index}", [audio], **fields)
        else:
            item = run(
                s,
                "save",
                object={"kind": kind, "title": f"Batch safety identity {index}", **fields},
            )["item"]
        items.append(item)
    target, *sources = items
    for source in sources:
        assert preview(s, target, [source])["blocking"] is False
    protect_history(s, sources[0])
    assert_rejected(s, target, sources, code)


def test_merge_still_adopts_compatible_identity_facts_from_multiple_sources(
    db_engine: Engine, tmp_path: Path
) -> None:
    assert db_engine.url.database and db_engine.url.database.endswith("_test")
    s = service(db_engine, tmp_path)
    target = person(s, "Batch safety plain person", personal_notes="Keep target notes")
    first = person(s, "Batch safety known country", country="GB")
    second = person(s, "Batch safety known date", country="GB", born_on="1971-01-01")
    protect_history(s, first)
    before = protected_state(s.engine, s.scope)
    plan = preview(s, target, [first, second])
    assert plan["blocking"] is False
    result = commit(s, target, [first, second], plan["token"])
    assert result["item"]["country"] == "GB"
    assert str(result["item"]["born_on"]) == "1971-01-01"
    assert result["item"]["personal_notes"] == "Keep target notes"
    after = protected_state(s.engine, s.scope)
    for table in ("music_reviews", "music_memberships", "music_listening_events"):
        assert after[table] == before[table]
