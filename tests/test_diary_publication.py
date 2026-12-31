from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text
from test_review_workflow import setup

from shiros.adapters.mcp.server import create_server
from shiros.knowledge import SECTIONS, KnowledgeRequest, KnowledgeService
from shiros.memory_gateway import MemoryGateway
from shiros.memory_metadata import store_initial_canonical_title
from shiros.tags import create_tag, library, update_tag


async def test_schedule_preview_matches_real_schedule_and_cleans_reverted_job(
    db_engine, tmp_path, monkeypatch
):
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        owner = workflow.identity.current(c)
    service = KnowledgeService(db_engine, owner, scope)
    domain = UUID(create_tag(db_engine, owner, scope, "Synthetic preview A")["id"])
    service.run("domain-enable", KnowledgeRequest(domain_id=domain), trusted_review=True)
    service.run("publication-policy-save", KnowledgeRequest(publication_mode="automatic"),
                trusted_review=True)
    reader = uuid4()
    with db_engine.begin() as c:
        c.execute(text("INSERT INTO local_identities(id,principal) VALUES (:id,:p)"),
                  {"id": reader, "p": f"synthetic:{reader}"})
        c.execute(text("INSERT INTO local_grants VALUES (:a,:s,'reader')"),
                  {"a": reader, "s": scope})
    monkeypatch.setattr("shiros.client_connections.touch", lambda *args: None)
    # PostgreSQL itself rejects writes on every connection used by this MCP reader.
    readonly = db_engine.execution_options(postgresql_readonly=True)
    server = create_server(MemoryGateway(readonly, reader, scope, "synthetic"))

    async def preview(expected, why, **payload):
        result = (await server.call_tool("knowledge_query", {
            "action": "schedule-preview", "payload": payload,
        })).structured_content
        assert result["reason"] == payload.get("reason", "daily")
        assert result["counts"] == {k: int(k == expected) for k in ("create","reuse","unchanged")}
        item, = result["items"]
        assert item["action"] == expected and item["reason"] == why
        assert item["domain_id"] == str(domain)
        return item

    def schedule(reason="daily"):
        return service.run("schedule", KnowledgeRequest(reason=reason))["items"][0]

    fresh = await preview("create", "new_domain")
    assert fresh["domain_name"] == "Synthetic preview A" and fresh["revision"] == 0
    assert fresh["existing_job_id"] is None
    with db_engine.connect() as c:
        assert c.scalar(text("SELECT count(*) FROM knowledge_heads WHERE scope_id=:s"),
                        {"s": scope}) == 0
    job = UUID(schedule()["id"])
    assert (await preview("reuse", "active_job"))["existing_job_id"] == str(job)
    assert schedule()["reused"]
    service.run("claim", KnowledgeRequest(id=job))
    service.run("checkpoint", KnowledgeRequest(id=job, progress={"cursor":"page 1"}))
    assert schedule()["state"] == "claimed"
    assert service.run("claim", KnowledgeRequest(id=job))["progress"] == {"cursor":"page 1"}
    body = {k: "Synthetic preview synthesis " + k for k in SECTIONS}
    assert service.run("draft", KnowledgeRequest(id=job, body=body))["state"] == "published"
    assert (await preview("unchanged", "checkpoint_matches"))["checkpoint_matches"]
    assert schedule()["state"] == "unchanged"
    await preview("create", "weekly_review", reason="weekly")
    assert schedule("weekly")["state"] == "queued"
    update_tag(db_engine, owner, scope, domain, "Synthetic preview B")
    replaced = await preview("create", "dependencies_changed")
    assert replaced["will_cancel_stale_job"]
    replacement = UUID(schedule()["id"])
    old_job = UUID(replaced["existing_job_id"])
    assert service.run("evidence", KnowledgeRequest(id=old_job))["state"] == "cancelled"
    service.run("claim", KnowledgeRequest(id=replacement))
    update_tag(db_engine, owner, scope, domain, "Synthetic preview A")
    stale = await preview("unchanged", "checkpoint_matches")
    assert stale["existing_job_state"] == "claimed" and stale["will_cancel_stale_job"]
    with pytest.raises(ValueError, match="dependencies_changed"):
        service.run("draft", KnowledgeRequest(id=replacement, body=body))
    assert schedule()["state"] == "unchanged"
    assert service.run("evidence", KnowledgeRequest(id=replacement))["state"] == "cancelled"
    assert (await preview("unchanged", "checkpoint_matches"))["existing_job_id"] is None


async def test_maintenance_mcp_routes_permissions_and_publication(db_engine, tmp_path, monkeypatch):
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        owner = workflow.identity.current(c)
    service = KnowledgeService(db_engine, owner, scope)
    domain = UUID(create_tag(db_engine, owner, scope, "Synthetic MCP maintenance")["id"])
    service.run("domain-enable", KnowledgeRequest(domain_id=domain), trusted_review=True)
    # Keep the MCP connection heartbeat out of the real desktop connection list.
    monkeypatch.setattr("shiros.client_connections.touch", lambda *args: None)
    servers = {}
    for role in ["proposer", "reader", "owner"]:
        actor = owner
        if role != "owner":
            actor = uuid4()
            with db_engine.begin() as c:
                c.execute(text("INSERT INTO local_identities(id,principal) VALUES (:id,:p)"),
                          {"id": actor, "p": f"synthetic:{actor}"})
                c.execute(
                    text("INSERT INTO local_grants(actor_id,scope_id,role) VALUES (:a,:s,:r)"),
                    {"a": actor, "s": scope, "r": role},
                )
        servers[role] = create_server(MemoryGateway(db_engine, actor, scope, "synthetic"))

    async def call(tool, action, role="proposer", **payload):
        result = await servers[role].call_tool(tool, {"action": action, "payload": payload})
        return result.structured_content

    query, maintain = "knowledge_query", "knowledge_maintain"
    for role in servers:
        policy = await call(query, "publication-policy", role)
        assert policy["mode"] == "manual" and policy["can_configure"] is False
        compatibility = await call(
            maintain, "publication-policy", role, publication_mode="automatic",
        )
        assert compatibility == policy
    denied = await call(maintain, "schedule", "reader", reason="daily")
    assert denied["error"]["code"] == "memory.access_denied"
    for action in ["domain-enable", "publication-policy-save", "delete"]:
        for tool in [query, maintain]:
            error = (await call(tool, action, "owner"))["error"]
            assert error["code"] == "knowledge.human_review_required"
            assert error["recovery"]["reason"] == "local_owner_only"
    for tool, action, correct in [
        (maintain, "evidence", query), (query, "claim", maintain),
        (query, "create-ai-diary", maintain),
    ]:
        error = (await call(tool, action))["error"]
        assert error == {
            "code": "knowledge.wrong_tool", "recovery": {"tool": correct, "action": action},
        }
    for tool in (maintain, query):
        error = (await call(tool, "synthetic-typo"))["error"]
        assert error["code"] == "knowledge.invalid_action"
        assert error["recovery"]["tool"] == tool
        assert ("evidence" if tool == query else "draft") in error["recovery"]["supported_actions"]

    body = {k: "Synthetic coherent draft " + k for k in SECTIONS}
    for automatic in [False, True]:
        if automatic:
            service.run("publication-policy-save", KnowledgeRequest(publication_mode="automatic"),
                        trusted_review=True)
        for role, server in servers.items():
            status = (await server.call_tool("status", {})).structured_content
            assert status["l1_publish_via_mcp"] == status["l0_publish_via_mcp"] == (
                automatic and role != "reader"
            )
        job = (await call(maintain, "schedule", reason="weekly"))["items"][0]["id"]
        assert (await call(maintain, "claim", id=job))["state"] == "claimed"
        for role in servers:
            evidence = await call(query, "evidence", role, id=job)
            assert evidence["can_publish"] == (automatic and role != "reader")
        checkpoint = await call(maintain, "checkpoint", id=job, progress={"page": "1"})
        assert checkpoint["state"] == "claimed"
        result = await call(maintain, "draft", id=job, body=body)
        if automatic:
            assert result["state"] == "published"
        else:
            assert result["state"] == "awaiting_review"
            error = (await call(maintain, "publish", "owner", id=job))["error"]
            assert error["code"] == "knowledge.human_review_required"
            assert error["recovery"]["reason"] == "manual_publication"
            service.run("publish", KnowledgeRequest(id=UUID(job)), trusted_review=True)
        global_job = await call(maintain, "enqueue", layer="L0", reason="weekly",
                                request_id=str(uuid4()))
        for role in servers:
            evidence = await call(query, "evidence", role, id=global_job["id"])
            assert evidence["can_publish"] == (automatic and role != "reader")
        assert service.run(
            "evidence", KnowledgeRequest(id=UUID(global_job["id"])), trusted_review=True
        )["can_publish"]


def test_diary_membership_dates_pagination_and_visibility(db_engine, tmp_path: Path):
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        actor = workflow.identity.current(c)
    for name in [
        "个人｜2025-04-21｜日记",
        "个人｜2026-05-28｜日记",
        "个人｜日期存疑｜日记",
        "个人｜随笔｜个人记录",
        "对话｜合成档案｜对话档案索引",
    ]:
        preview = workflow.preview_text(
            scope, str(uuid4()) + ".md", "Synthetic observation for " + name
        )
        candidate = workflow.stage(scope, preview.id)
        memory = workflow.approve(scope, candidate.id)
        with db_engine.begin() as c:
            store_initial_canonical_title(c, memory, name)
    page = library(db_engine, actor, scope, diary=True, limit=2)
    assert page["total"] == 3
    assert [x["diary_date"] for x in page["items"]] == ["2026-05-28", "2025-04-21"]
    tail = library(db_engine, actor, scope, diary=True, offset=2, limit=2)
    assert tail["items"][0]["diary_date"] is None
    workflow.hide(scope, UUID(page["items"][0]["memory_id"]), True)
    assert library(db_engine, actor, scope, diary=True)["total"] == 2
    assert library(db_engine, actor, scope)["total"] == 1
    archived = library(db_engine, actor, scope, conversations=True)
    assert archived["total"] == 1
    assert archived["items"][0]["title"].endswith("对话档案索引")
    assert workflow.memory(scope, UUID(archived["items"][0]["memory_id"]))
    service = KnowledgeService(db_engine, actor, scope)
    assert service.run("diaries", KnowledgeRequest())["total"] == 2
    response = service.run("conversations", KnowledgeRequest())
    assert response["total"] == 1
    assert len(response["items"][0]["text"]) <= 400


def test_automatic_and_manual_publication_for_both_layers(db_engine, tmp_path: Path):
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        owner = workflow.identity.current(c)
    service = KnowledgeService(db_engine, owner, scope)
    root = create_tag(db_engine, owner, scope, "Synthetic diary policy domain")
    domain = UUID(root["id"])
    service.run("domain-enable", KnowledgeRequest(domain_id=domain), trusted_review=True)
    worker = uuid4()
    with db_engine.begin() as c:
        c.execute(
            text("INSERT INTO local_identities(id,principal) VALUES (:id,:p)"),
            {"id": worker, "p": "synthetic:" + str(worker)},
        )
        c.execute(
            text("INSERT INTO local_grants(actor_id,scope_id,role) VALUES (:a,:s,'proposer')"),
            {"a": worker, "s": scope},
        )
    model = KnowledgeService(db_engine, worker, scope)
    assert model.run("publication-policy", KnowledgeRequest())["mode"] == "manual"
    with pytest.raises(PermissionError):
        model.run(
            "publication-policy-save",
            KnowledgeRequest(publication_mode="automatic"),
            trusted_review=True,
        )
    service.run(
        "publication-policy-save",
        KnowledgeRequest(publication_mode="automatic"),
        trusted_review=True,
    )
    body = {key: "Synthetic coherent policy synthesis" for key in SECTIONS}
    for layer in ["L1", "L0"]:
        job = model.run(
            "enqueue",
            KnowledgeRequest(
                layer=layer, domain_id=domain if layer == "L1" else None, request_id=uuid4()
            ),
        )
        identifier = UUID(job["id"])
        model.run("claim", KnowledgeRequest(id=identifier))
        result = model.run("draft", KnowledgeRequest(id=identifier, body=body))
        assert result["state"] == "published" and result["revision"] == 1
    service.run(
        "publication-policy-save", KnowledgeRequest(publication_mode="manual"), trusted_review=True
    )
    for layer in ["L1", "L0"]:
        job = model.run(
            "enqueue",
            KnowledgeRequest(
                layer=layer,
                domain_id=domain if layer == "L1" else None,
                reason="weekly",
                request_id=uuid4(),
            ),
        )
        identifier = UUID(job["id"])
        model.run("claim", KnowledgeRequest(id=identifier))
        assert (
            model.run("draft", KnowledgeRequest(id=identifier, body=body))["state"]
            == "awaiting_review"
        )
        with pytest.raises(PermissionError, match="human_review_required"):
            model.run(
                "publish",
                KnowledgeRequest(
                    id=identifier,
                    layer="L1",
                    confirm=True,
                    expected_revision=1,
                    publication_mode="automatic",
                ),
            )
    other, other_scope = setup(db_engine, tmp_path / "other")
    with db_engine.connect() as c:
        other_owner = other.identity.current(c)
    assert (
        KnowledgeService(db_engine, other_owner, other_scope).run(
            "publication-policy", KnowledgeRequest()
        )["mode"]
        == "manual"
    )
