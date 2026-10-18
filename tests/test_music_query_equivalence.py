"""Seeded traversals answer exactly what the library-wide views answer.

The recursive views (music_work_paths, music_effective_genres) cannot receive a
predicate, so the read paths walk from the ids they already know. These references
are written against the views themselves, which keeps both definitions honest.
"""

from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, event, text
from test_music import service

from shiros.domains import music_browse, music_classes, music_graph, music_lifecycle, music_profiles
from shiros.domains.music import MusicRequest

pytestmark = pytest.mark.integration

# The reference for WorkCoverage.leaves: the deepest works of :work are the works
# that reach it, without the ones that still have children and without empty folders.
REFERENCE_LEAVES = (
    "SELECT DISTINCT path.entity_id FROM music_work_paths path "
    "JOIN music_objects o ON o.id=path.entity_id AND o.scope_id=path.scope_id "
    "AND o.kind='work' "
    "WHERE path.scope_id=:s AND path.work_id=:work "
    "AND NOT EXISTS(SELECT 1 FROM music_relations child WHERE child.scope_id=:s "
    "AND child.object_id=path.entity_id AND child.role='parent_work') "
    "AND coalesce((SELECT data->>'work_form' FROM music_profiles WHERE "
    "id=path.entity_id AND scope_id=:s),'')<>'folder'"
)


def run(s: Any, action: str, **data: Any) -> dict[str, Any]:
    return s.run(action, MusicRequest.model_validate(data))


def fixture(s: Any) -> dict[str, str]:
    """One album, two parts, a movement, three recordings, a release, a stray work."""
    run(s, "taxonomy-seed")
    composer = run(s, "save", object={"kind": "person", "title": "Reference composer"})["item"]
    album = run(
        s,
        "save",
        object={
            "kind": "work",
            "title": "Reference album",
            "work_form": "album",
            "relations": [{"object_id": composer["id"], "role": "composer"}],
        },
    )["item"]
    first = run(
        s,
        "save",
        object={
            "kind": "work",
            "title": "Reference first part",
            "music_classes": ["classical"],
            "relations": [
                {"object_id": composer["id"], "role": "composer"},
                {"object_id": album["id"], "role": "parent_work"},
            ],
        },
    )["item"]
    second = run(
        s,
        "save",
        object={
            "kind": "work",
            "title": "Reference second part",
            "music_classes": ["jazz"],
            "relations": [
                {"object_id": composer["id"], "role": "composer"},
                {"object_id": album["id"], "role": "parent_work"},
            ],
        },
    )["item"]
    movement = run(
        s,
        "save",
        object={
            "kind": "work",
            "title": "Reference movement",
            "relations": [
                {"object_id": composer["id"], "role": "composer"},
                {"object_id": first["id"], "role": "parent_work"},
            ],
        },
    )["item"]
    stray = run(
        s,
        "save",
        object={
            "kind": "work",
            "title": "Reference stray work",
            "music_classes": ["rock"],
            "relations": [{"object_id": composer["id"], "role": "composer"}],
        },
    )["item"]
    recordings = {}
    for name, work in (("part", first), ("movement", movement), ("sibling", second)):
        recordings[name] = run(
            s,
            "save",
            object={
                "kind": "recording",
                "title": "Reference recording " + name,
                "relations": [
                    {"object_id": work["id"], "role": "work"},
                    {"object_id": composer["id"], "role": "composer"},
                ],
            },
        )["item"]
    release = run(
        s,
        "save",
        object={
            "kind": "release",
            "title": "Reference release",
            "relations": [{"object_id": recordings["part"]["id"], "role": "recording"}],
        },
    )["item"]
    return {
        "composer": composer["id"],
        "work_album": album["id"],
        "work_part": first["id"],
        "work_sibling": second["id"],
        "work_movement": movement["id"],
        "work_stray": stray["id"],
        "recording_part": recordings["part"]["id"],
        "recording_movement": recordings["movement"]["id"],
        "recording_sibling": recordings["sibling"]["id"],
        "release": release["id"],
    }


def reference_leaves(c: Any, scope: Any, work: str) -> set[str]:
    return {row[0] for row in c.execute(text(REFERENCE_LEAVES), {"s": scope, "work": work})}


def test_listening_attribution_matches_full_view_with_repeated_and_archived_events(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    ids = fixture(s)
    for index, identifier in enumerate(
        [ids["release"], ids["recording_part"], ids["recording_part"]]
    ):
        item = run(s, "detail", id=identifier)["item"]
        run(
            s,
            "listen",
            id=identifier,
            revision=item["revision"],
            started_at=f"2026-10-0{index + 1}T12:00:00+08:00",
            actual_seconds=60,
        )

    reference = (
        "WITH RECURSIVE " + music_lifecycle.CANONICAL_WALK + ", owners AS ("
        "SELECT w.event_id,w.current_id AS owner_id FROM resolved w UNION "
        "SELECT w.event_id,p.work_id FROM resolved w JOIN music_work_paths p "
        "ON p.entity_id=w.current_id AND p.scope_id=:s UNION "
        "SELECT w.event_id,r.object_id FROM resolved w JOIN music_relations r "
        "ON r.subject_id=w.current_id AND r.scope_id=:s "
        "WHERE r.role IN ('performer','singer','conductor','ensemble')) "
        "SELECT o.id,o.title,o.kind,count(DISTINCT a.event_id) AS events "
        "FROM owners a JOIN music_objects o ON o.id=a.owner_id "
        "AND o.scope_id=:s GROUP BY o.id,o.title,o.kind "
        "ORDER BY events DESC,o.title LIMIT 100"
    )
    for archived in (False, True):
        if archived:
            with db_engine.begin() as c:
                c.execute(
                    text("UPDATE music_object_records SET archived=true WHERE id=:id"),
                    {"id": ids["recording_part"]},
                )
        with db_engine.connect() as c:
            expected = [dict(row) for row in c.execute(text(reference), {"s": s.scope}).mappings()]
        actual = run(s, "listening")
        assert actual["entities"] == expected
        assert sum(row["events"] for row in actual["daily"]) == 3


def credited_works(c: Any, scope: Any, recording: str) -> list[str]:
    return [
        row[0]
        for row in c.execute(
            text(
                "SELECT object_id FROM music_relations WHERE scope_id=:s "
                "AND subject_id=:r AND role='work'"
            ),
            {"s": scope, "r": recording},
        )
    ]


def test_coverage_matches_the_view_reference(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    ids = fixture(s)
    works = [ids[name] for name in ("work_album", "work_part", "work_sibling", "work_movement")]
    works.append(ids["work_stray"])
    with db_engine.connect() as c:
        coverage = music_browse.WorkCoverage(c, s.scope)
        for work in works:
            assert coverage.leaves(work) == reference_leaves(c, s.scope, work), work
        for name in ("recording_part", "recording_movement", "recording_sibling"):
            recording = ids[name]
            expected = set().union(
                *(
                    reference_leaves(c, s.scope, work)
                    for work in credited_works(c, s.scope, recording)
                )
            )
            assert coverage.recorded_leaves(recording) == expected, name
        # A recording credited to the first part covers the movement, not its sibling.
        assert coverage.recorded_leaves(ids["recording_part"]) == {ids["work_movement"]}
        assert set(coverage.complete_recordings(ids["work_part"])) == {
            ids["recording_part"],
            ids["recording_movement"],
        }
        assert set(coverage.complete_recordings(ids["work_album"])) == set()
        assert set(coverage.child_range(ids["work_album"], ids["recording_part"])) == {
            ids["work_part"]
        }
        assert coverage.complete_works(ids["recording_part"]) == {
            ids["work_part"],
            ids["work_movement"],
        }
        assert set(coverage.display_works(ids["recording_part"])) == {ids["work_album"]}
        assert coverage.album_parents(ids["work_movement"]) == {ids["work_album"]}


def test_archive_semantics_survive_the_seeded_walk(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    ids = fixture(s)
    with db_engine.connect() as c:
        assert music_classes.effective(c, s.scope, [ids["work_movement"]]) == {"classical"}
    with db_engine.begin() as c:
        c.execute(
            text("UPDATE music_object_records SET archived=true WHERE id=:id"),
            {"id": ids["work_part"]},
        )
    with db_engine.connect() as c:
        coverage = music_browse.WorkCoverage(c, s.scope)
        assert coverage.leaves(ids["work_album"]) == {ids["work_sibling"]}
        assert coverage.leaves(ids["work_album"]) == reference_leaves(c, s.scope, ids["work_album"])
        # The archived work keeps its rows but leaves every traversal.
        assert coverage.recorded_leaves(ids["recording_part"]) == set()
        assert music_classes.effective(c, s.scope, [ids["work_movement"]]) == set()


def test_seeded_walk_visits_only_reachable_objects(db_engine: Engine, tmp_path: Path) -> None:
    """Two branches: seeding at one must never enumerate the other."""
    s = service(db_engine, tmp_path)
    ids = fixture(s)
    with db_engine.connect() as c:
        reachable = {
            row[0]
            for row in c.execute(
                text(
                    "WITH RECURSIVE "
                    + music_graph.edges()
                    + ", "
                    + music_graph.one_reach("CAST(:id AS uuid)")
                    + " SELECT reach.node_id FROM reach"
                ),
                {"s": s.scope, "id": ids["work_sibling"]},
            )
        }
        assert reachable == {ids["work_sibling"], ids["work_album"]}
        assert ids["work_stray"] not in reachable
        assert ids["work_part"] not in reachable
        assert ids["release"] not in reachable


def test_profile_sections_root_works_match_the_view(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    ids = fixture(s)
    with db_engine.connect() as c:
        expected = {
            row[0]
            for row in c.execute(
                text(
                    "SELECT DISTINCT path.work_id FROM music_work_paths path "
                    "JOIN music_relations credit ON credit.subject_id=path.entity_id "
                    "AND credit.scope_id=:s AND credit.object_id=:profile "
                    "AND credit.role IN ('composer','arranger','publisher') "
                    "JOIN music_objects subject ON subject.id=credit.subject_id "
                    "AND subject.scope_id=:s AND subject.kind='work' "
                    "WHERE path.scope_id=:s AND NOT EXISTS("
                    "SELECT 1 FROM music_relations parent WHERE parent.subject_id=path.work_id "
                    "AND parent.scope_id=:s AND parent.role='parent_work')"
                ),
                {"s": s.scope, "profile": ids["composer"]},
            )
        }
        sections = {
            row["section"]: row["total"]
            for row in music_profiles.sections(c, s.scope, ids["composer"], True)
        }
        plain = {
            row["section"]: row["total"]
            for row in music_profiles.sections(c, s.scope, ids["composer"], False)
        }
        assert sections["work"] == len(expected)
        assert set(sections) == set(plain)
        assert sections["recording"] == plain["recording"] == 3
        assert ids["work_album"] in expected
        assert ids["work_part"] not in expected


def test_read_paths_never_scan_the_library_views(db_engine: Engine, tmp_path: Path) -> None:
    """Every changed read path stays seeded instead of walking the whole library."""
    s = service(db_engine, tmp_path)
    ids = fixture(s)
    statements: list[str] = []

    def capture(conn: Any, cursor: Any, statement: str, params: Any, context: Any, many: bool):
        statements.append(statement)

    for classical in (True, False):
        seeded = music_profiles.vocal_class_condition(classical, seeded=True)
        assert "WITH RECURSIVE" in seeded
        assert "music_work_paths" not in seeded
    # The people list filters the whole library, where one materialized view pass
    # beats a per-credit walk, so that one condition keeps the view on purpose.
    filter_condition = music_profiles.identity_condition(
        s.scope, [music_profiles.identity_id(s.scope, "歌手")]
    )
    assert "music_work_paths" in filter_condition
    assert "WITH RECURSIVE" not in filter_condition
    with db_engine.connect() as c:
        event.listen(db_engine, "before_cursor_execute", capture)
        try:
            music_classes.effective(c, s.scope, [ids["work_album"]])
            music_profiles.sections(c, s.scope, ids["composer"], True)
            music_profiles.identities(c, s.scope, {"id": ids["composer"], "kind": "person"})
            coverage = music_browse.WorkCoverage(c, s.scope)
            coverage.complete_recordings(ids["work_part"])
            coverage.release_range(ids["release"], ids["work_part"], ids["recording_part"])
        finally:
            event.remove(db_engine, "before_cursor_execute", capture)
    assert statements
    assert [
        statement
        for statement in statements
        if "music_work_paths" in statement or "music_effective_genres" in statement
    ] == []
