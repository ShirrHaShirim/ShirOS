"""Scoped library search reads full bodies and preserves archive/visibility boundaries."""

from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from test_candidate_submission import actor, workflow

from shiros.apps.workbench import create_workbench
from shiros.candidate_submission import submit
from shiros.memory_mutations import edit_memory
from shiros.tags import create_tag, library, set_memory_tags


@pytest.mark.integration
def test_scoped_full_text_search_and_pagination(db_engine: Engine, tmp_path: Path):
    scope = uuid4()
    owner = actor(db_engine, scope, "owner")
    proposer = actor(db_engine, scope, "proposer")
    review = workflow(db_engine, scope, tmp_path)

    def add(title, body):
        result = submit(db_engine, proposer, scope, title, body, uuid4())
        return review.approve(scope, UUID(result["candidate_id"]))

    first = add("星图Alpha", "Synthetic preface " * 100 + "深层检索100%_safe")
    untagged = add("Unassigned", "Synthetic unassigned 深层检索")
    other = add("Other", "Synthetic unrelated")
    hidden = add("Hidden", "Synthetic hidden 深层检索")
    revoked = add("Revoked", "Synthetic revoked 深层检索")
    conversation = add("对话｜测试｜完整对话", "Synthetic conversation 深层检索")
    diary = add("2026-11-08｜日记", "Synthetic diary 深层检索")
    root = UUID(create_tag(db_engine, owner, scope, "Root")["id"])
    child = UUID(create_tag(db_engine, owner, scope, "Child", root)["id"])
    outside = UUID(create_tag(db_engine, owner, scope, "Outside")["id"])
    for memory in (first, hidden, revoked, conversation, diary):
        set_memory_tags(db_engine, owner, scope, memory.memory_id, [child])
    set_memory_tags(db_engine, owner, scope, other.memory_id, [outside])
    review.hide(scope, hidden.memory_id, True)
    review.revoke(scope, revoked.memory_id, "memory")

    def search(**kw):
        return library(db_engine, owner, scope, preview_chars=20, **kw)

    result = search(query=" 深层检索 ", tag_id=root)
    assert result["total"] == 1
    assert result["items"][0]["memory_id"] == str(first.memory_id)
    assert "深层检索" not in result["items"][0]["text"]
    assert result["items"][0]["truncated"]
    assert search(query="ALPHA")["total"] == 1
    assert search(query="%_")["total"] == 1
    assert search(query="' OR TRUE --")["total"] == 0
    assert search(query="深层检索", tag_id=outside)["total"] == 0
    assert search(query="深层检索", untagged=True)["items"][0]["memory_id"] == str(
        untagged.memory_id
    )
    page1 = search(query="深层检索", limit=1)
    page2 = search(query="深层检索", limit=1, offset=1)
    assert page1["total"] == page2["total"] == 2
    assert page1["items"][0]["memory_id"] != page2["items"][0]["memory_id"]
    assert not search(query="深层检索", offset=2)["items"]
    assert search(query="深层检索", conversations=True)["items"][0]["memory_id"] == str(
        conversation.memory_id
    )
    assert search(query="深层检索", diary=True)["items"][0]["memory_id"] == str(diary.memory_id)
    assert search(query="  ")["total"] == search()["total"]
    with pytest.raises(ValueError, match="request.invalid"):
        search(query="a" * 1001)
    with pytest.raises(PermissionError):
        library(db_engine, owner, uuid4(), query="深层检索")
    edit_memory(db_engine, owner, scope, first.memory_id, 1, "Synthetic replacement", uuid4())
    assert search(query="深层检索", tag_id=root)["total"] == 0
    assert search(query="replacement", tag_id=root)["total"] == 1


@pytest.mark.integration
def test_workbench_passes_query_to_category_search(db_engine: Engine, tmp_path: Path):
    scope = uuid4()
    proposer = actor(db_engine, scope, "proposer")
    review = workflow(db_engine, scope, tmp_path)
    for name, body in [
        ("Synthetic match", "prefix " * 100 + "全文末尾唯一标记"),
        ("Synthetic other", "unrelated"),
    ]:
        result = submit(db_engine, proposer, scope, name, body, uuid4())
        review.approve(scope, UUID(result["candidate_id"]))
    client = TestClient(
        create_workbench(db_engine, review.identity, scope, 8001, "a" * 43),
        base_url="http://127.0.0.1:8001",
    )
    response = client.post(
        "/ui-api/library",
        json={"query": "全文末尾唯一标记", "limit": 1},
        headers={"X-Shiros-Token": "a" * 43},
    )
    assert response.status_code == 200
    result = response.json()
    assert result["total"] == 1 and result["items"][0]["truncated"]
    assert len(result["items"][0]["text"]) == 400
    assert client.post("/ui-api/library", json={"query": "全文末尾唯一标记"}).status_code == 403
