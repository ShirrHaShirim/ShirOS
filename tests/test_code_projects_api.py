"""Real owner-scoped API, synthetic database and temporary folders. No model or network."""

import json
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from threading import Event
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from test_review_workflow import setup

from shiros import shircode
from shiros.ai_models import Runtime
from shiros.apps.workbench import create_workbench

pytestmark = pytest.mark.integration
API = "/ui-api/assistant/"
CODE = "print('临时示例')"


@pytest.fixture
def client(
    db_engine: Engine, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Iterator[TestClient]:
    monkeypatch.chdir(tmp_path)
    flow, scope = setup(db_engine, tmp_path)
    app = create_workbench(
        db_engine, flow.identity, scope, token="project-test", music_enabled=False
    )

    def generate(invoke: Any, *, stop: Event) -> Iterator[dict[str, object]]:
        chunks = list(invoke())
        assert not stop.is_set()
        for chunk in chunks:
            yield {"delta": chunk}
        yield {"done": True, "text": "".join(chunks), "agents": []}

    monkeypatch.setattr(shircode, "generate", generate)
    monkeypatch.setattr(Runtime, "chat", lambda *_a, **_k: pytest.fail("unexpected generation"))
    # Avoid starting unrelated capture and index workers via the app lifespan.
    try:
        with closing(
            TestClient(
                app,
                base_url="http://127.0.0.1:8001",
                headers={"X-Shiros-Token": "project-test", "Origin": "http://127.0.0.1:8001"},
            )
        ) as browser:
            yield browser
    finally:
        with db_engine.begin() as conn:
            conn.execute(
                text("DELETE FROM assistant_threads WHERE scope_id=:scope"), {"scope": scope}
            )
            if conn.scalar(text("SELECT to_regclass('assistant_collections')")):
                conn.execute(
                    text("DELETE FROM assistant_collections WHERE scope_id=:scope"),
                    {"scope": scope},
                )


def organize(
    client: TestClient, action: str, name: str, *, thread: str | None = None, **fields: object
) -> dict[str, Any]:
    request = dict(thread=thread, organization=dict(action=action, name=name, **fields))
    response = client.post(API + "organize", json=request)
    assert response.status_code == 200, response.text
    return dict(response.json())


def project(
    client: TestClient,
    name: str,
    folder: Path,
    *,
    parent: str | None = None,
    readonly: Path | None = None,
) -> str:
    folder.mkdir(exist_ok=True)
    config = dict(
        workspace=str(folder),
        readonly=[str(readonly)] if readonly else [],
        instructions=f"{name}约定",
    )
    rows = organize(client, "create", name, parent=parent, configuration=config)["collections"]
    node = next(row for row in rows if row["name"] == name)
    assert node["parent"] == parent and node["configuration"] == config
    return str(node["id"])


def generate(client: TestClient, node: str) -> dict[str, str]:
    request = dict(
        code_inline=True,
        code_project=node,
        run_id=str(uuid4()),
        code_request=dict(
            language="python", task="create", instruction="参考 helpers.py 和 guide.md 编写示例"
        ),
    )
    response = client.post(API + "shircode", json=request)
    assert response.status_code == 200, response.text
    receipt = json.loads(response.text.splitlines()[-1])
    assert receipt["done"] and receipt["saved"] and receipt["code"] == CODE
    return dict(thread=receipt["thread"], turn=receipt["turn"], code_project=node)


def classify(client: TestClient, thread: str, node: str) -> None:
    result = organize(client, "classify", "测试对话", thread=thread, project=node)
    row = next(row for row in result["threads"] if row["id"] == thread)
    assert row["project"] == node


def test_inline_project_proposal_save_is_bound_to_thread_and_workspace(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    parent = tmp_path / "parent"
    child = parent / "child"
    docs = tmp_path / "library"
    docs.mkdir()
    root = project(client, "母项目", parent, readonly=docs)
    node = project(client, "子项目", child, parent=root)
    (parent / "AGENTS.md").write_text("使用父项目规范", encoding="utf-8")
    (parent / "helpers.py").write_text("def fixture_helper(): return 2", encoding="utf-8")
    (docs / "guide.md").write_text("只读手册示例", encoding="utf-8")
    (child / "AGENTS.md").write_text("遵循本地规范", encoding="utf-8")
    seen = []

    def chat(
        runtime: Runtime, role: str, system: str, prompt: str, kinds: set[str]
    ) -> Iterator[str]:
        assert runtime.inside_shircode and role == "chat" and kinds == {"query", "attachment"}
        assert system.index("母项目约定") < system.index("使用父项目规范")
        assert (
            system.index("使用父项目规范")
            < system.index("子项目约定")
            < system.index("遵循本地规范")
        )
        excerpts = "\n".join(json.loads(prompt)["project"])
        assert "fixture_helper" in excerpts and "只读手册示例" in excerpts
        assert str(parent) not in excerpts
        seen.append(role)
        yield "```python\n" + CODE + "\n```"

    monkeypatch.setattr(Runtime, "chat", chat)
    proposal = generate(client, node)
    assert seen == ["chat"] and not list(tmp_path.rglob("main.py"))
    history = client.post(API + "history", json={"thread": proposal["thread"]}).json()["turns"]
    assert (
        len(history) == 1 and history[0]["id"] == proposal["turn"] and history[0]["answer"] == CODE
    )
    meta = history[0]["metadata"]["shircode"]
    assert meta["proposal"] and meta["project_id"] == node and len(meta["workspace_revision"]) == 64
    assert str(parent) not in str(meta) and "fixture_helper" not in str(meta)
    save = dict(proposal, filename="main.py")
    assert client.post(API + "create-source", json=save).status_code == 403
    classify(client, proposal["thread"], node)

    bad = client.post(API + "create-source", json=dict(save, filename="../main.py"))
    assert bad.status_code == 400 and bad.json()["detail"] == "project.filename"
    forged = client.post(API + "create-source", json=dict(save, turn=str(uuid4())))
    assert forged.status_code == 403 and not list(tmp_path.rglob("main.py"))
    result = client.post(API + "create-source", json=save)
    assert result.status_code == 200 and result.json() == {"created": "main.py"}
    assert list(tmp_path.rglob("main.py")) == [child / "main.py"]
    assert (child / "main.py").read_text(encoding="utf-8") == CODE
    duplicate = client.post(API + "create-source", json=save)
    assert duplicate.status_code == 400 and duplicate.json()["detail"] == "project.exists"

    classify(client, proposal["thread"], root)
    assert client.post(API + "create-source", json=save).status_code == 403
    moved = client.post(API + "create-source", json=dict(save, code_project=root))
    assert moved.status_code == 400 and moved.json()["detail"] == "project.changed"
    classify(client, proposal["thread"], node)
    replacement = tmp_path / "replacement"
    replacement.mkdir()
    organize(client, "rename", "子项目", node=node, configuration={"workspace": str(replacement)})
    stale = client.post(API + "create-source", json=save)
    assert stale.status_code == 400 and stale.json()["detail"] == "project.changed"
    assert not list(replacement.iterdir()) and not (parent / "main.py").exists()
    assert (child / "main.py").read_text(encoding="utf-8") == CODE


def test_workspace_change_while_generating_does_not_redirect_a_later_save(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    before, after = tmp_path / "before", tmp_path / "after"
    after.mkdir()
    node = project(client, "实验", before)
    started, allowed = Event(), Event()

    def chat(*_args: object) -> Iterator[str]:
        started.set()
        assert allowed.wait(8)
        yield "```python\n" + CODE + "\n```"

    monkeypatch.setattr(Runtime, "chat", chat)
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(generate, client, node)
        try:
            assert started.wait(5)
            organize(client, "rename", "实验", node=node, configuration={"workspace": str(after)})
        finally:
            allowed.set()
        proposal = pending.result(timeout=8)
    classify(client, proposal["thread"], node)
    result = client.post(API + "create-source", json=dict(proposal, filename="main.py"))
    assert result.status_code == 400 and result.json()["detail"] == "project.changed"
    assert not list(before.iterdir()) and not list(after.iterdir())


def test_parent_readonly_folder_binds_subproject_saves(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    shared = tmp_path / "shared"
    shared.mkdir()
    root = project(client, "demos", tmp_path / "examples", readonly=shared)
    node = project(client, "child", shared / "child", parent=root)
    monkeypatch.setattr(Runtime, "chat", lambda *_args: iter(["```python\n" + CODE + "\n```"]))
    proposal = generate(client, node)
    classify(client, proposal["thread"], node)
    denied = client.post(API + "create-source", json=dict(proposal, filename="main.py"))
    assert denied.status_code == 400 and denied.json()["detail"] == "project.readonly"
    assert not list(tmp_path.rglob("main.py"))
