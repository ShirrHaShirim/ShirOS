"""A navigational heading must never become a factual Work classification."""

from pathlib import Path

import pytest
from sqlalchemy import Engine
from test_music import run, service

from shiros.domains.music import MusicRequest


def definition(kind: str = "concept") -> dict:
    return {
        "kind": kind,
        "facet": "genre",
        "definition": "Synthetic vocabulary test concept.",
        "scope_note": "This is test evidence, not a musicological assertion.",
        "sources": [{
            "title": "Library of Congress J242",
            "url": "https://www.loc.gov/aba/publications/FreeLCGFT/J242.pdf",
            "access": "full_text",
            "locator": "Synthetic test only",
        }],
    }


@pytest.mark.integration
def test_heading_cannot_be_assigned_and_failed_patch_preserves_work(
    db_engine: Engine, tmp_path: Path,
) -> None:
    s = service(db_engine, tmp_path)
    group = run(s, "taxonomy-save", namespace="genre", name="Synthetic heading",
                concept=definition("group"))["node"]
    leaf = run(s, "taxonomy-save", namespace="genre", name="Synthetic form",
               parent_id=group["id"], concept=definition())["node"]
    work = run(s, "save", object={"kind": "work", "title": "Synthetic test work",
                                 "genre_ids": [leaf["id"]]})["item"]
    with pytest.raises(ValueError, match="music.taxonomy_group_not_assignable"):
        run(s, "save", id=work["id"], revision=work["revision"],
            object={"kind": "work", "genre_ids": [group["id"]]})
    readback = run(s, "detail", id=work["id"])["item"]
    assert readback["revision"] == work["revision"]
    assert {str(x["id"]) for x in readback["genres"]} == {str(leaf["id"])}


@pytest.mark.integration
def test_generic_rename_preserves_definition_and_used_term_cannot_become_heading(
    db_engine: Engine, tmp_path: Path,
) -> None:
    s = service(db_engine, tmp_path)
    node = run(s, "taxonomy-save", namespace="genre", name="Synthetic old term",
               concept=definition())["node"]
    changed = run(s, "taxonomy-save", namespace="genre", id=node["id"],
                  revision=node["revision"], name="Synthetic renamed term")["node"]
    assert changed["concept"] == node["concept"]
    run(s, "save", object={"kind": "work", "title": "Synthetic assigned work",
                           "genre_ids": [node["id"]]})
    with pytest.raises(ValueError, match="music.taxonomy_group_has_assignments"):
        run(s, "taxonomy-save", namespace="genre", id=node["id"],
            revision=changed["revision"], name=changed["name"], concept=definition("group"))
    current = next(x for x in run(s, "taxonomy")["items"] if x["id"] == node["id"])
    assert current["concept"] == node["concept"]
    assert current["revision"] == changed["revision"]


def test_sources_are_required_and_cannot_be_local_paths() -> None:
    value = definition()
    value["sources"] = []
    with pytest.raises(ValueError):
        MusicRequest(namespace="genre", concept=value)
    value = definition()
    value["sources"][0]["url"] = "file:///private/path"
    with pytest.raises(ValueError):
        MusicRequest(namespace="genre", concept=value)
