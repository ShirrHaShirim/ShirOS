"""Evidence locators, scope isolation, and fresh edits through the retrieval service."""

from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Engine, text
from test_review_workflow import setup

from shiros import rag_retrieval as rag
from shiros.knowledge_base import KBRequest, KnowledgeBaseService
from shiros.rag_model import RagModelUnavailable


def test_reference_parser_and_query_terms() -> None:
    ident = uuid4()
    fingerprint = "f" * 32
    ref = rag.Candidate("knowledge", ident, 2, fingerprint, 15).ref(":a567")
    assert rag.parse_citation(ref) == ("knowledge", ident, 2, fingerprint, 15, "a", 567, 0)
    with pytest.raises(ValueError, match="invalid_citation"):
        rag.parse_citation(ref + "garbage")
    assert "对角" in rag.query_terms("用 König 作对角构造")
    assert "könig" in rag.query_terms("用 König 作对角构造")
    span = rag.with_span(ref, 30, 70)
    assert rag.parse_citation(rag.with_span(span, 40, 50))[-2:] == (40, 50)
    with pytest.raises(ValueError, match="invalid_span"):
        rag.with_span(span, 40, 71)


@pytest.mark.integration
def test_cold_deep_passage_and_contiguous_versioned_read(
    db_engine: Engine, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    _, foreign_scope = setup(db_engine, tmp_path)
    with db_engine.connect() as connection:
        owner = workflow.identity.current(connection)
    kb = KnowledgeBaseService(db_engine, owner, scope)
    proof = "离散稀疏矩阵奇异值"
    body = (
        "这里是前置材料，与主要证明分开叙述。\n" * 100
        + "\n:::proof\n"
        + proof
        + "采用极小极大原理给出上界。" * 80
        + "\n:::\n"
    )
    entry = kb.run("entry-save", KBRequest(request_id=uuid4(), title="分解练习", body=body))
    ident = UUID(entry["entry"]["id"])

    def no_weights(query: str) -> list[float]:
        raise RagModelUnavailable("test setup")

    monkeypatch.setattr(rag, "encode_query", no_weights)
    result = rag.search(db_engine, scope, proof, sources=["knowledge"], context_chars=64)
    assert result["mode"] == "keyword"
    assert result["warning"] == "rag.model_unavailable"
    assert result["index"]["knowledge"]["pending"] > 0
    (hit,) = result["results"]
    assert hit["id"] == str(ident)
    assert hit["end"] > 1000 and proof in hit["text"]
    assert hit["text"] == body[hit["start"] : hit["end"]] and len(hit["text"]) <= 64

    precise = rag.read(db_engine, scope, hit["citation"], before=0, after=0)["result"]
    assert precise["text"] == hit["text"]
    read = rag.read(db_engine, scope, hit["citation"], before=1, after=1, context_chars=211)
    excerpt = read["result"]
    assert excerpt["text"] == body[excerpt["start"] : excerpt["end"]]
    for direction in ("next", "previous"):
        page = rag.read(db_engine, scope, excerpt[direction + "_citation"], context_chars=19)[
            "result"
        ]
        assert page["text"] == body[page["start"] : page["end"]]
        assert len(page["text"]) == 19
        assert (
            page["start"] == excerpt["end"]
            if direction == "next"
            else page["end"] == excerpt["start"]
        )
    assert rag.read(db_engine, foreign_scope, hit["citation"])["result"] is None
    assert rag.read(db_engine, scope, hit["citation"], sources=["memory"])["result"] is None
    # Even an out-of-band edit keeping the integer revision invalidates a reference.
    with db_engine.begin() as c:
        c.execute(text("UPDATE kb_entries SET body='Edited passage' WHERE id=:id"), {"id": ident})
    assert rag.read(db_engine, scope, hit["citation"])["result"] is None
    assert (
        rag.search(db_engine, scope, proof, mode="keyword", sources=["knowledge"])["results"] == []
    )


@pytest.mark.integration
def test_vector_only_can_find_unshared_words_and_reject_stale_embeddings(
    db_engine: Engine, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from shiros import rag_index

    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        owner = workflow.identity.current(c)
    kb = KnowledgeBaseService(db_engine, owner, scope)
    cards = []
    for title, body in (("甲", "道路的逆是反向道路。"), ("乙", "紧致空间有有限子覆盖。")):
        row = kb.run("entry-save", KBRequest(request_id=uuid4(), title=title, body=body))
        cards.append(UUID(row["entry"]["id"]))

    def document_vectors(passages: list[str]) -> list[list[float]]:
        return [([1.0, 0.0] if "道路" in p else [0.0, 1.0]) + [0.0] * 382 for p in passages]

    monkeypatch.setattr(rag_index, "encode_passages", document_vectors)
    monkeypatch.setattr(rag, "encode_query", lambda q: [1.0] + [0.0] * 383)
    assert (
        rag_index.index_pending(db_engine, scope=scope, sources=["knowledge"])["passages_written"]
        == 2
    )
    opts = {"sources": ["knowledge"], "limit": 1}
    assert rag.search(db_engine, scope, "inverse path", mode="keyword", **opts)["results"] == []
    result = rag.search(db_engine, scope, "inverse path", mode="semantic", **opts)["results"][0]
    assert result["id"] == str(cards[0]) and result["semantic_score"] == pytest.approx(1)
    with db_engine.begin() as c:
        c.execute(text("UPDATE kb_entries SET deleted=true WHERE id=:id"), {"id": cards[0]})
    assert rag.read(db_engine, scope, result["citation"])["result"] is None
    remaining = rag.search(db_engine, scope, "inverse path", mode="semantic", **opts)["results"]
    assert [r["id"] for r in remaining] == [str(cards[1])]
