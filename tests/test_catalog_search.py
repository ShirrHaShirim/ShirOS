"""Ranked metadata lookup keeps scope, original projections and pageable literal tails."""

from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Engine
from test_memory_gateway import setup

from shiros import domain_search
from shiros.catalog_search import catalog_page
from shiros.file_library import FileLibrary, FileRequest
from shiros.knowledge_base import KBRequest, KnowledgeBaseService
from shiros.memory_gateway import MemoryGateway


@pytest.mark.integration
def test_archive_offsets_count_only_visible_literal_matches(db_engine, tmp_path, monkeypatch):
    from shiros import archive_search

    _, actor, scope = setup(db_engine, tmp_path)
    projection = """
        SELECT lpad(i::text,32,'0')::uuid AS id, 1 AS edition, 'sample' AS title,
               CASE WHEN i=97 THEN 'withheld' ELSE 'visible' END AS body
        FROM generate_series(1,100) i
    """
    monkeypatch.setattr(archive_search, "safe_document", lambda source, title, b: b == "visible")
    monkeypatch.setattr(domain_search, "encode_passages", lambda xs: [[1.0] for _ in xs])
    monkeypatch.setattr(domain_search, "encode_query", lambda q: [1.0])
    with db_engine.connect() as c:
        ids, total, _ = archive_search.ranked_page(
            c, actor, scope, "sample", "light", projection, "id", {}, 96, 3,
        )
    assert total == 99
    assert [str(i)[-2:] for i in ids] == ["98", "99", "00"]


def test_ranked_head_pages_into_full_exact_tail(monkeypatch):
    rows = [{"id": UUID(int=i), "title": "needle"} for i in range(1, 104)]

    def fetch(term, offset, limit, include, exclude):
        selected = [
            row for row in rows
            if (include is None or row["id"] in include) and row["id"] not in exclude
        ]
        return selected[offset:offset + limit], len(selected)

    monkeypatch.setattr(domain_search, "encode_passages", lambda xs: [[1.0] for _ in xs])
    monkeypatch.setattr(domain_search, "encode_query", lambda _: [1.0])
    page = catalog_page(
        "needle", "light", 94, 6, fetch, lambda r: (r["title"], ""), lambda: None
    )
    assert page["total"] == 103
    assert page["search_info"]["candidate_count"] == domain_search.DOMAIN_POOL_LIMIT
    assert page["items"] == rows[94:100]


@pytest.mark.integration
async def test_file_and_kb_mcp_catalog_search_keep_filters(db_engine: Engine, tmp_path: Path,
                                                           monkeypatch):
    _, actor, scope = setup(db_engine, tmp_path)
    gateway = MemoryGateway(db_engine, actor, scope, "chatgpt")
    library = FileLibrary(db_engine, actor, scope)
    kb = KnowledgeBaseService(db_engine, actor, scope)
    project = kb.run("project-save", KBRequest(name="catalog check", request_id=uuid4()))["project"]
    for name in ("alpha", "gamma"):
        library.run("upload", FileRequest(filename=name + ".md", data="eA=="))
        kb.run("entry-save", KBRequest(title=name, project_id=project["id"],
                                      kind="concept", body="synthetic", request_id=uuid4()))
    monkeypatch.setattr(domain_search, "expand_query", lambda _: "gamma")
    monkeypatch.setattr(domain_search, "encode_passages", lambda xs: [[1.0] for _ in xs])
    monkeypatch.setattr(domain_search, "encode_query", lambda _: [1.0])
    monkeypatch.setattr(domain_search, "score_pairs", lambda q, xs: [1.0 for _ in xs])

    files = await gateway.list_files("alpha")
    assert files["search"] and files["search_info"]["mode"] == "deep"
    assert {r["filename"] for r in files["items"]} == {"alpha.md", "gamma.md"}
    assert all("content" not in r for r in files["items"])
    for action, filters in (("entries", {"project_id": project["id"], "kind": "concept"}),
                            ("search-link-targets", {"target_kind": "file"})):
        found = await gateway.kb(action, {"query": "alpha", **filters})
        assert found["total"] == 2
        assert found["search_info"]["query_expansion"]["status"] == "applied"
        mid = await gateway.kb(action, {"query": "alpha", "mode": "medium", **filters})
        assert mid["total"] == 1 and mid["search_info"]["mode"] == "medium"
        assert "query_expansion" not in mid["search_info"]
    assert not (await gateway.kb("entries", {
        "query": "alpha", "project_id": str(uuid4()), "mode": "deep",
    }))["items"]
