"""Local model lifecycle, outbound boundary, protocol and model provenance."""

import hashlib
import json
import os
import subprocess
import sys
from contextlib import contextmanager
from unittest.mock import Mock

import httpx
import pytest

from shiros import local_gguf as gguf
from shiros.ai_models import BASES, ModelError, Profile, Runtime, Settings


def test_offline_defaults(monkeypatch, tmp_path):
    monkeypatch.delenv("SHIROS_LLAMA_SERVER", raising=False)
    monkeypatch.delenv("SHIROS_GGUF_ROOT", raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    runtime = Runtime()
    assert "ollama" not in BASES
    for role in ("chat", "reason", "summary", "ocr", "vision"):
        profile = runtime.profile(role)
        assert profile.provider == "llama.cpp" and profile.enabled
        assert profile.model == gguf.BASE_MODEL
    assert not runtime.assigned("embedding") and not runtime.assigned("rerank")
    assert gguf.model_dir().name == "gguf"
    assert gguf.inference_dir() == tmp_path / "ShirOS" / "inference"
    with pytest.raises(ModelError, match="server_missing"):
        runtime.complete("chat", "task", "question", {"query"})
    assert not runtime.calls


def test_runner_inherits_no_keys_or_path(monkeypatch, tmp_path):
    monkeypatch.setenv("PATH", "sentinel")
    monkeypatch.setenv("SHIROS_AI_TEST", "private")
    monkeypatch.setenv("LLAMA_ARG_HOST", "0.0.0.0")
    monkeypatch.setenv("HTTP_PROXY", "http://proxy.invalid")
    env = gguf.process_env(tmp_path / "runner")
    assert "sentinel" not in env["PATH"] and env["PATH"].startswith(str(tmp_path))
    assert not {"SHIROS_AI_TEST", "LLAMA_ARG_HOST", "HTTP_PROXY"} & env.keys()


def test_digest_is_required_even_for_named_weights(monkeypatch, tmp_path):
    source = tmp_path / "weight.gguf"
    monkeypatch.setenv("SHIROS_GGUF_ROOT", str(tmp_path))
    expected = hashlib.sha256(b"GGUF123").hexdigest()
    with pytest.raises(RuntimeError, match="gguf_unavailable"):
        gguf.checked_asset(source.name, expected)
    source.write_bytes(b"FAKE")
    with pytest.raises(RuntimeError, match="invalid_gguf"):
        gguf.checked_asset(source.name, expected)
    source.write_bytes(b"GGUF123")
    assert gguf.checked_asset(source.name, expected) == source
    with pytest.raises(RuntimeError, match="model_digest_mismatch"):
        gguf.checked_asset(source.name, gguf.MODELS[gguf.RETRIEVER])
    source.write_bytes(b"GGUFchanged")
    with pytest.raises(RuntimeError, match="model_digest_mismatch"):
        gguf.checked_asset(source.name, expected)
    with pytest.raises(RuntimeError, match="unsupported_gguf"):
        gguf.locations("../weight")


def test_chat_with_images_uses_vision_runner_and_no_fallback(monkeypatch):
    runtime = Runtime()
    assert runtime.accepts_images("GGUF") and not runtime.accepts_images("检索专用")
    runtime.profile("chat").fallback = "检索专用"
    seen = []

    @contextmanager
    def runner(profile, *, vision, **options):
        assert profile.model == gguf.BASE_MODEL and vision
        yield "http://127.0.0.1:10001", "test", "model"

    def send(profile, role, kinds, body, *args):
        assert role == "chat" and "attachment" in kinds
        seen.append(body["messages"][-1]["content"])
        raise ModelError("simulated")

    monkeypatch.setattr(gguf, "runner", runner)
    monkeypatch.setattr(runtime, "_send", send)
    with pytest.raises(ModelError, match="simulated"):
        list(runtime.chat("chat", "sys", "ask", {"query"}, image=["one", "two"]))
    assert seen == [
        [
            {"type": "text", "text": "ask"},
            {"type": "image_url", "image_url": {"url": "one"}},
            {"type": "image_url", "image_url": {"url": "two"}},
        ]
    ]
    p = Profile(
        provider="compatible", base="https://example.invalid", enabled=True, image_input=True
    )
    runtime.settings.profiles["api"] = p
    assert not runtime.accepts_images("api")
    p.allow.add("attachment")
    assert runtime.accepts_images("api")


def test_incompatible_roles_rejected_before_start(monkeypatch):
    monkeypatch.setattr(gguf, "start", lambda *_: pytest.fail("unexpected server"))
    rt = Runtime()
    rt.settings.roles["vision"] = "检索专用"
    with pytest.raises(ModelError, match="vision_requires_base"):
        rt.complete("vision", "task", "read", {"attachment"}, image="data:image/png;base64,AAAA")
    rt.settings.roles["embedding"] = "GGUF"
    with pytest.raises(ModelError, match="unsupported_local_role"):
        rt.embed(["test"], {"query"})


@pytest.fixture
def transport(monkeypatch):
    real = httpx.Client
    state = {
        "requests": [],
        "status": 200,
        "body": {
            "model": "only-this-process",
            "choices": [
                {"finish_reason": "stop", "message": {"role": "assistant", "content": "{}"}}
            ],
        },
    }

    @contextmanager
    def managed(profile, *, vision=False):
        assert profile.model == gguf.RETRIEVER and not vision
        yield "http://127.0.0.1:12050/v1", "random", "only-this-process"

    def handler(request):
        state["requests"].append(request)
        assert str(request.url) == "http://127.0.0.1:12050/v1/chat/completions"
        assert request.headers["authorization"] == "Bearer random"
        return httpx.Response(
            state["status"], headers={"Location": "https://never.invalid"}, json=state["body"]
        )

    def client(**kw):
        assert not kw["trust_env"] and not kw["follow_redirects"]
        return real(transport=httpx.MockTransport(handler), **kw)

    monkeypatch.setattr(gguf, "runner", managed)
    monkeypatch.setattr(httpx, "Client", client)
    return state


def infer(prompt="input"):
    return gguf.structured(
        gguf.RETRIEVER, "task", prompt, {"type": "object"}, window=4096, output=128, timeout=10
    )


def test_local_json_contract(transport):
    assert infer() == "{}"
    (request,) = transport["requests"]
    body = json.loads(request.content)
    assert body["messages"] == [
        {"role": "system", "content": "task"},
        {"role": "user", "content": "input"},
    ]
    assert body["stream"] is False and body["temperature"] == 0
    assert body["model"] == "only-this-process"
    assert body["response_format"] == {"type": "json_object", "schema": {"type": "object"}}
    assert not {"tools", "context", "conversation_id"} & body.keys()
    with pytest.raises(ModelError, match="context_overflow"):
        infer("超" * 4096)
    assert len(transport["requests"]) == 1


@pytest.mark.parametrize("status", [301, 307, 403, 503])
def test_no_redirect_or_service_error(transport, status):
    transport["status"] = status
    with pytest.raises(httpx.HTTPStatusError):
        infer()
    assert len(transport["requests"]) == 1


@pytest.mark.parametrize(
    "field,value",
    [
        ("model", "other"),
        ("error", "failed"),
        ("finish_reason", "length"),
        ("role", "tool"),
        ("tool_calls", [{"name": "action"}]),
        ("content", ["data"]),
        ("choices", []),
        ("choices", [{}, {}]),
        ("content", "X" * 17000),
    ],
)
def test_refuse_untrusted_reply(transport, field, value):
    body = transport["body"]
    choice = body["choices"][0]
    item = (
        body
        if field in ("model", "error", "choices")
        else choice
        if field == "finish_reason"
        else choice["message"]
    )
    item[field] = value
    with pytest.raises(ModelError, match="invalid_envelope|oversized_reply"):
        infer()


def test_lifecycle_reuse_switch_and_shutdown(monkeypatch):
    gguf.shutdown()
    procs = []

    def launch(p, vision):
        proc = Mock()
        proc.poll.return_value = None
        procs.append(proc)
        return proc, "url", "key", "alias", (p.model, p.window, vision)

    monkeypatch.setattr(gguf, "_claim_gpu", lambda timeout: None)
    monkeypatch.setattr(gguf, "start", launch)
    p = Profile()
    try:
        with gguf.runner(p) as first:
            assert first == ("url", "key", "alias")
        with gguf.runner(p):
            assert len(procs) == 1
        with gguf.runner(p, vision=True):
            procs[0].terminate.assert_called_once()
        with gguf.runner(Settings().profiles["检索专用"]):
            assert len(procs) == 3
            procs[1].terminate.assert_called_once()
    finally:
        gguf.shutdown()
    procs[2].terminate.assert_called_once()


@pytest.mark.skipif(os.name != "nt", reason="Windows GPU lease")
def test_idle_lease_handoff_between_processes(tmp_path, monkeypatch):
    gguf.shutdown()
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    gguf._waiter_signal.cache_clear()
    proc = Mock()
    proc.poll.return_value = None

    def launch(p, vision):
        return proc, "url", "key", "alias", (p.model, p.window, vision)

    monkeypatch.setattr(gguf, "start", launch)
    try:
        with gguf.runner(Profile()):
            assert gguf._lease is not None
        subprocess.run(
            [
                sys.executable,
                "-c",
                "from shiros import local_gguf as g; g._claim_gpu(4); g._stop()",
            ],
            timeout=8,
            check=True,
        )
        assert gguf._lease is None
        proc.terminate.assert_called_once()
    finally:
        gguf.shutdown()
        gguf._waiter_signal.cache_clear()
