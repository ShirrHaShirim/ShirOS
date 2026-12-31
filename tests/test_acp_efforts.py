"""Native reasoning controls, without model requests or access to user conversations."""

import json
import threading
from contextlib import nullcontext
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from shiros import agent_transport as transport
from shiros import deepseek_bridge as dsh
from shiros import native_agents as agents
from shiros.agent_transport import AgentError
from shiros.apps.native_agents import Request, mount


def _level(name, values, current):
    return dict(
        id=name,
        type="select",
        category="thought_level",
        currentValue=current,
        options=[dict(value=v) for v in values],
    )


class Antigravity:
    cwd = "sandbox"
    capabilities = {"sessionCapabilities": {"close": {}, "list": {}}}

    def __init__(self):
        self.calls = []
        self.data = dict(
            sessionId="A",
            models=dict(
                currentModelId="neon-high",
                availableModels=[
                    dict(modelId=m)
                    for m in [
                        "neon-high",
                        "neon-xhigh",
                        "neon-low",
                        "carbon-medium",
                        "carbon-low",
                        "orchestrator",
                    ]
                ],
            ),
            configOptions=[
                dict(
                    id="model",
                    currentValue="neon",
                    options=[dict(value=m) for m in ["neon", "carbon", "orchestrator"]],
                ),
                _level("thought_level", ["low", "high", "xhigh"], "high"),
            ],
        )

    def call(self, method, params, **kwargs):
        self.calls.append((method, params))
        if method == "session/new":
            return self.data
        if method == "session/set_config_option":
            assert params["configId"] == "model"
            return dict(configOptions=[dict(id="model", currentValue=params["value"])])
        if method in ("session/close", "session/set_model"):
            return {}
        if method == "session/prompt":
            return dict(stopReason="end_turn")
        raise AssertionError(method)


def test_antigravity_groups_only_advertised_models():
    rpc = Antigravity()
    listing = agents._acp_catalog(rpc, "antigravity")
    assert listing["models"] == ["neon", "carbon", "orchestrator"]
    caps = listing["capabilities"]
    assert caps["neon"]["efforts"] == ["low", "high", "xhigh"]
    assert caps["neon"]["default_effort"] == "high"
    assert caps["carbon"]["efforts"] == ["low", "medium"]
    assert caps["orchestrator"]["efforts"] == []
    assert rpc.calls[-1] == ("session/close", dict(sessionId="A"))
    assert agents._agy_models(rpc.data)["effort"] == "high"
    del rpc.data["configOptions"]
    assert not any(m["efforts"] for m in agents._agy_models(rpc.data)["capabilities"].values())


def test_antigravity_quota_keeps_shared_claude_pool_separate_from_gemini(monkeypatch):
    groups = [
        dict(
            name="Gemini Models",
            buckets=[
                dict(window="weekly", remaining_fraction=0.0739, reset_time="2030-01-01T00:00:00Z"),
                dict(window="5h", remaining_fraction=0.1),
            ],
        ),
        dict(
            name="Claude and GPT models",
            buckets=[
                dict(window="weekly", remaining_fraction=1),
                dict(window="5h", remaining_fraction=0),
                dict(window="5h", remaining_fraction=False),
                dict(window="weekly"),
            ],
        ),
        dict(name="Other", buckets=[dict(window="5h", remaining_fraction=0.5)]),
    ]

    def usage(command, *args):
        assert command == ["usage", "--json"]
        response = dict(status="SUCCESS", command=dict(data=dict(groups=groups)))
        return SimpleNamespace(stdout=json.dumps(response), returncode=0)

    monkeypatch.setattr(transport, "_agy_command", usage)
    rpc = Antigravity()
    rpc.limits = lambda: transport._agy_limits([], {}, "")
    monkeypatch.setattr(agents, "connection", lambda *a, **k: nullcontext(rpc))
    req = Request(profile="antigravity", quota=True)
    initial = agents.options(req, threading.Event())
    req.identity = initial["identity"]
    rows = agents.quota(req, threading.Event())["quota"]
    assert rows == initial["quota"] and len(rows) == 5
    assert [q.get("families") for q in rows[:2]] == [["gemini"], ["gemini"]]
    shared = [q for q in rows if "claude" in q.get("families", [])]
    assert [(q["minutes"], q["remaining"]) for q in shared] == [(10080, 100), (300, 0)]
    assert all(q["resetDate"] is None and "gpt" in q["families"] for q in shared)
    assert not rows[-1].get("families")


@pytest.mark.parametrize(
    "model, effort, variant",
    [
        ("neon", "xhigh", "neon-xhigh"),
        ("carbon", "low", "carbon-low"),
        ("neon-low", "", "neon-low"),
    ],
)
def test_antigravity_sends_exact_variant(monkeypatch, model, effort, variant):
    rpc = Antigravity()
    monkeypatch.setattr(agents, "connection", lambda *a, **k: nullcontext(rpc))
    app = FastAPI()
    mount(
        app, SimpleNamespace(require_backup_admin=lambda scope: True), uuid4(), lambda flag: "owner"
    )
    with TestClient(app) as client:
        profile = dict(profile="antigravity")
        identity = client.post("/ui-api/native/options", json=profile).json()["identity"]
        body = dict(
            **profile,
            identity=identity,
            run_id=str(uuid4()),
            confirm=True,
            model=model,
            effort=effort,
            text="question",
        )
        sent = client.post("/ui-api/native/send", json=body)
        assert json.loads(sent.text.splitlines()[-1]) == dict(kind="done")
        assert rpc.calls[-2] == ("session/set_model", dict(sessionId="A", modelId=variant))
        assert rpc.calls[-1][0] == "session/prompt"
        assert (
            client.post("/ui-api/native/send", json={**body, "work_mode": True}).status_code == 400
        )
        assert client.post("/ui-api/native/send", json={**body, "images": ["x"]}).status_code == 400


def test_resume_preserves_native_default_or_rejects_stale_level():
    rpc = Antigravity()
    info = agents._agy_models(rpc.data)
    req = Request(profile="antigravity", session="A", model="carbon", effort="xhigh")
    with pytest.raises(AgentError, match="^effort$"):
        agents._acp_send(rpc, req, info, None)
    assert not rpc.calls
    req.effort = ""
    agents._acp_send(rpc, req, info, lambda *a, **k: None)
    assert rpc.calls[0] == (
        "session/set_config_option",
        dict(sessionId="A", configId="model", value="carbon"),
    )


def test_gemma_has_no_thinking_level_and_rejects_forged_one():
    assert agents._acp_catalog(None, "opencode")["capabilities"]["shiros/gemma"]["efforts"] == []
    req = Request(profile="opencode", session="A", effort="high")
    with pytest.raises(AgentError, match="^effort$"):
        agents._acp_send(None, req, dict(model="shiros/gemma"), None)


def test_deepseek_fails_if_model_drops_level_or_ack_is_wrong():
    opts = dict(configOptions=[_level("reasoning_effort", ["off", "high"], "high")])
    rpc = SimpleNamespace(call=lambda *a, **k: opts)
    with pytest.raises(AgentError, match="^effort$"):
        dsh._set_effort(rpc, "A", opts, "max")
    with pytest.raises(AgentError, match="^effort$"):
        dsh._set_effort(rpc, "A", opts, "off")
    dsh._set_effort(None, "A", opts, "high")
    dsh._set_effort(None, "A", {}, "")


@pytest.mark.skipif(
    not (dsh._INSTALL / "resources" / "app.asar").is_file(),
    reason="requires installed DeepSeek Harness",
)
def test_installed_dsh_returns_and_acknowledges_thought_levels(tmp_path, monkeypatch):
    """Exercise the installed ACP control plane with no real key and no session/prompt."""
    monkeypatch.setattr(dsh, "_HOME", tmp_path)
    monkeypatch.setattr(dsh, "_API", "http://127.0.0.1:1")
    stop = threading.Event()
    caps = dsh._capabilities(stop)
    assert not list(tmp_path.iterdir())
    with dsh._connection(tmp_path, "inactive", dsh._MODELS[0], stop) as rpc:
        opts = rpc.call("session/new", dict(cwd=rpc.cwd, mcpServers=[]))
        sid = opts["sessionId"]
        for model, effort in zip(dsh._MODELS, ["max", "off"], strict=True):
            opts = dsh._select(rpc, sid, opts, model)
            assert caps[model] == dsh._thought_level(opts)
            assert effort in caps[model]["efforts"]
            dsh._set_effort(rpc, sid, opts, effort)
        rpc.call("session/close", dict(sessionId=sid))
    (file,) = (tmp_path / "sessions").glob("*/*/session.v4.jsonl")
    selected = [
        r["data"]["reasoningEffort"]
        for r in map(json.loads, file.read_text("utf-8").splitlines())
        if r["type"] == "model/selection" and "reasoningEffort" in r["data"]
    ]
    assert selected == ["max", "off"]
    history = dsh._history(file, tmp_path, "fake", stop)
    assert history["effort"] == "off" and history["model"] == dsh._MODELS[-1]
