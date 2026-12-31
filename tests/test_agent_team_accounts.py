"""Exercise account-scoped delegation through a real MCP relay and synthetic native RPCs."""

from __future__ import annotations

import asyncio
import json
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from mcp import Client, StdioServerParameters, types

from shiros import agent_team as team
from shiros import agent_team_stdio as relay
from shiros import deepseek_bridge, native_agents
from shiros.agent_transport import AgentError
from shiros.apps import native_accounts
from shiros.apps import native_agents as api

TARGET = "codex-alt"
TASK = "只核对边界条件"


class Codex:
    """No CLI subprocess. Native account checks, policy and send handlers still run."""

    def __init__(self, slot: str):
        self.slot = slot
        self.cwd = f"synthetic-{slot}"
        self.auth: dict[str, Any] = {
            "userId": f"user-{slot}",
            "account": {"type": "chatgpt", "email": f"{slot}@example.invalid"},
        }
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.mcp: list[dict[str, Any]] = []
        self.answer = "检查通过"

    def call(self, method: str, params: dict[str, Any], **kwargs: object) -> dict[str, Any]:
        self.calls.append((method, params))
        if method == "account/read":
            return self.auth
        if method == "config/read":
            return {"config": {"mcp_servers": {"existing": {"command": "never"}}}}
        if method == "thread/start":
            return {"thread": {"id": self.slot + "-fresh"}}
        if method == "turn/start":
            return {"turn": {"id": "turn"}}
        raise AssertionError(method)

    def wait(self, index: object, notify: Any, **kwargs: object) -> str:
        sid = self.slot + "-fresh"
        notify("item/agentMessage/delta", dict(threadId=sid, turnId="turn", delta=self.answer))
        return str(
            notify("turn/completed", dict(threadId=sid, turn=dict(id="turn", status="completed")))
        )

    def params(self, method: str) -> list[dict[str, Any]]:
        return [args for name, args in self.calls if name == method]


@pytest.fixture
def slots(monkeypatch: pytest.MonkeyPatch) -> dict[str, Codex]:
    fixtures = {slot: Codex(slot) for slot in ("codex", TARGET, "codex-3", "codex-8")}

    @contextmanager
    def connection(
        profile: str,
        stop: threading.Event,
        *,
        send: bool = False,
        mcp_servers: list[dict[str, Any]] | None = None,
    ) -> Iterator[Codex]:
        rpc = fixtures[profile]
        if send:
            rpc.mcp = mcp_servers or []
        yield rpc

    monkeypatch.setattr(native_agents, "connection", connection)
    monkeypatch.setattr(native_agents, "catalog", lambda *_: pytest.fail("unexpected rebinding"))
    monkeypatch.setattr(native_accounts, "registered", lambda profile: profile in fixtures)
    return fixtures


def pin(slot: str) -> str:
    return native_agents.account_binding(slot, threading.Event())[0]


def request(source: str = "codex", *targets: str) -> SimpleNamespace:
    allowed = list(targets or [TARGET])
    return SimpleNamespace(
        profile=source,
        identity=pin(source),
        confirm=True,
        run_id=uuid4(),
        delegates=allowed,
        delegate_identities={target: pin(target) for target in allowed},
    )


def noop(*_args: object, **_kw: object) -> None:
    pass


async def ask(spec: dict[str, Any], tmp_path: Path) -> str:
    params = StdioServerParameters(
        command=spec["command"],
        args=spec["args"],
        cwd=tmp_path,
        env={entry["name"]: entry["value"] for entry in spec["env"]},
    )
    async with Client(params, mode="legacy", read_timeout_seconds=15) as client:
        tools = (await client.list_tools()).tools
        assert tools[0].input_schema["properties"]["target"]["enum"] == [TARGET]
        reply = await client.call_tool("delegate", {"target": TARGET, "task": TASK})
        assert not reply.is_error and isinstance(reply.content[0], types.TextContent)
        return reply.content[0].text


def test_inline_codex_a_calls_b_via_real_mcp_and_a_readonly_fresh_target(
    slots: dict[str, Codex], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    source, target = slots["codex"], slots[TARGET]
    parent = request()
    saved = []
    original_wait = source.wait

    def parent_wait(index: object, notify: Any, **kwargs: object) -> str:
        source.answer = "A 收到 " + asyncio.run(ask(source.mcp[0], tmp_path))
        return original_wait(index, notify, **kwargs)

    monkeypatch.setattr(source, "wait", parent_wait)
    app = FastAPI()
    actor = uuid4()

    def save(*args: Any) -> Any:
        saved.append(args[4])
        return uuid4()

    api.mount(  # type: ignore[no-untyped-call]
        app,
        SimpleNamespace(require_backup_admin=noop),
        uuid4(),
        lambda _: actor,
        load_history=lambda _: [],
        save=save,
    )
    payload = dict(vars(parent), run_id=str(parent.run_id), inline=True, text="父会话专用指令")
    with TestClient(app) as client:
        response = client.post("/ui-api/native/send", json=payload)
    assert response.status_code == 200
    events = [json.loads(line) for line in response.text.splitlines()]
    assert events[-1]["kind"] == "done", events
    assert [e["text"] for e in events if e["kind"] == "text"] == ["A 收到 检查通过"]
    assert [(e["target"], e["state"]) for e in events if e["kind"] == "delegation"] == [
        (TARGET, "running"),
        (TARGET, "done"),
    ]
    assert target.params("turn/start") == [
        {"threadId": "codex-alt-fresh", "input": [{"type": "text", "text": TASK}]}
    ]
    (policy,) = target.params("thread/start")
    assert policy["sandbox"] == "read-only" and policy["approvalPolicy"] == "never"
    assert policy["cwd"] == target.cwd and not target.mcp
    assert policy["config"]["mcp_servers"] == {"existing": {"enabled": False}}
    assert not policy["config"]["features"]["shell_tool"]
    assert not policy["config"]["features"]["multi_agent"]
    assert not target.params("thread/list") and not target.params("thread/resume")
    assert saved[0]["native"]["delegates"] == [TARGET]
    for private in (
        "@example.invalid",
        "user-codex",
        parent.identity,
        parent.delegate_identities[TARGET],
    ):
        assert private not in str(saved) + str(events) + str(source.mcp)


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ("same_user", "delegate_same_account"),
        ("same_email", "delegate_same_account"),
        ("incomparable", "delegate_auth"),
        ("unknown", "delegate_auth"),
        ("logged_out", "delegate_auth"),
        ("missing_pin", "delegate_auth"),
        ("wrong_source", "delegate_changed"),
        ("wrong_target", "delegate_changed"),
        ("extra_pin", "delegates"),
        ("self", "delegates"),
    ],
)
def test_no_mcp_on_unverified_or_duplicate_accounts(
    slots: dict[str, Codex], change: str, reason: str
) -> None:
    source, target = slots["codex"], slots[TARGET]
    if change == "same_user":
        target.auth["userId"] = source.auth["userId"]
    elif change == "same_email":
        target.auth.pop("userId")
        target.auth["account"]["email"] = "  CODEX@EXAMPLE.INVALID "
    elif change == "incomparable":
        target.auth["account"].pop("email")
        source.auth.pop("userId")
    elif change == "unknown":
        target.auth = {"account": {"type": "apiKey"}}
    parent = request()
    if change == "logged_out":
        target.auth = {"account": None}
    elif change == "missing_pin":
        parent.delegate_identities = {}
    elif change == "wrong_source":
        parent.identity = "stale"
    elif change == "wrong_target":
        parent.delegate_identities[TARGET] = "stale"
    elif change == "extra_pin":
        parent.delegate_identities["codex-8"] = "extra"
    elif change == "self":
        parent.delegates = ["codex"]
    with pytest.raises(AgentError, match=reason), team.team(parent, threading.Event(), noop):
        pytest.fail("unverified target exposed")
    assert not source.params("turn/start") and not target.params("turn/start")


async def test_fresh_send_rejects_account_changed_after_approval_without_rerouting(
    slots: dict[str, Codex],
) -> None:
    parent = request("codex-8", TARGET)
    with team.team(parent, threading.Event(), noop) as servers:
        config = json.loads(servers[0]["env"][0]["value"])
        slots[TARGET].auth = slots["codex"].auth.copy()
        parent.delegate_identities[TARGET] = pin(TARGET)
        result = await relay._exchange(config, "delegate", {"target": TARGET, "task": TASK})
        assert result == {"error": "delegate_changed"}
        for slot in ["codex", "codex-3", "codex-8"]:
            assert await relay._exchange(config, "delegate", {"target": slot, "task": TASK}) == {
                "error": "target_denied"
            }
        status = json.loads((await relay._exchange(config, "status", {}))["text"])
        assert status["remaining"] == relay.MAX_CALLS - 1
        assert status["jobs"][0]["state"] == "error"
    assert not any(rpc.params("turn/start") for rpc in slots.values())


async def test_reverse_route_and_additional_slots_are_never_folded_into_the_default(
    slots: dict[str, Codex],
) -> None:
    parent = request(TARGET, "codex", "codex-3", "codex-8")
    with team.team(parent, threading.Event(), noop) as servers:
        config = json.loads(servers[0]["env"][0]["value"])
        for target in parent.delegates:
            args = {"target": target, "task": target + " approved"}
            assert await relay._exchange(config, "delegate", args) == {"text": "检查通过"}
            (turn,) = slots[target].params("turn/start")
            assert turn["input"] == [{"type": "text", "text": args["task"]}]
    assert not slots[TARGET].params("turn/start")


def test_two_targets_cannot_alias_one_principal(slots: dict[str, Codex]) -> None:
    slots["codex-8"].auth = slots[TARGET].auth.copy()
    parent = request("codex", TARGET, "codex-8")
    with (
        pytest.raises(AgentError, match="delegate_same_account"),
        team.team(parent, threading.Event(), noop),
    ):
        pytest.fail("duplicate target principal")


def test_remote_opencode_requires_an_explicit_model_and_cannot_be_an_automatic_target() -> None:
    parent = SimpleNamespace(
        profile="codex",
        delegates=["opencode-2"],
        confirm=True,
        run_id=uuid4(),
        delegate_identities={"opencode-2": "synthetic"},
    )
    with pytest.raises(AgentError, match="delegates"), team.team(parent, threading.Event(), noop):
        pytest.fail("remote OpenCode must never choose an implicit model")


def test_deepseek_credential_pins_are_not_interchangeable(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    credentials = {"deepseek": "synthetic-one", "deepseek-2": "synthetic-one"}

    def account(profile: str) -> tuple[str, Path, str]:
        return "bound-" + profile, tmp_path, credentials[profile]

    monkeypatch.setattr(deepseek_bridge, "_account", account)
    parent = request("deepseek", "deepseek-2")
    with (
        pytest.raises(AgentError, match="delegate_same_account"),
        team.team(parent, threading.Event(), noop),
    ):
        pytest.fail("same DeepSeek key in two slots")
    credentials["deepseek-2"] = "synthetic-two"
    with team.team(request("deepseek", "deepseek-2"), threading.Event(), noop) as servers:
        assert "synthetic" not in str(servers) and "bound-" not in str(servers)
