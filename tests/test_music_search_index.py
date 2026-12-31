"""Compare name-first traversal with the former SQL graph, not with itself."""

from pathlib import Path

import pytest
from music_search_reference import SEARCH_CTES, _search_condition, _search_matches
from sqlalchemy import Engine, text
from test_music import run, service
from test_music_query_equivalence import fixture

from shiros.domains import music_search
from shiros.domains.music import _search_pattern


def reference(c, scope, query, root=False):
    params = {"s": scope}
    conditions = []
    matches = []
    for i, word in enumerate(query.split()):
        key = f"search_{i}"
        params[key] = _search_pattern(word)
        matches.append(_search_matches(key))
        condition = _search_condition("o", key)
        if root:
            condition = (
                "("
                + condition
                + " OR o.id IN (SELECT p.work_id FROM search_paths p JOIN music_objects child "
                "ON child.id=p.entity_id AND child.scope_id=p.scope_id WHERE child.kind='work' AND "
                + _search_condition("child", key)
                + "))"
            )
        conditions.append(condition)
    return set(
        c.execute(
            text(
                "WITH "
                + SEARCH_CTES.rstrip()
                + ", "
                + ", ".join(matches)
                + " SELECT o.id FROM search_names o WHERE "
                + " AND ".join(conditions)
            ),
            params,
        ).scalars()
    )


@pytest.mark.integration
def test_reference_graph_all_arms_and_roots(db_engine: Engine, tmp_path: Path):
    s = service(db_engine, tmp_path)
    data = fixture(s)
    genre = run(s, "taxonomy-save", name="Syntheticgenre", namespace="genre")["node"]
    tag = run(s, "taxonomy-save", name="Privatetag", namespace="tag")["node"]
    work = run(s, "detail", id=data["work_part"])["item"]
    run(s, "save", id=work["id"], revision=work["revision"], object={"genre_ids": [genre["id"]]})
    release = run(s, "detail", id=data["release"])["item"]
    run(s, "save", id=release["id"], revision=release["revision"], object={"tag_ids": [tag["id"]]})
    # Both a child recording and an explicit track credit exercise the asymmetric arms.
    extra = run(
        s,
        "save",
        object={"kind": "person", "title": "Unique instrumentalist", "aliases": ["Alias%_"]},
    )["item"]
    with db_engine.begin() as c:
        c.execute(
            text(
                "INSERT INTO music_relations(scope_id,subject_id,object_id,role) VALUES "
                "(:s,:child,:parent,'parent_recording'),(:s,:child,:person,'performer')"
            ),
            {
                "s": s.scope,
                "child": data["recording_movement"],
                "parent": data["recording_part"],
                "person": extra["id"],
            },
        )
    for root in (False, True):
        for query in (
            "Reference",
            "album",
            "movement",
            "instrumentalist",
            "Alias%_",
            "first sibling",
            "stray part",
            "%",
            "_",
            "no-match",
            "Syntheticgenre",
            "Privatetag",
        ):
            with db_engine.connect().execution_options(isolation_level="REPEATABLE READ") as c:
                c.execute(text("SET LOCAL jit=off"))
                expected = reference(c, s.scope, query, root)
                actual = set(
                    music_search.identifiers(
                        c,
                        s.scope,
                        [_search_pattern(t) for t in query.split()],
                        root_works=root,
                        kinds=None,
                    )
                )
                assert actual == expected, (query, root, actual ^ expected)


@pytest.mark.integration
def test_graph_edits_invalidate_but_names_are_always_live(db_engine: Engine, tmp_path: Path):
    s = service(db_engine, tmp_path)
    data = fixture(s)
    assert run(s, "list", kind="release", query="Reference composer")["total"] == 1
    with db_engine.connect() as c:
        old = music_search._graph(c, s.scope)
    person = run(s, "detail", id=data["composer"])["item"]
    run(s, "save", id=person["id"], revision=person["revision"], object={"title": "Renamed artist"})
    assert run(s, "list", kind="release", query="Renamed artist")["total"] == 1
    with db_engine.connect() as c:
        assert music_search._graph(c, s.scope) is old
    with db_engine.begin() as c:
        # A direct SQL batch must also invalidate: writers need not remember a cache API.
        c.execute(
            text(
                "DELETE FROM music_relations WHERE scope_id=:s AND object_id=:p AND role='composer'"
            ),
            {"s": s.scope, "p": data["composer"]},
        )
    assert run(s, "list", kind="release", query="Renamed artist")["total"] == 0
    with db_engine.connect() as c:
        assert music_search._graph(c, s.scope).version != old.version
    with db_engine.begin() as c:
        c.execute(
            text("UPDATE music_object_records SET archived=true WHERE id=:id"),
            {"id": data["work_album"]},
        )
    with db_engine.connect() as c:
        assert not music_search._graph(c, s.scope).contains(data["work_album"])
    with db_engine.begin() as c:
        c.execute(
            text("UPDATE music_object_records SET archived=false WHERE id=:id"),
            {"id": data["work_album"]},
        )
    with db_engine.connect() as c:
        assert music_search._graph(c, s.scope).contains(data["work_album"])


@pytest.mark.integration
def test_snapshot_graph_does_not_mix_concurrent_commits(db_engine: Engine, tmp_path: Path):
    s = service(db_engine, tmp_path)
    data = fixture(s)
    with db_engine.connect().execution_options(isolation_level="REPEATABLE READ") as first:
        old = music_search._graph(first, s.scope)
        with db_engine.begin() as second:
            second.execute(
                text(
                    "DELETE FROM music_relations WHERE scope_id=:s "
                    "AND object_id=:p AND role='composer'"
                ),
                {"s": s.scope, "p": data["composer"]},
            )
        with db_engine.connect() as latest:
            fresh = music_search._graph(latest, s.scope)
            assert fresh.version != old.version
        again = music_search._graph(first, s.scope)
        assert again.version == old.version
        assert music_search.identifiers(
            first, s.scope, ["%Reference%", "%composer%"], root_works=False, kinds=("release",)
        )
    assert run(s, "list", kind="release", query="Reference composer")["total"] == 0
