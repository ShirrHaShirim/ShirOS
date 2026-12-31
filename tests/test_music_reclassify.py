"""Controlled artist-kind corrections preserve identity and existing information."""

from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, text
from test_music import run, service
from test_music_image_framing import image_data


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
async def test_native_gateway_exposes_controlled_reclassification(
    db_engine: Engine, tmp_path: Path
) -> None:
    from shiros.memory_gateway import MemoryGateway

    s = service(db_engine, tmp_path)
    item = group(s, "Synthetic misclassified solo artist")
    gateway = MemoryGateway(db_engine, s.actor, s.scope, "synthetic-test")
    result = await gateway.music_mutate(
        "reclassify",
        {
            "id": str(item["id"]),
            "revision": item["revision"],
            "kind": "person",
            "reason": "Synthetic verified solo artist identity",
            "confirm": True,
        },
    )
    assert result["item"]["id"] == item["id"]
    assert result["item"]["kind"] == "person"
    assert result["item"]["revision"] == item["revision"] + 1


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


@pytest.mark.integration
def test_reclassify_group_to_person_retains_image_profile_and_credits(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    artist = group(
        s, "Synthetic individual wrongly classified as group",
        aliases=["Synthetic credited name"], country="US",
        source_notes="Explicit individual artist credit",
        personal_notes="Private fixture note",
    )
    artist = run(
        s, "image-upload", id=artist["id"], revision=artist["revision"],
        filename="synthetic.png", image_data=image_data("red"),
        image_source_url="https://example.test/portrait", image_credit="Synthetic image",
    )["item"]
    original_pixels = run(s, "image-read", id=artist["image_id"])["data"]
    work = run(s, "save", object={
        "kind": "work", "title": "Synthetic individual composition", "music_classes": ["pop"],
        "relations": [{"object_id": artist["id"], "role": "composer"}],
    })["item"]
    recording = run(s, "save", object={
        "kind": "recording", "title": "Synthetic performance",
        "relations": [{"object_id": work["id"], "role": "work"},
                      {"object_id": artist["id"], "role": "performer"}],
    })["item"]
    result = reclassify(s, artist, kind="person")["item"]
    assert result["id"] == artist["id"]
    assert result["kind"] == "person" and result["revision"] == artist["revision"] + 1
    for field in ("aliases", "country", "source_notes", "personal_notes", "image_id",
                  "image_info", "image_attributions"):
        assert result[field] == artist[field]
    assert run(s, "image-read", id=artist["image_id"])["data"] == original_pixels
    assert not result.get("born_on") and not result.get("died_on")
    assert any(r["object_id"] == artist["id"] and r["role"] == "composer"
               for r in run(s, "detail", id=work["id"])["item"]["relations"])
    assert any(r["object_id"] == artist["id"] and r["role"] == "performer"
               for r in run(s, "detail", id=recording["id"])["item"]["relations"])
    assert "团体" not in {x["name"] for x in result["identities"]}


@pytest.mark.integration
@pytest.mark.parametrize("conflict", ["incoming_ensemble", "outgoing_member"])
def test_group_to_person_rejects_incompatible_relations(
    db_engine: Engine, tmp_path: Path, conflict: str
) -> None:
    s = service(db_engine, tmp_path)
    artist = group(s, "Synthetic incompatible group")
    if conflict == "incoming_ensemble":
        run(s, "save", object={"kind": "recording", "title": "Synthetic ensemble performance",
                               "relations": [{"object_id": artist["id"], "role": "ensemble"}]})
    else:
        member = person(s, "Synthetic retained member")
        artist = run(s, "save", id=artist["id"], revision=artist["revision"], object={
            "kind": "group", "title": artist["title"],
            "relations": [{"object_id": member["id"], "role": "member"}],
        })["item"]
    with pytest.raises(ValueError, match="music.reclassify_relation_conflict"):
        reclassify(s, artist, kind="person")
    unchanged = run(s, "detail", id=artist["id"])["item"]
    assert unchanged["kind"] == "group" and unchanged["revision"] == artist["revision"]


@pytest.mark.integration
def test_group_to_person_does_not_infer_birth_from_formation(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    artist = group(s, "Synthetic dated group", founded_on="2001")
    with pytest.raises(ValueError, match="music.reclassify_profile_conflict"):
        reclassify(s, artist, kind="person")
    unchanged = run(s, "detail", id=artist["id"])["item"]
    assert unchanged["kind"] == "group" and unchanged["founded_on"] == "2001"
    assert not unchanged.get("born_on")
