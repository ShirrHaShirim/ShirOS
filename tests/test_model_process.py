"""Provider-published process deltas remain separate from answers and history."""

import json

import httpx
import pytest

from shiros.ai_models import ModelError, Profile, Runtime, Settings


def _runtime(provider="deepseek", **profile):
    profile = Profile(
        provider=provider, model="deepseek-flash", enabled=True, allow={"query"}, **profile
    )
    return Runtime(Settings(profiles={"api": profile}, roles={"chat": "api", "reason": "api"}))


def _sse(monkeypatch, deltas):
    sent, consumed = [], []

    class Stream(httpx.SyncByteStream):
        def __iter__(self):
            for delta in deltas:
                consumed.append(delta)
                data = json.dumps({"choices": [{"delta": delta}]})
                yield f"data: {data}\n\n".encode()
            yield b"data: [DONE]\n\n"

    def respond(_, request):
        sent.append(json.loads(request.content))
        return httpx.Response(200, stream=Stream())

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", respond)
    return sent, consumed


def test_deepseek_process_arrives_before_answer_and_is_ephemeral(monkeypatch):
    frames = [
        {"reasoning_content": "first ", "reasoning": "unsupported"},
        {"reasoning_content": "second", "reasoning_summary": "published"},
        {"reasoning_content": "!", "content": "answer"},
        {"content": "."},
    ]
    sent, consumed = _sse(monkeypatch, frames)
    run = _runtime()
    process, summaries = [], []
    run.on_reasoning, run.on_summary = process.append, summaries.append
    stream = run.chat("chat", "system", "prompt", {"query"})
    assert next(stream) == "" and consumed == frames[:1] and process == ["first "]
    assert next(stream) == "" and consumed == frames[:2] and summaries == ["published"]
    assert next(stream) == "" and process == ["first ", "second", "!"]
    assert "".join(stream) == "answer."
    run.continuation = [{"role": "assistant", "content": "answer."}]
    assert run.complete("chat", "system", "prompt", {"query"}) == "answer."
    assert len(sent) == 2 and run.calls[0]["reasoning_summary"] == "published"
    records = json.dumps([sent, run.calls, run.warnings])
    assert all(fragment not in records for fragment in ("first ", "second", "unsupported"))


@pytest.mark.parametrize("effort", ["", "none", "low", "high", "max"])
def test_deepseek_modes(monkeypatch, effort):
    sent, _ = _sse(monkeypatch, [{"content": "answer"}])
    run = _runtime("compatible", base="https://api.deepseek.com/v1", effort=effort)
    assert run.complete("chat", "system", "prompt", {"query"}) == "answer"
    body = sent[0]
    if not effort:
        assert "thinking" not in body and "reasoning_effort" not in body
    elif effort == "none":
        assert body["thinking"] == {"type": "disabled"} and "reasoning_effort" not in body
    else:
        assert body["thinking"] == {"type": "enabled"} and body["reasoning_effort"] == effort
        assert "temperature" not in body


def test_summary_and_process_alone_do_not_complete_answer(monkeypatch):
    _sse(monkeypatch, [{"reasoning_content": "ephemeral", "reasoning_summary": "summary"}])
    run = _runtime()
    run.on_reasoning = run.on_summary = lambda _: None
    with pytest.raises(ModelError, match="empty_result"):
        run.complete("chat", "system", "prompt", {"query"})


def test_unrecognized_fields_and_auxiliary_roles_are_not_forwarded(monkeypatch):
    sent, _ = _sse(
        monkeypatch,
        [
            {
                "reasoning_content": "unpublished",
                "reasoning": "ignore",
                "reasoning_summary": "visible",
            },
            {"reasoning_content": {"nested": "ignore"}, "reasoning_summary": ["invalid"]},
            {"content": "answer"},
        ],
    )
    run = _runtime("compatible", base="https://api.deepseek.com.invalid/v1", effort="none")
    updates = []
    run.on_reasoning = run.on_summary = updates.append
    assert run.complete("chat", "system", "prompt", {"query"}) == "answer"
    assert updates == ["visible"]
    assert sent[0]["reasoning_effort"] == "none" and "thinking" not in sent[0]
    run = _runtime()
    run.on_reasoning = run.on_summary = updates.append
    assert run.complete("reason", "system", "prompt", {"query"}) == "answer"
    assert updates == ["visible"]


def test_unexpected_tool_call_not_streamed(monkeypatch):
    _sse(monkeypatch, [{"tool_calls": ["ignore"], "reasoning_content": "ignore"}])
    run, updates = _runtime(), []
    run.on_reasoning = updates.append
    with pytest.raises(ModelError, match="unexpected_tool_call"):
        list(run.chat("chat", "system", "prompt", {"query"}))
    assert updates == []
