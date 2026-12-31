"""The real executable orchestrates deterministic, in-memory tools and model outputs."""

import json
import threading

import pytest

from shiros import shircode_agents as agent
from shiros import shircode_core as core
from shiros.ai_models import ModelError, Profile


def test_compacted_span_preserves_absolute_location_and_omits_raw_body():
    ref = dict(
        n=1,
        title="资料",
        text="甲" * 2000,
        start=100,
        anchor=1812,
        end=2100,
        full=True,
        citation="shiros:domain:example:100-2100",
    )
    used = []
    data = json.loads(
        agent._context(Profile(window=1024, output=256), "系统", {}, [ref], 256, used)
    )
    (sent,) = used
    assert not sent["full"] and "text" not in sent
    assert sent["start"] <= ref["anchor"] < sent["end"]
    assert sent["end"] - sent["start"] == len(data["资料"][0]["text"]) < 2000
    assert sent["citation"].endswith(f":{sent['start']}-{sent['end']}")
    assert ref["start"] == 100 and ref["full"]


def test_unavailable_or_tampered_binary_cannot_fall_back_to_opencode(tmp_path, monkeypatch):
    monkeypatch.setattr(core, "ROOT", tmp_path)
    monkeypatch.setenv("SHIROS_OPENCODE_EXECUTABLE", str(tmp_path / "opencode.exe"))
    monkeypatch.setenv("PATH", str(tmp_path))
    for name in ("ShirCode.exe", "ShirCode", "opencode.exe"):
        (tmp_path / name).write_bytes(b"modified")
    (tmp_path / "ShirCode.sha256").write_text("0" * 64)
    with pytest.raises(ModelError, match="shircode_missing"):
        list(core.text_session(lambda: pytest.fail("called upstream")))


@pytest.mark.skipif(core.executable() is None, reason="build ShirCode first")
def test_stop_between_step_and_tool(monkeypatch):
    stop = threading.Event()
    events = core.generate(lambda: pytest.fail("started after stop"), stop=stop)
    assert next(events)["step"]
    stop.set()
    with pytest.raises(ModelError, match="stopped"):
        next(events)


@pytest.mark.skipif(core.executable() is None, reason="build ShirCode first")
def test_research_supplement_read_review_and_no_opencode(monkeypatch):
    monkeypatch.setenv("PATH", "")
    monkeypatch.setenv("SHIROS_OPENCODE_EXECUTABLE", "missing")
    trace = []
    hit = dict(id="x", n=1, title="例", text="来源甲", source="file", start=10, end=13, anchor=11)

    def search(engine, actor, scope, sources, query, **kw):
        assert sources == ["file"]
        trace.append(("search", query))
        return [] if query == "原问题" else [hit]

    def read(*args, **kwargs):
        assert args[-1]["id"] == "x"
        trace.append(("read", 1))
        return dict(hit, text="来源乙")

    def fake(self, role, system, prompt, kinds, **kwargs):
        assert self.profile(role).managed_local and not self.profile(role).fallback
        data = json.loads(prompt)
        if kwargs.get("schema"):
            yield '{"query":"不同的补查","index":0}'
        elif "独立核对问题" in system:
            assert "未经核准的草稿" not in prompt and "来源乙" in prompt
            yield "核对完成"
        elif "独立复核" in data:
            assert data["独立复核"] == "核对完成" and data["研究意见"] == "未经核准的草稿"
            yield "最终答复 [1]"
        else:
            yield "未经核准的草稿"

    monkeypatch.setattr(agent.shircode_evidence, "search", search)
    monkeypatch.setattr(agent.shircode_evidence, "read", read)
    monkeypatch.setattr(agent.Runtime, "chat", fake)
    events = list(
        agent.execute(
            dict(mode="research", query="原问题", sources=["file"]),
            None,
            None,
            None,
            threading.Event(),
        )
    )
    assert trace == [("search", "原问题"), ("search", "不同的补查"), ("read", 1)]
    assert events[-1]["text"] == "最终答复 [1]"
    assert "独立复核" in events[-1]["agents"]
    assert "text" not in events[-1]["refs"][0]


@pytest.mark.parametrize("headers", [True, False])
def test_local_cancel_during_silent_http(headers):
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    from shiros.ai_models import Runtime, Settings

    received = threading.Event()
    close = threading.Event()

    class Silent(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            self.rfile.read(int(self.headers["Content-Length"]))
            if headers:
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.end_headers()
            received.set()
            close.wait(8)

    with ThreadingHTTPServer(("127.0.0.1", 0), Silent) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        p = Profile(
            provider="compatible",
            base=f"http://127.0.0.1:{server.server_port}",
            enabled=True,
            allow={"query"},
            timeout=8,
        )
        r = Runtime(Settings(profiles={"t": p}, roles={"chat": "t"}))
        r.cancel = threading.Event()
        failures = []

        def run():
            try:
                r.complete("chat", "s", "q", {"query"})
            except ModelError as exc:
                failures.append(str(exc))

        worker = threading.Thread(target=run, daemon=True)
        worker.start()
        try:
            assert received.wait(4)
            r.cancel.set()
            worker.join(2)
            assert not worker.is_alive()
            assert failures == ["stopped"]
        finally:
            close.set()
            server.shutdown()


def test_reread_selects_late_passage_and_degrades_without_minilm(monkeypatch):
    from shiros import shircode_evidence as e

    body = "这里是序言。" * 260 + "青铜时代的铸造工艺。" + "附录。" * 100
    monkeypatch.setattr(e, "score_pairs", lambda q, rows: [int("铸造" in r) for r in rows])
    assert abs(e.best_anchor(body, "关于青铜铸造", 0) - body.index("铸造")) <= 200

    def fail(*args):
        raise e.RagModelUnavailable("unavailable")

    monkeypatch.setattr(e, "score_pairs", fail)
    warnings = []
    assert e.best_anchor(body, "关于青铜铸造", 14, warnings) == 14
    assert warnings == ["rag.reranker_unavailable"]


@pytest.mark.skipif(core.executable() is None, reason="build ShirCode first")
def test_empty_search_does_not_fabricate_sources_or_generate_final(monkeypatch):
    monkeypatch.setattr(agent.shircode_evidence, "search", lambda *a, **kw: [])

    def chat(self, role, system, prompt, kinds, **options):
        assert options["schema"]
        yield '{"query":"","index":0}'

    monkeypatch.setattr(agent.Runtime, "chat", chat)
    events = list(
        agent.execute(
            dict(mode="research", query="无匹配", sources=["file"]),
            None,
            None,
            None,
            threading.Event(),
        )
    )
    assert events[-1]["refs"] == []
    assert "evidence.insufficient" in events[-1]["warnings"]
    assert "未找到" in events[-1]["text"]


@pytest.mark.skipif(core.executable() is None, reason="build ShirCode first")
@pytest.mark.parametrize("always_empty", [False, True])
def test_local_empty_response_has_one_bounded_retry(monkeypatch, always_empty):
    calls = []

    def chat(self, *args, **kwargs):
        calls.append(args)
        if always_empty or len(calls) == 1:
            raise ModelError("empty_result")
        yield "计划"

    monkeypatch.setattr(agent.Runtime, "chat", chat)
    events = agent.execute(
        dict(query="任务", mode="plan", sources=[]), None, None, None, threading.Event()
    )
    if always_empty:
        with pytest.raises(ModelError, match="empty_result"):
            list(events)
    else:
        rows = list(events)
        assert any("重试" in r.get("step", "") for r in rows)
        assert rows[-1]["text"] == "计划"
    assert len(calls) == 2


def test_compact_retry_shares_one_budget_across_documents():
    refs = [dict(n=i + 1, title="资料", text="甲" * 1100, anchor=950) for i in range(6)]
    used = []
    p = Profile(window=8192, output=1024)
    result = agent._context(p, "系统", {}, refs, 1024, used, compact=True)
    assert agent.tokens(result) <= (8192 - 1024 - 192) // 3
    assert len(used) == 6 and all(r["start"] <= 950 < r["end"] for r in used)


@pytest.mark.skipif(core.executable() is None, reason="build ShirCode first")
@pytest.mark.parametrize("review_empty", [True, False])
def test_incomplete_synthesis_keeps_draft_and_original_spans(monkeypatch, review_empty):
    hit = dict(id="x", title="原文", text="甲" * 4600, source="file", start=0, anchor=3200)
    monkeypatch.setattr(agent.shircode_evidence, "search", lambda *a, **kw: [hit])
    prompts = []

    def chat(self, role, system, prompt, kinds, **options):
        data = json.loads(prompt)
        prompts.append(len(data["资料"][0]["text"]))
        if "研究意见" in data or ("独立核对问题" in system and review_empty):
            raise ModelError("empty_result")
        yield "复核" if "独立核对问题" in system else "研究初稿 [1]"

    monkeypatch.setattr(agent.Runtime, "chat", chat)
    events = list(
        agent.execute(
            dict(mode="review", query="核对", sources=["file"]), None, None, None, threading.Event()
        )
    )
    final = events[-1]
    assert final["text"] == "研究初稿 [1]"
    assert "synthesis.incomplete" in final["warnings"]
    assert ("review.incomplete" in final["warnings"]) == review_empty
    assert any(e.get("step") == "复核已完成" for e in events) != review_empty
    span = final["refs"][0]
    assert span["end"] - span["start"] == prompts[0] > prompts[-1]
