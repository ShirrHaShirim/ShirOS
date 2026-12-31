"""Browser permission boundary and synthetic human-review HTTP workflow."""

from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench


@pytest.mark.integration
def test_person_archive_relationship_filter_and_profile_revision(
    db_engine: Engine, tmp_path: Path
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    app = create_workbench(db_engine, workflow.identity, scope, token="people-test")
    with TestClient(
        app, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": "people-test"}
    ) as client:
        save = "/ui-api/personal-entry-save"
        archive = {"personal_archive": "person_note"}
        body = "【人物档案 v1】\n【关系】朋友\n【别名】Orchid"
        old = client.post(
            save,
            json={
                "personal_entry": "person_note",
                "title": "Legacy",
                "text": "Old prose preserved",
            },
        ).json()
        assert old["status"] == "approved"
        person = client.post(
            save,
            json={
                "personal_entry": "person_note",
                "title": "Synthetic nickname",
                "text": body,
            },
        ).json()
        assert person["status"] == "approved"
        person_id = person["memory_id"]
        friend = client.post(
            "/ui-api/library",
            json={
                **archive,
                "person_relation": "朋友",
                "query": "Orchid",
                "limit": 1,
            },
        ).json()
        assert friend["total"] == 1
        assert friend["items"][0]["memory_id"] == person_id
        legacy = client.post(
            "/ui-api/library", json={**archive, "person_relation": "未分类"}
        ).json()
        assert [item["memory_id"] for item in legacy["items"]] == [old["memory_id"]]
        edit = {
            "personal_entry": "person_note",
            "id": person_id,
            "revision": 1,
            "request_id": str(uuid4()),
            "title": "Updated nickname",
            "text": body.replace("朋友", "同事") + "\n\n## 往来时间线\n> Second encounter",
        }
        updated = client.post(save, json=edit).json()
        assert updated["edited"] and updated["memory_id"] == person_id and updated["revision"] == 2
        stale = client.post(save, json={**edit, "request_id": str(uuid4()), "title": "Stale"})
        assert stale.json()["error"] == "memory.revision_conflict"
        renamed = client.post(
            "/ui-api/library",
            json={
                **archive,
                "person_relation": "同事",
                "query": "Second encounter",
            },
        ).json()["items"][0]
        assert renamed["memory_id"] == person_id and "Updated nickname" in renamed["title"]
        assert not client.post("/ui-api/library", json={}).json()["items"]
        diary = client.post(
            save,
            json={
                "personal_entry": "diary",
                "title": "2026-11-18",
                "text": "Synthetic diary",
            },
        ).json()
        assert client.post(save, json={**edit, "id": diary["memory_id"]}).status_code == 400


@pytest.mark.integration
def test_browser_review_roundtrip(db_engine: Engine, tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setattr("shiros.apps.workbench.MAX_MEMORY_REQUEST_BYTES", 400000)
    workflow, scope = setup(db_engine, tmp_path)
    token = "synthetic-test-capability"
    app = create_workbench(db_engine, workflow.identity, scope, token=token)
    with TestClient(app, base_url="http://127.0.0.1:8001") as client:
        assert client.post("/ui-api/session", json={}).status_code == 403
        client.headers["X-Shiros-Token"] = token
        landing = client.get("/")
        assert landing.status_code == 200 and token not in landing.text
        assert landing.headers["cache-control"] == "no-store"
        assert "frame-ancestors 'none'" in landing.headers["content-security-policy"]
        asset = client.get("/assets/app.js", headers={"Accept-Encoding": "gzip"})
        assert asset.status_code == 200 and asset.headers["content-encoding"] == "gzip"
        assert "no-cache" in asset.headers["cache-control"]
        assert asset.text.startswith("(() => {")
        cached = client.get("/assets/app.js", headers={"If-None-Match": asset.headers["etag"]})
        assert cached.status_code == 304 and not cached.content
        assert client.post("/ui-api/session", json={}).headers["cache-control"] == "no-store"
        assert client.post("/ui-api/session", json={}).json()["stats"]["memories"] == 0
        assert client.post("/ui-api/session", json={"actor": str(uuid4())}).status_code == 422
        for headers in (
            {"Origin": "https://evil.invalid"},
            {"Host": "evil.invalid:8001"},
            {"Sec-Fetch-Site": "cross-site"},
        ):
            assert client.post("/ui-api/session", json={}, headers=headers).status_code == 403
        preview = client.post(
            "/ui-api/preview",
            json={
                "title": "Synthetic browser note",
                "text": "My health algebra observation",
            },
        ).json()
        assert preview["privacy"]["persistence_allowed"]
        assert client.post("/ui-api/memories", json={}).json()["items"] == []
        candidate = client.post("/ui-api/stage", json={"id": preview["id"]}).json()
        assert candidate["status"] == "pending"
        assert len(client.post("/ui-api/queue", json={}).json()["items"]) == 1
        assert (
            client.post(
                "/ui-api/edit", json={"id": candidate["id"], "text": "password=synthetic-secret"}
            ).status_code
            == 403
        )
        assert (
            client.post("/ui-api/approve", json={"id": candidate["id"], "revision": 99}).status_code
            == 400
        )
        result = client.post(
            "/ui-api/approve", json={"id": candidate["id"], "revision": candidate["revision"]}
        )
        assert result.status_code == 200, result.text
        memory = result.json()
        assert len(client.post("/ui-api/memories", json={"query": "algebra"}).json()["items"]) == 1
        assert (
            client.post(
                "/ui-api/revoke", json={"id": candidate["source_id"], "kind": "intake_source"}
            ).status_code
            == 200
        )
        assert client.post("/ui-api/memories", json={}).json()["items"] == []
        assert (
            client.post("/ui-api/memory", json={"id": memory["memory_id"]}).json()["memory"] is None
        )
        assert (
            client.post(
                "/ui-api/session",
                content="x" * 400001,
                headers={"Content-Type": "application/json"},
            ).status_code
            == 413
        )
        rejected = client.post(
            "/ui-api/preview", json={"title": "secret.txt", "text": "password=synthetic-private"}
        ).json()
        assert client.post("/ui-api/stage", json={"id": rejected["id"]}).status_code == 403


@pytest.mark.integration
def test_browser_reader_cannot_write(db_engine: Engine, tmp_path: Path) -> None:
    workflow, scope = setup(db_engine, tmp_path, "reader")
    app = create_workbench(db_engine, workflow.identity, scope, token="synthetic")
    with TestClient(
        app, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": "synthetic"}
    ) as client:
        assert client.post("/ui-api/memories", json={}).status_code == 200
        assert client.post("/ui-api/preview", json={"text": "Synthetic"}).status_code == 403
        assert (
            client.post("/ui-api/approve", json={"id": str(uuid4()), "revision": 1}).status_code
            == 403
        )
        assert client.post("/ui-api/tag-create", json={"name": "Synthetic"}).status_code == 403


@pytest.mark.integration
def test_memory_passage_modes_respect_library_scope(
    db_engine: Engine, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from shiros import rag_retrieval

    workflow, scope = setup(db_engine, tmp_path)
    records = []
    for title in ("Piano", "Orchestra"):
        item = workflow.preview_text(scope, title + ".txt", title + " synthetic excerpt")
        records.append(workflow.approve(scope, workflow.stage(scope, item.id).id))

    def recall(engine, scope_id, query, *, sources, mode, memory_ids, **kwargs):
        assert scope_id == scope and sources == ("memory",) and query == "钢琴"
        assert memory_ids == [records[0].memory_id]
        return {
            "mode": mode, "requested_mode": mode, "warning": None,
            "results": [
                {"id": str(m.memory_id), "revision": m.revision, "text": "Piano"}
                for m in records
            ],
        }

    monkeypatch.setattr(rag_retrieval, "search", recall)
    app = create_workbench(db_engine, workflow.identity, scope, token="memory-mode")
    with TestClient(
        app, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": "memory-mode"}
    ) as client:
        parent = client.post("/ui-api/tag-create", json={"name": "Music"}).json()
        child = client.post(
            "/ui-api/tag-create", json={"name": "Keys", "parent_id": parent["id"]}
        ).json()
        client.post("/ui-api/set-memory-tags", json={
            "id": str(records[0].memory_id), "tag_ids": [child["id"]]
        }).raise_for_status()
        url = "/ui-api/library"
        data = {"tag_id": parent["id"], "query": "钢琴"}
        assert client.post(url, json=data).json()["total"] == 0
        for mode in ("light", "medium", "deep"):
            payload = {**data, "memory_mode": mode}
            page = client.post(url, json=payload).json()
            assert page["search"]["mode"] == mode
            assert page["total"] == 1
            assert page["items"][0]["search_excerpt"] == "Piano"
            assert client.post(url, json={**payload, "offset": 1}).json()["items"] == []
        assert client.post(url, json={**data, "memory_mode": "invalid"}).status_code == 422


@pytest.mark.integration
def test_browser_tag_library_roundtrip(db_engine: Engine, tmp_path: Path) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    candidate = workflow.stage(
        scope, workflow.preview_text(scope, "Example.txt", "Synthetic library note").id
    )
    memory = workflow.approve(scope, candidate.id)
    app = create_workbench(db_engine, workflow.identity, scope, token="synthetic")
    with TestClient(
        app, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": "synthetic"}
    ) as client:
        parent = client.post("/ui-api/tag-create", json={"name": "Projects"})
        assert parent.status_code == 200, parent.text
        child = client.post(
            "/ui-api/tag-create", json={"name": "ShirOS", "parent_id": parent.json()["id"]}
        ).json()
        assigned = client.post(
            "/ui-api/set-memory-tags",
            json={"id": str(memory.memory_id), "tag_ids": [child["id"], parent.json()["id"]]},
        )
        assert assigned.status_code == 200, assigned.text
        assert len(assigned.json()["items"]) == 2
        assert len(client.post("/ui-api/tags", json={}).json()["items"]) == 2
        result = client.post("/ui-api/library", json={"tag_id": child["id"], "limit": 1}).json()
        assert result["total"] == 1
        assert result["items"][0]["memory_id"] == str(memory.memory_id)
        assert client.post("/ui-api/library", json={"offset": 1}).json()["items"] == []
        detail = client.post("/ui-api/memory", json={"id": str(memory.memory_id)}).json()
        assert len(detail["memory"]["tags"]) == 2
        cycle = client.post(
            "/ui-api/tag-update",
            json={"id": parent.json()["id"], "name": "Projects", "parent_id": child["id"]},
        )
        assert cycle.status_code == 400
        assert (
            client.post(
                "/ui-api/set-memory-tags", json={"id": str(memory.memory_id), "tag_ids": []}
            ).status_code
            == 200
        )
        assert client.post("/ui-api/library", json={"tag_id": child["id"]}).json()["total"] == 0


@pytest.mark.integration
def test_memory_scroll_reads_keep_full_retrieval(db_engine: Engine, tmp_path: Path) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    original = ("Synthetic scroll text 中文 🎵𝄞\n" * 800) + "END marker"
    preview = workflow.preview_text(scope, "Scroll fixture.txt", original)
    candidate = workflow.stage(scope, preview.id)
    memory = workflow.approve(scope, candidate.id)
    original = memory.text
    app = create_workbench(db_engine, workflow.identity, scope, token="scroll-test")
    with TestClient(app, base_url="http://127.0.0.1:8001") as client:
        client.headers["X-Shiros-Token"] = "scroll-test"
        identifier = str(memory.memory_id)
        first = client.post("/ui-api/memory-preview", json={"id": identifier}).json()
        assert first["memory"]["text"] == original[:8000]
        assert first["memory"]["source_records"] == []
        assert first["has_more"] is True
        reconstructed = first["memory"]["text"]
        offset = first["next_offset"]
        while True:
            chunk = client.post(
                "/ui-api/memory-text",
                json={
                    "id": identifier,
                    "revision": memory.revision,
                    "text_offset": offset,
                    "text_limit": 7999,
                },
            ).json()
            reconstructed += chunk["text"]
            offset = chunk["next_offset"]
            if not chunk["has_more"]:
                break
        assert reconstructed == original
        assert offset == len(original)
        full = client.post("/ui-api/memory", json={"id": identifier}).json()
        assert full["memory"]["text"] == original
        sources = client.post(
            "/ui-api/memory-sources",
            json={
                "id": identifier,
                "revision": memory.revision,
            },
        ).json()
        assert sources["source"] == full["source"]
        assert sources["source_records"] == full["memory"]["source_records"]
        for action in ("memory-text", "memory-sources"):
            response = client.post(
                "/ui-api/" + action,
                json={
                    "id": identifier,
                    "revision": memory.revision + 1,
                },
            )
            assert response.status_code == 400
            assert response.json()["error"] == "memory.revision_conflict"
        assert client.post("/ui-api/memory-text", json={"id": identifier}).status_code == 400
        assert (
            client.post(
                "/ui-api/memory-text",
                json={
                    "id": identifier,
                    "revision": 1,
                    "text_limit": 20000,
                },
            ).status_code
            == 422
        )
        workflow.hide(scope, memory.memory_id, True)
        for action in ("memory-preview", "memory-text", "memory-sources"):
            response = client.post(
                "/ui-api/" + action,
                json={
                    "id": identifier,
                    "revision": memory.revision,
                },
            )
            assert response.status_code == 400
            assert response.json()["error"] == "memory.not_found"


@pytest.mark.integration
def test_inline_memory_edit_preserves_full_text_and_checks_revision(
    db_engine: Engine, tmp_path: Path
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    preview = workflow.preview_text(
        scope, "Inline editor.txt", ("Synthetic editor 中文 🎵\n" * 700) + "TAIL marker"
    )
    candidate = workflow.stage(scope, preview.id)
    memory = workflow.approve(scope, candidate.id)
    app = create_workbench(db_engine, workflow.identity, scope, token="editor-test")
    with TestClient(
        app, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": "editor-test"}
    ) as client:
        identifier = str(memory.memory_id)
        loaded = client.post("/ui-api/memory-editor", json={"id": identifier}).json()
        assert loaded["memory"]["text"] == memory.text
        changed = "New opening\n" + loaded["memory"]["text"]
        payload = {
            "id": identifier,
            "revision": memory.revision,
            "request_id": str(uuid4()),
            "text": changed,
        }
        saved = client.post("/ui-api/memory-edit", json=payload)
        assert saved.status_code == 200, saved.text
        assert saved.json()["edited"] is True
        assert saved.json()["revision"] == memory.revision + 1
        assert client.post("/ui-api/memory-edit", json=payload).json() == saved.json()
        actual = workflow.memory(scope, memory.memory_id)
        assert actual and actual.text == changed and actual.text.endswith("TAIL marker")
        conflict = client.post("/ui-api/memory-edit", json={**payload, "request_id": str(uuid4())})
        assert conflict.status_code == 400
        assert conflict.json()["error"] == "memory.revision_conflict"
        missing = {k: v for k, v in payload.items() if k != "request_id"}
        assert client.post("/ui-api/memory-edit", json=missing).status_code == 400
        workflow.hide(scope, memory.memory_id, True)
        assert client.post("/ui-api/memory-editor", json={"id": identifier}).status_code == 400
        assert client.post("/ui-api/memory-edit", json=payload).status_code == 403
