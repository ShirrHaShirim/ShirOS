"""Domain catalog searches retain their records and run the models for the requested tier."""

import pytest

from shiros import domain_search as ds


def candidate(key: str, title: str) -> ds.DomainCandidate:
    return ds.DomainCandidate(key, title, "", {"id": key, "title": title})


@pytest.mark.parametrize("tier", ["light", "medium", "deep"])
def test_same_scoped_callback_and_only_requested_models(monkeypatch, tier):
    left = candidate("1", "Blue catalogue")
    right = candidate("2", "Orchestral study")
    recalls = []
    encoded = []
    pairs = []
    rewrites = []

    def recall(query, limit):
        recalls.append(query)
        assert limit == ds.DOMAIN_POOL_LIMIT
        return [left] if query == "symphonies" else [right, left]

    def encode(texts):
        encoded.extend(texts)
        return [[1.0] for _ in texts]

    def rewrite(query):
        rewrites.append(query)
        return "orchestral"

    def score(query, texts):
        pairs.append(query)
        return [1.0 if "Orchestral" in t else -1.0 for t in texts]

    monkeypatch.setattr(ds, "expand_query", rewrite)
    monkeypatch.setattr(ds, "encode_passages", encode)
    monkeypatch.setattr(ds, "encode_query", lambda _: [1.0])
    monkeypatch.setattr(ds, "score_pairs", score)
    rows, meta = ds.search_domain("symphonies", tier, recall, limit=8)
    assert meta["mode"] == meta["requested_mode"] == tier
    if tier == "deep":
        assert recalls == ["symphonies", "orchestral"] and rewrites == ["symphonies"]
        assert set(encoded) == {"Blue catalogue", "Orchestral study"}
        assert rows == [right.item, left.item] and meta["candidate_count"] == 2
        assert meta["query_expansion"]["status"] == "applied"
    else:
        assert recalls == ["symphonies"] and rewrites == []
        assert rows == [left.item] and "query_expansion" not in meta
    assert pairs == ([] if tier == "light" else ["symphonies"])


def test_bounded_fallback_lexical_search_and_offline_models(monkeypatch):
    queries = []
    record = candidate("1", "Radial motion")

    def recall(query, limit):
        queries.append(query)
        return [record] if "radial" in query and len(queries) > 1 else []

    def no_gemma(*args):
        raise ds.GemmaUnavailable("offline")

    def no_encoder(*args):
        raise ds.RagModelUnavailable("offline")

    monkeypatch.setattr(ds, "expand_query", no_gemma)
    monkeypatch.setattr(ds, "encode_passages", no_encoder)
    monkeypatch.setattr(ds, "score_pairs", lambda *args: pytest.fail("reranker should be skipped"))
    rows, meta = ds.search_domain("How to study radial motion?", "deep", recall, limit=4)
    assert rows == [record.item] and meta["candidate_count"] == 1
    assert meta["mode"] == "keyword" and meta["warning"] == "rag.model_unavailable"
    assert meta["query_expansion"]["status"] == "unavailable" and 1 < len(queries) <= 4


def test_fixed_candidate_window_pagination_and_exact_title(monkeypatch):
    records = [candidate(str(i), "Exact" if i == 30 else str(i)) for i in range(160)]
    monkeypatch.setattr(ds, "encode_passages", lambda texts: [[1.0] for _ in texts])
    monkeypatch.setattr(ds, "encode_query", lambda _: [1.0])
    pools = []

    def recall(query, limit):
        pools.append(limit)
        return records

    whole, meta = ds.search_domain("Exact", "light", recall, limit=200)
    page, _ = ds.search_domain("Exact", "light", recall, limit=3, offset=18)
    assert pools == [ds.DOMAIN_POOL_LIMIT] * 2
    assert len(whole) == meta["candidate_count"] == ds.DOMAIN_POOL_LIMIT
    assert whole[0] is records[30].item and page == whole[18:21]


def test_native_permission_errors_propagate():
    def denied(query, limit):
        raise PermissionError("denied")

    with pytest.raises(PermissionError):
        ds.search_domain("example", "deep", denied, limit=1)


def test_inconsistent_embedding_dimensions_propagate(monkeypatch):
    monkeypatch.setattr(ds, "encode_query", lambda _: [1.0])
    monkeypatch.setattr(ds, "encode_passages", lambda _: [[1.0, 2.0]])
    with pytest.raises(ValueError):
        ds.search_domain("x", "light", lambda *_: [candidate("1", "x")], limit=1)


def test_encoder_reports_native_inference_failure(monkeypatch):
    from types import SimpleNamespace

    from onnxruntime.capi.onnxruntime_pybind11_state import Fail

    from shiros import rag_model

    def fail(*args):
        raise Fail("backend error")

    tokens = SimpleNamespace(ids=[1])
    tokenizer = SimpleNamespace(
        token_to_id=lambda _: 1, encode=lambda *a, **kw: tokens,
        encode_batch=lambda *a, **kw: [tokens],
    )
    monkeypatch.setattr(rag_model, "_load", lambda _: (tokenizer, SimpleNamespace(run=fail)))
    with pytest.raises(ds.RagModelUnavailable, match="rag.encoder_failed"):
        rag_model.encode_query("example")
