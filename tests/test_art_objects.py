"""Catalogue persistence, authority, compound editing and HTTP contracts."""

import base64
import io
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import Engine, text
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench
from shiros.domains.art import ArtRequest, ArtService
from shiros.domains.art_objects import ArtObjectService, ObjectRequest


def services(engine: Engine, root: Path):
    workflow, scope = setup(engine, root)
    with engine.connect() as c:
        actor = workflow.identity.current(c)
    return workflow, ArtObjectService(engine, actor, scope)


def create(s: ArtObjectService, domain="sculpture", form="round", **extra):
    return s.run_object(
        "film" if domain == "film" else "visual",
        "create",
        ObjectRequest(domain=domain, form=form, title="Synthetic work", **extra),
    )["item"]


def change(s: ArtObjectService, w: dict, action: str, **extra):
    return s.run_object(
        "visual",
        action,
        ObjectRequest(id=w["id"], domain=w["domain"], revision=w["revision"], **extra),
    )["item"]


@pytest.mark.integration
def test_objects_people_relations_and_actor_states(db_engine: Engine, tmp_path: Path) -> None:
    _, s = services(db_engine, tmp_path)
    artist = s.run_object(
        "visual", "people-save", ObjectRequest(domain="sculpture", title="Artist")
    )["item"]
    assert artist["domains"] == ["sculpture"]
    w = create(s, credits=[{"person_id": str(artist["id"]), "role": "creator"}])
    photograph = create(
        s,
        "photography",
        "portrait",
        relations=[{"target_domain": "sculpture", "target_id": str(w["id"]), "role": "拍摄对象"}],
    )
    assert photograph["relations"][0]["target"]["id"] == w["id"]
    w = change(s, w, "review", rating=7, comment="Short review")
    w = change(s, w, "collection", collection="featured", active=True)
    assert w["rating"] == 7 and w["collections"] == ["featured"]
    listing = s.run_object(
        "visual", "list", ObjectRequest(domain="sculpture", collection="featured")
    )
    assert listing["total"] == 1
    assert s.people("list", ArtRequest(domain="sculpture"))["total"] == 1
    assert s.people("list", ArtRequest(domain="music"))["total"] == 0
    _, other_scope = setup(db_engine, tmp_path / "other")
    other = ArtObjectService(db_engine, s.actor, other_scope)
    with pytest.raises(PermissionError):
        other.run_object("visual", "detail", ObjectRequest(id=w["id"], domain="sculpture"))
    with db_engine.begin() as c:
        another = uuid4()
        c.execute(
            text("INSERT INTO local_identities(id,principal) VALUES (:a,:p)"),
            {"a": another, "p": "synthetic:" + str(another)},
        )
        c.execute(
            text("INSERT INTO local_grants VALUES (:a,:s,'owner')"), {"a": another, "s": s.scope}
        )
    reader = ArtObjectService(db_engine, another, s.scope)
    own = reader.run_object("visual", "detail", ObjectRequest(id=w["id"]))["item"]
    assert own["rating"] is None and own["review_history"] == [] and own["collections"] == []
    with pytest.raises(ValueError, match="revision_conflict"):
        change(s, {**w, "revision": 1}, "review", rating=4)
    with pytest.raises(ValueError, match="invalid_status"):
        change(s, w, "status", status="watched")


@pytest.mark.integration
def test_stage_compound_edit_rollback_and_watch_state(db_engine: Engine, tmp_path: Path) -> None:
    _, s = services(db_engine, tmp_path)
    work = create(s, "stage", "drama")
    draft = {"title": "Production", "form": "drama", "images": []}
    with pytest.raises(ValueError):
        change(
            s,
            work,
            "metadata-save",
            title=work["title"],
            form="drama",
            child_drafts=[draft, {**draft, "title": ""}],
        )
    after = s.run_object("visual", "detail", ObjectRequest(id=work["id"]))["item"]
    assert after["revision"] == work["revision"] and after["children"] == []
    work = change(s, work, "metadata-save", title=work["title"], form="drama", child_drafts=[draft])
    production = s.run_object("visual", "detail", ObjectRequest(id=work["children"][0]["id"]))[
        "item"
    ]
    assert production["entity_type"] == "production"
    production = change(
        s,
        production,
        "metadata-save",
        title=production["title"],
        form="drama",
        entity_type="production",
        parent_id=work["id"],
        child_drafts=[{**draft, "title": "Performance"}],
    )
    performance = s.run_object(
        "visual", "detail", ObjectRequest(id=production["children"][0]["id"])
    )["item"]
    assert len(performance["parents"]) == 2
    performance = change(s, performance, "status", status="watched")
    assert performance["status"] == "watched"
    assert (
        s.run_object("visual", "list", ObjectRequest(domain="stage", status="watched"))["total"]
        == 1
    )
    with pytest.raises(ValueError):
        change(
            s,
            production,
            "metadata-save",
            title="Cycle",
            form="drama",
            entity_type="production",
            parent_id=production["id"],
        )


@pytest.mark.integration
def test_images_and_movie_source_http(db_engine: Engine, tmp_path: Path) -> None:
    workflow, s = services(db_engine, tmp_path)
    out = io.BytesIO()
    Image.new("RGB", (16, 16), "white").save(out, format="PNG")
    encoded = "data:image/png;base64," + base64.b64encode(out.getvalue()).decode()
    w = create(
        s,
        "architecture",
        "cultural",
        images=[{"data_url": encoded, "kind": "plan", "caption": "Plan"}],
    )
    assert w["images"][0]["src"].startswith("data:image/webp;")
    assert "data_url" not in w["images"][0]
    listing = s.run_object("visual", "list", ObjectRequest(domain="architecture"))["items"][0]
    assert "images" not in listing and len(listing["cover"]["src"]) < 10000
    image_id = w["images"][0]["id"]
    w = change(
        s,
        w,
        "metadata-save",
        title=w["title"],
        form="cultural",
        images=[{"id": image_id, "kind": "section", "caption": "Section"}],
    )
    assert w["images"][0]["id"] == image_id and w["images"][0]["kind"] == "section"
    clip = tmp_path / "clip.webm"
    clip.write_bytes(b"synthetic-video-content")
    movie = create(s, "film", "feature", video_address=str(clip))
    app = create_workbench(db_engine, workflow.identity, s.scope, token="synthetic-art")
    with TestClient(
        app, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": "synthetic-art"}
    ) as client:
        result = client.post("/ui-api/art/film/detail", json={"id": str(movie["id"])}).json()
        assert "item" in result, result
        src = result["item"]["video_sources"][0]["src"]
        assert client.get(src, headers={"Range": "bytes=0-4"}).status_code == 206
        assert client.get(src).content == clip.read_bytes()
        assert client.get(src.replace("key=", "key=invalid")).status_code == 403
        assert (
            client.post(
                "/ui-api/art/visual/list", json={"domain": "sculpture", "actor": str(uuid4())}
            ).status_code
            == 422
        )
        assert (
            client.post("/ui-api/art/visual/list", json={"domain": "sculpture"}).status_code == 200
        )


@pytest.mark.integration
def test_literature_collections_preserve_text_and_resume(db_engine: Engine, tmp_path: Path) -> None:
    _, s = services(db_engine, tmp_path)
    lit = ArtService(db_engine, s.actor, s.scope)
    w = lit.run("create", ArtRequest(title="Text", language="zh", form="essay"))["item"]
    w = lit.run(
        "text-save",
        ArtRequest(
            id=w["id"], revision=w["revision"], kind="original", language="zh", body="Paragraph"
        ),
    )["item"]
    w = lit.run(
        "collection",
        ArtRequest(id=w["id"], revision=w["revision"], collection="featured", active=True),
    )["item"]
    assert w["collections"] == ["featured"] and w["texts"][0]["sections"][0]["paragraphs"] == [
        "Paragraph"
    ]
    assert lit.run("list", ArtRequest(collection="featured"))["total"] == 1
    assert lit.run("list", ArtRequest(collection="frequent"))["total"] == 0
