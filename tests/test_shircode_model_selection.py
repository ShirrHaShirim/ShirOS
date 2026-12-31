"""Verify the selected route through the real ShirCode binary and a loopback SSE provider."""

import asyncio
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

import pytest

from shiros import shircode, shircode_core
from shiros.ai_models import PolicyDenied, Profile, Settings


def _request(**kw):
    return shircode.CodeRequest(
        language="python", task="create", instruction="输出 42", send_external=True, **kw
    )


@pytest.mark.parametrize(
    ("allow", "extra"),
    [
        ({"attachment"}, {}),
        ({"query"}, {"code": "print(0)"}),
        ({"query"}, {"diagnostics": "line 1"}),
    ],
)
def test_scope_rejected_before_shircode_starts(allow, extra):
    settings = Settings()
    settings.profiles["custom"] = Profile(
        provider="compatible", base="https://test.invalid", enabled=True, allow=allow
    )
    with pytest.raises(PolicyDenied, match="outbound.scope_denied"):
        shircode.run(_request(**extra), settings, "custom")


@pytest.mark.parametrize("role", ["embedding", "rerank", "transcription"])
def test_exclusive_non_text_role_and_disabled_profile_are_rejected(role):
    settings = Settings()
    settings.profiles["other"] = Profile(provider="openai", enabled=True, allow={"query"})
    settings.roles[role] = "other"
    with pytest.raises(PolicyDenied, match="shircode_profile"):
        shircode.run(_request(), settings, "other")
    settings.roles["reason"] = "other"
    assert shircode.run(_request(), settings, "other").status_code == 200
    settings.profiles["other"].enabled = False
    with pytest.raises(PolicyDenied, match="shircode_profile"):
        shircode.run(_request(), settings, "other")


@pytest.mark.skipif(shircode_core.executable() is None, reason="build ShirCode first")
@pytest.mark.parametrize("provider", ["compatible", "opencode"])
def test_external_route_real_engine_and_loopback_api(monkeypatch, provider):
    seen = []
    saved = []

    class ModelAPI(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            seen.append((self.path, self.headers.get("Authorization"), payload))
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            for delta in [
                {"reasoning": "private-field", "reasoning_summary": "公开"},
                {"reasoning_content": "private-field", "reasoning_summary": "摘要"},
                {"content": "```python\nprint(42)\n```"},
            ]:
                frame = json.dumps({"choices": [{"delta": delta}]})
                self.wfile.write(f"data: {frame}\n\n".encode())
            self.wfile.write(b"data: [DONE]\n\n")

    def complete(raw, receipt):
        saved.append((raw, receipt["calls"]))
        return {"saved": True}

    async def collect(response):
        return [json.loads(row) async for row in response.body_iterator]

    monkeypatch.setenv("SHIROS_AI_TEST_PICKER", "synthetic-token")
    settings = Settings()
    with ThreadingHTTPServer(("127.0.0.1", 0), ModelAPI) as server:
        server_thread = Thread(target=server.serve_forever, daemon=True)
        server_thread.start()
        try:
            settings.profiles["chosen"] = Profile(
                provider=provider,
                enabled=True,
                base=f"http://127.0.0.1:{server.server_port}/v1",
                model="example-code",
                key_env="SHIROS_AI_TEST_PICKER",
                allow={"query", "attachment"},
                fallback="GGUF",
            )
            req = _request(code="print(0)", diagnostics="expected 42")
            events = asyncio.run(collect(shircode.run(req, settings, "chosen", complete=complete)))
        finally:
            server.shutdown()
            server_thread.join(5)

    ((path, authorization, payload),) = seen
    assert path == "/v1/chat/completions" and authorization == "Bearer synthetic-token"
    assert payload["model"] == "example-code" and payload["stream"] is True
    system, user = payload["messages"]
    assert "ShirCode" in system["content"]
    assert json.loads(user["content"]) == {
        "language": "python",
        "task": "create",
        "request": "输出 42",
        "source": "print(0)",
        "diagnostics": "expected 42",
        "selection_only": False,
    }
    final = events[-1]
    assert final["done"] and final["code"] == "print(42)" and final["saved"]
    (call,) = final["calls"]
    assert call["model"] == "example-code" and call["provider"] == provider
    assert call["scope"] == ["attachment", "query"] and call["reasoning_summary"] == "公开摘要"
    assert saved == [("```python\nprint(42)\n```", final["calls"])]
    for private in ("private-field", "synthetic-token"):
        assert private not in json.dumps([events, saved, payload])
    assert settings.roles["chat"] == "GGUF"
    assert settings.profiles["chosen"].fallback == "GGUF"
