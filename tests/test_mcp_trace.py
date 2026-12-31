import asyncio
import json
import threading
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from starlette.testclient import TestClient

from shiros import mcp_trace
from shiros.adapters.mcp.server import create_http_app, create_server
from shiros.memory_gateway import MemoryGateway


def setup_trace(monkeypatch, tmp_path):
    monkeypatch.setattr(mcp_trace, "DATABASE", tmp_path / "trace.sqlite3")
    gateway = MemoryGateway(None, uuid4(), uuid4(), "chatgpt")
    monkeypatch.setattr("shiros.client_connections.touch", lambda *_: None)
    return gateway, create_server(gateway)


async def test_unregistered_gateway_is_not_traced_and_registered_test_is_isolated(
    monkeypatch, tmp_path_factory
):
    assert mcp_trace.DATABASE.parent == tmp_path_factory.getbasetemp()
    monkeypatch.setattr("shiros.client_connections.touch", lambda *_: None)
    previous = mcp_trace.recent(1)
    for client in ("synthetic", "chatgpt"):
        gateway = MemoryGateway(None, uuid4(), uuid4(), client)
        gateway.knowledge = AsyncMock(return_value={"ok": True})
        response = await create_server(gateway).call_tool(
            "knowledge_query", {"action": "evidence", "payload": {}}
        )
        assert response.structured_content == {"ok": True}
        latest = mcp_trace.recent(1)
        if client == "synthetic":
            assert latest == previous
        else:
            assert latest != previous and latest[0]["client"] == "chatgpt"


async def test_sdk_trace_correlates_calls_and_keeps_only_allowlisted_fields(monkeypatch, tmp_path):
    gateway, server = setup_trace(monkeypatch, tmp_path)
    secret = "private-content-that-must-not-be-logged"
    response = {
        "items": [
            {"state": "unchanged"},
            {"state": "claimed", "reused": True},
            {"state": "queued"},
            {"state": secret, "title": secret},
        ],
        "token": secret,
    }
    gateway.knowledge = AsyncMock(return_value=response)
    result = await server.call_tool(
        "knowledge_maintain", {"action": "schedule", "payload": {"query": secret}}
    )
    assert result.structured_content == response
    gateway.knowledge = AsyncMock(side_effect=ValueError("knowledge." + secret))
    await server.call_tool("knowledge_query", {"action": secret, "payload": {}})
    await server.call_tool("knowledge_query", {"action": "domains", "payload": secret})
    records = mcp_trace.recent(100)
    assert secret not in json.dumps(records)
    assert all(row["client"] == "chatgpt" and row["time"] for row in records)
    assert [row["phase"] for row in records] == [
        "started",
        "completed",
        "started",
        "business_error",
        "started",
        "business_error",
    ]
    for start, end in zip(records[::2], records[1::2], strict=True):
        assert start["call_id"] == end["call_id"] and end["duration_ms"] >= 0
    assert len({row["call_id"] for row in records}) == 3
    assert records[1]["states"] == {"unchanged": 1, "claimed": 1, "queued": 1, "other": 1}
    assert records[1]["total"] == 4 and records[1]["reused"] == 1 and records[1]["created"] == 1
    assert records[3]["action"] == "unknown" and records[3]["code"] == "other"
    assert records[5]["code"] == "knowledge.invalid_payload" and "issues" not in records[5]


def test_preview_records_only_fixed_nonnegative_counts():
    data = {
        "counts": {"create": 2, "reuse": 1, "unchanged": 0, "private": "text"},
        "items": [{"domain": "sensitive"}],
    }
    fields = mcp_trace._result_fields("knowledge_query", "schedule-preview", data)
    assert fields == {"phase": "completed", "counts": {"create": 2, "reuse": 1, "unchanged": 0}}


@pytest.mark.parametrize("action", ["claim", "checkpoint"])
def test_maintenance_validation_trace_keeps_only_known_field_and_type_labels(action):
    secret = "private arbitrary path or user content"
    clean = [
        {"field": "id", "type": "uuid_type", "input_type": "number"},
        {"field": "progress", "type": "dict_type", "input_type": "array"},
        {"field": "unexpected_field", "type": "extra_forbidden", "input_type": "object"},
    ]
    issues = [{**issue, "input": secret, "loc": [secret], "msg": secret} for issue in clean]
    issues.extend([{"field": secret, "type": secret, "input_type": [secret]}] * 12)
    data = {"error": {"code": "knowledge.invalid_payload", "issues": issues, "text": secret}}
    fields = mcp_trace._result_fields("knowledge_maintain", action, data)
    assert fields["code"] == "knowledge.invalid_payload"
    assert fields["issues"][:3] == clean
    assert fields["issues"][3] == {"field": "other", "type": "other", "input_type": "other"}
    assert len(fields["issues"]) == 8 and secret not in json.dumps(fields)
    assert "issues" not in mcp_trace._result_fields("knowledge_query", action, data)
    assert "issues" not in mcp_trace._result_fields("knowledge_maintain", "publish", data)


@pytest.mark.parametrize(
    ("code", "field", "reason"),
    [
        ("knowledge.job_id_required", "id", "uuid_required"),
        ("knowledge.invalid_checkpoint", "progress", "nonempty_progress_map"),
    ],
)
def test_maintenance_semantic_failure_needs_no_input_value(code, field, reason):
    issue = {"field": field, "type": reason}
    data = {"error": {"code": code, "issues": [issue]}}
    assert mcp_trace._result_fields("knowledge_maintain", "checkpoint", data) == {
        "phase": "business_error",
        "code": code,
        "issues": [issue],
    }


def test_authenticated_mcp_http_request_is_observed(monkeypatch, tmp_path):
    gateway, server = setup_trace(monkeypatch, tmp_path)
    gateway.knowledge = AsyncMock(return_value={"mode": "automatic"})
    token = "x" * 43
    app = create_http_app(server, token)
    args = {"name": "knowledge_query", "arguments": {"action": "publication-policy", "payload": {}}}
    rpc = {"jsonrpc": "2.0", "id": "client-private-id", "method": "tools/call", "params": args}
    with TestClient(app, base_url="http://127.0.0.1:8002", client=("127.0.0.1", 5000)) as client:
        response = client.post(
            "/mcp",
            json=rpc,
            headers={
                "Authorization": "Bearer " + token,
                "Accept": "application/json, text/event-stream",
            },
        )
    assert response.json()["result"]["structuredContent"]["mode"] == "automatic"
    records = mcp_trace.recent(2)
    assert [r["phase"] for r in records] == ["started", "completed"]
    assert records[0]["action"] == "publication-policy"
    assert "client-private-id" not in str(records) and token not in str(records)


async def test_trace_cancellation_retention_and_unwritable_log(monkeypatch, tmp_path):
    gateway, server = setup_trace(monkeypatch, tmp_path)
    entered = asyncio.Event()

    async def slow(*args, **kwargs):
        entered.set()
        await asyncio.Event().wait()

    gateway.knowledge = slow
    task = asyncio.create_task(
        server.call_tool("knowledge_query", {"action": "jobs", "payload": {}})
    )
    await entered.wait()
    assert mcp_trace.recent(1)[0]["phase"] == "started"
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert mcp_trace.recent(1)[0]["phase"] == "cancelled"

    monkeypatch.setattr(mcp_trace, "KEEP_EVENTS", 2)
    gateway.knowledge = AsyncMock(return_value={"ready": True})
    args = {"action": "jobs", "payload": {}}
    await server.call_tool("knowledge_query", args)
    assert [r["phase"] for r in mcp_trace.recent(20)] == ["started", "completed"]
    monkeypatch.setattr(mcp_trace, "DATABASE", tmp_path)  # A directory cannot be opened as a DB.
    assert (await server.call_tool("knowledge_query", args)).structured_content == {"ready": True}


async def test_cancel_while_start_record_is_being_written(monkeypatch):
    phases = []
    writing, release = threading.Event(), threading.Event()

    def gated_write(event):
        if event["phase"] == "started":
            writing.set()
            assert release.wait(2)
        phases.append(event["phase"])

    monkeypatch.setattr(mcp_trace, "_append", gated_write)
    run = AsyncMock()
    task = asyncio.create_task(mcp_trace.observe("chatgpt", "knowledge_query", "jobs", run))
    assert await asyncio.to_thread(writing.wait, 2)
    task.cancel()
    release.set()
    with pytest.raises(asyncio.CancelledError):
        await task
    run.assert_not_called()
    assert phases == ["started", "cancelled"]
