"""Lecture references preserve order without adding mathematical dependencies."""

from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Engine
from test_review_workflow import setup

from shiros.kb_lectures import references
from shiros.knowledge_base import KBRequest, KnowledgeBaseService
from shiros.memory_gateway import MemoryGateway


def test_literal_embeds() -> None:
    uid = uuid4()
    marker = f"![[{uid}]]"
    source = f"~~~md\n{marker}\n~~~\n$$\n{marker}\n$$\n{marker}\n{marker}"
    assert references(source) == [(6, uid), (7, uid)]
    assert references(f"![[{uid}|Def 1 · A]]") == [(0, uid)]
    with pytest.raises(ValueError, match="invalid_card_reference"):
        references("![[title]]")


@pytest.mark.integration
async def test_lecture_lifecycle(db_engine: Engine, tmp_path: Path) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as conn:
        owner = workflow.identity.current(conn)
    kb = KnowledgeBaseService(db_engine, owner, scope)
    gateway = MemoryGateway(db_engine, owner, scope, "codex")

    def save(action: str, **fields):
        return kb.run(action, KBRequest(request_id=uuid4(), **fields))

    a = save("entry-save", title="A", body="first")["entry"]["id"]
    b = save("entry-save", title="B", body="second")["entry"]["id"]
    save("relation-add", source_entry_id=b, target_entry_id=a, relation_type="depends_on")
    body = f"Before\n![[{a}]]\nBetween\n![[{b}]]\n![[{a}]]\nAfter"
    payload = {"request_id": str(uuid4()), "title": "Sample", "body": body}
    saved = await gateway.kb("lecture-save", payload, mutate=True)
    assert saved == await gateway.kb("lecture-save", payload, mutate=True)
    ident = UUID(saved["id"])
    with pytest.raises(ValueError, match="lecture_body_required"):
        save("lecture-save", id=ident, title="Partial update", revision=1)
    foreign_workflow, foreign_scope = setup(db_engine, tmp_path)
    with db_engine.connect() as conn:
        foreign_owner = foreign_workflow.identity.current(conn)
    foreign = KnowledgeBaseService(db_engine, foreign_owner, foreign_scope)
    with pytest.raises(ValueError, match="lecture_not_found"):
        foreign.run("lecture-detail", KBRequest(id=ident))
    with pytest.raises(ValueError, match="invalid_card_reference"):
        foreign.run("lecture-save", KBRequest(title="Foreign", body=body, request_id=uuid4()))
    other = save("lecture-save", title="Other", body=f"![[{a}]]")
    assert kb.run("lectures", KBRequest(entry_id=a))["total"] == 2
    assert kb.run("lectures", KBRequest(query="between"))["total"] == 1
    detail = kb.run("entry-detail", KBRequest(id=a))
    assert {item["id"]: item["positions"] for item in detail["lectures"]} == {
        str(ident): [1, 3], other["id"]: [1],
    }
    graph = await gateway.kb("lecture-graph", {"id": str(ident)})
    assert graph["entry_ids"] == [a, b, a]
    assert len(graph["nodes"]) == 2
    assert [edge["relation_type"] for edge in graph["edges"]] == ["depends_on"]
    save("entry-save", id=a, revision=1, title="A2", body="updated")
    for lecture_id in (ident, other["id"]):
        data = kb.run("lecture-detail", KBRequest(id=lecture_id))
        assert any(card["body"] == "updated" for card in data["cards"])
    with pytest.raises(ValueError, match="invalid_card_reference"):
        save("lecture-save", title="Bad", body=f"![[{uuid4()}]]")
    save("entry-delete", id=b, revision=1)
    data = kb.run("lecture-detail", KBRequest(id=ident))
    assert len(data["references"]) == 3 and len(data["cards"]) == 1
    save("lecture-save", id=ident, revision=1, title="Revised", body=body)
    with pytest.raises(ValueError, match="revision_conflict"):
        save("lecture-delete", id=ident, revision=1)
    save("lecture-delete", id=ident, revision=2)
    assert kb.run("lectures", KBRequest(entry_id=a))["total"] == 1
    with pytest.raises(ValueError, match="lecture_not_found"):
        kb.run("lecture-detail", KBRequest(id=ident))
