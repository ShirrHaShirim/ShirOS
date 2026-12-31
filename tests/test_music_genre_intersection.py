"""A facet intersection belongs to one Work, never to two works on one release."""

from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import Engine
from test_music import run, service
from test_music_recording_units import credit, save
from test_music_taxonomy_concepts import definition


@pytest.mark.integration
def test_intersection_is_resolved_on_works_before_release_and_root_projection(
    db_engine: Engine,
    tmp_path: Path,
) -> None:
    s = service(db_engine, tmp_path)
    medium = run(s, "taxonomy-save", namespace="genre", name="Orchestra")["node"]
    form = run(s, "taxonomy-save", namespace="genre", name="Suite")["node"]
    subtype = run(s, "taxonomy-save", namespace="genre", name="Dance suite", parent_id=form["id"])[
        "node"
    ]
    orchestral = save(s, "work", "Orchestral work", genre_ids=[medium["id"]])
    chamber_suite = save(s, "work", "Chamber suite", genre_ids=[subtype["id"]])
    collection = save(s, "work", "Collection")
    match = save(
        s,
        "work",
        "Orchestral suite",
        [credit(collection, "parent_work")],
        genre_ids=[medium["id"], subtype["id"]],
    )
    child = save(s, "work", "Inherited movement", [credit(match, "parent_work")])
    orchestra_recording = save(s, "recording", "Orchestra", [credit(orchestral, "work")])
    suite_recording = save(s, "recording", "Chamber", [credit(chamber_suite, "work")])
    match_recording = save(s, "recording", "Combined", [credit(child, "work")])
    separate = save(
        s,
        "release",
        "Separate programme",
        [credit(orchestra_recording, "recording"), credit(suite_recording, "recording")],
        tracks=[
            {"title": "Orchestral", "position": 1, "relations": [credit(orchestral, "work")]},
            {"title": "Suite", "position": 2, "relations": [credit(chamber_suite, "work")]},
        ],
    )
    combined = save(
        s,
        "release",
        "Same work",
        [credit(match_recording, "recording")],
        tracks=[
            {"title": "Suite", "position": 1, "relations": [credit(child, "work")]},
        ],
    )
    filters = {"genre_all_ids": [medium["id"], form["id"]]}
    listed = run(s, "list", kind="release", **filters)
    assert {x["id"] for x in listed["items"]} == {combined["id"]}
    assert separate["id"] not in {x["id"] for x in listed["items"]}
    works = run(s, "list", kind="work", **filters)
    assert {x["id"] for x in works["items"]} == {match["id"], child["id"]}
    roots = run(s, "list", kind="work", root_works=True, **filters)
    assert {x["id"] for x in roots["items"]} == {collection["id"]}
    mixed = run(
        s, "list", kind="release", genre_id=medium["id"], genre_all_ids=[form["id"], form["id"]]
    )
    assert mixed["items"] == listed["items"]


@pytest.mark.integration
def test_browse_references_and_intersections_reject_wrong_namespace_or_scope(
    db_engine: Engine,
    tmp_path: Path,
) -> None:
    s = service(db_engine, tmp_path)
    genre = run(s, "taxonomy-save", namespace="genre", name="Synthetic genre")["node"]
    tag = run(s, "taxonomy-save", namespace="tag", name="Private tag")["node"]
    for target in (tag["id"], uuid4()):
        with pytest.raises(ValueError):
            run(s, "list", genre_all_ids=[genre["id"], target])
        with pytest.raises(ValueError):
            run(
                s,
                "taxonomy-save",
                namespace="genre",
                name="Invalid lens",
                concept={**definition(), "browse_genre_ids": [target]},
            )
    node = run(
        s,
        "taxonomy-save",
        namespace="genre",
        name="Valid browse base",
        concept={
            **definition(),
            "division_basis": "Test basis",
            "parent_reason": "Test reason",
            "browse_genre_ids": [genre["id"]],
        },
    )["node"]
    assert node["concept"]["browse_genre_ids"] == [str(genre["id"])]
    assert node["concept"]["division_basis"] == "Test basis"
