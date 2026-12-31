"""Chapter patches preserve unrelated text identities, personal records and revisions."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from test_art_literature import change, create, person, service
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench
from shiros.domains.art import LITERATURE_FORMS, ArtRequest
from shiros.domains.art_agent import AgentRequest, ArtAgentService


@pytest.mark.integration
def test_chapter_patch_preserves_other_chapters_translation_and_bookmarks(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    w = create(s)
    translator = person(s)
    w = change(
        s, w, "text-save", kind="original", language="zh", body="# 一\n\n😀甲乙\n\n# 二\n\n末章"
    )
    original = w["texts"][0]
    w = change(
        s,
        w,
        "text-save",
        kind="translation",
        language="en",
        translator_id=translator["id"],
        body="# One\n\nUntouched translation",
    )
    translated = next(t for t in w["texts"] if t["kind"] == "translation")
    for tid, sid in [
        (original["id"], "section-1"),
        (original["id"], "section-2"),
        (translated["id"], "section-1"),
    ]:
        w = change(s, w, "progress", text_id=tid, section_id=sid)
    retained = [
        b
        for b in w["bookmarks"]
        if b["text_id"] != original["id"] or b["section_id"] != "section-1"
    ]
    result = s.run(
        "text-chapters-save",
        ArtRequest(
            id=w["id"],
            revision=w["revision"],
            text_id=original["id"],
            chapters=[{"section_id": "section-1", "edits": [{"start": 2, "end": 3, "body": "新"}]}],
        ),
    )
    assert "item" not in result  # No full-book response on the chapter edit path.
    assert result["invalidated_sections"] == ["section-1"]
    fresh = s.run("detail", ArtRequest(id=w["id"]))["item"]
    saved = next(t for t in fresh["texts"] if t["id"] == original["id"])
    assert saved["sections"][0]["paragraphs"] == ["😀新乙"]
    assert saved["sections"][1] == original["sections"][1]
    assert next(t for t in fresh["texts"] if t["id"] == translated["id"]) == translated
    assert fresh["bookmarks"] == retained
    history = s.run("history", ArtRequest(id=w["id"], limit=100))["items"][-1]
    assert history["payload"]["chapters"][0]["before"]["edits"][0]["body"] == "甲"


@pytest.mark.integration
def test_title_and_metadata_only_edits_keep_bookmarks_and_agent_schema(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    w = change(s, create(s), "text-save", kind="original", language="zh", body="# 旧名\n\n正文")
    t = w["texts"][0]
    w = change(s, w, "progress", text_id=t["id"], section_id="section-1")
    agent = ArtAgentService(db_engine, s.actor, s.scope)
    result = agent.run(
        "text-chapters-save",
        AgentRequest(
            domain="literature",
            id=w["id"],
            revision=w["revision"],
            fields={
                "text_id": t["id"],
                "language": "zh-Hant",
                "chapters": [{"section_id": "section-1", "title": "新名"}],
            },
        ),
    )
    assert result["invalidated_sections"] == []
    fresh = s.run("detail", ArtRequest(id=w["id"]))["item"]
    assert fresh["bookmarks"] == w["bookmarks"]
    assert fresh["texts"][0]["sections"][0] == {
        "id": "section-1",
        "title": "新名",
        "paragraphs": ["正文"],
    }
    assert fresh["texts"][0]["language"] == "zh-Hant"
    schema = agent.run("schema", AgentRequest(domain="literature"))
    assert schema["forms"]["literature"] == LITERATURE_FORMS
    assert {"classics", "history", "treatise"}.issubset(LITERATURE_FORMS)
    for form in LITERATURE_FORMS:
        created = s.run("create", ArtRequest(title="Synthetic category", language="zh", form=form))[
            "item"
        ]
        assert created["form"] == form
        assert s.run("list", ArtRequest(form=form))["total"] >= 1


@pytest.mark.integration
def test_chapter_http_rejects_conflicts_credentials_invalid_ranges_and_atomic_partial_failures(
    db_engine: Engine, tmp_path: Path
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    app = create_workbench(db_engine, workflow.identity, scope, token="synthetic-chapter-test")
    with TestClient(
        app, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": "synthetic-chapter-test"}
    ) as client:
        w = client.post(
            "/ui-api/art/literature/create",
            json={"title": "Synthetic chapters", "form": "classics", "language": "zh"},
        ).json()["item"]
        w = client.post(
            "/ui-api/art/literature/text-save",
            json={
                "id": w["id"],
                "revision": w["revision"],
                "kind": "original",
                "language": "zh",
                "body": "# 一\n\n😀正文\n\n# 二\n\n后文",
            },
        ).json()["item"]
        base = {"id": w["id"], "revision": w["revision"], "text_id": w["texts"][0]["id"]}

        def patch(edits, **extra):
            return client.post(
                "/ui-api/art/literature/text-chapters-save",
                json={**base, "chapters": [{"section_id": "section-1", "edits": edits}], **extra},
            )

        assert patch([], revision=w["revision"] - 1).status_code == 409
        assert (
            patch([{"start": 0, "end": 0, "body": "api_key=synthetic-not-real"}]).status_code == 403
        )
        assert patch([{"start": 1, "end": 2, "body": "坏"}]).status_code == 400
        assert patch([{"start": 0, "end": 999, "body": "坏"}]).status_code == 400
        response = patch(
            [],
            chapters=[
                {"section_id": "section-1", "title": "不应保存"},
                {"section_id": "missing", "title": "失败"},
            ],
        )
        assert response.status_code == 400
        fresh = client.post("/ui-api/art/literature/detail", json={"id": w["id"]}).json()["item"]
        assert fresh == w
        assert (
            client.post(
                "/ui-api/art/literature/text-chapters-save",
                json={
                    **base,
                    "chapters": [
                        {
                            "section_id": "section-1",
                            "edits": [{"start": 2, "end": 4, "body": "# 字面标题"}],
                        }
                    ],
                },
            ).status_code
            == 200
        )
