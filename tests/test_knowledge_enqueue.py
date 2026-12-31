"""L0 and L1 recovery examples through the authenticated MCP tool implementations."""

from uuid import UUID, uuid4

from sqlalchemy import text
from test_review_workflow import setup

from shiros.adapters.mcp.server import create_server
from shiros.knowledge import SECTIONS, KnowledgeRequest, KnowledgeService
from shiros.memory_gateway import MemoryGateway
from shiros.tags import create_tag


async def test_five_domains_then_global_synthesis(db_engine, tmp_path, monkeypatch):
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        owner = workflow.identity.current(c)
    service = KnowledgeService(db_engine, owner, scope)
    for i in range(5):
        domain = UUID(create_tag(db_engine, owner, scope, f"Synthetic domain {i}")["id"])
        service.run("domain-enable", KnowledgeRequest(domain_id=domain), trusted_review=True)
    service.run(
        "publication-policy-save",
        KnowledgeRequest(publication_mode="automatic"),
        trusted_review=True,
    )
    actor = uuid4()
    with db_engine.begin() as c:
        c.execute(
            text("INSERT INTO local_identities(id,principal) VALUES (:id,:p)"),
            {"id": actor, "p": f"synthetic:{actor}"},
        )
        c.execute(
            text("INSERT INTO local_grants VALUES (:id,:s,'proposer')"), {"id": actor, "s": scope}
        )
    monkeypatch.setattr("shiros.client_connections.touch", lambda *a: None)
    monkeypatch.setattr("shiros.mcp_trace.DATABASE", tmp_path / "trace.sqlite3")
    server = create_server(MemoryGateway(db_engine, actor, scope, "synthetic"))

    async def call(action, payload, tool="knowledge_maintain"):
        result = await server.call_tool(tool, {"action": action, "payload": payload})
        return result.structured_content

    async def publish(job):
        assert (await call("claim", {"id": job}))["state"] == "claimed"
        evidence = await call("evidence", {"id": job}, "knowledge_query")
        assert not evidence["stale"]
        draft = await call(
            "draft", {"id": job, "body": {k: "Synthetic synthesis " + k for k in SECTIONS}}
        )
        assert draft["state"] == "published"
        return evidence, draft

    bad = await call("enqueue", {"head_id": str(uuid4())})
    assert bad["error"]["code"] == "knowledge.invalid_payload"
    examples = bad["error"]["recovery"]["examples"]
    assert UUID(examples["L0"]["payload"]["request_id"]).version == 4
    assert "domain_id" not in examples["L0"]["payload"]
    initial = await call(**examples["L0"])
    await publish(initial["id"])
    heads = await call("layers", {}, "knowledge_query")
    global_head = next(h for h in heads["items"] if h["layer"] == "L0")
    assert global_head["revision"] == 1 and not global_head["stale"]
    domains = await call("domains", {"include_layers": False}, "knowledge_query")
    examples["L1"]["payload"]["domain_id"] = domains["items"][0]["id"]
    first = await call(**examples["L1"])
    jobs = (await call("schedule", {"reason": "daily"}))["items"]
    assert len(jobs) == 5 and first["id"] in {job["id"] for job in jobs}
    for job in jobs:
        await publish(job["id"])

    heads = (await call("layers", {}, "knowledge_query"))["items"]
    assert sum(h["layer"] == "L1" and h["revision"] == 1 and not h["stale"] for h in heads) == 5
    assert next(h["stale"] for h in heads if h["layer"] == "L0")
    wrong = await call("enqueue", {"domain_id": global_head["id"], "request_id": str(uuid4())})
    assert wrong["error"]["code"] == "knowledge.domain_not_enabled"
    global_example = wrong["error"]["recovery"]["examples"]["L0"]
    queued = await call(**global_example)
    assert queued["state"] == "queued" and queued["id"] != global_head["id"]
    assert (await call(**global_example))["id"] == queued["id"]
    evidence, final = await publish(queued["id"])
    assert len(evidence["dependencies"]) == 5 and final["revision"] == 2
    heads = (await call("layers", {}, "knowledge_query"))["items"]
    assert len(heads) == 6 and not any(h["stale"] for h in heads)
