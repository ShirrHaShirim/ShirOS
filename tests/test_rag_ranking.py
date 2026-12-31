"""Regression coverage for multilingual passage ranking."""

from contextlib import nullcontext
from types import SimpleNamespace
from uuid import UUID

from shiros import rag_retrieval as rag
from shiros.rag_retrieval import Candidate, _concept_coverage, _fuse_channels, query_terms


def test_natural_query_samples_through_the_end_and_skips_grammatical_boundaries():
    terms = query_terms("近的点在紧度量空间里，如何选择局部半径？")
    assert "近的" not in terms and "点在" not in terms
    assert "紧度量空间" in terms
    query = " ".join(f"concept{i}" for i in range(120))
    terms = query_terms(query)
    assert "concept119" in terms and len(terms) <= 48


def test_strong_semantic_match_survives_unrelated_sparse_hits():
    correct = Candidate("knowledge", UUID(int=1), 1, "a", 0)
    others = [Candidate("knowledge", UUID(int=n), 1, "a", 0) for n in range(2, 15)]
    semantic = {correct: 0.90, **{hit: 0.83 - n / 100 for n, hit in enumerate(others)}}
    lexical = {hit: 0.70 - n / 50 for n, hit in enumerate(others)}
    ranking = _fuse_channels(semantic, lexical)
    assert max(ranking, key=ranking.__getitem__) == correct


def test_independent_concepts_can_span_statement_and_proof():
    concepts = {"度量空间": 3.0, "有限覆盖": 4.0}
    hypothesis = "紧度量空间上的映射"
    proof = "任意开覆盖有有限覆盖"
    assert _concept_coverage("", hypothesis + "\n" + proof, concepts) == 1.0
    assert _concept_coverage("", (hypothesis + "\n") * 200, concepts) < 0.5


def test_deep_search_reranks_safe_candidates_and_falls_back(monkeypatch):
    monkeypatch.setattr(
        rag, "title_feedback", lambda engine, scope, q, docs, scores, logits: (scores, logits)
    )
    monkeypatch.setattr(rag, "expand_query", lambda q: None)
    first, second, hidden = [
        Candidate("knowledge", UUID(int=n), 1, "a" * 32, 0) for n in range(1, 4)
    ]
    docs = {}
    for key, body in zip(
        (first, second, hidden), ("ordinary", "supports answer", "hidden"), strict=True
    ):
        docs[key.source, key.document_id, key.revision, key.fingerprint] = SimpleNamespace(
            source=key.source,
            document_id=key.document_id,
            revision=1,
            title=body,
            body=body,
            code="",
            kind="",
            project_id=None,
        )
    eng = SimpleNamespace(connect=lambda: nullcontext(None))
    monkeypatch.setattr(
        rag,
        "index_status",
        lambda *a, **k: {
            "knowledge": {
                "indexed": 3,
                "passages": 3,
                "pending": 0,
            }
        },
    )
    monkeypatch.setattr(rag, "safe_document", lambda source, title, body: body != "hidden")
    monkeypatch.setattr(rag, "_load_documents", lambda *a: docs)
    monkeypatch.setattr(rag, "encode_query", lambda *a: [1.0])
    monkeypatch.setattr(rag, "_semantic", lambda *a: {first: 0.90, second: 0.88, hidden: 0.99})
    monkeypatch.setattr(rag, "_term_weights", lambda *a: ([], [], {}))
    monkeypatch.setattr(rag, "_indexed_lexical", lambda *a: {})
    scope = UUID(int=20)

    def score(query, texts):
        assert all("hidden" not in t for t in texts)
        return [9.0 if "supports" in t else -4.0 for t in texts]

    monkeypatch.setattr(rag, "score_pairs", score)
    opts = {"sources": ["knowledge"], "limit": 2}
    result = rag.search(eng, scope, "what is true?", mode="deep", **opts)
    assert result["mode"] == "deep" and result["results"][0]["id"] == str(second.document_id)
    assert result["results"][0]["rerank_score"] == 9.0

    # A revocation while the cross-encoder is running takes effect before release.
    current = docs.copy()
    monkeypatch.setattr(rag, "_load_documents", lambda *a: current.copy())

    def revoke(query, texts):
        del current[second.source, second.document_id, second.revision, second.fingerprint]
        return score(query, texts)

    monkeypatch.setattr(rag, "score_pairs", revoke)
    changed = rag.search(eng, scope, "what is true?", mode="deep", **opts)
    assert [r["id"] for r in changed["results"]] == [str(first.document_id)]

    def missing(*args):
        raise rag.RagModelUnavailable("test")

    monkeypatch.setattr(rag, "score_pairs", missing)
    fallback = rag.search(eng, scope, "what is true?", mode="deep", **opts)
    base = rag.search(eng, scope, "what is true?", mode="hybrid", **opts)
    assert fallback["mode"] == "hybrid" and fallback["warning"] == "rag.reranker_unavailable"
    assert fallback["results"] == base["results"]

    monkeypatch.setattr(rag, "encode_query", missing)
    assert rag.search(eng, scope, "what is true?", mode="deep", **opts)["mode"] == "keyword"


def test_gemma_recall_uses_both_queries_and_returns_original_source(monkeypatch):
    monkeypatch.setattr(
        rag, "title_feedback", lambda engine, scope, q, docs, scores, logits: (scores, logits)
    )
    scope = UUID(int=99)
    eng = SimpleNamespace(connect=lambda: nullcontext(None))
    original, rewrite = "What are the coordinates?", "从哪里选坐标"
    key = Candidate("knowledge", UUID(int=1), 1, "a" * 32, 0)
    later = Candidate("knowledge", key.document_id, 1, key.fingerprint, 1)
    body = "第一段只陈述问题。第二段给出了选择依据。"
    cut = body.index("第二段")
    row = SimpleNamespace(
        source="knowledge",
        document_id=key.document_id,
        revision=1,
        title="构造",
        body=body,
        code="",
        kind="",
        project_id=None,
    )
    docs = {("knowledge", key.document_id, 1, key.fingerprint): row}
    windows = [
        SimpleNamespace(start=0, end=cut, section="题干"),
        SimpleNamespace(start=cut, end=len(body), section="证明"),
    ]
    model_queries = []
    recall_queries = []
    rerank_queries = []
    monkeypatch.setattr(
        rag,
        "index_status",
        lambda *a, **k: {"knowledge": {"indexed": 1, "passages": 2, "pending": 0}},
    )
    monkeypatch.setattr(rag, "split_passages", lambda text: windows)
    monkeypatch.setattr(rag, "_load_documents", lambda *a: docs)
    monkeypatch.setattr(rag, "encode_query", lambda q: [1.0])

    def recall(engine, live, params, **kwargs):
        recall_queries.append(params["q"])
        assert params["scope"] == scope and params["sources"] == ["knowledge"]
        rank = {later if params["q"] == rewrite else key: 1.0}
        return rank, {}, rank, docs.copy()

    def expand(q):
        model_queries.append(q)
        return rewrite

    def rerank(q, passages):
        rerank_queries.append(q)
        assert all(rewrite not in p for p in passages)
        return [7.0 if "选择依据" in p else -2.0 for p in passages]

    monkeypatch.setattr(rag, "_recall", recall)
    monkeypatch.setattr(rag, "expand_query", expand)
    monkeypatch.setattr(rag, "score_pairs", rerank)
    options = {"sources": ["knowledge"], "limit": 1}
    regular = rag.search(eng, scope, original, mode="light", **options)
    assert regular["mode"] == "light"
    assert "query_expansion" not in regular and model_queries == rerank_queries == []
    middle = rag.search(eng, scope, original, mode="medium", **options)
    assert middle["mode"] == "medium" and "query_expansion" not in middle
    assert model_queries == [] and rerank_queries == [original]
    response = rag.search(eng, scope, original, **options)
    assert response["requested_mode"] == response["mode"] == "deep"
    assert model_queries == [original] and rerank_queries == [original, original]
    assert recall_queries == [original.lower(), original.lower(), original.lower(), rewrite]
    assert response["query_expansion"] == {
        "model": rag.LOCAL_MODEL,
        "status": "applied",
        "query": rewrite,
    }
    hit = response["results"][0]
    assert (hit["section"], hit["hit_start"], hit["hit_end"]) == ("证明", cut, len(body))
    assert hit["text"] == body[hit["start"] : hit["end"]] and rewrite not in hit["text"]

    def offline(q):
        raise rag.GemmaUnavailable("test")

    monkeypatch.setattr(rag, "expand_query", offline)
    degraded = rag.search(eng, scope, original, mode="deep", **options)
    assert degraded["mode"] == "deep" and degraded["query_expansion"]["status"] == "unavailable"
    assert "query" not in degraded["query_expansion"]
    assert degraded["results"][0]["hit_start"] == 0
    monkeypatch.setattr(rag, "expand_query", lambda q: q.upper())
    unchanged = rag.search(eng, scope, original, mode="deep", **options)
    assert unchanged["query_expansion"]["status"] == "unchanged"
