"""The workbench distinguishes room ownership from ordinary scope permissions."""

import base64
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any
from unittest.mock import Mock
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from shiros import board_runner
from shiros.apps import board
from shiros.board import Row
from shiros.review_workflow import ReviewWorkflow


def test_owner_guard_credential_rejection_and_actor_isolation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    app = FastAPI()
    monkeypatch.setattr(board, "ROOT", tmp_path / "private")
    owner = uuid4()
    scope = uuid4()
    actor = owner
    workflow = Mock(spec=ReviewWorkflow)

    def guard(admin: bool) -> UUID:
        assert admin
        return actor

    board.mount(app, workflow, scope, guard)
    workflow.require_backup_admin.side_effect = PermissionError("fake owner details")
    with TestClient(app) as client:
        for action in ("create", "state", "detail", "audit", "download", "approve"):
            response = client.post("/ui-api/board/" + action, json={})
            assert response.status_code == 403 and "fake owner" not in response.text
        assert not board.ROOT.exists()
        workflow.require_backup_admin.side_effect = None
        fake = "api_key=example_invalid_token"
        for data in ({"token": fake}, [fake], {"name": fake}):
            response = client.post("/ui-api/board/create", json=data)
            assert response.status_code == 400 and fake not in response.text
        response = client.post("/ui-api/board/create", json={"name": "Owner only"})
        response.raise_for_status()
        assert response.headers["cache-control"] == "no-store"
        room = response.json()["room"]["id"]
        for data in ({"content": fake}, {"data": base64.b64encode(fake.encode()).decode()}):
            response = client.post(
                "/ui-api/board/file", json={"room": room, "name": "x.txt", **data}
            )
            assert response.status_code == 400 and fake not in response.text
        actor = uuid4()
        assert client.post("/ui-api/board/state", json={}).json()["rooms"] == []
        for action in ("state", "detail", "audit"):
            response = client.post("/ui-api/board/" + action, json={"room": room})
            assert response.json()["error"] == "board.room"
        actor = owner
        assert client.post("/ui-api/board/state", json={}).json()["room"]["id"] == room
        assert fake.encode() not in (board.ROOT / scope.hex / f"{owner.hex}.sqlite3").read_bytes()


def test_api_stream_detail_and_inflight_owner_change(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    app = FastAPI()
    monkeypatch.setattr(board, "ROOT", tmp_path)
    workflow = Mock(spec=ReviewWorkflow)
    actor = uuid4()
    stale = threading.Event()
    checked = threading.Event()
    release = threading.Event()
    started = threading.Event()

    def guard(admin: bool) -> UUID:
        assert admin
        if stale.is_set():
            checked.set()
            return uuid4()
        return actor

    def run(
        member: Row,
        context: Row,
        stop: threading.Event,
        emit: Callable[[str], None],
        *,
        on_event: Callable[[str, str], None],
        **_: Any,
    ) -> list[Row]:
        on_event("summary", "private summary")
        emit("draft")
        started.set()
        release.wait(5)
        stale.set()
        return [dict(kind="notice", text="must not commit", target="")]

    board.mount(app, workflow, uuid4(), guard)
    monkeypatch.setattr(board_runner, "run", run)
    with TestClient(app) as client:

        def post(action: str, **body: Any) -> Row:
            response = client.post("/ui-api/board/" + action, json=body)
            response.raise_for_status()
            return dict(response.json())

        config = dict(
            name="A",
            kind="api",
            profile="test",
            model="demo",
            settings_revision="local",
            admin=True,
        )
        room = post("create", name="Test", members=[config])["room"]
        key = room["id"]
        member = room["members"][0]["id"]
        post("say", room=key, text="work", confirm=True)
        assert started.wait(2)
        assert "private summary" not in str(post("state", room=key))
        job = post("detail", room=key, member=member)["jobs"][0]
        assert job["events"][0]["text"] == "private summary"
        assert job["answer"] == "draft" and job["state"] == "running"
        release.set()
        assert checked.wait(2)
        # Once the old owner returns, the stale worker's operation must stay revoked.
        stale.clear()
        end = time.monotonic() + 3
        while time.monotonic() < end:
            result = post("state", room=key)["room"]
            if result["jobs"][0]["state"] == "failed":
                break
            time.sleep(0.01)
        assert result["jobs"][0]["error"] == "denied"
        assert result["notice"] == "" and len(result["messages"]) == 1
