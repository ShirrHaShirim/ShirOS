"""Archive byte integrity, access boundaries and memory export visibility."""

import base64
import io
import json
import zipfile
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench
from shiros.conversation_import import conversation_files
from shiros.file_library import FileLibrary, FileRequest, safe_filename, safe_folder_name
from shiros.markdown_export import memory_markdown


def exported_chat() -> bytes:
    return json.dumps(
        [
            {
                "id": "synthetic",
                "title": "合成对话",
                "current_node": "b",
                "mapping": {
                    "a": {
                        "parent": None,
                        "children": ["b", "c"],
                        "message": {"author": {"role": "user"}, "content": {"parts": ["你好"]}},
                    },
                    "b": {
                        "parent": "a",
                        "children": [],
                        "message": {
                            "author": {"role": "assistant"},
                            "content": {"parts": ["回复甲"]},
                        },
                    },
                    "c": {
                        "parent": "a",
                        "children": [],
                        "message": {
                            "author": {"role": "assistant"},
                            "content": {"parts": ["回复乙", {"image": "ref"}]},
                        },
                    },
                },
            }
        ],
        ensure_ascii=False,
    ).encode("utf-8")


def test_conversation_branches_and_zip() -> None:
    data = exported_chat()
    files = conversation_files(data, "conversations.json")
    markdown = files[0][1].decode("utf-8")
    assert all(
        x in markdown for x in ["你好", "回复甲", "回复乙", '"parent": "a"', '"image": "ref"']
    )
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as z:
        z.writestr("conversations.json", data)
        z.writestr("../ignored", "not extracted")
    assert conversation_files(archive.getvalue(), "export.zip") == files
    with pytest.raises(ValueError, match="files.invalid_conversations"):
        conversation_files(b'[{"title":"no messages"}]', "conversations.json")
    with pytest.raises(ValueError):
        conversation_files(b"invalid zip", "export.zip")



@pytest.mark.integration
def test_file_types_and_sort_across_pages(
    db_engine: Engine, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from shiros import domain_search
    from shiros.rag_model import RagModelUnavailable

    def unavailable(*_: object) -> None:
        raise RagModelUnavailable()

    monkeypatch.setattr(domain_search, "encode_passages", unavailable)
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.begin() as c:
        files = FileLibrary(db_engine, workflow.identity.current(c), scope)

        def run(action: str, **args: Any) -> dict[str, Any]:
            return files.run(action, FileRequest(**args), connection=c)

        folder = run("folder-create", name="Nested")["id"]
        for i in range(110):
            run(
                "upload",
                filename=f"sample{i:03}.PNG",
                data=base64.b64encode(bytes(i)).decode(),
                folder_id=folder if i == 109 else None,
            )
        run("upload", filename="sample.pdf", data="YQ==")
        run("upload", filename="sample", data="Yg==")
        for mode in (None, "light"):
            results = [
                run(
                    "list",
                    query="sample",
                    mode=mode,
                    file_type="image",
                    sort_by="size",
                    sort_dir="asc",
                    limit=50,
                    offset=offset,
                )
                for offset in (0, 50, 100)
            ]
            assert all(page["total"] == 110 and not page["folders"] for page in results)
            rows = [item for page in results for item in page["items"]]
            assert [row["size"] for row in rows] == list(range(110))
            assert rows[-1]["folder_path"][0]["name"] == "Nested"
        root = run("list", file_type="image", sort_by="name", sort_dir="desc", limit=50, offset=100)
        assert root["total"] == 109 and [f["id"] for f in root["folders"]] == [folder]
        assert [f["filename"] for f in root["items"]] == [
            f"sample{i:03}.PNG" for i in range(8, -1, -1)
        ]
        assert [f["filename"] for f in run("list", file_type="other")["items"]] == ["sample"]
        assert run("list", file_type="document")["total"] == 1
        assert run("list", folder_id=folder, file_type="document")["total"] == 0


def test_markdown_utf8_and_filename() -> None:
    result = memory_markdown(
        {
            "title": "记忆\n标题",
            "text": "完整正文\n# 原标题",
            "revision": 2,
            "source_records": [{"title": "来源", "text": "证据"}],
        }
    )
    assert "# 记忆 标题" in result and "完整正文\n# 原标题" in result and "证据" in result
    assert "/" not in safe_filename("../../bad/file.txt")


def test_folder_names_are_normalized_and_reject_paths() -> None:
    assert safe_folder_name("  项目  ") == "项目"
    assert safe_folder_name("A  B") == "A B"
    for bad in ("", "..", "a/b", "a\\b", "a" * 121, "bad\x00name"):
        with pytest.raises(ValueError, match="files.invalid_folder_name"):
            safe_folder_name(bad)


@pytest.mark.integration
def test_folders_navigate_move_search_and_delete_safely(db_engine: Engine, tmp_path: Path) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        actor = workflow.identity.current(c)
    files = FileLibrary(db_engine, actor, scope)
    project = files.run("folder-create", FileRequest(name="项目"))
    year = files.run("folder-create", FileRequest(name="2026", folder_id=project["id"]))
    tree = files.run("folder-tree", FileRequest())["folders"]
    assert [item["path"] for item in tree] == ["项目", "项目 / 2026"]
    with pytest.raises(ValueError, match="files.folder_exists"):
        files.run("folder-create", FileRequest(name="2026", folder_id=project["id"]))
    with pytest.raises(ValueError, match="files.folder_not_found"):
        files.run("folder-create", FileRequest(name="other", folder_id=uuid4()))
    item = files.run(
        "upload",
        FileRequest(
            filename="报告.txt",
            data=base64.b64encode(b"report").decode(),
            folder_id=year["id"],
        ),
    )
    listing = files.run("list", FileRequest(folder_id=year["id"]))
    assert [part["name"] for part in listing["breadcrumb"]] == ["项目", "2026"]
    assert [entry["filename"] for entry in listing["items"]] == ["报告.txt"]
    assert listing["total"] == 1
    search = files.run("list", FileRequest(query="报告"))
    assert search["total"] == 1 and search["folders"] == []
    assert [part["name"] for part in search["items"][0]["folder_path"]] == ["项目", "2026"]
    with pytest.raises(ValueError, match="files.invalid_folder_move"):
        files.run("folder-move", FileRequest(id=project["id"], target_folder_id=year["id"]))
    renamed = files.run("folder-rename", FileRequest(id=year["id"], name="2026 年"))
    assert renamed["name"] == "2026 年"
    deleted = files.run("folder-delete", FileRequest(id=project["id"]))
    assert deleted == {"ok": True, "files_moved": 0, "folders_moved": 1}
    assert [item["path"] for item in files.run("folder-tree", FileRequest())["folders"]] == [
        "2026 年"
    ]
    assert [
        entry["filename"] for entry in files.run("list", FileRequest(folder_id=year["id"]))["items"]
    ] == ["报告.txt"]
    with pytest.raises(ValueError, match="files.folder_not_found"):
        files.run("file-move", FileRequest(id=item["id"], target_folder_id=uuid4()))
    moved = files.run("file-move", FileRequest(id=item["id"], target_folder_id=None))
    assert moved == {"ok": True, "folder_id": None}
    assert [entry["filename"] for entry in files.run("list", FileRequest())["items"]] == [
        "报告.txt"
    ]
    files.run("folder-delete", FileRequest(id=year["id"]))
    assert files.run("folder-tree", FileRequest())["folders"] == []
    with db_engine.connect() as c:
        actions = set(
            c.scalars(text("SELECT action FROM file_audit WHERE scope_id=:scope"), {"scope": scope})
        )
    assert {"folder.create", "folder.rename", "folder.delete", "file.move"} <= actions
    isolated = files.run("folder-create", FileRequest(name="隔离"))
    other, other_scope = setup(db_engine, tmp_path / "folders-other")
    with db_engine.connect() as c:
        other_actor = other.identity.current(c)
    with pytest.raises(ValueError, match="files.folder_not_found"):
        FileLibrary(db_engine, other_actor, other_scope).run(
            "list", FileRequest(folder_id=isolated["id"])
        )


@pytest.mark.integration
def test_file_roundtrip_scope_permissions_and_sync(db_engine: Engine, tmp_path: Path) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        actor = workflow.identity.current(c)
    files = FileLibrary(db_engine, actor, scope)
    raw = b"\x00\xff<html>not rendered</html>"
    value = FileRequest(
        filename="原件.bin", data=base64.b64encode(raw).decode(), external_key="test:key"
    )
    first = files.run("upload", value)
    assert files.run("read", FileRequest(id=first["id"]))["content"] == raw
    second = files.run(
        "upload", value.model_copy(update={"data": base64.b64encode(b"updated").decode()})
    )
    assert first["id"] == second["id"]
    assert files.run("list", FileRequest())["total"] == 1
    other, other_scope = setup(db_engine, tmp_path / "other")
    with db_engine.connect() as c:
        other_actor = other.identity.current(c)
    with pytest.raises(ValueError, match="files.not_found"):
        FileLibrary(db_engine, other_actor, other_scope).run("read", FileRequest(id=first["id"]))
    with pytest.raises(ValueError):
        files.run("upload", FileRequest(data="invalid base64!"))
    before = files.run("list", FileRequest())["total"]
    with pytest.raises(ValueError):
        files.run("conversation-import", FileRequest(data=base64.b64encode(b"invalid").decode()))
    assert files.run("list", FileRequest())["total"] == before
    result = files.run(
        "conversation-import",
        FileRequest(filename="conversations.json", data=base64.b64encode(exported_chat()).decode()),
    )
    assert result == {"conversations": 1, "files": 2}
    with db_engine.connect() as c:
        assert c.scalar(text("SELECT count(*) FROM memories WHERE scope_id=:s"), {"s": scope}) == 0
    files.run("delete", FileRequest(id=first["id"]))
    reader, reader_scope = setup(db_engine, tmp_path / "reader", "reader")
    with db_engine.connect() as c:
        reader_actor = reader.identity.current(c)
    with pytest.raises(PermissionError):
        FileLibrary(db_engine, reader_actor, reader_scope).run("upload", value)


@pytest.mark.integration
def test_http_export_visibility_download_and_core(db_engine: Engine, tmp_path: Path) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    token = "synthetic-token"
    app = create_workbench(db_engine, workflow.identity, scope, token=token, music_enabled=False)
    with TestClient(app, base_url="http://127.0.0.1:8001") as client:
        assert client.post("/ui-api/export-md", json={}).status_code == 403
        client.headers["X-Shiros-Token"] = token
        preview = workflow.preview_text(scope, "Synthetic memory.md", "Synthetic full export text")
        candidate = workflow.stage(scope, preview.id)
        memory = workflow.approve(scope, candidate.id, candidate.revision)
        response = client.post("/ui-api/export-md", json={})
        assert response.status_code == 200 and "Synthetic full export text" in response.text
        single = client.post("/ui-api/export-md", json={"id": str(memory.memory_id)})
        assert (
            str(memory.memory_id) in single.text
            and "text/markdown" in single.headers["content-type"]
        )
        workflow.hide(scope, memory.memory_id, True)
        assert "Synthetic full export text" not in client.post("/ui-api/export-md", json={}).text
        assert (
            client.post("/ui-api/export-md", json={"id": str(memory.memory_id)}).status_code == 400
        )
        result = client.post(
            "/ui-api/files/upload",
            json={
                "filename": "test.html",
                "data": base64.b64encode(b"<script>alert(1)</script>").decode(),
            },
        )
        response = client.post("/ui-api/files/read", json={"id": result.json()["id"]})
        assert response.content == b"<script>alert(1)</script>"
        assert response.headers["content-type"] == "application/octet-stream"
        assert response.headers["content-disposition"].startswith("attachment;")
        folder = client.post("/ui-api/files/folder-create", json={"name": "项目"})
        assert folder.status_code == 200
        folder_id = folder.json()["id"]
        assert [
            entry["name"] for entry in client.post("/ui-api/files/list", json={}).json()["folders"]
        ] == ["项目"]
        moved = client.post(
            "/ui-api/files/file-move",
            json={"id": result.json()["id"], "target_folder_id": folder_id},
        )
        assert moved.status_code == 200
        assert [
            entry["filename"]
            for entry in client.post("/ui-api/files/list", json={"folder_id": folder_id}).json()[
                "items"
            ]
        ] == ["test.html"]
        assert client.post("/ui-api/music/list", json={}).status_code == 404
        assert '<script src="/assets/music.js"' not in client.get("/").text
