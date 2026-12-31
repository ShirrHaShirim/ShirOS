"""Book-length text must pass the real HTTP/storage path without clipping."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import Engine
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench
from shiros.domains.art import MAX_LITERATURE_TEXT_CHARS, ArtRequest


def test_text_limit_is_book_sized_and_rejects_without_truncating() -> None:
    body = "文" * MAX_LITERATURE_TEXT_CHARS
    assert ArtRequest(body=body).body == body
    with pytest.raises(ValidationError):
        ArtRequest(body=body + "终")


@pytest.mark.integration
def test_book_length_original_and_translation_survive_http_readback(
    db_engine: Engine, tmp_path: Path
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    app = create_workbench(db_engine, workflow.identity, scope, token="synthetic-long-book")
    headers = {"X-Shiros-Token": "synthetic-long-book"}
    with TestClient(app, base_url="http://127.0.0.1:8001", headers=headers) as client:
        work = client.post(
            "/ui-api/art/literature/create",
            json={"title": "Synthetic full book", "form": "novel", "language": "en"},
        ).json()["item"]
        translator = client.post(
            "/ui-api/art/people/save", json={"title": "Synthetic book translator"}
        ).json()["item"]
        for kind, language in (("original", "en"), ("translation", "zh")):
            paragraph = ("长篇正文与 emoji 🌙 — Book text.\n" * 14000).rstrip()
            paragraph += "\nShe had found out the secret: the poems. He spoke confidentially."
            response = client.post(
                "/ui-api/art/literature/text-save",
                json={
                    "id": work["id"],
                    "revision": work["revision"],
                    "kind": kind,
                    "language": language,
                    "translator_id": translator["id"] if kind == "translation" else None,
                    "body": "# Chapter One\n\n" + paragraph + "\n\n# Last Chapter\n\nTHE END 终",
                },
            )
            assert response.status_code == 200, response.text
            work = response.json()["item"]
            assert work["text_limits"]["max_chars"] == MAX_LITERATURE_TEXT_CHARS
            saved = next(t for t in work["texts"] if t["kind"] == kind)
            assert saved["sections"][0]["paragraphs"] == [paragraph]
            assert saved["sections"][-1]["paragraphs"] == ["THE END 终"]
        reread = client.post("/ui-api/art/literature/detail", json={"id": work["id"]}).json()[
            "item"
        ]
        assert reread["texts"] == work["texts"]
        rejected = client.post(
            "/ui-api/art/literature/text-save",
            json={
                "id": work["id"],
                "revision": work["revision"],
                "text_id": work["texts"][0]["id"],
                "language": "en",
                "body": "api_key=synthetic-credential-not-real",
            },
        )
        assert rejected.status_code == 403
        assert rejected.json()["error"] == "privacy.credential_content_denied"
        unchanged = client.post("/ui-api/art/literature/detail", json={"id": work["id"]}).json()[
            "item"
        ]
        assert unchanged["revision"] == work["revision"]
        assert unchanged["texts"] == work["texts"]
