"""Group classes are hand-assigned: no title, genre or credit decides them."""

from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, text
from test_music import service

from shiros.domains.music import MusicRequest
from shiros.domains.music_profiles import (
    DERIVED_NAMES,
    GROUP_CLASSES,
    KIND_MAX_CLASSES,
    MANUAL_NAMES,
    max_class_options,
)
from shiros.domains.music_taxonomy import max_class_kind

pytestmark = pytest.mark.integration


def run(s: Any, action: str, **data: Any) -> dict[str, Any]:
    return s.run(action, MusicRequest.model_validate(data))


def identity_nodes(s: Any) -> dict[str, dict[str, Any]]:
    run(s, "taxonomy-seed")
    return {
        node["name"]: node
        for node in run(s, "taxonomy")["items"]
        if node["namespace"] == "identity"
    }


def classes(s: Any, identifier: str) -> dict[str, bool]:
    """Identity labels of one object, mapped to whether they were derived."""
    detail = run(s, "detail", id=identifier)["item"]
    return {node["name"]: node["derived"] for node in detail["identities"]}


def listed(s: Any, kind: str, node_id: str) -> set[str]:
    page = run(s, "list", kind=kind, identity_id=node_id, limit=100)
    return {item["id"] for item in page["items"]}


def test_group_classes_are_assignable_presets(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    assert GROUP_CLASSES == ("乐团", "乐队", "合唱团")
    assert max_class_options("group") == ("团体", "乐团", "乐队", "合唱团")
    assert max_class_options("person") == ("音乐家",)
    assert max_class_options("organization") == ("机构",)
    for name in GROUP_CLASSES:
        node = nodes[name]
        assert node["derived_only"] is False, name
        assert node["parent_id"] == nodes[KIND_MAX_CLASSES["group"]]["id"], name
    # 合唱团 is the one class that is also a 团体编制 part: the same node is assigned by
    # hand and derived from real ensemble credits. The other two are manual only.
    assert "合唱团" in DERIVED_NAMES
    assert not {"乐团", "乐队"} & DERIVED_NAMES
    assert MANUAL_NAMES >= {"音乐家", "团体", "机构", *GROUP_CLASSES}
    with db_engine.connect() as c:
        assert max_class_kind(c, s.scope, nodes["乐团"]["id"]) == "group"
        assert max_class_kind(c, s.scope, nodes["合唱团"]["id"]) == "group"
        assert max_class_kind(c, s.scope, nodes["室内乐团"]["id"]) == "group"
        assert max_class_kind(c, s.scope, nodes["音乐家"]["id"]) == "person"
        assert max_class_kind(c, s.scope, nodes["钢琴"]["id"]) == "person"
        assert max_class_kind(c, s.scope, nodes["机构"]["id"]) == "organization"
        assert max_class_kind(c, s.scope, nodes["厂牌"]["id"]) == "organization"


def test_choir_class_and_derived_part_share_one_node(db_engine: Engine, tmp_path: Path) -> None:
    """合唱团 is assigned by hand and still derived from actual ensemble credits."""
    s = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    choir = nodes["合唱团"]
    assert choir["derived_only"] is False
    assert choir["parent_id"] == nodes[KIND_MAX_CLASSES["group"]]["id"]
    with db_engine.connect() as c:
        assert max_class_kind(c, s.scope, choir["id"]) == "group"
    assigned = run(
        s,
        "save",
        object={
            "kind": "group",
            "title": "Synthetic hand-classified choir",
            "identity_ids": [choir["id"]],
        },
    )["item"]
    assert classes(s, assigned["id"])["合唱团"] is False
    assert listed(s, "group", choir["id"]) == {assigned["id"]}
    credited = run(s, "save", object={"kind": "group", "title": "Synthetic credited choir"})[
        "item"
    ]
    work = run(
        s,
        "save",
        object={"kind": "work", "title": "Synthetic choral work", "music_classes": ["classical"]},
    )["item"]
    run(
        s,
        "save",
        object={
            "kind": "recording",
            "title": "Synthetic choral recording",
            "relations": [
                {"object_id": work["id"], "role": "work"},
                {
                    "object_id": credited["id"],
                    "role": "ensemble",
                    "performance_role": "合唱团",
                },
            ],
        },
    )
    # The class filter reaches a credited choir through the same node, as a derived label.
    assert classes(s, credited["id"])["合唱团"] is True
    assert listed(s, "group", choir["id"]) == {assigned["id"], credited["id"]}
    person = run(s, "save", object={"kind": "person", "title": "Synthetic soloist"})["item"]
    with pytest.raises(ValueError, match="music.identity_kind_mismatch"):
        run(
            s,
            "save",
            id=person["id"],
            revision=person["revision"],
            object={
                "kind": "person",
                "title": person["title"],
                "identity_ids": [choir["id"]],
            },
        )


def test_only_group_classes_are_hand_assignable(db_engine: Engine, tmp_path: Path) -> None:
    """Every other instrument and ensemble type stays credit-derived."""
    s = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    part = nodes["交响乐团"]
    assert part["derived_only"] is True
    assert part["parent_id"] == nodes["乐团"]["id"]
    group = run(s, "save", object={"kind": "group", "title": "Synthetic orchestra"})["item"]
    with pytest.raises(ValueError, match="music.identity_from_relations"):
        run(
            s,
            "save",
            id=group["id"],
            revision=group["revision"],
            object={
                "kind": "group",
                "title": group["title"],
                "identity_ids": [part["id"]],
            },
        )


def test_group_class_seed_is_stable(db_engine: Engine, tmp_path: Path) -> None:
    """Re-seeding keeps each class node in place and does not bump its revision."""
    s = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    run(s, "taxonomy-seed")
    again = {
        node["name"]: node
        for node in run(s, "taxonomy")["items"]
        if node["namespace"] == "identity"
    }
    for name in GROUP_CLASSES:
        assert again[name]["parent_id"] == nodes[name]["parent_id"], name
        assert again[name]["revision"] == nodes[name]["revision"], name
        assert again[name]["derived_only"] is False, name


def test_seed_moves_the_factory_choir_part_to_the_group_class(
    db_engine: Engine, tmp_path: Path
) -> None:
    """An existing library has 合唱团 only as a 团体编制 part; seeding must unlock it."""
    s = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    with db_engine.begin() as c:
        c.execute(
            text(
                "UPDATE music_taxonomy SET parent_id=:parent,derived_only=true WHERE id=:id"
            ),
            {"parent": nodes["团体编制"]["id"], "id": nodes["合唱团"]["id"]},
        )
    run(s, "taxonomy-seed")
    moved = next(
        node
        for node in run(s, "taxonomy")["items"]
        if node["id"] == nodes["合唱团"]["id"]
    )
    assert moved["parent_id"] == nodes[KIND_MAX_CLASSES["group"]]["id"]
    assert moved["derived_only"] is False
    assert moved["revision"] == nodes["合唱团"]["revision"] + 1
    group = run(
        s,
        "save",
        object={
            "kind": "group",
            "title": "Synthetic migrated choir",
            "identity_ids": [moved["id"]],
        },
    )["item"]
    assert listed(s, "group", moved["id"]) == {group["id"]}
    # The moved node still resolves the performance role it always named.
    work = run(
        s,
        "save",
        object={
            "kind": "work",
            "title": "Synthetic choral work",
            "music_classes": ["classical"],
        },
    )["item"]
    credited = run(s, "save", object={"kind": "group", "title": "Synthetic credited choir"})[
        "item"
    ]
    run(
        s,
        "save",
        object={
            "kind": "recording",
            "title": "Synthetic choral recording",
            "relations": [
                {"object_id": work["id"], "role": "work"},
                {
                    "object_id": credited["id"],
                    "role": "ensemble",
                    "performance_role": "合唱团",
                },
            ],
        },
    )
    assert classes(s, credited["id"])["合唱团"] is True
    assert listed(s, "group", moved["id"]) == {group["id"], credited["id"]}


def test_group_class_round_trip_filters_and_replaces(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    orchestra, band, group_class = (
        nodes[name]["id"] for name in ("乐团", "乐队", KIND_MAX_CLASSES["group"])
    )
    group = run(
        s,
        "save",
        object={
            "kind": "group",
            "title": "Synthetic orchestra",
            "identity_ids": [orchestra],
        },
    )["item"]
    other = run(s, "save", object={"kind": "group", "title": "Synthetic unclassified"})["item"]
    assert classes(s, group["id"]) == {KIND_MAX_CLASSES["group"]: True, "乐团": False}
    assert listed(s, "group", orchestra) == {group["id"]}
    assert listed(s, "group", band) == set()
    assert listed(s, "group", group_class) == {group["id"], other["id"]}
    # A group class is exclusive: the class replaces the previous one.
    updated = run(
        s,
        "save",
        id=group["id"],
        revision=group["revision"],
        object={
            "kind": "group",
            "title": group["title"],
            "identity_ids": [band],
        },
    )["item"]
    assert classes(s, group["id"]) == {KIND_MAX_CLASSES["group"]: True, "乐队": False}
    assert listed(s, "group", band) == {group["id"]}
    assert listed(s, "group", orchestra) == set()
    # Only the group kind carries a group class.
    person = run(s, "save", object={"kind": "person", "title": "Synthetic soloist"})["item"]
    assert listed(s, "person", band) == set()
    assert classes(s, person["id"]) == {KIND_MAX_CLASSES["person"]: True}
    assert updated["id"] == group["id"]


def test_class_assignment_respects_the_object_kind(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    orchestra, institution = nodes["乐团"]["id"], nodes["机构"]["id"]
    person = run(s, "save", object={"kind": "person", "title": "Synthetic player"})["item"]
    with pytest.raises(ValueError, match="music.identity_kind_mismatch"):
        run(
            s,
            "save",
            id=person["id"],
            revision=person["revision"],
            object={
                "kind": "person",
                "title": person["title"],
                "identity_ids": [orchestra],
            },
        )
    # The refused save left no label behind.
    assert listed(s, "group", orchestra) == set()
    group = run(s, "save", object={"kind": "group", "title": "Synthetic band"})["item"]
    with pytest.raises(ValueError, match="music.identity_kind_mismatch"):
        run(
            s,
            "save",
            id=group["id"],
            revision=group["revision"],
            object={
                "kind": "group",
                "title": group["title"],
                "identity_ids": [institution],
            },
        )
    # A credit-derived label is still never a manual choice.
    with pytest.raises(ValueError, match="music.identity_from_relations"):
        run(
            s,
            "save",
            id=person["id"],
            revision=person["revision"],
            object={
                "kind": "person",
                "title": person["title"],
                "identity_ids": [nodes["演奏家"]["id"]],
            },
        )
    organization = run(
        s,
        "save",
        object={
            "kind": "organization",
            "title": "Synthetic label",
            "identity_ids": [institution],
        },
    )["item"]
    assert classes(s, organization["id"]) == {KIND_MAX_CLASSES["organization"]: False}


def test_owner_added_group_class_is_group_only(db_engine: Engine, tmp_path: Path) -> None:
    """The catalogue stays extensible: a new class under 团体 behaves like 乐团."""
    s = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    node = run(
        s,
        "taxonomy-save",
        namespace="identity",
        name="巴洛克古乐团",
        parent_id=nodes[KIND_MAX_CLASSES["group"]]["id"],
    )["node"]
    assert node["derived_only"] is False
    group = run(
        s,
        "save",
        object={
            "kind": "group",
            "title": "Synthetic period ensemble",
            "identity_ids": [node["id"]],
        },
    )["item"]
    assert classes(s, group["id"])["巴洛克古乐团"] is False
    assert listed(s, "group", node["id"]) == {group["id"]}
    person = run(s, "save", object={"kind": "person", "title": "Synthetic player"})["item"]
    with pytest.raises(ValueError, match="music.identity_kind_mismatch"):
        run(
            s,
            "save",
            id=person["id"],
            revision=person["revision"],
            object={
                "kind": "person",
                "title": person["title"],
                "identity_ids": [node["id"]],
            },
        )


def test_ensemble_part_filter_skips_ineligible_objects(
    db_engine: Engine, tmp_path: Path
) -> None:
    """团体编制 parts classify ensembles, never a person holding the same value."""
    s = service(db_engine, tmp_path)
    nodes = identity_nodes(s)
    group = run(s, "save", object={"kind": "group", "title": "Synthetic orchestra"})["item"]
    work = run(
        s,
        "save",
        object={"kind": "work", "title": "Synthetic opus", "music_classes": ["classical"]},
    )["item"]
    recording = run(
        s,
        "save",
        object={
            "kind": "recording",
            "title": "Synthetic performance",
            "relations": [
                {"object_id": work["id"], "role": "work"},
                {"object_id": group["id"], "role": "ensemble", "performance_role": "交响乐团"},
            ],
        },
    )["item"]
    person = run(s, "save", object={"kind": "person", "title": "Synthetic player"})["item"]
    # An imported catalogue can hold an ensemble credit the editor refuses, so the
    # filter must not read an ineligible target as an ensemble.
    with db_engine.begin() as c:
        c.execute(
            text(
                "INSERT INTO music_relations VALUES (:s,:subject,:object,'ensemble')"
            ),
            {"s": s.scope, "subject": recording["id"], "object": person["id"]},
        )
        c.execute(
            text(
                "INSERT INTO music_relation_details(scope_id,subject_id,object_id,role,"
                "performance_role) VALUES (:s,:subject,:object,'ensemble','交响乐团')"
            ),
            {"s": s.scope, "subject": recording["id"], "object": person["id"]},
        )
    part = nodes["交响乐团"]["id"]
    assert listed(s, "group", part) == {group["id"]}
    assert listed(s, "person", part) == set()
    # The derived label itself still reaches the group it is credited to.
    assert classes(s, group["id"])["交响乐团"] is True
