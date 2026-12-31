"""ShirCode evidence uses live projections, source grants, and no chat/remote model."""

import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import MagicMock, Mock
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Engine, text
from test_review_workflow import setup

from shiros import rag_domains as domains
from shiros import rag_retrieval as rag
from shiros import shircode_evidence as tools
from shiros.ai_models import Runtime
from shiros.identity import DatabasePermissions
from shiros.knowledge_base import KBRequest, KnowledgeBaseService


def _row() -> SimpleNamespace:
    return SimpleNamespace(
        id=uuid4(),
        title="独立测试",
        revision=3,
        fingerprint="a" * 32,
        kind="note",
        body="序文𠮷" * 800 + "PineBeacon" + "后文" * 1400,
    )


def test_fail_closed_without_approved_sources() -> None:
    engine = Mock(spec=Engine)
    actor, scope = uuid4(), uuid4()
    assert tools.search(engine, actor, scope, [], "unused") == []
    with pytest.raises(ValueError, match="invalid sources"):
        tools.search(engine, actor, scope, ["unknown"], "unused")
    with pytest.raises(PermissionError):
        tools.read(engine, actor, scope, ["music"], {"source": "art"})
    with pytest.raises(ValueError, match="invalid limit"):
        tools.search(engine, actor, scope, ["music"], "unused", limit=21)
    engine.connect.assert_not_called()


def test_local_source_gate_edition_filter_and_verified_offsets(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    row = _row()
    actor, scope = uuid4(), uuid4()
    engine = MagicMock(spec=Engine)
    grants = []
    monkeypatch.setattr(
        DatabasePermissions,
        "require",
        lambda self, a, s, action: grants.append((a, s, action)),
    )
    hit = domains.hit("diary", row)
    search_row = {**hit, "lexical_score": 2}

    def retrieve(
        e: Engine, space: UUID, q: str, sources: list[str], mode: str, **opts: Any
    ) -> dict[str, Any]:
        assert e is engine and space == scope and mode == "light"
        assert sources == ["diary"] and q == "pinebeacon"
        assert opts == {"limit": 5, "background_index": False}
        return {
            "results": [
                dict(search_row, source="finance"),
                dict(search_row, revision=4),
                dict(search_row, title="stale title"),
                dict(search_row, text="forged"),
                dict(search_row, fingerprint="b" * 32),
                search_row,
            ],
            "evidence": {"status": "matched"},
            "trace": {
                "ms": 4,
                "channels": {"diary": {"count": 6, "text": "private"}},
                "warnings": ["diary.vector_unavailable"],
                "query": "private",
            },
        }

    def visible(e: Engine, space: UUID, source: str, ids: list[str]) -> dict[str, SimpleNamespace]:
        assert e is engine and space == scope and source == "diary"
        assert set(ids) == {str(row.id)}
        return {str(row.id): row}

    monkeypatch.setattr(tools, "combined", retrieve)
    monkeypatch.setattr(domains, "read_docs", visible)
    trace: dict[str, Any] = {}
    (ref,) = tools.search(engine, actor, scope, ["diary", "diary"], "pinebeacon", trace=trace)
    assert trace == {
        "ms": 4,
        "channels": {"diary": {"count": 6}},
        "warnings": ["diary.vector_unavailable", "evidence.stale"],
    }
    assert ref["anchor"] == row.body.index("PineBeacon")
    assert ref["n"] == 1 and ref["text"] == row.body[ref["start"] : ref["end"]]
    assert len(ref["text"]) <= 1200 and ref["text"].count("PineBeacon") == 1
    assert json.loads(json.dumps(ref)) == ref
    copied = tools.read(engine, actor, scope, ["diary"], dict(ref, text="forged"), limit=80)
    assert copied["text"] == row.body[copied["start"] : copied["end"]]
    assert len(copied["text"]) == 80 and "PineBeacon" in copied["text"]
    assert grants == [(actor, scope, "read")] * 4
    with pytest.raises(ValueError, match="stale_anchor"):
        tools.read(engine, actor, scope, ["diary"], dict(ref, anchor=len(row.body)))
    for stale in (
        dict(ref, revision=5),
        dict(ref, fingerprint="b" * 32),
        dict(ref, revision=None, fingerprint=""),
    ):
        with pytest.raises(ValueError, match="stale citation"):
            tools.read(engine, actor, scope, ["diary"], stale)
    monkeypatch.setattr(domains, "read_docs", lambda *args: {})
    assert tools.search(engine, actor, scope, ["diary"], "pinebeacon") == []
    with pytest.raises(ValueError, match="stale citation"):
        tools.read(engine, actor, scope, ["diary"], ref)


def test_insufficient_recall_does_not_serialize_candidates(monkeypatch: pytest.MonkeyPatch) -> None:
    engine = MagicMock(spec=Engine)
    monkeypatch.setattr(DatabasePermissions, "require", lambda *args: None)
    monkeypatch.setattr(
        tools,
        "combined",
        lambda *args, **kwargs: {"evidence": {"status": "insufficient"}, "results": [{}]},
    )
    assert tools.search(engine, uuid4(), uuid4(), ["memory"], "query") == []


def test_revocation_during_read_blocks_delivery(monkeypatch: pytest.MonkeyPatch) -> None:
    engine = MagicMock(spec=Engine)
    row = _row()
    auth = Mock(side_effect=[None, PermissionError("revoked")])
    monkeypatch.setattr(DatabasePermissions, "require", auth)
    monkeypatch.setattr(domains, "read_docs", lambda *args: {str(row.id): row})
    with pytest.raises(PermissionError, match="revoked"):
        tools.read(engine, uuid4(), uuid4(), ["diary"], domains.hit("diary", row))


@pytest.mark.integration
def test_live_retrieval_is_read_only_and_scope_bound(
    db_engine: Engine, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as conn:
        actor = workflow.identity.current(conn)
    kb = KnowledgeBaseService(db_engine, actor, scope)
    row = _row()
    saved = kb.run("entry-save", KBRequest(request_id=uuid4(), title=row.title, body=row.body))
    ident = UUID(saved["entry"]["id"])

    def forbidden(*args: Any, **kwargs: Any) -> None:
        raise AssertionError("Read-only tools must not invoke a model API or schedule writes")

    monkeypatch.setattr(rag, "encode_query", lambda _: [1.0] + [0.0] * 383)
    monkeypatch.setattr(rag, "_index_in_background", forbidden)
    monkeypatch.setattr(Runtime, "_request", forbidden)
    with pytest.raises(PermissionError):
        tools.search(db_engine, actor, uuid4(), ["knowledge"], "PineBeacon")
    trace: dict[str, Any] = {}
    refs = tools.search(db_engine, actor, scope, ["knowledge"], "PineBeacon", trace=trace)
    assert trace["channels"]["primary"]["actual_mode"] == "keyword"
    assert "passages.index_pending" in trace["warnings"]
    assert "PineBeacon" not in json.dumps(trace)
    (ref,) = refs
    assert ref["id"] == str(ident) and "PineBeacon" in ref["text"]
    actual = tools.read(db_engine, actor, scope, ["knowledge"], ref)
    assert actual["text"] == row.body[actual["start"] : actual["end"]]
    with pytest.raises(PermissionError):
        tools.read(db_engine, uuid4(), scope, ["knowledge"], ref)
    with db_engine.begin() as c:
        c.execute(
            text("UPDATE kb_entries SET body=body || 'extra text' WHERE id=:id"),
            {"id": ident},
        )
    with pytest.raises(ValueError, match="stale citation"):
        tools.read(db_engine, actor, scope, ["knowledge"], ref)
