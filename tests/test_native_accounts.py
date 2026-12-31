"""Account slots are local metadata. Never save credentials to the registry."""

import json
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from shiros import deepseek_bridge
from shiros.apps import native_accounts as slots
from shiros.apps.native_agents import mount


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(slots, "FILE", tmp_path / "slots.json")
    app = FastAPI()
    actor = uuid4()
    flow = SimpleNamespace(require_backup_admin=lambda scope: None)
    mount(app, flow, uuid4(), lambda require: actor)
    with TestClient(app) as test:
        yield lambda op, **kwargs: test.post("/ui-api/native/" + op, json=kwargs)


def test_new_and_renamed_slots(client):
    data = client("accounts", profile="codex").json()
    assert set(row["id"] for row in data["items"]) == set(slots.BASE)
    assert not slots.FILE.exists()
    assert not slots.registered("codex-3")
    assert client("options", profile="codex-3").status_code == 400
    assert client("account-add", profile="codex").status_code == 400
    result = client("account-add", profile="codex", label="Third", confirm=True)
    assert result.json()["profile"] == "codex-3"
    assert slots.registered("codex-3")
    assert client("account-name", profile="codex-alt", label="third", confirm=True).json() == {
        "error": "account_duplicate"
    }
    assert client("account-name", profile="codex-alt", label="B", confirm=True).is_success
    assert json.loads(slots.FILE.read_text("utf-8")) == {"codex-3": "Third", "codex-alt": "B"}
    assert client("account-add", profile="antigravity", confirm=True).status_code == 400
    for i in range(4, 9):
        assert (
            client("account-add", profile="codex", confirm=True).json()["profile"] == f"codex-{i}"
        )
    assert client("account-add", profile="codex", confirm=True).status_code == 400


def test_credential_goes_to_confirmed_slot_only(client, monkeypatch):
    saved = []
    monkeypatch.setattr(deepseek_bridge, "configure", lambda name, secret: saved.append(name))
    assert client("account-add", profile="deepseek", confirm=True).json()["profile"] == "deepseek-2"
    for slot, confirm in [("codex", True), ("deepseek-3", True), ("deepseek-2", False)]:
        resp = client("account-key", profile=slot, key="synthetic-secret", confirm=confirm)
        assert resp.status_code == 400 and "synthetic-secret" not in resp.text
    assert client(
        "account-key", profile="deepseek-2", key="synthetic-secret", confirm=True
    ).json() == {"saved": True}
    assert saved == ["deepseek-2"] and "synthetic-secret" not in slots.FILE.read_text("utf-8")


def test_non_owner_cannot_get_account_metadata():
    def deny(scope):
        raise PermissionError

    app = FastAPI()
    mount(app, SimpleNamespace(require_backup_admin=deny), uuid4(), lambda require: uuid4())
    with TestClient(app) as test:
        assert test.post("/ui-api/native/accounts", json={"profile": "codex"}).status_code == 403
