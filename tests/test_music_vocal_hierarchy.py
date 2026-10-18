"""Vocal occupations, ranges, duties and techniques keep distinct meanings."""

from pathlib import Path

import pytest
from sqlalchemy import Engine, text
from test_music import service
from test_music_group_class import classes, identity_nodes, listed, run

from shiros.domains.music_identity_catalogue import VOCAL_PARENTS, ui_catalogue

pytestmark = pytest.mark.integration


def test_vocal_upgrade_keeps_ids_history_and_custom_placements(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    with db_engine.begin() as c:
        for name in ("歌唱家", "歌手", "声部分工", "主唱", "和声", "说唱", "口技"):
            old_parent = "音乐家" if name in ("歌唱家", "歌手", "声部分工") else "声部分工"
            c.execute(
                text("UPDATE music_taxonomy SET parent_id=:p WHERE id=:id"),
                {"p": nodes[old_parent]["id"], "id": nodes[name]["id"]},
            )
        c.execute(
            text("UPDATE music_taxonomy SET parent_id=:p WHERE id=:id"),
            {"p": nodes["演奏家"]["id"], "id": nodes["口技"]["id"]},
        )
    upgraded = identity_nodes(s)
    for name, parent in VOCAL_PARENTS.items():
        assert upgraded[name]["id"] == nodes[name]["id"]
        assert upgraded[name]["parent_id"] == nodes["演奏家" if name == "口技" else parent]["id"]
    assert upgraded["主唱"]["revision"] == nodes["主唱"]["revision"] + 1
    again = identity_nodes(s)
    assert {n: x["revision"] for n, x in upgraded.items()} == {
        n: x["revision"] for n, x in again.items()
    }


def test_vocal_filters_and_credit_removal(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    catalogue = ui_catalogue()
    options = [part for parts in catalogue["groups"].values() for part in parts]
    assert len(options) == len(set(options)) == len(catalogue["parts"])
    assert catalogue["groups"]["演唱职责"] == ["主唱", "和声"]
    assert catalogue["groups"]["声乐技法"] == ["说唱", "口技"]
    work = run(
        s,
        "save",
        object={"kind": "work", "title": "Synthetic vocal work", "music_classes": ["pop"]},
    )["item"]
    for part, category in (("女高音", "声部分工"), ("主唱", "演唱职责"), ("说唱", "声乐技法")):
        person = run(s, "save", object={"kind": "person", "title": "Synthetic " + part})["item"]
        recording = run(
            s,
            "save",
            object={
                "kind": "recording",
                "title": "Synthetic vocal credit",
                "relations": [
                    {"object_id": work["id"], "role": "work"},
                    {"object_id": person["id"], "role": "singer", "performance_role": part},
                ],
            },
        )["item"]
        assert {"歌手", part} <= classes(s, person["id"]).keys()
        for branch in ("声乐演唱", category):
            assert person["id"] in listed(s, "person", nodes[branch]["id"])
        for other in {"声部分工", "演唱职责", "声乐技法"} - {category}:
            assert person["id"] not in listed(s, "person", nodes[other]["id"])
        with pytest.raises(ValueError, match="music.identity_from_relations"):
            run(
                s,
                "save",
                id=person["id"],
                revision=person["revision"],
                object={"identity_ids": [nodes[category]["id"]]},
            )
        run(s, "save", id=recording["id"], revision=recording["revision"], object={"relations": []})
        assert part not in classes(s, person["id"])
        assert person["id"] not in listed(s, "person", nodes["声乐演唱"]["id"])
