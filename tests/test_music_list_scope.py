"""The list branch's seeded walks must reproduce the music_work_paths views.

``action == "list"`` used to answer every scoped question by enumerating
``music_work_paths`` (and ``music_effective_genres``) for the whole library.
Those predicates are now seeded walks, so each one is checked here against the
view expression it replaced, on one fixture that exercises every edge kind.
"""

from pathlib import Path
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import Connection, Engine, text
from test_music import run, service
from test_music_recording_units import credit, save

from shiros.domains import music_list, music_profiles


def _objects(c: Connection, scope: UUID) -> list[UUID]:
    return [
        row[0]
        for row in c.execute(
            text("SELECT id FROM music_objects WHERE scope_id=:s ORDER BY id"), {"s": scope}
        )
    ]


def _pairs(c: Connection, scope: UUID) -> set[tuple[UUID, UUID]]:
    """Every (entity, work) pair the view publishes, read from the view itself."""

    return {
        (row[0], row[1])
        for row in c.execute(
            text("SELECT entity_id,work_id FROM music_work_paths WHERE scope_id=:s"),
            {"s": scope},
        )
    }


def _fixture(s: Any) -> dict[str, Any]:
    """A centred graph: nested works, a release/track/recording chain, and trees."""

    genre = run(s, "taxonomy-save", namespace="genre", name="Equivalence Genre")["node"]
    subgenre = run(
        s, "taxonomy-save", namespace="genre", name="Equivalence Subgenre", parent_id=genre["id"]
    )["node"]
    tag = run(s, "taxonomy-save", name="Equivalence Tag")["node"]
    subtag = run(s, "taxonomy-save", name="Equivalence Subtopic", parent_id=tag["id"])["node"]
    author = save(s, "person", "Equivalence Author")
    cycle = save(
        s,
        "work",
        "Equivalence Cycle",
        genre_ids=[genre["id"]],
        tag_ids=[tag["id"]],
        relations=[credit(author, "composer")],
    )
    middle = save(
        s,
        "work",
        "Equivalence Middle",
        relations=[credit(cycle, "parent_work"), credit(author, "composer")],
    )
    leaf = save(
        s,
        "work",
        "Equivalence Leaf",
        genre_ids=[subgenre["id"]],
        tag_ids=[subtag["id"]],
        relations=[credit(middle, "parent_work"), credit(author, "composer")],
    )
    recording = save(s, "recording", "Equivalence Recording", [credit(leaf, "work")])
    movement = save(
        s,
        "recording",
        "Equivalence Movement",
        [credit(recording, "parent_recording"), credit(middle, "work")],
    )
    # The parent work is reached from the release through its own track credit, so
    # only a real walk links the child work's track back to the parent work.
    release = save(
        s,
        "release",
        "Equivalence Release",
        relations=[credit(recording, "recording")],
        tracks=[
            {"title": "Equivalence Overture", "position": 1, "relations": [credit(cycle, "work")]},
            {"title": "Equivalence Finale", "position": 2, "relations": [credit(middle, "work")]},
        ],
    )
    save(s, "release", "Equivalence Issue", [credit(recording, "recording")])
    return {
        "author": author,
        "cycle": cycle,
        "leaf": leaf,
        "middle": middle,
        "release": release,
        "recording": recording,
        "movement": movement,
        "genre": genre,
        "subgenre": subgenre,
        "tag": tag,
        "subtag": subtag,
    }


@pytest.mark.integration
def test_seeded_walks_equal_the_view_for_every_object(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    _fixture(s)
    with db_engine.connect() as c:
        pairs = _pairs(c, s.scope)
        assert pairs, "fixture must produce reachable works"
        for identifier in _objects(c, s.scope):
            assert set(music_list.forward(c, s.scope, [identifier], kinds=("work",))) == {
                work for entity, work in pairs if entity == identifier
            }, f"forward mismatch for {identifier}"
        for work in {work for _, work in pairs}:
            assert set(music_list.backward(c, s.scope, [work])) == {
                entity for entity, reached in pairs if reached == work
            }, f"backward mismatch for {work}"


def _view_ids(
    c: Connection,
    scope: UUID,
    prefix: str,
    sql: str,
    kinds: tuple[str, ...] | None = None,
    **params: object,
) -> set[UUID]:
    """The view expression the branch replaced, plus the branch's own kind filter."""

    if kinds:
        sql += " AND o.kind=ANY(:kinds)"
    return {
        row[0]
        for row in c.execute(
            text(prefix + "SELECT o.id " + sql),
            {"s": scope, "kinds": list(kinds or ()), **params},
        )
    }


def _listed(s: Any, engine: Engine, payload: dict[str, Any], expected: set[UUID]) -> None:
    result = run(s, "list", limit=100, **payload)
    assert {item["id"] for item in result["items"]} == expected
    assert result["total"] == len(expected)


@pytest.mark.integration
def test_list_scoped_filters_match_the_view_predicates(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    ids = _fixture(s)
    root_only = (
        " FROM music_objects o WHERE o.scope_id=:s AND o.kind='work' AND NOT EXISTS("
        "SELECT 1 FROM music_relations parent WHERE parent.subject_id=o.id "
        "AND parent.scope_id=:s AND parent.role='parent_work')"
    )
    profile_prefix = music_profiles.PROFILE_CTE.replace(":profile", ":profile_param")
    person_prefix = music_profiles.PROFILE_CTE.replace(":profile", ":filter_person")
    with db_engine.connect() as c:
        _listed(
            s,
            db_engine,
            {"kind": "work", "work_id": ids["leaf"]["id"]},
            _view_ids(
                c,
                s.scope,
                "",
                "FROM music_objects o WHERE o.scope_id=:s AND EXISTS("
                "SELECT 1 FROM music_work_paths p WHERE p.entity_id=o.id "
                "AND p.scope_id=:s AND p.work_id=:work)",
                kinds=("work",),
                work=ids["leaf"]["id"],
            ),
        )
        _listed(
            s,
            db_engine,
            {
                "kind": "work",
                "root_works": True,
                "profile_id": ids["author"]["id"],
                "profile_section": "work",
            },
            _view_ids(
                c,
                s.scope,
                profile_prefix,
                root_only + " AND o.id IN (SELECT p.work_id FROM music_work_paths p "
                "JOIN profile_items i ON p.entity_id=i.id "
                "WHERE p.scope_id=:s AND i.section='work')",
                profile_param=ids["author"]["id"],
                section="work",
            ),
        )
        _listed(
            s,
            db_engine,
            {"kind": "work", "root_works": True, "person_id": ids["author"]["id"]},
            _view_ids(
                c,
                s.scope,
                person_prefix,
                root_only + " AND o.id IN (SELECT path.work_id FROM music_work_paths path "
                "JOIN profile_items i ON i.id=path.entity_id "
                "WHERE path.scope_id=:s AND i.section='work')",
                filter_person=ids["author"]["id"],
            ),
        )
        tree = (
            "WITH RECURSIVE tree AS (SELECT id FROM music_taxonomy WHERE id=:node "
            "AND scope_id=:s AND NOT deleted UNION SELECT n.id FROM music_taxonomy n "
            "JOIN tree t ON n.parent_id=t.id WHERE n.scope_id=:s AND NOT n.deleted) "
            "SELECT id FROM tree"
        )
        _listed(
            s,
            db_engine,
            {"kind": "release", "genre_id": ids["genre"]["id"]},
            _view_ids(
                c,
                s.scope,
                "",
                "FROM music_objects o WHERE o.scope_id=:s AND EXISTS("
                "SELECT 1 FROM music_effective_genres l WHERE l.object_id=o.id "
                f"AND l.scope_id=:s AND l.node_id IN ({tree}))",
                kinds=("release",),
                node=ids["genre"]["id"],
            ),
        )
        _listed(
            s,
            db_engine,
            {"kind": "work", "root_works": True, "genre_id": ids["subgenre"]["id"]},
            _view_ids(
                c,
                s.scope,
                "",
                root_only + " AND EXISTS(SELECT 1 FROM music_effective_genres l WHERE ("
                "l.object_id=o.id OR l.object_id IN (SELECT path.entity_id "
                "FROM music_work_paths path JOIN music_objects child "
                "ON child.id=path.entity_id AND child.scope_id=path.scope_id "
                "WHERE path.scope_id=:s AND path.work_id=o.id AND child.kind='work')) "
                f"AND l.scope_id=:s AND l.node_id IN ({tree}))",
                node=ids["subgenre"]["id"],
            ),
        )
        _listed(
            s,
            db_engine,
            {"kind": "release", "tag_id": ids["tag"]["id"]},
            _view_ids(
                c,
                s.scope,
                "",
                "FROM music_objects o WHERE o.scope_id=:s AND EXISTS("
                "SELECT 1 FROM music_taxonomy_links l WHERE l.object_id=o.id "
                f"AND l.scope_id=:s AND l.node_id IN ({tree}))",
                kinds=("release",),
                node=ids["tag"]["id"],
            ),
        )
        _listed(
            s,
            db_engine,
            {"kind": "work", "root_works": True, "tag_id": ids["subtag"]["id"]},
            _view_ids(
                c,
                s.scope,
                "",
                root_only + " AND EXISTS(SELECT 1 FROM music_taxonomy_links l WHERE ("
                "l.object_id=o.id OR l.object_id IN (SELECT path.entity_id "
                "FROM music_work_paths path JOIN music_objects child "
                "ON child.id=path.entity_id AND child.scope_id=path.scope_id "
                "WHERE path.scope_id=:s AND path.work_id=o.id AND child.kind='work')) "
                f"AND l.scope_id=:s AND l.node_id IN ({tree}))",
                node=ids["subtag"]["id"],
            ),
        )


@pytest.mark.integration
def test_catalogue_root_filter_matches_the_view_predicate(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    category = run(s, "catalog-categories")["items"][0]["code"]
    parent = save(
        s,
        "work",
        "Catalogue Parent",
        music_classes=["classical"],
        catalog_primary=category,
    )
    child = save(
        s,
        "work",
        "Catalogue Child",
        music_classes=["classical"],
        relations=[credit(parent, "parent_work")],
    )
    with db_engine.connect() as c:
        expected = _view_ids(
            c,
            s.scope,
            "",
            "FROM music_objects o WHERE o.scope_id=:s AND o.kind='work' AND NOT EXISTS("
            "SELECT 1 FROM music_relations parent WHERE parent.subject_id=o.id "
            "AND parent.scope_id=:s AND parent.role='parent_work') AND o.id IN ("
            "SELECT path.work_id FROM music_objects w JOIN music_profiles wp ON wp.id=w.id "
            "LEFT JOIN music_catalog_assignments ca ON ca.work_id=w.id AND ca.is_primary "
            "AND ca.scope_id=w.scope_id JOIN music_work_paths path "
            "ON path.entity_id=w.id AND path.scope_id=w.scope_id "
            "WHERE w.scope_id=:s AND w.kind='work' "
            "AND (wp.data->>'music_class'='classical' OR wp.data->'music_classes' ? 'classical') "
            "AND (coalesce(ca.category_code,'unclassified')=:catalog OR "
            "ca.category_code LIKE :catalog_prefix))",
            catalog=category,
            catalog_prefix=category.split(".")[0] + ".%",
        )
    assert child["id"] not in expected  # the child work is not a root work
    _listed(
        s,
        db_engine,
        {"kind": "work", "root_works": True, "catalog_category": category},
        expected,
    )


@pytest.mark.integration
def test_work_order_uses_track_positions_of_releases_that_reach_the_parent(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    parent = save(s, "work", "Ordered Cycle")
    later = save(s, "work", "Later Movement", [credit(parent, "parent_work")])
    earlier = save(s, "work", "Earlier Movement", [credit(parent, "parent_work")])
    audio = save(s, "recording", "Ordered Audio", [credit(parent, "work")])
    save(
        s,
        "release",
        "Ordered Release",
        [credit(audio, "recording")],
        tracks=[
            {"title": "Parent key", "position": 1, "relations": [credit(parent, "work")]},
            {"title": "Later key", "position": 4, "relations": [credit(later, "work")]},
            {"title": "Earlier key", "position": 2, "relations": [credit(earlier, "work")]},
        ],
    )
    result = run(s, "list", kind="work", parent_work_id=parent["id"], sort="work_order", limit=100)
    assert [item["id"] for item in result["items"]] == [earlier["id"], later["id"]]
