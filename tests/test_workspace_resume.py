"""A desktop owner can resume one typed location without changing their appearance preference."""

from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench


@pytest.mark.integration
def test_resume_lifecycle(db_engine: Engine, tmp_path: Path) -> None:
    path = "/ui-api/preferences/resume"
    workflow, scope = setup(db_engine, tmp_path)
    app = create_workbench(db_engine, workflow.identity, scope, token="resume-test")
    with TestClient(app, base_url="http://127.0.0.1:8001") as client:
        assert client.post(path, json={}).status_code == 403
        client.headers["X-Shiros-Token"] = "resume-test"
        empty = {"revision": 0, "location": None}
        assert client.post("/ui-api/session", json={}).json()["resume"] == empty
        theme = client.post("/ui-api/preferences/theme", json={}).json()
        loc = {"kind": "book", "id": str(uuid4()), "chapter": str(uuid4()), "scroll": 312}
        result = client.post(path, json={"location": loc, "revision": 0}).json()
        assert result == {"revision": 1, "location": loc}
        for extra in (
            {"token": "secret"},
            {"kind": "private"},
            {"url": "/private-space"},
            {"title": "not stored"},
        ):
            assert (
                client.post(path, json={"revision": 1, "location": loc | extra}).status_code == 422
            )
        assert client.post("/ui-api/session", json={}).json()["resume"] == result
        assert client.post(path, json={"revision": 1, "location": None}).json()["location"] is None
        stale = client.post(path, json={"revision": 1, "location": loc})
        assert stale.status_code == 409 and stale.json() == {"revision": 2, "location": None}
        assert client.post("/ui-api/preferences/theme", json={}).json() == theme

    for role in ["owner", "reader"]:
        different, other_scope = setup(db_engine, tmp_path, role)
        other = create_workbench(db_engine, different.identity, other_scope, token="other")
        with TestClient(
            other, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": "other"}
        ) as client:
            assert client.post("/ui-api/session", json={}).json()["resume"] == (
                empty if role == "owner" else None
            )
            if role == "reader":
                assert client.post(path, json={"revision": 0, "location": loc}).status_code == 403


@pytest.mark.integration
def test_resume_resolves_live_visible_titles(db_engine: Engine, tmp_path: Path) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    app = create_workbench(db_engine, workflow.identity, scope, token="resume-test")
    path = "/ui-api/preferences/resume"
    base = "http://127.0.0.1:8001"
    with TestClient(app, base_url=base, headers={"X-Shiros-Token": "resume-test"}) as client:

        def post(action: str, body: dict[str, Any]) -> dict[str, Any]:
            response = client.post("/ui-api/" + action, json=body)
            response.raise_for_status()
            return response.json()

        folder = post("files/folder-create", {"name": "Test folder"})
        book = post("kb/project-save", {"name": "Test book", "request_id": str(uuid4())})["project"]
        card = post(
            "kb/entry-save",
            {
                "title": "Test card",
                "project_id": book["id"],
                "request_id": str(uuid4()),
            },
        )["entry"]
        recording = post(
            "music/save", {"object": {"title": "Test recording", "kind": "recording"}}
        )["item"]
        revision = 0
        for kind, item in (
            ("folder", folder),
            ("book", book),
            ("recording", recording),
            ("card", card),
        ):
            location = {"kind": kind, "id": item["id"]}
            saved = post("preferences/resume", {"location": location, "revision": revision})
            revision = saved["revision"]
            assert saved["location"]["title"] == "Test " + kind
            assert client.post("/ui-api/session", json={}).json()["resume"] == saved
            with db_engine.connect() as c:
                assert not c.scalar(
                    text(
                        "SELECT location ? 'title' FROM workspace_resume "
                        "WHERE scope_id=:s AND actor_id=:a"
                    ),
                    {"s": scope, "a": workflow.identity.current(c)},
                )

        with db_engine.begin() as c:
            c.execute(
                text("UPDATE kb_entries SET title='Renamed' WHERE id=:id"), {"id": card["id"]}
            )
        assert (
            client.post(path, content="null", headers={"Content-Type": "application/json"}).json()[
                "location"
            ]["title"]
            == "Renamed"
        )
        with db_engine.begin() as c:
            c.execute(text("UPDATE kb_projects SET deleted=true WHERE id=:id"), {"id": book["id"]})
        assert (
            "title"
            not in client.post(
                path, content="null", headers={"Content-Type": "application/json"}
            ).json()["location"]
        )
        saved = post(
            "preferences/resume",
            {"revision": revision, "location": {"kind": "book", "id": book["id"]}},
        )
        assert "title" not in saved["location"]
        with db_engine.begin() as c:
            c.execute(text("UPDATE kb_projects SET deleted=false WHERE id=:id"), {"id": book["id"]})
            c.execute(text("UPDATE kb_entries SET deleted=true WHERE id=:id"), {"id": card["id"]})
        saved = post(
            "preferences/resume",
            {"revision": saved["revision"], "location": {"kind": "card", "id": card["id"]}},
        )
        assert "title" not in saved["location"]

    other, other_scope = setup(db_engine, tmp_path)
    app = create_workbench(db_engine, other.identity, other_scope, token="other")
    with TestClient(app, base_url=base, headers={"X-Shiros-Token": "other"}) as client:
        saved = client.post(
            path, json={"revision": 0, "location": {"kind": "folder", "id": folder["id"]}}
        ).json()
        assert "title" not in saved["location"]
