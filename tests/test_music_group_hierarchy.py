"""Ensemble formations share the person identity tree and actual-credit contract."""

from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, text
from test_music import service
from test_music_group_class import classes, identity_nodes, listed, run

from shiros.domains.music_identity_catalogue import ENSEMBLE_PARTS, ui_catalogue

pytestmark = pytest.mark.integration


def test_group_credit_selector_groups_every_part_once() -> None:
    catalogue = ui_catalogue()
    parts = [part for names in catalogue["groups"].values() for part in names]
    assert len(parts) == len(set(parts))
    assert set(parts) == set(catalogue["parts"])
    assert {"交响乐团", "室内乐团"} <= set(catalogue["groups"]["乐团"])
    assert {"合唱团", "室内合唱团"} <= set(catalogue["groups"]["合唱团"])
    assert "弦乐四重奏" in catalogue["groups"]["室内乐组合"]
    assert "爵士乐队" in catalogue["groups"]["乐队"]


def test_group_hierarchy_upgrade_preserves_ids_and_owner_edits(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    with db_engine.begin() as c:
        # Simulate the previous flat factory tree, plus a deliberate owner move.
        c.execute(
            text("UPDATE music_taxonomy SET parent_id=:p WHERE id=ANY(:ids)"),
            {
                "p": nodes["团体编制"]["id"],
                "ids": [nodes[name]["id"] for name in ENSEMBLE_PARTS if name != "合唱团"],
            },
        )
        c.execute(
            text("UPDATE music_taxonomy SET parent_id=:p WHERE id=:id"),
            {"p": nodes["团体"]["id"], "id": nodes["铜管五重奏"]["id"]},
        )
    upgraded = identity_nodes(s)
    for name, parent in {
        "交响乐团": "乐团",
        "室内乐团": "乐团",
        "摇滚乐队": "乐队",
        "爵士乐队": "乐队",
        "室内合唱团": "合唱团",
        "儿童合唱团": "合唱团",
        "弦乐四重奏": "室内乐组合",
        "钢琴三重奏": "室内乐组合",
    }.items():
        assert upgraded[name]["id"] == nodes[name]["id"]
        assert upgraded[name]["parent_id"] == nodes[parent]["id"]
        assert upgraded[name]["derived_only"]
    assert upgraded["铜管五重奏"]["parent_id"] == nodes["团体"]["id"]
    again = identity_nodes(s)
    assert {name: node["revision"] for name, node in upgraded.items()} == {
        name: node["revision"] for name, node in again.items()
    }


def test_group_detail_and_parent_filters_follow_actual_credits(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    group = run(s, "save", object={"kind": "group", "title": "Synthetic chamber group"})["item"]
    work = run(
        s,
        "save",
        object={"kind": "work", "title": "Synthetic music", "music_classes": ["classical"]},
    )["item"]
    recording = run(
        s,
        "save",
        object={
            "kind": "recording",
            "title": "Synthetic performance",
            "relations": [
                {"object_id": work["id"], "role": "work"},
                {"object_id": group["id"], "role": "ensemble", "performance_role": "弦乐四重奏"},
            ],
        },
    )["item"]
    assert classes(s, group["id"])["弦乐四重奏"] is True
    for parent in ("团体", "团体编制", "室内乐组合", "弦乐四重奏"):
        assert group["id"] in listed(s, "group", nodes[parent]["id"])
    with pytest.raises(ValueError, match="music.identity_from_relations"):
        run(
            s,
            "save",
            id=group["id"],
            revision=group["revision"],
            object={"identity_ids": [nodes["弦乐四重奏"]["id"]]},
        )
    run(
        s,
        "save",
        id=recording["id"],
        revision=recording["revision"],
        object={
            "relations": [
                {"object_id": work["id"], "role": "work"},
            ]
        },
    )
    assert "弦乐四重奏" not in classes(s, group["id"])
    assert not listed(s, "group", nodes["室内乐组合"]["id"])


def test_orchestra_parent_filter_includes_credit_derived_subtype(
    db_engine: Engine, tmp_path: Path
) -> None:
    s: Any = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    group = run(s, "save", object={"kind": "group", "title": "Synthetic orchestra"})["item"]
    work = run(
        s,
        "save",
        object={"kind": "work", "title": "Synthetic work", "music_classes": ["classical"]},
    )["item"]
    run(
        s,
        "save",
        object={
            "kind": "recording",
            "title": "Synthetic recording",
            "relations": [
                {"object_id": work["id"], "role": "work"},
                {"object_id": group["id"], "role": "ensemble", "performance_role": "交响乐团"},
            ],
        },
    )
    assert classes(s, group["id"])["交响乐团"] is True
    assert listed(s, "group", nodes["乐团"]["id"]) == {group["id"]}
    assert not listed(s, "person", nodes["乐团"]["id"])
