"""Actual MCP stdio process and loopback broker, synthetic native agents only."""

from __future__ import annotations

import asyncio
import json
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import uuid4

import pytest
from mcp import Client, StdioServerParameters, types

from shiros import agent_team as team
from shiros import agent_team_stdio as relay
from shiros import native_agents as agents
from shiros.agent_transport import AgentError


def _request(**overrides: Any) -> SimpleNamespace:
    return SimpleNamespace(
        **(
            dict(
                profile="codex",
                delegates=["antigravity", "opencode"],
                confirm=True,
                run_id=uuid4(),
                text="parent-only",
                session="old-thread",
                cwd="old-workspace",
                identity="old-identity",
            )
            | overrides
        )
    )


def _config(servers: list[dict[str, Any]]) -> Any:
    assert len(servers) == 1 and servers[0]["name"] == "shiros_team"
    return json.loads(servers[0]["env"][0]["value"])


def _ignore(kind: str, **data: Any) -> None:
    pass


def _text(reply: types.CallToolResult) -> str:
    assert len(reply.content) == 1 and isinstance(reply.content[0], types.TextContent)
    return reply.content[0].text


def _stdio(spec: dict[str, Any], cwd: Path, mode: Any = "legacy") -> Client:
    params = StdioServerParameters(
        command=spec["command"],
        args=spec["args"],
        cwd=cwd,
        env={item["name"]: item["value"] for item in spec["env"]},
    )
    return Client(params, mode=mode, read_timeout_seconds=15)


@pytest.fixture(autouse=True)
def fake(monkeypatch: pytest.MonkeyPatch) -> list[Any]:
    children = []

    def catalog(req: Any, stop: threading.Event) -> dict[str, Any]:
        assert not req.text and not req.session and not req.quota
        return {"identity": "fresh", "items": [{"title": "private history"}]}

    def send(req: Any, stop: threading.Event, emit: Any) -> None:
        children.append(req)
        emit("summary", text="private summary")
        emit("session", id="private session")
        emit("text", text="答复：")
        emit("text", text=req.text)

    monkeypatch.setattr(agents, "catalog", catalog)
    monkeypatch.setattr(agents, "send", send)
    return children


def test_requires_explicit_turn_allowlist() -> None:
    for req in (_request(confirm=False), _request(delegates=[])):
        with team.team(req, threading.Event(), _ignore) as servers:
            assert servers == []
    for req in (
        _request(delegates=["codex"]),
        _request(delegates=["opencode", "opencode"]),
        _request(delegates=["other"]),
        _request(delegated=True),
        _request(run_id=None),
        _request(profile="opencode", delegates=["opencode"]),
    ):
        with (
            pytest.raises(AgentError, match="delegates"),
            team.team(req, threading.Event(), _ignore),
        ):
            pytest.fail("invalid team became available")


@pytest.mark.parametrize("mode", ["auto", "legacy"])
async def test_real_stdio_tool_and_isolated_child(
    fake: list[Any], mode: Any, tmp_path: Path
) -> None:
    events = []
    req = _request()
    with team.team(req, threading.Event(), lambda kind, **kw: events.append((kind, kw))) as servers:
        spec = servers[0]
        assert Path(spec["command"]).is_absolute() and Path(spec["args"][-1]).is_absolute()
        assert "parent-only" not in str(spec) and _config(servers)["key"] not in str(spec["args"])
        async with _stdio(spec, tmp_path, mode) as client:
            tools = (await client.list_tools()).tools
            assert [tool.name for tool in tools] == ["delegate", "status"]
            assert tools[0].input_schema["properties"]["target"]["enum"] == req.delegates
            task = {"target": "antigravity", "task": "只发送这个任务\n✓"}
            reply = await client.call_tool("delegate", task)
            assert not reply.is_error and _text(reply) == "答复：" + task["task"]
            for name, args in (
                ("shell", {}),
                ("status", {"id": "x"}),
                ("delegate", task | {"target": "codex-alt"}),
                ("delegate", task | {"cwd": "x"}),
                ("delegate", task | {"task": "你" * (relay.MAX_TASK // 3 + 1)}),
            ):
                assert (await client.call_tool(name, args)).is_error
            status = json.loads(_text(await client.call_tool("status")))
            assert status["remaining"] == relay.MAX_CALLS - 1
            assert "private" not in str(status) and task["task"] not in str(status)
            (child,) = fake
            assert child.profile == task["target"] and child.text == task["task"]
            assert child.run_id != req.run_id and child.identity == "fresh" and child.delegated
            assert not any(
                (child.mcp_servers, child.delegates, child.cwd, child.session, child.model)
            )
            assert status["jobs"] == [
                dict(target=child.profile, id=str(child.run_id), state="done")
            ]
    assert [item["state"] for kind, item in events if kind == "delegation"] == ["running", "done"]
    assert "private" not in str(events) and task["task"] not in str(events)


async def test_stdio_parallel_and_live_status(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    barrier = threading.Barrier(3, timeout=5)
    finish = threading.Event()

    def send(req: Any, stop: threading.Event, emit: Any) -> None:
        barrier.wait()
        if finish.wait(5):
            emit("text", text=req.profile)

    monkeypatch.setattr(agents, "send", send)
    req = _request()
    with team.team(req, threading.Event(), _ignore) as servers:
        async with _stdio(servers[0], tmp_path) as client:
            pending = [
                asyncio.create_task(client.call_tool("delegate", {"target": t, "task": "start"}))
                for t in req.delegates
            ]
            try:
                await asyncio.to_thread(barrier.wait)
                status = json.loads(_text(await client.call_tool("status")))
                assert [j["state"] for j in status["jobs"]] == ["running", "running"]
            finally:
                finish.set()
            assert [_text(reply) for reply in await asyncio.gather(*pending)] == req.delegates


async def test_scoped_token_and_closed_turn(fake: list[Any]) -> None:
    with team.team(_request(), threading.Event(), _ignore) as first:
        old = _config(first)
        with team.team(_request(), threading.Event(), _ignore) as second:
            current = _config(second)
            assert old["key"] != current["key"] and old["proof"] != current["proof"]
            for field in ("key", "proof"):
                with pytest.raises(ConnectionError):
                    await relay._exchange(
                        current | {field: old[field]},
                        "delegate",
                        {"target": "opencode", "task": "forbidden"},
                    )
        with pytest.raises(OSError):
            await relay._exchange(current, "status", {})
        assert "text" in await relay._exchange(old, "status", {})
    assert not fake


async def test_limits_and_sanitized_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    def send(req: Any, stop: threading.Event, emit: Any) -> None:
        if req.text == "fail":
            raise RuntimeError("secret")
        if req.text == "large":
            emit("text", text="你" * (relay.MAX_REPLY // 3))
            emit("text", text="α")
        if req.text in ("activity", "delegation"):
            emit("text", text="partial")
            emit(req.text, text="unavailable")

    monkeypatch.setattr(agents, "send", send)
    with team.team(_request(), threading.Event(), _ignore) as servers:
        config = _config(servers)

        async def call(task: str) -> dict[str, Any]:
            return await relay._exchange(config, "delegate", {"target": "opencode", "task": task})

        assert await call(" ") == {"error": "invalid_task"}
        assert await call("fail") == {"error": "delegate_failed"}
        assert await call("large") == {"error": "reply_too_large"}
        assert await call("activity") == {"error": "tool_denied"}
        assert await call("delegation") == {"error": "tool_denied"}
        for _ in range(relay.MAX_CALLS - 4):
            assert await call("empty") == {"error": "empty_reply"}
        assert await call("extra") == {"error": "delegation_limit"}
        monkeypatch.setattr(team, "_MAX_STATUS", 1)
        assert "text" in await relay._exchange(config, "status", {})
        assert await relay._exchange(config, "status", {}) == {"error": "status_limit"}


async def test_stop_between_identity_and_send(
    fake: list[Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    parent = threading.Event()

    def catalog(req: Any, stop: threading.Event) -> dict[str, str]:
        parent.set()
        return {"identity": "fresh"}

    monkeypatch.setattr(agents, "catalog", catalog)
    with team.team(_request(), parent, _ignore) as servers:
        result = await relay._exchange(
            _config(servers), "delegate", {"target": "antigravity", "task": "wait"}
        )
        assert result == {"error": "stopped"} and not fake


async def test_parallel_stop_and_busy(monkeypatch: pytest.MonkeyPatch) -> None:
    loop = asyncio.get_running_loop()
    started: asyncio.Queue[threading.Event] = asyncio.Queue()
    parent = threading.Event()

    def send(req: Any, stop: threading.Event, emit: Any) -> None:
        loop.call_soon_threadsafe(started.put_nowait, stop)
        stop.wait(5)

    monkeypatch.setattr(agents, "send", send)
    with team.team(_request(), parent, _ignore) as servers:
        config = _config(servers)

        async def call(target: str) -> dict[str, Any]:
            return await relay._exchange(config, "delegate", {"target": target, "task": "wait"})

        calls = [asyncio.create_task(call("opencode"))]
        async with asyncio.timeout(3):
            children = [await started.get()]
            assert await call("opencode") == {"error": "busy"}
            calls.extend(
                asyncio.create_task(call("antigravity")) for _ in range(relay.MAX_PARALLEL - 1)
            )
            for _ in range(relay.MAX_PARALLEL - 1):
                children.append(await started.get())
            assert await call("antigravity") == {"error": "busy"}
            status = json.loads((await relay._exchange(config, "status", {}))["text"])
            assert [j["state"] for j in status["jobs"]] == ["running"] * relay.MAX_PARALLEL
            parent.set()
            assert await asyncio.gather(*calls) == [{"error": "stopped"}] * relay.MAX_PARALLEL
            assert all(stop.is_set() for stop in children)
            assert await call("opencode") == {"error": "stopped"}


@pytest.mark.parametrize("reason", ["disconnect", "exit", "timeout"])
async def test_cancel_even_during_catalog(monkeypatch: pytest.MonkeyPatch, reason: str) -> None:
    started = threading.Event()
    stopped = threading.Event()
    states: list[str] = []

    def catalog(req: Any, stop: threading.Event) -> dict[str, str]:
        started.set()
        if stop.wait(5):
            stopped.set()
        return {"identity": "fresh"}

    monkeypatch.setattr(agents, "catalog", catalog)
    if reason == "timeout":
        monkeypatch.setattr(team, "TIMEOUT", 0.15)
    async with asyncio.timeout(3):
        with team.team(
            _request(), threading.Event(), lambda k, **kw: states.append(kw["state"])
        ) as servers:
            pending = asyncio.create_task(
                relay._exchange(
                    _config(servers), "delegate", {"target": "opencode", "task": "wait"}
                )
            )
            assert await asyncio.to_thread(started.wait, 2)
            if reason == "disconnect":
                pending.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await pending
                assert await asyncio.to_thread(stopped.wait, 2)
            elif reason == "timeout":
                assert await pending == {"error": "timeout"}
        if reason == "exit":
            assert await pending == {"error": "stopped"}
        assert await asyncio.to_thread(stopped.wait, 2)
    assert states == ["running", "timeout" if reason == "timeout" else "stopped"]
