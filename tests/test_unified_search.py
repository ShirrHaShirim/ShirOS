"""Controlled tests for model policy, context provenance and private AI sessions."""

import json
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from test_review_workflow import setup

from shiros.ai_context import assemble
from shiros.ai_models import PolicyDenied, Profile, Runtime, Settings
from shiros.apps.workbench import create_workbench
from shiros.rag_chunks import split_passages
from shiros.rag_plan import distinct, plan, route


@pytest.mark.parametrize(
    "value",
    [
        {"base": "https://example.org"},
        {"provider": "compatible", "base": "http://example.org"},
        {"provider": "ollama", "model": "cloud:1"},
        {"provider": "llama.cpp", "base": "https://example.org"},
        {"provider": "openai", "key_env": "OTHER_API_KEY"},
        {"provider": "gemini", "allow": ["everything"]},
        {"provider": "openai", "base": "https://name:key@example.org"},
        {"provider": "openai", "window": 2048, "output": 2100},
    ],
)
def test_invalid_profile(value):
    with pytest.raises(ValueError):
        Profile(**value)


def test_egress_denied_before_request(monkeypatch):
    def denied(*a, **kw):
        pytest.fail("network touched")

    monkeypatch.setattr(httpx, "Client", denied)
    models = Settings()
    models.profiles["remote"] = Profile(provider="openai", enabled=True, allow={"query"})
    models.roles.update(chat="remote", embedding="remote", rerank="remote")
    runtime = Runtime(models)
    with pytest.raises(PolicyDenied):
        runtime.complete("chat", "task", "prompt", {"query", "file"})
    with pytest.raises(PolicyDenied):
        runtime.embed(["blocked"], {"memory"})
    with pytest.raises(PolicyDenied):
        runtime.rerank("q", ["blocked"], {"finance"})
    models.profiles["remote"].enabled = False
    with pytest.raises(PolicyDenied):
        runtime.complete("chat", "task", "prompt", {"query"})


@pytest.mark.parametrize("provider", ["openai", "deepseek", "anthropic", "gemini", "custom"])
def test_compatible_stream_mock(monkeypatch, provider):
    real = httpx.Client
    requests = []

    def handler(request):
        requests.append(request.url.path)
        assert request.headers["authorization"] == "Bearer fake"
        return httpx.Response(
            200,
            text=(
                'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n'
                'data: {"choices":[],"usage":{"prompt_tokens":500,"completion_tokens":80}}\n\n'
                'data: [DONE]\n\n'
            ),
        )

    monkeypatch.setenv("SHIROS_AI_TEST", "fake")
    monkeypatch.setattr(
        httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(handler), **kw)
    )
    models = Settings()
    models.profiles[models.roles["chat"]] = Profile(
        provider=provider,
        base="https://local.invalid/v1" if provider == "custom" else "",
        model="fixture",
        key_env="SHIROS_AI_TEST",
        allow={"query"},
        enabled=True,
        input_price=1,
        output_price=2,
    )
    runtime = Runtime(models)
    assert runtime.complete("chat", "task", "question", {"query"}) == "ok"
    assert runtime.calls[0]["cost"] == pytest.approx(0.00066)
    assert "fake" not in json.dumps(runtime.calls)
    assert requests[0].endswith("/chat/completions")


def test_gguf_uses_only_managed_endpoint(monkeypatch):
    from contextlib import contextmanager

    from shiros import local_gguf

    @contextmanager
    def managed(profile, *, vision=False):
        yield "http://127.0.0.1:17220/v1", "ephemeral", "test"

    real = httpx.Client

    def handler(req):
        assert req.url.port == 17220 and req.url.path == "/v1/chat/completions"
        assert req.headers["authorization"] == "Bearer ephemeral"
        return httpx.Response(
            200, text='data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n'
        )

    monkeypatch.setattr(
        httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(handler), **kw)
    )
    monkeypatch.setattr(local_gguf, "runner", managed)
    runtime = Runtime()
    runtime.settings.roles["chat"] = "GGUF"
    assert runtime.complete("chat", "task", "question", {"query", "memory"}) == "ok"
    assert runtime.calls[0]["cost"] == 0


def test_auto_distinct_and_invalid_plans(monkeypatch):
    assert route("K. 488", "auto") == "light"
    assert route("反过来呢？", "auto") == "deep"
    assert route("跨文档比较", "auto") == "research"
    assert list(distinct("Origin", ["origin", "A B", "a b", "C"])) == ["A B", "C"]
    runtime = Runtime()
    monkeypatch.setattr(
        runtime,
        "complete",
        lambda *args, **kwargs: (
            '{"queries":["term","TERM"],"steps":["premise"],"hypothesis":"FAKE DOCUMENT TEXT"}'
        ),
    )
    p = plan("original", "research", runtime)
    assert p.queries == ["term"] and p.steps == ["premise"]
    assert "FAKE" not in json.dumps(p.trace())
    monkeypatch.setattr(runtime, "complete", lambda *a, **kw: "invalid")
    assert plan("q", "deep", runtime).warnings


@pytest.mark.parametrize("window", [32768, 131072, 262144, 1048576])
def test_long_context(window):
    profile = Profile(window=window)
    content = "first " + "material\n" * 12000 + "last"
    hit = dict(
        id="a",
        source="file",
        title="test",
        revision=3,
        citation="ref",
        text="first",
        original=content,
        pinned=True,
    )
    history = [dict(question="先前", answer="ok")] * 200
    prompt, grants, meta = assemble(profile, "then?", history, [hit, hit], full=True)
    assert len(meta["used"]) == 1 and grants == {"query", "history", "file"}
    assert meta["estimated_input"] + meta["reserved_output"] < window
    if window >= 131072:
        assert content in prompt and meta["used"][0]["full"]
    else:
        assert not meta["used"][0]["full"]


def test_table_stays_whole():
    table = "| alpha | beta |\n| ----- | ---- |\n" + "| 12 | 34 |\n" * 20
    body = "文" * 350 + "\n" + table + "文" * 350
    assert any(table in body[p.start : p.end] for p in split_passages(body))


@pytest.mark.integration
def test_assistant_history_and_isolation(db_engine, tmp_path, monkeypatch):
    workflow, scope = setup(db_engine, tmp_path)
    app = create_workbench(db_engine, workflow.identity, scope, token="test-unified")
    calls = []

    def fake(self, role, system, prompt, kinds, **kwargs):
        calls.append((prompt, kinds))
        yield "one"
        yield "two"

    monkeypatch.setattr(Runtime, "chat", fake)
    with TestClient(
        app, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": "test-unified"}
    ) as client:

        def post(action, **data):
            return client.post("/ui-api/assistant/" + action, json=data)

        assert post("state", actor_id=str(uuid4())).status_code == 422
        assert post("state").json()["version"] == "unified-1.2"
        assert (
            client.post(
                "/ui-api/assistant/state", headers={"X-Shiros-Token": "other"}, json={}
            ).status_code
            == 403
        )
        assert post("search", scope="selected", sources=["invalid"], query="x").status_code == 400

        def chat(q, **data):
            r = post("chat", query=q, **data)
            events = [json.loads(s) for s in r.text.splitlines()]
            assert [e["delta"] for e in events if "delta" in e] == ["one", "two"]
            return events[-1]

        first = chat("alpha", scope="input")
        thread = first["thread"]
        chat("beta", scope="input", thread=thread)
        assert "alpha" not in calls[-1][0]
        chat("gamma", scope="auto", mode="keyword", thread=thread)
        assert "alpha" in calls[-1][0] and "history" in calls[-1][1]
        assert len(post("history", thread=thread).json()["turns"]) == 3
        assert post("forget", thread=thread).json()["removed"]
        assert not post("history", thread=thread).json()["turns"]


def test_history_inherits_source_permissions(monkeypatch):
    settings = Settings()
    settings.profiles["remote"] = Profile(
        provider="openai", enabled=True, allow={"query", "history"}
    )
    settings.roles["reason"] = "remote"
    runtime = Runtime(settings)
    runtime.history_sources.update({"diary", "file"})
    monkeypatch.setattr(httpx, "Client", lambda *a, **kw: pytest.fail("network touched"))
    with pytest.raises(PolicyDenied):
        runtime.complete("reason", "task", "follow-up", {"query", "history"})


def test_context_span_after_compression_and_duplicate():
    p = Profile(enabled=True, window=2048, output=512)
    doc = dict(
        source="diary",
        title="A",
        id="a",
        citation="shiros:domain:diary:a:h:50-10050",
        text="甲" * 10000,
        start=50,
        end=10050,
    )
    _, _, meta = assemble(p, "q", [], [doc, dict(doc, id="b")])
    assert len(meta["used"]) == 1
    row = meta["used"][0]
    assert row["end"] < doc["end"]
    assert row["citation"].endswith("50-" + str(row["end"]))


def test_unsupported_and_unverified():
    from shiros.unified_search import evidence

    item = dict(title="data", text="body", rerank_score=-5)
    assert evidence("q", [item], True)["status"] == "insufficient"
    assert evidence("q", [dict(item, rerank_score=2)])["status"] == "unverified"
    assert list(distinct(" Multi  word ", ["multi word", "other"])) == ["other"]


def test_finance_projection_masks_amounts(db_engine):
    from sqlalchemy import text

    from shiros.rag_domains import projection

    sql = (
        projection("finance")
        .replace(
            "FROM finance_transactions t",
            """
        FROM (SELECT 1 AS id,1 AS revision, 'test' AS category, '2026-01-01' AS occurred_on,
         'debit' AS kind,'name' AS counterparty,'USD 104.00 50元 ¥7.60' AS note,
         1 AS scope_id, 1 AS account_id, false AS deleted) t""",
        )
        .replace(
            "JOIN finance_accounts a",
            """
        JOIN (SELECT 1 AS id,1 AS scope_id,'CNY' AS currency) a""",
        )
    )
    with db_engine.connect() as conn:
        record = conn.execute(text(sql), {"scope": 1}).one()
    assert record.body.count("[AMOUNT]") == 4
    assert "104" not in record.body


def test_pinned_middle_survives_truncation():
    body = "首" * 15000 + "中段重点" + "尾" * 15000
    doc = dict(
        source="file",
        title="doc",
        id="a",
        citation="ref",
        text=body[14620:16220],
        start=14620,
        end=16220,
        original=body,
        pinned=True,
        anchor=15000,
    )
    prompt, _, meta = assemble(Profile(window=4096), "讨论这段", [], [doc])
    used = meta["used"][0]
    assert "中段重点" in prompt and not used["full"]
    assert body[used["start"] : used["end"]] in prompt


def test_fair_shares_preserve_short_assertions_inside_long_sources():
    docs = []
    for i in range(6):
        statement = f":::proposition\nAn object of class {i} has property P.\n:::"
        body = statement + "\n:::proof\n" + "explanation " * 400 + "\n:::"
        docs.append(
            dict(
                source="knowledge",
                id=str(i),
                title="title",
                text=body[1500:2300],
                original=body,
                start=1500,
                hit_start=1600,
                citation="ref",
            )
        )
    model = Profile(window=3072, output=768)
    prompt, _, meta = assemble(model, "What follows from these properties?", [], docs, full=True)
    assert len(meta["used"]) == len(docs)
    for i, h in enumerate(meta["used"]):
        assert h["start"] == 0
        assert docs[i]["original"][: h["end"]] in prompt
        assert f"class {i} has property P." in prompt
    _, _, meta = assemble(model, "Explain the proof", [], docs, full=True)
    assert all(row["start"] <= 1600 < row["end"] for row in meta["used"])


def test_review_rejects_invented_or_swapped_quotes(monkeypatch):
    from shiros.ai_evidence import check_support

    runtime = Runtime()
    runtime.settings.profiles["remote"] = Profile(provider="openai", enabled=True)
    runtime.settings.roles["reason"] = "remote"
    docs = [
        dict(source="knowledge", id=str(i), title="Title", text=t, citation="ref")
        for i, t in enumerate(["Silver is a metal.", "A third sentence.", "Last sentence."])
    ]
    _, _, meta = assemble(Profile(), "query", [], docs)

    def review(*args, **kwargs):
        return json.dumps(
            {
                "evidence": [
                    {"n": 1, "quote": "Silver is a metal."},
                    {"n": 2, "quote": "Silver is a metal."},
                    {"n": 3, "quote": "some fiction"},
                ]
            }
        )

    monkeypatch.setattr(runtime, "complete", review)
    hits, stats = check_support(runtime, "query", "", docs, meta)
    assert stats == {"considered": 3, "rejected_quotes": 2, "kept": 1, "linked": 0}
    assert [h["id"] for h in hits] == ["0"]


def test_links_retain_both_ends_and_respect_symbol_boundaries():
    from shiros.ai_evidence import linked_sources

    candidates = {
        1: dict(body="术语 **灯塔索引 (LHX)** 在档案中也称作 **Beacon Catalog**。"),
        2: dict(body="The Beacon Catalog lists each edition separately."),
        3: dict(body="The LHX2 collection is discontinued."),
        4: dict(body="Other Beacon Cataloguing notes."),
    }
    assert linked_sources("LHX 如何标示版本", candidates) == {1, 2}
    assert not linked_sources("LHX2 如何标示版本", candidates)


def test_unsupported_citation_status_and_history():
    from shiros.ai_context import sliding
    from shiros.ai_evidence import citation_status

    context = {"used": [{"n": 1}]}
    assert citation_status("[2]", context) == "out_of_range"
    assert citation_status("text", context) == "missing"
    assert citation_status("A [1]", context) == "present"
    assert citation_status("hello", {}) == "none"
    pair = {"used": [{"n": 1}, {"n": 2}]}
    assert citation_status("证据 [1, 2] 【2、1】", pair) == "present"
    assert citation_status("依据 [1，3]", pair) == "out_of_range"
    assert citation_status("`array[1,2]` 和 $[1,2]$", pair) == "missing"
    prior = [dict(question="Hello", answer="unverified draft", metadata=dict(citations="missing"))]
    assert "unverified draft" not in sliding(prior, "again", 1000)


def test_semantic_parent_does_not_cross_headings_or_topic_changes():
    from types import SimpleNamespace

    from shiros.rag_semantic import topic_span

    rows = [
        SimpleNamespace(
            ordinal=i, lo=i * 100, hi=i * 100 + 120, section="a" if i < 4 else "b", gap=gap
        )
        for i, gap in enumerate([None, 0.10, 0.8, 0.12, 0.01, 0.15])
    ]
    assert topic_span(rows, 0, 800) == (0, 220)
    assert topic_span(rows, 300, 800) == (200, 420)
    assert topic_span(rows, 300, 180) == (300, 420)
    assert topic_span(rows, 800, 800) is None


def test_local_evidence_is_selected_from_short_source_ids(monkeypatch):
    from shiros.ai_evidence import check_support

    runtime = Runtime()
    docs = [
        dict(source="knowledge", id=str(i), title="Title", text=t, citation="ref")
        for i, t in enumerate(["Other record.", "A single complete statement without a newline"])
    ]
    _, _, meta = assemble(Profile(), "query", [], docs)

    def review(role, system, prompt, kinds, limit, schema):
        docs_sent = json.loads(prompt)["documents"]
        assert docs_sent[1]["excerpts"]["2.1"] == docs[1]["text"]
        assert schema["properties"]["evidence"]["items"]["enum"] == ["1.1", "2.1"]
        assert limit <= 160 and kinds == {"query", "knowledge"}
        return json.dumps({"evidence": ["2.1", "nonexistent", {"n": 1, "quote": "Other record."}]})

    monkeypatch.setattr(runtime, "complete", review)
    hits, stats = check_support(runtime, "query", "", docs, meta)
    assert len(hits) == 1 and hits[0]["text"] == docs[1]["text"]
    assert stats["rejected_quotes"] == 2


def test_unverified_links_do_not_supply_evidence(monkeypatch):
    from shiros.ai_evidence import check_support

    runtime = Runtime()
    docs = [
        dict(source="knowledge", id=str(i), title="Topic", text=t, citation="ref")
        for i, t in enumerate(["The **ABC** dataset is in **Gamma Index**.", "Gamma Index entry."])
    ]
    _, _, meta = assemble(Profile(), "ABC", [], docs)
    monkeypatch.setattr(runtime, "complete", lambda *a, **kw: '{"evidence":[]}')
    hits, stats = check_support(runtime, "ABC", "", docs, meta)
    assert not hits and not stats["linked"]


@pytest.mark.integration
def test_unavailable_source_review_keeps_candidates_out_of_answer(db_engine, tmp_path, monkeypatch):
    from types import SimpleNamespace

    from shiros.apps import assistant

    workflow, scope = setup(db_engine, tmp_path)
    app = create_workbench(db_engine, workflow.identity, scope, token="test-unified")
    rows = {}
    for line in ["Unverified item A", "Unverified item B"]:
        key = str(uuid4())
        rows[key] = SimpleNamespace(
            id=key, body=line, fingerprint=key, title=line, revision=1, kind="note"
        )

    def retrieve(*args, **kwargs):
        return dict(
            mode="deep",
            evidence={"status": "unverified"},
            trace={"warnings": []},
            results=[assistant.domains.hit("knowledge", row) for row in rows.values()],
        )

    def interrupted(*args, **kwargs):
        raise ValueError("incomplete JSON")

    def complete(self, role, system, prompt, kinds, **kwargs):
        assert "Unverified item" not in prompt and "knowledge" not in kinds
        assert "证据不足" in prompt
        yield "insufficient"

    monkeypatch.setattr(assistant, "combined", retrieve)
    monkeypatch.setattr(assistant.domains, "read_docs", lambda *args: rows)
    monkeypatch.setattr("shiros.ai_evidence.check_support", interrupted)
    monkeypatch.setattr(Runtime, "chat", complete)
    with TestClient(
        app, base_url="http://127.0.0.1:8001", headers={"X-Shiros-Token": "test-unified"}
    ) as client:
        response = client.post(
            "/ui-api/assistant/chat",
            json={
                "query": "question",
                "mode": "deep",
                "scope": "selected",
                "sources": ["knowledge"],
            },
        )
    events = [json.loads(line) for line in response.text.splitlines()]
    result = events[0]["result"]
    assert len(result["results"]) == 2 and result["context"]["used"] == []
    assert result["evidence"]["status"] == "insufficient"
    assert "source_check.unavailable" in result["trace"]["warnings"]
    assert events[-1]["done"]
