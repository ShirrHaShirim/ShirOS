"""Owner-scoped credentials and native ShirCode IPC."""

import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from pydantic import SecretStr

from shiros import ai_credentials as creds
from shiros import shircode_core as bridge
from shiros.ai_models import (
    ModelError,
    PolicyDenied,
    Profile,
    Runtime,
    Settings,
    load_settings,
    provider_state,
    store_settings,
)


def remote(provider="openai", **kwargs):
    cfg = Settings()
    cfg.profiles["other"] = Profile(
        provider=provider, enabled=True, model="fixture", allow={"query"}, **kwargs
    )
    cfg.roles["chat"] = "other"
    return cfg


@pytest.mark.parametrize(
    "indices",
    [(1, 1), (0, 1, 1), (0,), (0, 2), (-1, 0), (0, True), (False, 1), (0, "1"), (0, 1.0)],
)
def test_provider_batch_requires_unique_integer_positions(monkeypatch, indices):
    cfg = remote()
    cfg.roles.update(embedding="other", rerank="other")
    run = Runtime(cfg)
    rows = [{"index": i, "embedding": [0.1], "relevance_score": 0.1} for i in indices]
    monkeypatch.setattr(run, "_request", lambda *args: iter([{"data": rows, "results": rows}]))
    with pytest.raises(ModelError, match="embedding_shape"):
        run.embed(["first", "second"], {"query"})
    with pytest.raises(ModelError, match="rerank_shape"):
        run.rerank("q", ["first", "second"], {"query"})


def test_provider_batch_reorders_by_index_without_reordering_inputs(monkeypatch):
    cfg = remote()
    cfg.roles.update(embedding="other", rerank="other")
    run = Runtime(cfg)
    rows = [
        {"index": 1, "embedding": [1, -1], "relevance_score": 0.9},
        {"index": 0, "embedding": [0, 1], "relevance_score": 0.2},
    ]
    monkeypatch.setattr(run, "_request", lambda *args: iter([{"data": rows, "results": rows}]))
    assert run.embed(["first", "second"], {"query"}) == [[0, 1], [1, -1]]
    assert run.rerank("q", ["first", "second"], {"query"}) == [0.2, 0.9]
    assert [row["index"] for row in rows] == [1, 0]


@pytest.mark.skipif(not creds.win32crypt, reason="owner Windows key store unavailable")
def test_dpapi_store_retain_rotate_and_clear(monkeypatch):
    identity = (uuid4(), uuid4())
    first = remote()
    first.profiles["second"] = Profile(provider="deepseek")
    keys = {"other": SecretStr("fake-key-a"), "second": SecretStr("fake-key-b")}
    raw = store_settings(Settings(), first, keys, *identity)
    assert "fake-key" not in raw
    row = json.loads(raw)
    current = load_settings(row, *identity)
    public = current.model_dump_json()
    assert "fake-key" not in public and "_dpapi" not in public
    assert all(key not in public for key in row["_dpapi"].values())
    assert provider_state(current)["stored_keys"] == ["other", "second"]
    assert creds.unlock(current.profiles["other"]._credential) == "fake-key-a"
    assert creds.unlock(current.profiles["second"]._credential) == "fake-key-b"
    changed = Settings.model_validate_json(public)
    changed.profiles["other"].timeout = 60
    kept = json.loads(store_settings(current, changed, {}, *identity))
    assert kept["_dpapi"] == row["_dpapi"]
    changed.profiles["other"].base = "https://no-forward.invalid/v1"
    with pytest.raises(creds.CredentialError, match="clear_or_replace_key"):
        store_settings(current, changed, {}, *identity)
    rotates = {"other": SecretStr("fake-key-c"), "second": None}
    updated = json.loads(store_settings(current, changed, rotates, *identity))
    assert set(updated["_dpapi"]) == {"other"}
    loaded = load_settings(updated, *identity)
    assert creds.unlock(loaded.profiles["other"]._credential) == "fake-key-c"
    assert "_dpapi" not in json.loads(store_settings(loaded, changed, {"other": None}, *identity))
    monkeypatch.setattr(httpx, "Client", lambda **kw: pytest.fail("unexpected HTTP request"))
    for wrong_owner in [(identity[0], uuid4()), (uuid4(), identity[1])]:
        with pytest.raises(ModelError, match="key_unavailable"):
            Runtime(load_settings(updated, *wrong_owner)).complete("chat", "s", "q", {"query"})
    updated["profiles"]["other"]["base"] = "https://substituted.invalid"
    with pytest.raises(ModelError, match="key_unavailable"):
        Runtime(load_settings(updated, *identity)).complete("chat", "s", "q", {"query"})


def test_no_plaintext_fallback(monkeypatch):
    key = SecretStr("fixture-never-stored")
    monkeypatch.setattr(creds, "win32crypt", None)
    with pytest.raises(creds.CredentialError, match="key_storage_unavailable") as exc:
        store_settings(Settings(), remote(), {"other": key}, "s", "a")
    assert "fixture-never-stored" not in str(exc.value)
    configs = [
        (Settings(), "GGUF"),
        (remote(key_env="SHIROS_AI_TEST"), "other"),
    ]
    for cfg, name in configs:
        with pytest.raises(creds.CredentialError, match="conflicting_key"):
            store_settings(Settings(), cfg, {name: key}, "s", "a")
    with pytest.raises(creds.CredentialError, match="unknown_key_profile"):
        store_settings(Settings(), Settings(), {"bad": key}, "s", "a")


def test_stream_publishes_only_explicit_reasoning_summary(monkeypatch):
    real = httpx.Client

    def response(request):
        data = [
            {"reasoning": "omit", "reasoning_content": "omit", "reasoning_summary": "step "},
            {"reasoning_summary": "1"},
            {"content": "answer"},
        ]
        sse = "".join("data: " + json.dumps({"choices": [{"delta": d}]}) + "\n\n" for d in data)
        return httpx.Response(200, text=sse + "data: [DONE]\n\n")

    monkeypatch.setattr(
        httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(response), **kw)
    )
    run = Runtime(remote())
    assert run.complete("chat", "s", "q", {"query"}) == "answer"
    assert "omit" not in json.dumps(run.calls)
    assert run.calls[0]["reasoning_summary"] == "step 1"


def test_no_config_or_tools_inherited(tmp_path, monkeypatch):
    for key in (
        "OPENCODE_CONFIG",
        "OPENCODE_CONFIG_CONTENT",
        "OPENCODE_SERVER_PASSWORD",
        "OPENAI_API_KEY",
        "SHIROS_AI_TEST",
        "PATH",
        "USERPROFILE",
        "USER",
        "HTTPS_PROXY",
    ):
        monkeypatch.setenv(key, "not-inherited")
    env = bridge.process_env(tmp_path)
    assert "not-inherited" not in env.values()
    assert not any(key.startswith("OPENCODE") for key in env)
    assert "PATH" not in env
    for k in ("HOME", "APPDATA", "TEMP", "USERPROFILE"):
        assert Path(env[k]).is_relative_to(tmp_path)


def test_opencode_rejects_unapproved_scope_and_wrong_role(monkeypatch):
    monkeypatch.setattr(bridge, "text_session", lambda *a: pytest.fail("started OpenCode"))
    models = remote("opencode", base="https://example.invalid/v1")
    with pytest.raises(PolicyDenied):
        Runtime(models).complete("chat", "s", "q", {"query", "memory"})
    for role in ("vision", "ocr", "rerank", "embedding"):
        with pytest.raises(ValueError, match="unsupported OpenCode role"):
            Settings(profiles=models.profiles, roles={"chat": "GGUF", role: "other"})
    assert Profile(provider="opencode").managed_local
    with pytest.raises(ValueError):
        Profile(provider="opencode", key_env="SHIROS_AI_TEST")


def test_missing_cli_does_not_call_upstream(monkeypatch):
    monkeypatch.setattr(bridge, "executable", lambda: None)
    monkeypatch.setattr(httpx.Client, "stream", lambda *a, **kw: pytest.fail("HTTP request"))
    run = Runtime(remote("opencode", base="https://example.invalid/v1"))
    with pytest.raises(ModelError, match="shircode_missing"):
        run.complete("chat", "s", "q", {"query"})
    assert not run.calls


@pytest.mark.skipif(os.environ.get("SHIROS_TEST_SHIRCODE") != "1", reason="opt-in local CLI test")
def test_real_shircode_local_provider(tmp_path, monkeypatch):
    seen = []
    prompt = "测试问题\nA second line"
    consumed = threading.Event()

    class Provider(BaseHTTPRequestHandler):
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            seen.append((self.path, self.headers["Authorization"], body))
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            for part in ("流", "式"):
                frame = json.dumps({"choices": [{"delta": {"content": part}}]})
                self.wfile.write(f"data: {frame}\n\n".encode())
                self.wfile.flush()
                # A buffered reply cannot pass this two-way handshake.
                if part == "流" and not consumed.wait(6):
                    return
            self.wfile.write(
                b'data: {"choices":[{"delta":{},"finish_reason":"stop"}],'
                b'"usage":{"prompt_tokens":10,"completion_tokens":2}}\n\ndata: [DONE]\n\n'
            )

    import tempfile

    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    monkeypatch.setenv("SHIROS_AI_TEST", "local-fixture")
    with ThreadingHTTPServer(("127.0.0.1", 0), Provider) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            cfg = remote(
                "opencode",
                base=f"http://127.0.0.1:{server.server_port}/v1",
                key_env="SHIROS_AI_TEST",
                timeout=30,
            )
            run = Runtime(cfg)
            reply = run.chat("chat", "system", prompt, {"query"})
            assert next(reply) == "流"
            consumed.set()
            assert list(reply) == ["式"]
        finally:
            server.shutdown()
            thread.join()
    assert not list(tmp_path.iterdir())
    assert len(seen) == 1
    path, authorization, body = seen[0]
    assert path == "/v1/chat/completions" and authorization == "Bearer local-fixture"
    assert body["model"] == "fixture" and "tools" not in body
    assert body["messages"] == [
        {"role": "system", "content": "system"},
        {"role": "user", "content": prompt},
    ]
    assert run.calls[0]["status"] == "ok"
    assert run.calls[0]["input"] == 10 and run.calls[0]["output"] == 2
    assert "local-fixture" not in json.dumps(run.calls)


@pytest.mark.parametrize(
    "tool,args",
    [
        ("generate", {"tools": ["shell"]}),
        ("workspace", {}),
        ("read", {"index": 1}),
        ("unexpected", {}),
        ("search", {"query": "hidden"}),
        ("generate", {"model": "other"}),
    ],
)
def test_native_host_rejects_expanded_inputs(tool, args):
    with pytest.raises(ModelError, match="shircode_denied"):
        bridge.validate(
            tool, args, {"mode": "text"}, {}, {"generate", "search", "read", "workspace"}
        )


def test_shircode_relay_rejects_wrong_identity_or_receipt(monkeypatch):
    events = iter([{"event": "ready", "name": "wrong"}])
    monkeypatch.setattr(bridge, "receive", lambda *args: next(events))
    with pytest.raises(ModelError, match="shircode_identity"):
        list(bridge.text_session(lambda: iter(["secret"])))
    events = iter(
        [
            {"event": "ready", **bridge.IDENTITY},
            {"event": "step", "seq": 1, "step": "init", "agent": "test"},
            {"event": "call", "id": 1, "tool": "generate", "args": {}},
            {"event": "done", "text": "changed"},
        ]
    )
    with pytest.raises(ModelError, match="shircode_receipt"):
        list(bridge.text_session(lambda: iter(["public"])))


@pytest.mark.skipif(os.environ.get("SHIROS_TEST_SHIRCODE") != "1", reason="opt-in local CLI test")
def test_shircode_stream_close_failure_and_timeout(monkeypatch, tmp_path):
    """Cancel our own CLI while upstream is still streaming. No user project is touched."""
    import tempfile

    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path))
    original = bridge.subprocess.Popen
    spawned = []

    def observe(command, *args, **kwargs):
        assert command == [str(bridge.executable()), "--stdio"]
        assert Path(kwargs["cwd"]).is_relative_to(tmp_path)
        env = kwargs["env"]
        assert "isolated-credential" not in repr(env)
        assert "compatible.invalid" not in repr(env)
        proc = original(command, *args, **kwargs)
        spawned.append(proc)
        return proc

    def handler(_, request):
        assert request.headers["Authorization"] == "Bearer isolated-credential"
        return httpx.Response(
            200,
            text='data: {"choices":[{"delta":{"content":"open"}}]}\n\n'
            'data: {"error":{"message":"upstream failure"}}\n\n',
        )

    monkeypatch.setenv("SHIROS_AI_TEST", "isolated-credential")
    monkeypatch.setattr(bridge.subprocess, "Popen", observe)
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", handler)
    cfg = remote("opencode", base="https://compatible.invalid/v1", key_env="SHIROS_AI_TEST")
    run = Runtime(cfg)
    answer = run.chat("chat", "s", "cancel streaming", {"query"})
    assert next(answer) == "open" and spawned[-1].poll() is None
    answer.close()
    assert run.calls[-1]["status"] == "interrupted"
    assert spawned[-1].poll() is not None and not list(tmp_path.iterdir())
    with pytest.raises(ModelError, match="provider_error"):
        run.complete("chat", "s", "interrupt via failure", {"query"})
    assert spawned[-1].poll() is not None and not list(tmp_path.iterdir())
    import queue

    with pytest.raises(ModelError, match="shircode_timeout"):
        bridge.receive(queue.SimpleQueue(), 0.01, None)
    assert len(spawned) == 2 and all(p.poll() is not None for p in spawned)
    assert not list(tmp_path.iterdir())


@pytest.mark.integration
@pytest.mark.skipif(not creds.win32crypt, reason="owner Windows key store unavailable")
def test_workbench_key_lifecycle_and_public_summary(db_engine, tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from sqlalchemy import text
    from test_review_workflow import setup

    from shiros.apps.workbench import create_workbench

    workflow, scope = setup(db_engine, tmp_path)
    token = "synthetic-key-test"
    app = create_workbench(db_engine, workflow.identity, scope, token=token)
    seen = []
    first, second, rotated = "synthetic-first", "synthetic-second", "synthetic-replacement"

    def respond(_, req):
        assert req.url.host == "compatible.invalid"
        seen.append((json.loads(req.content)["model"], req.headers.get("authorization")))
        chunks = [
            {"reasoning_content": "internal-only", "reasoning_summary": "public "},
            {"reasoning": "internal-only", "reasoning_summary": "summary"},
            {"content": "ready"},
        ]
        sse = "".join("data: " + json.dumps({"choices": [{"delta": d}]}) + "\n\n" for d in chunks)
        return httpx.Response(200, text=sse + "data: [DONE]\n\n")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", respond)
    with TestClient(
        app, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": token}
    ) as client:

        def post(action, status=200, **payload):
            if action in ("chat", "test") and "settings_revision" not in payload:
                payload["settings_revision"] = client.post(
                    "/ui-api/assistant/state", json={}
                ).json()["settings_revision"]
            r = client.post("/ui-api/assistant/" + action, json=payload)
            assert all(s not in r.text for s in (first, second, rotated, "_dpapi", "internal-only"))
            assert r.status_code == status, r.text[:160]
            return r

        start = post("state").json()
        assert start["key_storage"] and not start["stored_keys"]
        cfg = remote("compatible", base="https://compatible.invalid/v1")
        cfg.profiles["backup"] = cfg.profiles["other"].model_copy(update={"model": "b"})
        payload = cfg.model_dump(mode="json")
        save = post(
            "configure",
            settings=payload,
            keys={"other": first, "backup": second},
            settings_revision=start["settings_revision"],
        ).json()
        state = post("state").json()
        assert set(state["stored_keys"]) == {"backup", "other"}
        assert save["settings_revision"] == state["settings_revision"]
        with db_engine.connect() as c:
            row = c.scalar(
                text("SELECT settings FROM assistant_settings WHERE scope_id=:s"), {"s": scope}
            )
        assert first not in json.dumps(row) and second not in json.dumps(row)
        assert set(row["_dpapi"]) == {"backup", "other"}
        assert (
            post(
                "configure",
                status=409,
                settings=payload,
                keys={"other": None},
                settings_revision=start["settings_revision"],
            ).json()["error"]
            == "settings.changed"
        )
        post("state", status=400, keys={"other": first})
        post("configure", status=422, settings=payload, keys={"other": {"invalid": first}})
        for action in ("test", "chat", "search", "rebuild", "index", "shircode"):
            post(action, status=409, settings_revision=start["settings_revision"])
        post("test", role="chat", profile="backup")
        r = post("chat", query="example", scope="input", profile="other")
        events = [json.loads(line) for line in r.text.splitlines()]
        assert [e["delta"] for e in events if "delta" in e] == ["ready"]
        last = events[-1]
        assert last["done"] and last["meta"]["calls"][0]["reasoning_summary"] == "public summary"
        saved = post("history", thread=last["thread"]).json()["turns"][0]
        assert saved["answer"] == "ready"
        assert saved["metadata"]["calls"][0]["reasoning_summary"] == "public summary"
        assert seen == [("b", "Bearer " + second), ("fixture", "Bearer " + first)]
        payload["profiles"]["other"]["timeout"] = 55
        changed = post(
            "configure",
            settings=payload,
            keys={"other": rotated},
            settings_revision=state["settings_revision"],
        ).json()
        post("test", profile="other")
        post("test", profile="backup")
        assert seen[-2:] == [("fixture", "Bearer " + rotated), ("b", "Bearer " + second)]
        post(
            "configure",
            settings=payload,
            keys={"other": None, "backup": None},
            settings_revision=changed["settings_revision"],
        )
        assert post("state").json()["stored_keys"] == []
        post("test", profile="other")
        assert seen[-1] == ("fixture", None)
