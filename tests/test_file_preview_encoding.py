"""Verify online text editing against a synthetic library."""

import base64
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench


@pytest.mark.integration
@pytest.mark.parametrize(
    "bom, encoding",
    [(b"\xff\xfe", "utf-16le"), (b"\xfe\xff", "utf-16be"), (b"\xef\xbb\xbf", "utf-8")],
)
def test_online_edits_preserve_text_encoding(
    db_engine: Engine, tmp_path: Path, bom: bytes, encoding: str
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    app = create_workbench(
        db_engine, workflow.identity, scope, token="fixture", music_enabled=False
    )
    with TestClient(
        app, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": "fixture"}
    ) as client:
        source = "# 原文\r\n" + "😀" * 65003 + "尾"
        raw = bom + source.encode(encoding)
        upload = client.post(
            "/ui-api/files/upload",
            json={
                "filename": "fixture.md",
                "data": base64.b64encode(raw).decode(),
            },
        )
        upload.raise_for_status()
        ident = upload.json()["id"]
        first = client.post(
            "/ui-api/files/read-version", json={"id": ident, "revision": 1, "limit": 65}
        ).json()
        rest = client.post(
            "/ui-api/files/read-version",
            json={"id": ident, "revision": 1, "offset": first["next_offset"]},
        ).json()
        assert first["text"] + rest["text"] == source
        saved = client.post(
            "/ui-api/files/save-text",
            json={
                "id": ident,
                "expected_revision": 1,
                "filename": "fixture.md",
                "content": source + "改",
            },
        )
        saved.raise_for_status()
        assert client.post("/ui-api/files/read", json={"id": ident, "revision": 1}).content == raw
        assert client.post("/ui-api/files/read", json={"id": ident}).content == bom + (
            source + "改"
        ).encode(encoding)
        restored = client.post(
            "/ui-api/files/restore-version",
            json={
                "id": ident,
                "target_revision": 1,
                "expected_revision": saved.json()["revision"],
            },
        )
        restored.raise_for_status()
        assert client.post("/ui-api/files/read", json={"id": ident}).content == raw
