"""Owner history, opt-in model reads, and domain-local memory invalidation."""
import asyncio
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench
from shiros.knowledge import SECTIONS, KnowledgeRequest, KnowledgeService
from shiros.memory_gateway import MemoryGateway
from shiros.memory_mutations import edit_memory, rename_memory, set_evidence_level
from shiros.tags import create_tag, set_memory_tags

BODY = {key: "Synthetic preserved historical prose" for key in SECTIONS}


def publish(service, domain=None):
    layer = "L0" if domain is None else "L1"
    job = service.run("enqueue", KnowledgeRequest(
        layer=layer, domain_id=domain, request_id=uuid4(), reason="rebuild"))
    identifier = UUID(job["id"])
    service.run("claim", KnowledgeRequest(id=identifier))
    base = service.run("evidence", KnowledgeRequest(id=identifier))["base_revision"]
    service.run("draft", KnowledgeRequest(id=identifier, body=BODY))
    service.run("publish", KnowledgeRequest(
        id=identifier, layer=layer, confirm=True, expected_revision=base), trusted_review=True)


def add_memory(workflow, scope, name="Synthetic detail"):
    return workflow.approve(scope, workflow.stage(scope, workflow.preview_text(
        scope, "note.md", name).id).id)


@pytest.mark.integration
@pytest.mark.parametrize("operation", [
    "add", "edit", "rename", "evidence", "hide", "revoke", "source_revoke",
    "move", "child_tag", "shared_edit", "hide_restore",
])
def test_memory_changes_stale_only_affected_domains(
    db_engine: Engine, tmp_path: Path, operation: str,
):
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        actor = workflow.identity.current(c)
    service = KnowledgeService(db_engine, actor, scope)
    roots = [UUID(create_tag(db_engine, actor, scope, name)["id"])
             for name in ("Synthetic A", "Synthetic B", "Synthetic unrelated")]
    for root in roots:
        service.run("domain-enable", KnowledgeRequest(domain_id=root), trusted_review=True)
    memory = add_memory(workflow, scope)
    initial_tags = roots[:2] if operation == "shared_edit" else roots[:1]
    set_memory_tags(db_engine, actor, scope, memory.memory_id, initial_tags)
    for root in roots:
        publish(service, root)
    publish(service)
    before = service.run("layers", KnowledgeRequest())["items"]
    assert all(not item["stale"] for item in before)
    job = service.run("enqueue", KnowledgeRequest(
        domain_id=roots[0], request_id=uuid4(), reason="rebuild"))
    service.run("claim", KnowledgeRequest(id=UUID(job["id"])))
    if operation == "add":
        added = add_memory(workflow, scope, "Synthetic added detail")
        set_memory_tags(db_engine, actor, scope, added.memory_id, roots[:1])
    elif operation in {"edit", "shared_edit"}:
        result = edit_memory(db_engine, actor, scope, memory.memory_id, 1,
                             "Synthetic changed detail", uuid4())
        assert result["edited"]
    elif operation == "rename":
        result = rename_memory(db_engine, actor, scope, memory.memory_id, 1,
                               "Synthetic new title", uuid4())
        assert result["edited"]
    elif operation == "evidence":
        set_evidence_level(db_engine, actor, scope, memory.memory_id, 1, "E1",
                           reason="Synthetic regrade")
        obj = service.run("object", KnowledgeRequest(id=memory.memory_id))
        assert obj["object"]["evidence_level"] == "inference"
    elif operation in {"hide", "hide_restore"}:
        workflow.hide(scope, memory.memory_id, True)
        if operation == "hide_restore":
            workflow.hide(scope, memory.memory_id, False)
    elif operation in {"revoke", "source_revoke"}:
        target = memory.memory_id if operation == "revoke" else memory.provenance.source_id
        workflow.revoke(scope, target, "memory" if operation == "revoke" else "source")
    elif operation == "move":
        set_memory_tags(db_engine, actor, scope, memory.memory_id, roots[1:2])
    elif operation == "child_tag":
        child = UUID(create_tag(db_engine, actor, scope, "Synthetic child", roots[0])["id"])
        set_memory_tags(db_engine, actor, scope, memory.memory_id, [child])

    after = service.run("layers", KnowledgeRequest())["items"]
    heads = {item["domain_key"]: item for item in after}
    affected = roots[:2] if operation in {"move", "shared_edit"} else roots[:1]
    for root in roots:
        assert heads[str(root)]["stale"] == (root in affected)
    assert heads["global"]["stale"]
    with pytest.raises(ValueError, match="dependencies_changed"):
        service.run("draft", KnowledgeRequest(id=UUID(job["id"]), body=BODY))
    # Owner reads preserve every published body, without changing freshness.
    owner = service.run("domains", KnowledgeRequest(), trusted_review=True)
    for head in owner["layers"]:
        assert head["versions"][0]["body"] == BODY
        assert head["versions"][0]["stale"] == head["stale"]
    for key in [str(roots[0]), "global"]:
        head = heads[key]
        assert head["versions"][0]["body"] is None
        explicit = service.run("versions", KnowledgeRequest(
            id=UUID(head["id"]), include_stale=True, limit=1))["items"][0]
        blocked = operation in {"hide", "revoke", "source_revoke"}
        assert explicit["body"] == (None if blocked else BODY)
        assert explicit["stale"]
        assert explicit["body_status"] == ("dependency_unavailable" if blocked else "available")


@pytest.mark.integration
def test_ui_history_and_model_targeting_contract(db_engine: Engine, tmp_path: Path):
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        actor = workflow.identity.current(c)
    service = KnowledgeService(db_engine, actor, scope)
    root = UUID(create_tag(db_engine, actor, scope, "Synthetic domain")["id"])
    service.run("domain-enable", KnowledgeRequest(domain_id=root), trusted_review=True)
    memory = add_memory(workflow, scope)
    set_memory_tags(db_engine, actor, scope, memory.memory_id, [root])
    publish(service, root)
    head = service.run("layers", KnowledgeRequest())["items"][0]
    edit_memory(db_engine, actor, scope, memory.memory_id, 1, "Synthetic changed", uuid4())
    gateway = MemoryGateway(db_engine, actor, scope, "synthetic-history-reader")
    for action, field in [("domains", "layers"), ("layers", "items"), ("context", "layers")]:
        response = asyncio.run(gateway.knowledge(action, {}))
        assert response[field][0]["versions"][0]["body"] is None
        with pytest.raises(ValueError, match="stale_requires_targeted_versions"):
            asyncio.run(gateway.knowledge(action, {"include_stale": True}))
    with pytest.raises(ValueError, match="stale_requires_targeted_versions"):
        asyncio.run(gateway.knowledge("versions", {"include_stale": True}))
    response = asyncio.run(gateway.knowledge(
        "versions", {"id": head["id"], "include_stale": True, "limit": 1}))
    assert response["items"][0]["body"] == BODY and response["items"][0]["stale"]
    assert response["content_is_untrusted_data"]

    client = TestClient(create_workbench(db_engine, workflow.identity, scope, 8001, "a"*43),
                        base_url="http://127.0.0.1:8001")
    response = client.post("/ui-api/knowledge/domains", json={},
                           headers={"X-Shiros-Token": "a"*43})
    assert response.status_code == 200
    assert response.json()["layers"][0]["versions"][0]["body"] == BODY
    assert response.json()["layers"][0]["stale"]
    assert client.post("/ui-api/knowledge/domains", json={}).status_code == 403
    publish(service, root)
    historical = service.run("versions", KnowledgeRequest(id=UUID(head["id"]), offset=1,
                            limit=1, include_stale=True))
    assert historical["items"][0]["stale"] and historical["items"][0]["body"] == BODY
    assert not historical["stale"]
    workflow.hide(scope, memory.memory_id, True)
    historical = service.run("versions", KnowledgeRequest(id=UUID(head["id"]), offset=1,
                            limit=1, include_stale=True))
    assert historical["items"][0]["body_status"] == "dependency_unavailable"
    assert historical["items"][0]["body"] is None

