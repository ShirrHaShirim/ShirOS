"""Synthetic credentials and sessions only, including the optional real DSH process test."""

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest

from shiros import deepseek_bridge as bridge
from shiros.agent_transport import AgentError

_FAKE = "fake-credential-for-local-tests"


@pytest.fixture
def req(monkeypatch, tmp_path):
    home = tmp_path / "Shir OS"
    monkeypatch.setattr(bridge, "_HOME", home)
    monkeypatch.setenv("DEEPSEEK_API_KEY", _FAKE)
    monkeypatch.setattr(bridge, "_account", lambda: ("test", home / "test", _FAKE))
    return SimpleNamespace(
        profile="deepseek",
        identity="test",
        cursor="",
        quota=False,
        session="",
        handle="",
        revision="",
        cwd="",
        model="",
        text="first",
        confirm=True,
    )


def _open(req, stop):
    entry = bridge.catalog(req, stop)["items"][0]
    req.session = entry["id"]
    req.handle = entry["handle"]
    req.cwd = entry["cwd"]
    state = bridge.read(req, stop)
    req.revision = state["revision"]
    return state


@pytest.mark.skipif(not bridge.ai_credentials.win32crypt, reason="requires Windows DPAPI")
def test_dpapi_scope_and_replacement(tmp_path, monkeypatch):
    monkeypatch.setattr(bridge, "_HOME", tmp_path)
    monkeypatch.setenv("DEEPSEEK_API_KEY", _FAKE)
    bridge.provision()
    identity, scope, key = bridge._account()
    assert key == _FAKE
    assert _FAKE not in (tmp_path / "key.dpapi").read_text("ascii")
    monkeypatch.setenv("DEEPSEEK_API_KEY", _FAKE + "-other")
    bridge.provision()
    other, other_scope, _ = bridge._account()
    assert other != identity and scope != other_scope
    monkeypatch.setattr(bridge, "_BINDING", b"other-context")
    with pytest.raises(AgentError, match="^auth$"):
        bridge._account()


def test_quota_uses_official_endpoint_and_whitelists_fields(req, monkeypatch):
    stop = threading.Event()
    monkeypatch.setattr(bridge, "_command", lambda: [])
    responses = [
        httpx.Response(
            200,
            json={
                "is_available": True,
                "balance_infos": [
                    {"currency": "CNY", "total_balance": "0.012", "secret": _FAKE},
                    {"currency": "USD", "total_balance": _FAKE},
                ],
            },
        ),
        httpx.Response(302, headers={"Location": "https://example.org"}),
        httpx.Response(401, text=_FAKE),
    ]

    def get(url, **kwargs):
        assert url == "https://api.deepseek.com/user/balance"
        assert kwargs["headers"] == {"Authorization": "Bearer " + _FAKE}
        assert not kwargs["trust_env"] and not kwargs["follow_redirects"]
        return responses.pop(0)

    monkeypatch.setattr(bridge.httpx, "get", get)
    assert bridge.catalog(req, stop)["quota"] == []
    req.quota = True
    result = bridge.catalog(req, stop)
    assert result["quota"] == [dict(currency="CNY", balance="0.012", available=True)]
    assert _FAKE not in json.dumps(result)
    assert bridge.catalog(req, stop)["quota"] == []
    with pytest.raises(AgentError, match="^auth$"):
        bridge.catalog(req, stop)


def test_native_log_only_accepted_for_matching_session_revision_and_owner(req, monkeypatch):
    monkeypatch.setattr(bridge, "_command", lambda: [])
    stop = threading.Event()
    sid = str(uuid4())
    file = bridge._HOME / "test" / "sessions" / "project" / sid / "session.v4.jsonl"
    file.parent.mkdir(parents=True)
    header = dict(type="session", id=sid, version=4, cwd=str(bridge._HOME / "workspace"))

    def user(source):
        msg = dict(source=dict(kind=source), content=[dict(type="text", text=source)])
        return dict(type="user/message", data=msg)

    blocks = [dict(type="reasoning", text="hidden"), dict(type="text", text="ok")]
    answer = dict(type="assistant/message", data=dict(message=dict(content=blocks)))
    events = [header, user("runtime-context"), user("user"), answer]
    file.write_text("".join(json.dumps(e) + "\n" for e in events), encoding="utf-8")
    state = _open(req, stop)
    assert state["messages"] == [dict(role="user", text="user"), dict(role="assistant", text="ok")]
    with file.open("a", encoding="utf-8") as out:
        out.write('{"type":"turn/end"}\n')
    with pytest.raises(AgentError, match="^changed$"):
        bridge.send(req, stop, None)
    req.cwd = str(bridge._HOME)
    with pytest.raises(AgentError, match="^changed$"):
        bridge.read(req, stop)
    req.identity = "different"
    with pytest.raises(AgentError, match="^changed$"):
        bridge.send(req, stop, None)


@pytest.mark.parametrize(
    ("field", "value", "error"),
    [("model", "other", "invalid"), ("confirm", False, "confirm"), ("text", "", "confirm")],
)
def test_fails_before_launch(req, field, value, error):
    setattr(req, field, value)
    with pytest.raises(AgentError, match=f"^{error}$"):
        bridge.send(req, threading.Event(), None)


def test_acp_transport_isolation_and_cancel(req, monkeypatch):
    stop = threading.Event()
    req.mcp_servers = [dict(name="shiros_team", command="mock", args=[], env=[])]
    monkeypatch.setenv("DEEPSEEK_BASE_URL", "https://example.org")
    monkeypatch.setenv("UNRELATED_TOKEN", "private")
    monkeypatch.setattr(bridge, "_command", lambda: ["test"])
    calls = []
    output = []

    class FakeRpc:
        def __init__(self, args, env, cwd, event):
            self.cwd = str(cwd)
            assert event is stop and _FAKE not in str(args)
            assert env["DEEPSEEK_API_KEY"] == _FAKE
            assert "UNRELATED_TOKEN" not in env and "DEEPSEEK_BASE_URL" not in env
            patch = (Path(env["DSH_HOME"]) / "acp.yaml").read_text("utf-8")
            assert _FAKE not in patch and "https://api.deepseek.com/anthropic" in patch

        def call(self, method, params, **options):
            calls.append(method)
            if method == "initialize":
                return {}
            if method == "session/new":
                assert params["mcpServers"] == req.mcp_servers
                current = '["deepseek-official","deepseek-flash"]'
                return dict(sessionId="A", configOptions=[dict(id="model", currentValue=current)])
            assert method == "session/prompt"
            notify = options["notify"]
            notify("shiros/delta", dict(sessionId="other", text="private"))
            notify("shiros/delta", dict(sessionId="A", text="partial"))
            stop.set()
            options["cancel"]()
            raise AgentError("stopped")

        def write(self, method, params):
            assert params["sessionId"] == "A"
            calls.append(method)

        def close(self):
            calls.append("close")

    monkeypatch.setattr(bridge, "Rpc", FakeRpc)
    with pytest.raises(AgentError, match="^stopped$"):
        bridge.send(req, stop, lambda kind, **value: output.append((kind, value)))
    assert calls[-2:] == ["session/cancel", "close"]
    assert output[-1] == ("text", {"text": "partial"}) and len(output) == 2


@pytest.mark.skipif(
    not (bridge._INSTALL / "resources" / "app.asar").is_file(),
    reason="requires installed DeepSeek Harness",
)
def test_harness_stream_resume_and_model_switch_against_loopback(req, monkeypatch):
    """Use real ACP and disk persistence with a local Messages API stub and a fake key."""
    requests = []
    stop = threading.Event()
    disconnected = threading.Event()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            assert self.path == "/anthropic/v1/messages" and self.headers["x-api-key"] == _FAKE
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            requests.append(body)
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            message = dict(
                id="test",
                role="assistant",
                type="message",
                model=body["model"],
                usage=dict(input_tokens=25, output_tokens=0),
                content=[],
            )
            parts = [
                dict(type="message_start", message=message),
                dict(type="content_block_start", index=0, content_block=dict(type="text", text="")),
                *[
                    dict(type="content_block_delta", index=0, delta=dict(type="text_delta", text=s))
                    for s in ("hello", " 你好")
                ],
                dict(type="content_block_stop", index=0),
                dict(type="message_delta", delta=dict(stop_reason="end_turn"), usage={}),
                dict(type="message_stop"),
            ]
            for part in parts:
                self.wfile.write(f"event: {part['type']}\ndata: {json.dumps(part)}\n\n".encode())
                self.wfile.flush()
                if len(requests) == 3 and part.get("delta", {}).get("text") == "hello":
                    # Hold the response open until the real ACP worker cancels its stream.
                    self.connection.settimeout(6)
                    try:
                        if not self.connection.recv(1):
                            disconnected.set()
                    except ConnectionError:
                        disconnected.set()
                    return

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        monkeypatch.setattr(bridge, "_API", f"http://127.0.0.1:{server.server_port}")
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            for idx, model in enumerate(("deepseek-flash", "deepseek-v4-pro"), 1):
                req.model = model
                req.text = f"seed {idx}"
                events = []
                bridge.send(
                    req, stop, lambda kind, out=events, **v: out.append(dict(kind=kind, **v))
                )
                assert [e["text"] for e in events if e["kind"] == "text"] == ["hello", " 你好"]
                assert any(e["kind"] == "usage" and e["used"] > 0 for e in events)
                state = _open(req, stop)
                assert events[0]["id"] == req.session
                assert state["model"] == model and len(state["messages"]) == 2 * idx
                assert state["messages"][-1] == {"role": "assistant", "text": "hello 你好"}
                assert requests[-1]["model"] == model and not requests[-1].get("tools")
                assert "dsh_session_log" not in requests[-1]
            assert len(requests) == 2 and "seed 1" in json.dumps(requests[-1]["messages"])

            def cancel_after_delta(kind, **value):
                if kind == "text":
                    stop.set()

            req.text = "cancel this turn"
            with pytest.raises(AgentError, match="^stopped$"):
                bridge.send(req, stop, cancel_after_delta)
            assert disconnected.wait(3)
            stop.clear()
            assert bridge.read(req, stop)["messages"][-1] == dict(role="assistant", text="hello")
            assert all(
                _FAKE.encode() not in file.read_bytes()
                for file in bridge._HOME.rglob("*")
                if file.is_file()
            )
        finally:
            server.shutdown()
