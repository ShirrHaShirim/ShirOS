"""Real PostgreSQL persistence, authority, reading semantics and browser boundary."""

from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench
from shiros.domains.art import ArtRequest, ArtService, parse_body
from shiros.domains.music import MusicRequest, MusicService, ObjectInput


def service(engine: Engine, root: Path, role: str = "owner") -> ArtService:
    workflow, scope = setup(engine, root, role)
    with engine.connect() as c:
        actor = workflow.identity.current(c)
    return ArtService(engine, actor, scope)


def person(s: ArtService, title: str = "Synthetic author") -> dict:
    return s.people("save", ArtRequest(title=title, kind="person"))["item"]


def create(s: ArtService, **extra) -> dict:
    return s.run(
        "create", ArtRequest(title="Synthetic literary work", language="zh", form="essay", **extra)
    )["item"]


def change(s: ArtService, w: dict, action: str, **extra) -> dict:
    return s.run(action, ArtRequest(id=w["id"], revision=w["revision"], **extra))["item"]


def test_parse_body_preserves_poetry_and_html() -> None:
    sections = parse_body("# 雨\r\n\r\n第一行\n第二行\n\n<script>literal</script>\n\n## 夜\n\n终")
    assert sections[0]["paragraphs"] == ["第一行\n第二行", "<script>literal</script>"]
    assert sections[1]["id"] == "section-2"
    assert parse_body("  \n\r\n") == []


@pytest.mark.integration
def test_empty_http_library_can_create_and_reconnect(db_engine: Engine, tmp_path: Path) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    app = create_workbench(db_engine, workflow.identity, scope, token="synthetic-art")
    with TestClient(app, base_url="http://127.0.0.1:8001") as client:
        assert client.post("/ui-api/art/literature/list", json={}).status_code == 403
        client.headers["X-Shiros-Token"] = "synthetic-art"
        empty = client.post("/ui-api/art/literature/list", json={}).json()
        assert empty["total"] == 0 and empty["items"] == [] and empty["resume"] is None
        assert empty["capabilities"]["create_works"]
        author = client.post("/ui-api/art/people/save", json={"title": "Synthetic writer"}).json()[
            "item"
        ]
        result = client.post(
            "/ui-api/art/literature/create",
            json={
                "title": "Synthetic book",
                "author_id": author["id"],
                "language": "zh",
                "form": "novel",
            },
        )
        assert result.status_code == 200, result.text
        w = result.json()["item"]
        assert w["author"]["id"] == author["id"] and w["texts"] == []
        assert (
            client.post("/ui-api/art/literature/list", json={"actor": str(uuid4())}).status_code
            == 422
        )
        assert (
            client.post("/ui-api/art/literature/detail", json={"id": str(uuid4())}).status_code
            == 404
        )
    app2 = create_workbench(db_engine, workflow.identity, scope, token="synthetic-art")
    with TestClient(
        app2, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": "synthetic-art"}
    ) as client:
        assert client.post("/ui-api/art/literature/list", json={}).json()["total"] == 1
        assert (
            client.post("/ui-api/art/literature/detail", json={"id": w["id"]}).json()["item"] == w
        )


@pytest.mark.integration
def test_texts_reviews_and_history_are_durable(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    author, translator = person(s), person(s, "Synthetic translator")
    w = create(s, author_id=author["id"], sources=[{"title": "A source", "note": "User supplied"}])
    w = change(s, w, "text-save", kind="original", language="zh", body="# 一\n\n行一\n行二\n\n末段")
    original = w["texts"][0]
    w = change(
        s,
        w,
        "text-save",
        kind="translation",
        language="en",
        translator_id=translator["id"],
        body="# One\n\nLine one.\nLine two.",
    )
    assert w["texts"][0] == original and w["texts"][1]["translator"]["id"] == translator["id"]
    for comment in ["First reading", "Another reading"]:
        w = change(s, w, "review", rating=6, comment=comment)
    assert [x["comment"] for x in w["review_history"]] == ["First reading", "Another reading"]
    old = dict(w)
    w = change(
        s,
        w,
        "metadata-save",
        title="Renamed",
        form="novel",
        language="zh",
        author_id=author["id"],
        summary="Updated",
        tags=["记忆"],
        themes=["河流"],
    )
    assert w["sources"] == [{"title": "A source", "note": "User supplied"}]
    assert w["texts"] == old["texts"] and w["review_history"] == old["review_history"]
    fresh = ArtService(db_engine, s.actor, s.scope).run("detail", ArtRequest(id=w["id"]))["item"]
    assert fresh == w
    history = s.run("history", ArtRequest(id=w["id"], limit=100))["items"]
    assert (
        len(history) == 6 and history[-1]["payload"]["before"]["title"] == "Synthetic literary work"
    )
    with pytest.raises(DBAPIError), db_engine.begin() as c:
        c.execute(text("DELETE FROM art_reviews WHERE work_id=:id"), {"id": w["id"]})
    with pytest.raises(DBAPIError), db_engine.begin() as c:
        c.execute(
            text("UPDATE art_history SET action='changed' WHERE entity_id=:id"), {"id": w["id"]}
        )


@pytest.mark.integration
def test_bookmarks_utf16_resume_read_priority_and_invalidations(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    translator = person(s)
    one, two = create(s), create(s)
    one = change(s, one, "status", status="wishlist")
    one = change(s, one, "text-save", kind="original", language="zh", body="# 一\n\n😀甲乙\n\n另行")
    original = one["texts"][0]["id"]
    one = change(s, one, "progress", text_id=original, section_id="section-1", text_offset=2)
    first = one["bookmark"]
    assert one["status"] == "reading"
    one = change(s, one, "progress", text_id=original, section_id="section-1", paragraph_index=1)
    second = one["bookmark"]
    assert len(one["bookmarks"]) == 2
    one = change(s, one, "progress", text_id=original, section_id="section-1", text_offset=2)
    assert one["bookmark"]["id"] == first["id"] and len(one["bookmarks"]) == 2
    result = s.run("list", ArtRequest(query="no-match", form="poetry", status="read", offset=50))
    assert result["items"] == [] and result["resume"]["bookmark_id"] == first["id"]
    assert result["resume"]["excerpt"] == "甲乙"
    one = change(s, one, "status", status="read")
    one = change(s, one, "bookmark-clear", bookmark_id=first["id"])
    assert one["status"] == "read" and one["bookmark"]["id"] == second["id"]
    one = change(s, one, "status", status="resume")
    one = change(s, one, "bookmark-clear", bookmark_id=second["id"])
    assert one["status"] == "wishlist" and s.run("list", ArtRequest())["resume"] is None
    one = change(
        s,
        one,
        "text-save",
        kind="translation",
        language="en",
        translator_id=translator["id"],
        body="Translated text",
    )
    translated = one["texts"][1]
    one = change(s, one, "progress", text_id=translated["id"], section_id="section-1")
    one = change(s, one, "progress", text_id=original, section_id="section-1", paragraph_index=1)
    with pytest.raises(ValueError, match="invalid_location"):
        change(s, one, "progress", text_id=two["id"], section_id="section-1")
    one = change(s, one, "text-save", text_id=original, language="zh", body="Changed original")
    assert one["texts"][1] == translated
    assert len(one["bookmarks"]) == 1 and one["bookmark"]["text_id"] == translated["id"]
    assert one["status"] == "reading"


@pytest.mark.integration
def test_scope_permissions_personal_isolation_and_conflicts(
    db_engine: Engine, tmp_path: Path
) -> None:
    s, other = service(db_engine, tmp_path / "one"), service(db_engine, tmp_path / "two")
    w = create(s)
    stranger = person(other)
    with pytest.raises(ValueError, match="person_not_found"):
        create(s, author_id=stranger["id"])
    with pytest.raises(ValueError, match="work_not_found"):
        other.run("detail", ArtRequest(id=w["id"]))
    with db_engine.begin() as c:
        c.execute(
            text("INSERT INTO local_grants VALUES (:a,:s,'owner')"),
            {"a": other.actor, "s": s.scope},
        )
    second = ArtService(db_engine, other.actor, s.scope)
    w = change(s, w, "text-save", kind="original", language="zh", body="阅读行")
    stale = dict(w)
    w = change(s, w, "progress", text_id=w["texts"][0]["id"], section_id="section-1")
    mine = w["bookmark"]["id"]
    view = second.run("detail", ArtRequest(id=w["id"]))["item"]
    assert view["bookmarks"] == [] and view["status"] == ""
    with pytest.raises(ValueError, match="bookmark_not_found"):
        change(second, view, "bookmark-clear", bookmark_id=mine)
    with pytest.raises(ValueError, match="revision_conflict"):
        change(s, stale, "review", rating=7)
    assert second.run("list", ArtRequest())["resume"] is None
    assert all(
        not x["action"].startswith("personal.")
        for x in second.run("history", ArtRequest(id=w["id"]))["items"]
    )
    with db_engine.begin() as c:
        c.execute(
            text("UPDATE local_grants SET role='reader' WHERE actor_id=:a AND scope_id=:s"),
            {"a": other.actor, "s": s.scope},
        )
    assert not second.run("list", ArtRequest())["capabilities"]["editing"]
    with pytest.raises(PermissionError):
        change(second, view, "status", status="read")
    with pytest.raises(PermissionError):
        second.people("save", ArtRequest(title="Rejected"))


@pytest.mark.integration
def test_music_person_is_referenced_live_without_polluting_music(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    music = MusicService(db_engine, s.actor, s.scope)
    musician = music.run(
        "save", MusicRequest(object=ObjectInput(kind="person", title="Synthetic artist"))
    )["item"]
    literary = person(s, "Synthetic writer only")
    w = create(s, author_id=musician["id"])
    assert w["author"]["id"] == musician["id"]
    with db_engine.connect() as c:
        assert (
            c.scalar(
                text("SELECT count(*) FROM music_objects WHERE id=:id"), {"id": literary["id"]}
            )
            == 0
        )
        assert (
            c.scalar(text("SELECT count(*) FROM entities WHERE id=:id"), {"id": musician["id"]})
            == 1
        )
    scoped = s.people("list", ArtRequest(domain="literature"))["items"]
    assert {UUID(str(x["id"])) for x in scoped} == {musician["id"], literary["id"]}
    assert len(s.people("list", ArtRequest())["items"]) == 2
    music.run(
        "save",
        MusicRequest(
            id=musician["id"],
            revision=musician["revision"],
            object=ObjectInput(kind="person", title="Renamed artist"),
        ),
    )
    assert s.run("detail", ArtRequest(id=w["id"]))["item"]["author"]["title"] == "Renamed artist"
    profile = s.people("detail", ArtRequest(id=musician["id"], domain="literature"))["item"]
    assert profile["contributions"][0]["id"] == w["id"]
    assert profile["domains"] == ["music", "literature"]


@pytest.mark.integration
def test_pagination_filters_and_duplicate_original_rejected(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    a = person(s, "Searchable writer")
    w = create(s, author_id=a["id"], tags=["tag-one"])
    for _ in range(3):
        create(s)
    assert s.run("list", ArtRequest(query="Searchable"))["total"] == 1
    assert s.run("list", ArtRequest(query="tag-one"))["total"] == 1
    page = s.run("list", ArtRequest(limit=2, offset=2))
    assert len(page["items"]) == 2 and page["total"] == 4
    w = change(s, w, "text-save", kind="original", language="zh", body="One original")
    with pytest.raises(ValueError, match="original_exists"):
        change(s, w, "text-save", kind="original", language="zh", body="Not another original")
    with pytest.raises(PermissionError):
        change(s, w, "review", rating=7, comment="password=synthetic-secret-value")
    assert s.run("detail", ArtRequest(id=w["id"]))["item"]["review_history"] == []


@pytest.mark.integration
def test_work_delete_is_revision_checked_and_keeps_history(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    w = create(s)
    with pytest.raises(ValueError, match="revision_conflict"):
        s.run("delete", ArtRequest(id=w["id"], revision=w["revision"] + 1))
    result = s.run("delete", ArtRequest(id=w["id"], revision=w["revision"]))
    assert result["deleted"] is True and result["revision"] == w["revision"] + 1
    assert result["capabilities"]["delete_works"] is True
    assert s.run("list", ArtRequest())["total"] == 0
    with pytest.raises(ValueError, match="work_not_found"):
        s.run("detail", ArtRequest(id=w["id"]))
    with db_engine.connect() as c:
        assert c.scalar(
            text("SELECT archived FROM art_work_records WHERE id=:id"), {"id": w["id"]}
        ) is True
        last = (
            c.execute(
                text(
                    "SELECT action,payload FROM art_history WHERE entity_id=:id "
                    "ORDER BY sequence DESC LIMIT 1"
                ),
                {"id": w["id"]},
            )
            .mappings()
            .one()
        )
    assert last["action"] == "delete"
    assert last["payload"]["title"] == "Synthetic literary work"


@pytest.mark.integration
def test_native_person_profile_is_editable_literature_data(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    p = person(s, "Old name")
    assert s.people("detail", ArtRequest(id=p["id"]))["capabilities"]["editing"] is True
    edited = s.people(
        "save",
        ArtRequest(
            id=p["id"],
            revision=p["revision"],
            title="New name",
            kind="person",
            description="About the writer",
            country="Ireland",
            aliases=["Synthetic alias"],
            languages=["en"],
            born_on="1882",
        ),
    )["item"]
    assert edited["title"] == "New name" and edited["country"] == "Ireland"
    assert edited["languages"] == ["en"] and edited["born_on"] == "1882"
    assert edited["description"] == "About the writer"
    fresh = s.people("detail", ArtRequest(id=p["id"]))["item"]
    assert fresh["title"] == "New name" and fresh["aliases"] == ["Synthetic alias"]
