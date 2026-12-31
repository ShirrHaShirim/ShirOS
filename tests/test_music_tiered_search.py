"""The Music MCP search uses the same object and relation filters in every branch."""

import asyncio
from pathlib import Path
from uuid import UUID

import pytest
from sqlalchemy import Engine
from test_music import run, service

from shiros import domain_search
from shiros.domains.music import MusicQueryRequest
from shiros.domains.music_ranked_search import ranked_catalog
from shiros.memory_gateway import MemoryGateway


def test_ranked_catalog_preserves_the_native_tail_and_direct_names(monkeypatch):
    items = [{"id": str(UUID(int=i + 1)), "title": f"Book {i}", "kind": "work"} for i in range(110)]
    items[1]["title"] = "Book"

    def native(value):
        assert value.person_id == UUID(int=1)
        rows = items if value.query == "Book" else list(reversed(items))
        return {
            "items": rows[value.offset : value.offset + value.limit],
            "total": len(items),
            "offset": value.offset,
        }

    def rank(query, mode, recall, *, limit):
        initial = recall(query, limit)
        assert set(x.identity for x in recall("rewrite", limit)) <= set(x.identity for x in initial)
        return [x.item for x in reversed(initial)], {"mode": mode}

    from shiros.domains import music_ranked_search

    monkeypatch.setattr(music_ranked_search, "search_domain", rank)
    first = MusicQueryRequest(query="Book", kind="work", person_id=UUID(int=1), limit=100)
    page = ranked_catalog(native, first)
    assert page["items"][0] == items[1]
    other = ranked_catalog(native, first.model_copy(update={"offset": 100}))
    assert page["total"] == other["total"] == len(items)
    assert other["items"] == items[100:]
    assert len({x["id"] for x in page["items"] + other["items"]}) == len(items)


@pytest.mark.integration
def test_music_mcp_queries_rank_only_permitted_local_identities(
    db_engine: Engine,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    first = service(db_engine, tmp_path)
    other = service(db_engine, tmp_path / "other")
    person = run(first, "save", object={"kind": "person", "title": "Cobalt Player"})["item"]
    run(first, "save", object={"kind": "work", "title": "Cobalt Work"})
    run(other, "save", object={"kind": "person", "title": "Cobalt Player"})
    gateway = MemoryGateway(db_engine, first.actor, first.scope, "synthetic")
    expansions = []

    def expand(query):
        expansions.append(query)
        return "Cobalt"

    monkeypatch.setattr(domain_search, "expand_query", expand)
    monkeypatch.setattr(domain_search, "encode_passages", lambda docs: [[1.0] for _ in docs])
    monkeypatch.setattr(domain_search, "encode_query", lambda q: [1.0])
    monkeypatch.setattr(domain_search, "score_pairs", lambda q, docs: [1.0] * len(docs))
    for action in ("list", "relation-options"):
        for mode in ("light", "medium", "deep"):
            q = "indirect airborne clue" if mode == "deep" else "Cobalt"
            payload = {"kind": "person", "query": q, "mode": mode}
            data = asyncio.run(gateway.music_query(action, payload))
            assert [str(item["id"]) for item in data["items"]] == [str(person["id"])]
            assert data["search"]["mode"] == mode
            assert data["total"] == 1
    assert expansions == ["indirect airborne clue"] * 2
    explicit = asyncio.run(
        gateway.music_query(
            "list",
            {"kind": "person", "query": "Cobalt", "sort": "title_asc"},
        )
    )
    assert [str(item["id"]) for item in explicit["items"]] == [str(person["id"])]
    assert len(expansions) == 2
    aliased = run(
        first, "save", object={"kind": "person", "title": "Named performer", "aliases": ["Cobalt"]}
    )["item"]
    for action in ("list", "relation-options"):
        found = asyncio.run(
            gateway.music_query(
                action, {"kind": "person", "query": "Cobalt", "mode": "medium", "limit": 1}
            )
        )
        assert found["total"] == 2 and str(found["items"][0]["id"]) == str(aliased["id"])
