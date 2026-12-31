"""Maintenance checkpoints through the authenticated SDK HTTP transport."""

from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from sqlalchemy import text
from test_review_workflow import setup

from shiros.adapters.mcp.server import create_http_app, create_server
from shiros.knowledge import SECTIONS, KnowledgeRequest, KnowledgeService
from shiros.memory_gateway import MemoryGateway
from shiros.tags import create_tag


def test_checkpoint_recovery_over_http(db_engine, tmp_path, monkeypatch):
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        owner = workflow.identity.current(c)
    service = KnowledgeService(db_engine, owner, scope)
    for name in ("Synthetic A", "Synthetic B"):
        domain = UUID(create_tag(db_engine, owner, scope, name)["id"])
        service.run("domain-enable", KnowledgeRequest(domain_id=domain), trusted_review=True)
    service.run(
        "publication-policy-save",
        KnowledgeRequest(publication_mode="automatic"),
        trusted_review=True,
    )
    actor = uuid4()
    with db_engine.begin() as c:
        c.execute(
            text("INSERT INTO local_identities VALUES (:id,:p)"),
            {"id": actor, "p": f"synthetic:{actor}"},
        )
        c.execute(
            text("INSERT INTO local_grants VALUES (:id,:s,'proposer')"), {"id": actor, "s": scope}
        )
    monkeypatch.setattr("shiros.client_connections.touch", lambda *args: None)
    monkeypatch.setattr("shiros.mcp_trace.DATABASE", tmp_path / "trace.sqlite3")
    token = "x" * 43
    app = create_http_app(create_server(MemoryGateway(db_engine, actor, scope, "synthetic")), token)
    headers = {"Authorization": "Bearer " + token, "Accept": "application/json, text/event-stream"}
    with TestClient(app, base_url="http://127.0.0.1:8002", client=("127.0.0.1", 5000)) as client:

        def call(action, payload, tool="knowledge_maintain"):
            response = client.post(
                "/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "tools/call",
                    "params": {"name": tool, "arguments": {"action": action, "payload": payload}},
                },
            )
            return response.json()["result"]["structuredContent"]

        jobs = call("schedule", {"reason": "daily"})["items"]
        first, second = [job["id"] for job in jobs]
        assert call("claim", {})["error"]["code"] == "knowledge.job_id_required"
        malformed = call("claim", {"id": "synthetic private input"})["error"]
        assert malformed["issues"][0]["field"] == "id" and "synthetic private input" not in str(
            malformed
        )
        assert malformed["recovery"]["example"]["action"] == "claim"
        outer = call("checkpoint", ["synthetic private input"])["error"]
        assert outer["issues"] == [{"field": "payload", "type": "object", "input_type": "array"}]
        assert "synthetic private input" not in str(outer)
        assert call("claim", {"job_id": first})["progress"] == {}
        saved = {"page": "1", "checks": "reviewed sample"}
        assert (
            call("checkpoint", {"job_id": first, "progress": {**saved, "page": 1}})["state"]
            == "claimed"
        )
        for invalid in (
            {},
            {"progress": {}},
            {"progress": {"page": " "}},
            {"progress": {"": "1"}},
            {"progress": {"synthetic private key": [1, 2]}},
            {"progress": {"page": True}},
        ):
            error = call("checkpoint", {"id": first, **invalid})["error"]
            assert error["code"] in {"knowledge.invalid_payload", "knowledge.invalid_checkpoint"}
            assert error["issues"][0]["field"] == "progress"
            assert "synthetic private key" not in str(error)
            assert error["recovery"]["example"]["action"] == "checkpoint"
        assert call("evidence", {"id": first}, "knowledge_query")["progress"] == saved
        with db_engine.begin() as c:
            c.execute(
                text(
                    "UPDATE knowledge_jobs SET lease_until=now()-interval '1 minute' "
                    "WHERE id=:id AND scope_id=:s"
                ),
                {"id": first, "s": scope},
            )
        assert call("checkpoint", {"id": first, "progress": {"page": 2}})["error"]["code"] == (
            "knowledge.claim_required"
        )
        assert call("claim", {"id": first})["progress"] == saved
        body = {s: "Synthetic synthesis " + s for s in SECTIONS}
        assert call("draft", {"id": first, "body": body})["state"] == "published"
        assert call("claim", {"id": second})["progress"] == {}
        assert "error" in call("checkpoint", {"id": second, "progress": {"page": []}})
        evidence = call("evidence", {"id": second}, "knowledge_query")
        assert evidence["state"] == "claimed" and evidence["progress"] == {}
        assert call("draft", {"id": second, "body": body})["state"] == "published"
        with db_engine.connect() as c:
            assert (
                c.scalar(
                    text(
                        "SELECT count(*) FROM knowledge_audit WHERE scope_id=:s "
                        "AND action='checkpoint'"
                    ),
                    {"s": scope},
                )
                == 1
            )
