"""Passage revisions stay current across retries, edits, hidden projects and revocation."""

from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import Engine, text
from test_candidate_submission import actor
from test_memory_mutations import approved_memory

from shiros import rag_index
from shiros.memory_mutations import delete_memory, edit_memory


def test_index_rejects_unreviewable_memory_text_and_titles() -> None:
    assert rag_index.safe_document("memory", "Comet", "General information")
    assert not rag_index.safe_document("memory", "Comet", "password=hunter2")
    assert not rag_index.safe_document("memory", "password=hunter2", "General information")


@pytest.fixture
def local_vectors(monkeypatch):
    # The fixture exercises database ordering/consistency independently of model installation.
    monkeypatch.setattr(
        rag_index, "encode_passages", lambda pieces: [[1.0] + [0.0] * 383 for _ in pieces]
    )


@pytest.mark.integration
def test_revised_and_revoked_memory_never_counts_as_current(
    db_engine: Engine, tmp_path: Path, local_vectors
) -> None:
    scope = uuid4()
    _, ident = approved_memory(db_engine, scope, tmp_path)
    owner = actor(db_engine, scope, "owner")
    options = {"scope": scope, "sources": ["memory"]}
    assert rag_index.index_pending(db_engine, **options)["documents_processed"] == 1
    assert rag_index.index_status(db_engine, **options)["memory"]["indexed"] == 1
    edit_memory(db_engine, owner, scope, ident, 1, "A revised synthetic passage.", uuid4())
    assert rag_index.index_status(db_engine, **options)["memory"]["pending"] == 1
    rag_index.index_pending(db_engine, **options)
    with db_engine.connect() as c:
        data = c.execute(
            text("SELECT revision, passage_text FROM rag_passages WHERE document_id=:id"),
            {"id": ident},
        ).one()
        assert data == (2, "A revised synthetic passage.")
    assert rag_index.index_pending(db_engine, **options)["documents_processed"] == 0
    delete_memory(db_engine, owner, scope, ident, 2)
    assert rag_index.index_status(db_engine, **options)["memory"]["current"] == 0
    assert rag_index.index_pending(db_engine, **options)["obsolete_removed"] == 0
    with db_engine.connect() as c:
        assert not c.scalar(text("SELECT 1 FROM rag_passages WHERE document_id=:id"), {"id": ident})


@pytest.mark.integration
def test_index_failure_and_edits_preserve_atomic_replacement(
    db_engine: Engine, monkeypatch, local_vectors
) -> None:
    scope, entry, project = uuid4(), uuid4(), uuid4()
    owner = actor(db_engine, scope, "owner")
    opts = {"scope": scope, "sources": ("knowledge",)}
    params = {"id": entry, "p": project, "owner": owner, "scope": scope}
    with db_engine.begin() as c:
        c.execute(
            text(
                "INSERT INTO kb_projects(id,scope_id,name,created_by,updated_by) "
                "VALUES (:p,:scope,'Project',:owner,:owner)"
            ),
            params,
        )
        c.execute(
            text(
                "INSERT INTO kb_entries(id,scope_id,project_id,title,kind,body,"
                "created_by,updated_by) "
                "VALUES (:id,:scope,:p,'A card','definition','Original.',:owner,:owner)"
            ),
            params,
        )
    assert rag_index.index_pending(db_engine, **opts)["documents_processed"] == 1
    assert (
        rag_index.index_status(db_engine, scope=uuid4(), sources=("knowledge",))["knowledge"][
            "current"
        ]
        == 0
    )
    with db_engine.begin() as c:
        c.execute(text("UPDATE kb_entries SET body='Updated.' WHERE id=:id"), params)
    assert rag_index.index_status(db_engine, **opts)["knowledge"]["pending"] == 1
    with monkeypatch.context() as nested:
        nested.setattr(rag_index, "encode_passages", lambda pieces: [])
        with pytest.raises(ValueError, match="invalid_embedding_count"):
            rag_index.index_pending(db_engine, **opts)
    with db_engine.connect() as c:
        assert (
            c.scalar(text("SELECT passage_text FROM rag_passages WHERE document_id=:id"), params)
            is None
        )
    assert rag_index.index_pending(db_engine, **opts)["passages_written"] == 1
    with db_engine.begin() as c:
        c.execute(text("UPDATE kb_projects SET deleted=true WHERE id=:p"), params)
    assert rag_index.index_status(db_engine, **opts)["knowledge"]["current"] == 0
    with db_engine.connect() as c:
        assert not c.scalar(text("SELECT 1 FROM rag_passages WHERE document_id=:id"), params)
    assert rag_index.index_pending(db_engine, **opts)["obsolete_removed"] == 0


@pytest.mark.integration
def test_lean_and_summary_are_citable_after_the_unmodified_body(
    db_engine: Engine, local_vectors
) -> None:
    scope, entry = uuid4(), uuid4()
    owner = actor(db_engine, scope, "owner")
    params = {"scope": scope, "id": entry, "owner": owner}
    opts = {"scope": scope, "sources": ("knowledge",)}
    visible = rag_index.visible_documents_sql(("knowledge",))
    with db_engine.begin() as c:
        c.execute(
            text(
                "INSERT INTO kb_entries(id,scope_id,title,kind,body,summary,lean_code,"
                "created_by,updated_by) VALUES (:id,:scope,'Equality','definition','text',"
                "'abstract','example : True := True.intro',:owner,:owner)"
            ),
            params,
        )
        original = c.execute(text(visible), params).mappings().one()
        assert original["body"] == (
            "text\n\n## 摘要\n\nabstract\n\n## Lean 4\n\nexample : True := True.intro"
        )
    rag_index.index_pending(db_engine, **opts)
    with db_engine.begin() as c:
        c.execute(
            text("UPDATE kb_entries SET lean_code='example : 1 = 1 := rfl' WHERE id=:id"), params
        )
        changed = c.execute(text(visible), params).mappings().one()
        assert changed["revision"] == original["revision"]
        assert changed["fingerprint"] != original["fingerprint"]
    assert rag_index.index_status(db_engine, **opts)["knowledge"]["pending"] == 1
    rag_index.index_pending(db_engine, **opts)
    with db_engine.begin() as c:
        c.execute(text("UPDATE kb_entries SET summary='text' WHERE id=:id"), params)
        deduped = c.execute(text(visible), params).mappings().one()
        assert "## 摘要" not in deduped["body"]
        assert deduped["fingerprint"] != changed["fingerprint"]
    assert rag_index.index_status(db_engine, **opts)["knowledge"]["pending"] == 1


@pytest.mark.integration
def test_document_hidden_during_encoding_is_never_published(
    db_engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    scope, entry = uuid4(), uuid4()
    owner = actor(db_engine, scope, "owner")
    opts = {"scope": scope, "sources": ("knowledge",)}
    params = {"id": entry, "scope": scope, "owner": owner}
    with db_engine.begin() as c:
        c.execute(
            text(
                "INSERT INTO kb_entries(id,scope_id,title,kind,body,created_by,updated_by)"
                " VALUES (:id,:scope,'Live','definition','Initial.',:owner,:owner)"
            ),
            params,
        )

    def concurrent_hide(inputs: list[str]) -> list[list[float]]:
        assert rag_index.index_pending(db_engine, **opts)["busy"]
        with db_engine.begin() as c:
            c.execute(text("UPDATE kb_entries SET deleted=true WHERE id=:id"), params)
        return [[1.0] + [0.0] * 383 for _ in inputs]

    monkeypatch.setattr(rag_index, "encode_passages", concurrent_hide)
    assert rag_index.index_pending(db_engine, **opts)["documents_processed"] == 0
    with db_engine.connect() as c:
        assert not c.scalar(text("SELECT 1 FROM rag_documents WHERE document_id=:id"), params)
