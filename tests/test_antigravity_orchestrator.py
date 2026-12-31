"""Antigravity CLI overlays and ACP confirmations, isolated from real accounts and models."""

from __future__ import annotations

import json
import threading
from types import SimpleNamespace
from typing import Any

import pytest

from shiros import agent_transport as transport
from shiros import antigravity_orchestrator as roles
from shiros import native_agents as agents
from shiros.agent_transport import AgentError
from shiros.apps.native_agents import Request

PRESET = "gemini-pro-orchestrator"
NEON = "gemini-pro-orchestrator-neon"
CHOICE = {"planner": "claude-opus-5-5-medium", "executor": "gemini-helium-high"}
ARGS = ["synthetic-cli", "acp", "--process-per-session", "--sandbox"]


def catalog() -> dict[str, Any]:
    variants = {
        "gemini-4-neon": ["low", "medium", "high", "xhigh"],
        "gemini-4-carbon": ["low", "medium", "high"],
        "gemini-4-hydrogen": ["low", "high"],
        "gemini-helium": ["low", "high"],
        "claude-opus-5-5": ["low", "medium", "high"],
        "claude-sonnet-5-5": ["medium"],
        "unrelated": ["medium"],
    }
    names = [f"{base}-{level}" for base, levels in variants.items() for level in levels]
    return dict(
        sessionId="session",
        models=dict(
            currentModelId="gemini-4-neon-high",
            availableModels=[{"modelId": name} for name in names + [PRESET, NEON]],
        ),
        configOptions=[
            dict(
                id="model",
                currentValue="gemini-4-neon",
                options=[dict(value=m) for m in [*variants, PRESET, NEON]],
            ),
            dict(
                id="thought_level",
                currentValue="high",
                options=[dict(value=v) for v in variants["gemini-4-neon"]],
            ),
        ],
    )


def test_roles_intersect_official_model_matrix_and_current_account_catalog() -> None:
    data = catalog()
    caps = agents._agy_models(data)["capabilities"]  # type: ignore[no-untyped-call]
    for preset, default in [(PRESET, "gemini-4-carbon"), (NEON, "gemini-4-neon")]:
        assert caps[preset]["efforts"] == []
        assert caps[preset]["orchestrator"] == {
            "preset": default,
            "planners": ["gemini-4-neon", "gemini-4-carbon", "claude-opus-5-5"],
            "executors": [
                "gemini-helium",
                "gemini-4-hydrogen",
                "gemini-4-neon",
                "claude-sonnet-5-5",
            ],
        }
    assert "orchestrator" not in caps["gemini-4-neon"]
    roles.check(CHOICE, caps)
    roles.check({"planner": "gemini-4-carbon-medium", "executor": "claude-sonnet-5-5-medium"}, caps)
    roles.check({"planner": "gemini-4-neon-high", "executor": "gemini-4-neon-low"}, caps)
    roles.check({"planner": "gemini-4-neon-high", "executor": "gemini-4-neon-high"}, caps)
    for stale in ["gemini-4-carbon-xhigh", "gemini-4-argon-high", "claude-opus-5-5-xhigh"]:
        with pytest.raises(AgentError, match="orchestrator"):
            roles.check(dict(CHOICE, planner=stale), caps)
    data["models"]["availableModels"] = [{"modelId": PRESET}, {"modelId": "gemini-4-carbon-high"}]
    one_role = agents._agy_models(data)["capabilities"]  # type: ignore[no-untyped-call]
    assert "orchestrator" not in one_role[PRESET]


@pytest.mark.parametrize(
    "payload",
    [
        {"planner": "claude-opus-5-5-medium"},
        dict(CHOICE, executor="claude-opus-5-5-high"),
        dict(CHOICE, planner="claude-sonnet-5-5-medium"),
        dict(CHOICE, planner="gemini-4-neon"),
        dict(CHOICE, planner="unknown-high"),
        dict(CHOICE, executor="gemini-helium-high --other"),
        dict(CHOICE, permissions="other"),
        {"executor": "gemini-helium-high", "mode": "plan"},
    ],
)
def test_unsafe_or_malformed_settings_do_not_reach_the_cli(payload: dict[str, str]) -> None:
    with pytest.raises(AgentError, match="orchestrator"):
        roles.command(ARGS, payload)


@pytest.fixture
def calls(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, Any]]:
    records: list[tuple[str, Any]] = []

    class Rpc:
        def __init__(self, args: list[str], env: dict[str, str], cwd: str, stop: threading.Event):
            self.cwd = cwd
            records.append(("argv", args))

        def call(self, method: str, params: dict[str, Any], **kwargs: object) -> dict[str, Any]:
            records.append((method, params))
            if method == "initialize":
                return {}
            if method == "session/new":
                return catalog()
            if method == "session/set_config_option":
                return dict(configOptions=[dict(id="model", currentValue=params["value"])])
            if method == "session/set_model":
                return {}
            if method == "session/prompt":
                return dict(stopReason="end_turn")
            raise AssertionError(method)

        def close(self) -> None:
            records.append(("closed", True))

    def status(command: list[str], *args: Any) -> SimpleNamespace:
        assert command == ["login", "--status"] and args[0] == ARGS
        return SimpleNamespace(returncode=0, stdout=b"synthetic")

    monkeypatch.setattr(transport, "launch", lambda *_: (ARGS, {}, "synthetic-cwd"))
    monkeypatch.setattr(transport, "_agy_command", status)
    monkeypatch.setattr(transport, "Rpc", Rpc)
    return records


def invoke(
    calls: list[tuple[str, Any]], model: str, pair: dict[str, str] | None, effort: str = ""
) -> None:
    stop = threading.Event()
    identity, _ = agents.account_binding("antigravity", stop)
    calls.clear()
    req = Request(
        profile="antigravity",
        model=model,
        identity=identity,
        text="test",
        confirm=True,
        orchestrator=pair,
        effort=effort,
    )
    agents.send(req, stop, lambda *_a, **_k: None)  # type: ignore[no-untyped-call]


@pytest.mark.parametrize("preset", [PRESET, NEON])
def test_one_disposable_worker_gets_settings_and_the_next_ordinary_call_gets_none(
    calls: list[tuple[str, Any]], preset: str
) -> None:
    invoke(calls, preset, CHOICE)
    cmd = calls[0][1]
    assert cmd[:2] == ["synthetic-cli", "--settings"]
    assert json.loads(cmd[2]) == {"orchestrator": CHOICE}
    assert cmd[3:] == ["acp", "--sandbox"]
    assert calls[-3] == (
        "session/set_config_option",
        {"sessionId": "session", "configId": "model", "value": preset},
    )
    assert calls[-2][0] == "session/prompt" and calls[-1][0] == "closed"
    assert "planner" not in str(calls[-2][1])
    invoke(calls, "gemini-4-carbon", None, effort="medium")
    assert calls[0] == ("argv", ["synthetic-cli", "acp", "--process-per-session", "--sandbox"])
    assert calls[-3] == (
        "session/set_model",
        {"sessionId": "session", "modelId": "gemini-4-carbon-medium"},
    )
    invoke(calls, preset, None)
    assert calls[0] == ("argv", ARGS) and "--settings" not in ARGS


def test_unsupported_overrides_fail_before_the_prompt(calls: list[tuple[str, Any]]) -> None:
    with pytest.raises(AgentError, match="orchestrator"):
        invoke(calls, "gemini-4-carbon", CHOICE)
    assert not calls
    with pytest.raises(AgentError, match="orchestrator"):
        invoke(calls, PRESET, CHOICE, effort="low")
    assert not calls
    with pytest.raises(AgentError, match="orchestrator"):
        invoke(calls, NEON, dict(CHOICE, executor="gemini-helium-xhigh"))
    assert calls[-1] == ("closed", True)
    assert all(method != "session/prompt" for method, _ in calls)


def test_unacknowledged_preset_change_does_not_send_a_prompt() -> None:
    state = agents._agy_models(catalog())  # type: ignore[no-untyped-call]
    req = Request(profile="antigravity", session="session", model=PRESET, orchestrator=CHOICE)

    def ignore_change(method: str, params: dict[str, str]) -> dict[str, Any]:
        assert method == "session/set_config_option" and params["value"] == PRESET
        return {"configOptions": [{"id": "model", "currentValue": NEON}]}

    with pytest.raises(AgentError, match="changed"):
        agents._acp_send(SimpleNamespace(call=ignore_change), req, state, None)  # type: ignore[no-untyped-call]
