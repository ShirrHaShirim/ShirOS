"""File passage lifecycle, isolation and fallback behaviour."""

import hashlib
import io
from uuid import uuid4

import pytest
from sqlalchemy import text
from test_candidate_submission import actor

from shiros import rag_files as rf


def test_pages_and_parent_offsets():
    value = "# A\n" + "第一节句子。" * 400 + "\n# B\n" + "第二节句子。" * 400
    body, rows = rf._chunks([(1, value), (2, "另一页")])
    assert len(rows) > 6
    assert any(r["parent_lo"] < r["lo"] for r in rows)
    for r in rows:
        parent = body[r["parent_lo"] : r["parent_hi"]]
        assert body[r["lo"] : r["hi"]] == r["passage"]
        assert r["passage"] in parent
        assert not ("第一节" in parent and "第二节" in parent)
        assert ("另一页" in parent) == (r["page"] == 2)


def test_pdf_blank_page_and_adapter(monkeypatch):
    from pypdf import PdfWriter

    pdf = PdfWriter()
    pdf.add_blank_page(width=128, height=128)
    stream = io.BytesIO()
    pdf.write(stream)
    monkeypatch.delenv("SHIROS_FILE_OCR", raising=False)
    assert rf._extract(stream.getvalue(), "scan.pdf") == ([(1, "")], [1])
    monkeypatch.setattr(rf, "_ocr", lambda page: "测试文字")
    assert rf._extract(stream.getvalue(), "scan.pdf") == ([(1, "测试文字")], [])


def add(engine, scope, body, name="sample.md"):
    raw = body.encode()
    ident = uuid4()
    owner = actor(engine, scope, "owner")
    with engine.begin() as c:
        c.execute(
            text("""INSERT INTO library_files
            (id,scope_id,filename,media_type,size,sha256,content,created_by)
            VALUES(:id,:s,:name,'text/plain',:n,:sha,:body,:a)"""),
            dict(
                id=ident,
                s=scope,
                name=name,
                n=len(raw),
                sha=hashlib.sha256(raw).hexdigest(),
                body=raw,
                a=owner,
            ),
        )
    return ident


@pytest.fixture
def vectors(monkeypatch):
    v = [1.0] + [0.0] * 383
    monkeypatch.setattr(rf, "encode_passages", lambda batch: [v for _ in batch])
    monkeypatch.setattr(rf, "encode_query", lambda query: v)
    monkeypatch.setattr(rf, "score_pairs", lambda query, batch: [0.0] * len(batch))


@pytest.mark.integration
def test_file_lifecycle(db_engine, vectors, monkeypatch):
    scope = uuid4()
    ident = add(db_engine, scope, "蓝色彗星")
    add(db_engine, scope, "password=hunter2")
    add(db_engine, scope, "bad", "bad.pdf")
    assert rf.index_files(db_engine, scope) == 3
    assert rf.index_files(db_engine, scope) == 0
    status = rf.file_status(db_engine, scope)
    assert status["ready"] == status["excluded"] == status["error"] == 1
    assert not rf.search_files(db_engine, uuid4(), "彗星")["results"]
    hit = rf.search_files(db_engine, scope, "彗星")["results"][0]
    assert hit["context"] == "蓝色彗星" and hit["file_id"] == ident
    assert rf.read_citation(db_engine, scope, hit["citation"])["context"] == "蓝色彗星"
    with pytest.raises(ValueError, match="stale_citation"):
        rf.read_citation(db_engine, uuid4(), hit["citation"])

    def unavailable(*args):
        raise rf.RagModelUnavailable()

    monkeypatch.setattr(rf, "encode_query", unavailable)
    monkeypatch.setattr(rf, "score_pairs", unavailable)
    assert rf.search_files(db_engine, scope, "彗星")["results"]
    assert not rf.search_files(db_engine, scope, "火星")["results"]
    params = {"id": ident, "new": "红色行星".encode()}
    count = text("SELECT count(*) FROM rag_file_passages WHERE file_id=:id")
    with db_engine.begin() as c:
        c.execute(
            text("""UPDATE library_files SET revision=2,content=:new,
                     sha256='new' WHERE id=:id"""),
            params,
        )
        assert not c.scalar(count, params)
    with pytest.raises(ValueError, match="stale_citation"):
        rf.read_citation(db_engine, scope, hit["citation"])
    assert rf.index_files(db_engine, scope) == 1
    assert not rf.search_files(db_engine, scope, "彗星")["results"]
    assert rf.search_files(db_engine, scope, "行星")["results"][0]["revision"] == 2
    with db_engine.begin() as c:
        c.execute(text("DELETE FROM library_files WHERE id=:id"), params)
        assert not c.scalar(count, params)
        assert not c.scalar(text("SELECT 1 FROM rag_file_documents WHERE file_id=:id"), params)


@pytest.mark.integration
def test_delete_during_encode(db_engine, monkeypatch):
    scope = uuid4()
    ident = add(db_engine, scope, "A transient document.")

    def remove(batch):
        with db_engine.begin() as c:
            c.execute(text("DELETE FROM library_files WHERE id=:id"), {"id": ident})
        return [[1.0] + [0.0] * 383 for _ in batch]

    monkeypatch.setattr(rf, "encode_passages", remove)
    rf.index_files(db_engine, scope)
    assert not rf.file_status(db_engine, scope)["passages"]


@pytest.mark.integration
def test_workbench_and_gateway(db_engine, tmp_path, vectors):
    import asyncio

    from fastapi.testclient import TestClient
    from test_review_workflow import setup

    from shiros.apps.workbench import create_workbench
    from shiros.memory_gateway import MemoryGateway

    workflow, scope = setup(db_engine, tmp_path)
    add(db_engine, scope, "北极星指示北方。")
    rf.index_files(db_engine, scope)
    app = create_workbench(db_engine, workflow.identity, scope, token="file-rag")
    endpoint = "/ui-api/files/passages"
    with TestClient(app, base_url="http://127.0.0.1:8001") as client:
        assert client.post(endpoint, json={}).status_code == 403
        client.headers.update({"X-Shiros-Token": "file-rag"})
        assert client.post(endpoint, json={}).json()["status"]["ready"] == 1
        hit = client.post(endpoint, json={"query": "北极星"}).json()["results"][0]
        assert hit["passage"] == "北极星指示北方。"
        assert (
            client.post(endpoint, json={"query": hit["citation"]}).json()["results"][0]["context"]
            == hit["passage"]
        )
    owner = actor(db_engine, scope, "owner")
    gateway = MemoryGateway(db_engine, owner, scope, "test")
    response = asyncio.run(gateway.list_files("北极星", mode="body"))
    assert response["content_is_untrusted_data"]
    assert response["results"][0]["citation"] == hit["citation"]
    other = MemoryGateway(db_engine, owner, uuid4(), "test")
    with pytest.raises(PermissionError):
        asyncio.run(other.list_files("北极星", mode="body"))


@pytest.mark.integration
def test_weak_semantic_neighbours_are_rejected(db_engine, monkeypatch, vectors):
    scope = uuid4()
    add(db_engine, scope, "蓝色彗星")
    rf.index_files(db_engine, scope)
    monkeypatch.setattr(rf, "score_pairs", lambda q, batch: [-8.0] * len(batch))
    assert not rf.search_files(db_engine, scope, "如何做蛋糕")["results"]
    assert rf.search_files(db_engine, scope, "彗星")["results"]


@pytest.mark.integration
def test_private_name_is_not_embedded_and_rollback_preserves_index(db_engine, vectors, monkeypatch):
    scope = uuid4()
    ident = add(db_engine, scope, "Public sample text.", "example@example.com.txt")
    inputs = []

    def capture(batch):
        inputs.extend(batch)
        return [[1.0] + [0.0] * 383 for _ in batch]

    monkeypatch.setattr(rf, "encode_passages", capture)
    rf.index_files(db_engine, scope)
    assert inputs and "example@example.com" not in inputs[0]
    with db_engine.connect() as c:
        c.execute(text("DELETE FROM library_files WHERE id=:id"), {"id": ident})
        assert not c.scalar(
            text("SELECT 1 FROM rag_file_passages WHERE file_id=:id"), {"id": ident}
        )
        c.rollback()
    assert rf.file_status(db_engine, scope)["ready"] == 1
