"""Controlled Person -> Group/Organization reclassification."""

from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, text
from test_music import run, service


def person(s: Any, title: str, **fields: Any) -> dict[str, Any]:
    return run(s, "save", object={"kind": "person", "title": title, **fields})["item"]


def group(s: Any, title: str, **fields: Any) -> dict[str, Any]:
    return run(s, "save", object={"kind": "group", "title": title, **fields})["item"]


def reclassify(
    s: Any,
    item: dict[str, Any],
    kind: str = "group",
    *,
    confirm: bool = True,
    reason: str = "Synthetic orchestra reclassification",
) -> dict[str, Any]:
    return run(
        s,
        "reclassify",
        id=item["id"],
        revision=item["revision"],
        kind=kind,
        confirm=confirm,
        reason=reason,
    )


@pytest.mark.integration
def test_reclassify_person_to_group_keeps_relations_and_history(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    orchestra = person(s, "Synthetic Philharmonic")
    collaborator = person(s, "Synthetic Conductor")
    orchestra = run(
        s,
        "save",
        id=orchestra["id"],
        revision=orchestra["revision"],
        object={
            "kind": "person",
            "title": orchestra["title"],
            "relations": [{"object_id": collaborator["id"], "role": "collaborator"}],
        },
    )["item"]
    result = reclassify(s, orchestra)
    assert result["before"]["kind"] == "person"
    assert result["after"]["kind"] == "group"
    assert result["item"]["kind"] == "group"
    assert result["item"]["revision"] == orchestra["revision"] + 1
    assert [(rel["role"], rel["object_id"]) for rel in result["item"]["relations"]] == [
        ("collaborator", collaborator["id"])
    ]
    with db_engine.connect() as c:
        action = c.scalar(
            text(
                "SELECT action FROM music_history WHERE object_id=:id "
                "ORDER BY revision DESC LIMIT 1"
            ),
            {"id": orchestra["id"]},
        )
    assert action == "music.reclassified"


@pytest.mark.integration
def test_reclassify_requires_confirmation_reason_and_person(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    orchestra = person(s, "Synthetic Chamber Orchestra")
    with pytest.raises(ValueError, match="music.confirmation_required"):
        reclassify(s, orchestra, confirm=False)
    with pytest.raises(ValueError, match="music.reclassify_reason_required"):
        reclassify(s, orchestra, reason="  ")
    with pytest.raises(ValueError, match="music.reclassify_kind_invalid"):
        reclassify(s, orchestra, kind="recording")
    existing = group(s, "Synthetic Existing Group")
    with pytest.raises(ValueError, match="music.reclassify_person_only"):
        reclassify(s, existing)


@pytest.mark.integration
def test_reclassify_blocks_relation_roles_invalid_for_group(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    member = person(s, "Synthetic Member")
    ensemble = group(s, "Synthetic Ensemble")
    run(
        s,
        "save",
        id=ensemble["id"],
        revision=ensemble["revision"],
        object={
            "kind": "group",
            "title": ensemble["title"],
            "relations": [{"object_id": member["id"], "role": "member"}],
        },
    )
    with pytest.raises(ValueError, match="music.reclassify_relation_conflict"):
        reclassify(s, member)


@pytest.mark.integration
def test_reclassify_moves_person_dates_to_group_dates(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    orchestra = person(
        s,
        "Synthetic Date Orchestra",
        born_on="1901-02-03",
        died_on="1980-04-05",
    )
    result = reclassify(s, orchestra)
    assert result["item"]["kind"] == "group"
    assert result["item"]["founded_on"] == "1901-02-03"
    assert result["item"]["dissolved_on"] == "1980-04-05"
    assert not result["item"].get("born_on")
    assert not result["item"].get("died_on")


@pytest.mark.integration
def test_reclassify_person_to_organization(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    broadcaster = person(s, "Synthetic Broadcaster")
    result = reclassify(s, broadcaster, kind="organization")
    assert result["item"]["kind"] == "organization"
    assert result["after"]["kind"] == "organization"
