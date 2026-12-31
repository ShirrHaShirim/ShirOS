import base64
import json
import secrets
import sqlite3
from contextlib import closing
from io import BytesIO
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image, PngImagePlugin

from shiros.apps import private_space as vault
from shiros.private_space import PrivateSpace, password_digest


@pytest.fixture
def fixture(tmp_path, monkeypatch):
    scope = uuid4()
    space = PrivateSpace(tmp_path / "vault.sqlite", secrets.token_bytes(32))
    salt = secrets.token_bytes(16)
    verifier = password_digest("fixture", salt)
    monkeypatch.setattr(
        vault, "unlock", lambda s: (space, salt, verifier) if s == scope else None
    )
    app = FastAPI()
    vault.mount_owner(app, scope)
    vault.mount_approval(app, scope)
    return space, scope, TestClient(app)


def test_owner(fixture):
    space, _, client = fixture
    headers = {
        "X-Passwd": base64.b64encode(b"fixture").decode(),
        "X-PassKey": space.hourly_passkey(),
    }
    for missing in headers:
        assert (
            client.post(
                "/private-owner/list",
                headers={k: v for k, v in headers.items() if k != missing},
            ).status_code
            == 403
        )
    assert client.post("/private-owner/passkey", headers=headers).status_code == 404
    payload = {
        "name": "private-name.bin",
        "mime": "application/octet-stream",
        "section": "files",
        "folder": "hidden-folder",
        "data": base64.b64encode(b"private-bytes").decode(),
    }
    item = client.post("/private-owner/save", json=payload, headers=headers).json()[
        "id"
    ]
    assert client.post("/private-owner/read/" + item, headers=headers).json() == {
        "format": "unavailable"
    }
    [metadata] = client.post("/private-owner/list", headers=headers).json()
    assert metadata["name"] == payload["name"]
    assert metadata["folder"] == payload["folder"]
    assert metadata["section"] == payload["section"]
    ciphertext = space.database.read_bytes()
    assert all(
        value not in ciphertext
        for value in (b"private-name", b"private-bytes", b"hidden-folder", b'"section"')
    )
    client.post("/private-owner/delete/" + item, headers=headers)
    assert client.post("/private-owner/list", headers=headers).json() == []
    assert space.hourly_passkey(3599) != space.hourly_passkey(3600)
    for hour in range(100):
        key = space.hourly_passkey(hour * 3600)
        assert (
            len(key) == 32
            and any(c.isdigit() for c in key)
            and any(c.isalpha() for c in key)
            and not key.isalnum()
        )


def test_entries_created_before_collections(fixture):
    space, _, _ = fixture
    cases = {
        "image/jpeg": "gallery",
        "text/plain": "secrets",
        "application/pdf": "files",
    }
    with closing(sqlite3.connect(space.database)) as db, db:
        for mime in cases:
            item = uuid4()
            meta = json.dumps({"name": "fixture", "mime": mime}).encode()
            db.execute(
                "INSERT INTO items VALUES (?, ?, ?)",
                (
                    str(item),
                    space._seal(meta, item.bytes + b"meta"),
                    space._seal(b"contents", item.bytes + b"body"),
                ),
            )
    items = space.entries()
    assert {item["mime"]: item["section"] for item in items} == cases
    assert all(item["revision"] == 1 and item["folder"] == "" for item in items)


def test_secret_edits_reject_stale_revision_and_do_not_resurrect(fixture):
    space, _, client = fixture
    headers = {"X-Private-Session": space.start_session()}
    entry = {
        "name": "draft",
        "section": "secrets",
        "folder": "first",
        "mime": "text/plain",
        "data": base64.b64encode(b"first text").decode(),
    }
    item = client.post("/private-owner/save", headers=headers, json=entry).json()["id"]
    edit = {
        "id": item,
        "name": "edited",
        "mime": "text/plain",
        "revision": 1,
        "data": base64.b64encode(b"second text").decode(),
    }
    assert (
        client.post("/private-owner/save", headers=headers, json=edit).status_code
        == 200
    )
    edit["data"] = base64.b64encode(b"conflicting text").decode()
    assert (
        client.post("/private-owner/save", headers=headers, json=edit).status_code
        == 409
    )
    assert client.post("/private-owner/read/" + item, headers=headers).json() == {
        "format": "text",
        "text": "second text",
    }
    [saved] = client.post("/private-owner/list", headers=headers).json()
    assert (saved["revision"], saved["section"], saved["folder"]) == (
        2,
        "secrets",
        "first",
    )
    assert (
        client.post("/private-owner/delete/" + item, headers=headers).status_code == 200
    )
    edit["revision"] = 2
    assert (
        client.post("/private-owner/save", headers=headers, json=edit).status_code
        == 409
    )
    assert client.post("/private-owner/list", headers=headers).json() == []


def test_image_views_omit_original_payload_and_metadata(fixture):
    space, _, client = fixture
    headers = {"X-Private-Session": space.start_session()}
    meta = PngImagePlugin.PngInfo()
    marker = "private-source-metadata"
    meta.add_text("Description", marker)
    source = BytesIO()
    Image.new("RGB", (800, 400), "navy").save(source, format="PNG", pnginfo=meta)
    original = source.getvalue()
    item = space.save("fixture.png", "image/png", original, section="gallery")
    for action, size in (("thumbnail", (360, 180)), ("read", (800, 400))):
        result = client.post(f"/private-owner/{action}/{item}", headers=headers).json()
        assert result["format"] == "image" and result["mime"] == "image/webp"
        rendered = base64.b64decode(result["data"], validate=True)
        assert rendered != original and marker.encode() not in rendered
        with Image.open(BytesIO(rendered)) as preview:
            assert preview.format == "WEBP" and preview.size == size
            assert not preview.getexif()
    assert space.read(item) == original


def test_session_survives_rotation_and_restart_until_logout(fixture, monkeypatch):
    space, scope, first = fixture
    headers = {
        "X-Passwd": base64.b64encode(b"fixture").decode(),
        "X-PassKey": space.hourly_passkey(),
    }
    assert (
        first.post(
            "/private-owner/login", headers={"X-Passwd": headers["X-Passwd"]}
        ).status_code
        == 403
    )
    token = first.post("/private-owner/login", headers=headers).json()["session"]
    session = {"X-Private-Session": token}
    monkeypatch.setattr(space, "hourly_passkey", lambda: "new-hour")
    app = FastAPI()
    vault.mount_owner(app, scope)
    restarted = TestClient(app)
    assert restarted.post("/private-owner/login", headers=headers).status_code == 403
    assert restarted.post("/private-owner/list", headers=session).status_code == 200
    assert restarted.post("/private-owner/logout", headers=session).status_code == 200
    assert first.post("/private-owner/list", headers=session).status_code == 403
    assert not space.has_session(token)


@pytest.mark.asyncio
async def test_chat_consent(fixture, monkeypatch, tmp_path):
    from shiros.adapters.mcp import private_space as mcp

    space, scope, client = fixture
    registered = {}

    class Server:
        def tool(self, **kwargs):
            return lambda fn: registered.update({fn.__name__: fn})

    gateway = SimpleNamespace(client="deepseek", scope=scope, can=lambda action: True)
    mcp.register(Server(), gateway)
    assert not registered
    gateway.client = "chatgpt"
    mcp.register(Server(), gateway)
    monkeypatch.setattr(mcp, "unlock", vault.unlock)
    monkeypatch.setattr(mcp, "SESSION_ROOT", tmp_path)
    (tmp_path / "session.json").write_text('{"port":8001}')
    tool = registered["private_space"]

    class Decline:
        async def elicit(self, *args):
            return SimpleNamespace(action="decline")

    assert "result" not in await tool(Decline(), "passkey")
    reply = await tool(None, "passkey")
    ticket = reply["ticket"]
    assert "result" not in await tool(None, "passkey", ticket=ticket)
    headers = {
        "X-Shiros-Approval": "1",
        "X-Passwd": base64.b64encode(b"fixture").decode(),
    }
    assert client.post("/private-confirm/" + ticket, headers=headers).status_code == 200
    assert "result" not in await tool(None, "list", ticket=ticket)
    assert (await tool(None, "passkey", ticket=ticket))["result"][
        "passkey"
    ] == space.hourly_passkey()
    assert "result" not in await tool(None, "passkey", ticket=ticket)
