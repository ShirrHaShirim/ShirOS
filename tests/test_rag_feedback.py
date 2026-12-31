"""Visibility, edition checks and rank-slot stability of optional title feedback."""
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import OperationalError
from test_review_workflow import setup

from shiros import rag_feedback as feedback
from shiros import rag_retrieval as rag
from shiros.knowledge_base import KBRequest, KnowledgeBaseService
from shiros.rag_index import visible_documents_sql
from shiros.rag_model import RagModelUnavailable


@pytest.mark.parametrize("tie", [False, True])
def test_mixed_order_preserves_memory_keys_and_tail(tie: bool) -> None:
    def item(n: int, source: str) -> rag.Candidate:
        return rag.Candidate(source, UUID(int=n), 3, "a" * 32, n % 3)

    slots = [item(n, "memory" if n % 4 == 0 else "knowledge") for n in range(20)]
    original = {key: (1 if tie else 1 / n) for n, key in enumerate(slots, 1)}
    slots = rag._ordered(original)
    knowledge = [k for k in reversed(slots) if k.source == "knowledge"]
    extra = item(100, "knowledge")
    merged = feedback._merge_slots(slots, knowledge + [extra])
    scores = feedback._slot_scores(slots, merged, original)
    assert rag._ordered(scores) == merged
    assert merged[-1] == extra and len(merged) == 21
    for n, old in enumerate(slots):
        if old.source == "memory":
            assert merged[n] == old
            assert scores[old] == pytest.approx(original[old], abs=1e-14)


def test_catalogue_query_failure_keeps_first_stage(monkeypatch: pytest.MonkeyPatch) -> None:
    engine = create_engine("sqlite://")
    ident = uuid4()
    key = rag.Candidate("knowledge", ident, 1, "f" * 32, 0)
    scores, logits = {key: 2.0}, {key: 3.0}

    def unavailable() -> None:
        raise OperationalError("test", {}, OSError("unavailable"))

    monkeypatch.setattr(engine, "connect", unavailable)
    docs = {(key.source, ident, key.revision, key.fingerprint): object()}
    checked = feedback.title_feedback(engine, uuid4(), "定义", docs, scores, logits)
    assert checked == (scores, logits)


@pytest.mark.integration
def test_title_aliases_scope_duplicates_and_seed_revocation(
    db_engine: Engine, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    other_workflow, foreign = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        owner = workflow.identity.current(c)
        foreign_owner = other_workflow.identity.current(c)
    kb = KnowledgeBaseService(db_engine, owner, scope)
    other = KnowledgeBaseService(db_engine, foreign_owner, foreign)

    def save(service: KnowledgeBaseService, name: str, alias: str = "") -> UUID:
        result = service.run(
            "entry-save",
            KBRequest(request_id=uuid4(), title=name, english_name=alias, body=name),
        )
        return UUID(result["entry"]["id"])

    seed_id = save(kb, "Término、歧义词、跨域词和已撤销词的比较")
    wanted = save(kb, "本地定义（Término）")
    save(kb, "定义甲", "歧义词")
    save(kb, "定义乙", "歧义词")
    save(other, "跨域词")
    explicit_id = save(kb, "多项式环")
    gone = save(kb, "已撤销词")
    live = visible_documents_sql(("knowledge",))
    with db_engine.begin() as c:
        c.execute(text("UPDATE kb_entries SET deleted=true WHERE id=:id"), {"id": gone})
        docs = rag._load_documents(c, live, scope, {seed_id})
        seed = next(iter(docs.values()))
        suggestions = feedback._suggest(c, scope, [seed], live)
        assert suggestions == [(wanted, 1)]
        suggestions = feedback._suggest(c, scope, [seed], live, ("多项式环", "跨域词", "歧义词"))
        assert (explicit_id, 1) in suggestions and len(suggestions) == 2
    key = rag.Candidate("knowledge", seed_id, seed.revision, seed.fingerprint, 0)
    scores, logits = {key: 1.2}, {key: 4.0}

    def unavailable(query: str, texts: list[str]) -> list[float]:
        raise RagModelUnavailable("test")

    monkeypatch.setattr(feedback, "score_pairs", unavailable)
    checked = feedback.title_feedback(db_engine, scope, "定义", docs, scores, logits)
    assert checked == (scores, logits)
    assert len(docs) == 1
    with db_engine.begin() as c:
        c.execute(text("UPDATE kb_entries SET body='changed' WHERE id=:id"), {"id": seed_id})
    monkeypatch.setattr(feedback, "_suggest", lambda *a: pytest.fail("obsolete seed used"))
    checked = feedback.title_feedback(db_engine, scope, "定义", docs, scores, logits)
    assert checked == (scores, logits)
