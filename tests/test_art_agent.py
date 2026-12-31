"""Scoped external agents cannot bypass authority, revisions or merge evidence."""

from pathlib import Path

import pytest
from sqlalchemy import Engine, text
from test_art_objects import services
from test_client_music_capability import client

from shiros.domains.art_agent import AgentRequest, ArtAgentService
from shiros.memory_bridge import music_access
from shiros.memory_gateway import MemoryGateway


def run(s, action, domain="painting", work=None, fields=None, **extra):
    return s.run(
        action,
        AgentRequest(
            domain=domain,
            id=work["id"] if work else None,
            revision=work["revision"] if work else None,
            fields=(
                {"language": "en", **(fields or {})}
                if domain == "literature" and action == "create"
                else fields or {}
            ),
            **extra,
        ),
    )


def make(s, domain="painting", **fields):
    return run(
        s,
        "create",
        domain=domain,
        fields={
            "title": "Synthetic art",
            "form": {
                "painting": "oil",
                "photography": "documentary",
                "sculpture": "round",
                "architecture": "residential",
                "stage": "play",
                "film": "feature",
                "literature": "novel",
            }[domain],
            **fields,
        },
    )["item"]


@pytest.mark.integration
@pytest.mark.asyncio
async def test_agent_capability_is_separate_scoped_and_revocable(db_engine: Engine, tmp_path: Path):
    workflow, owner = services(db_engine, tmp_path)
    profile = client(db_engine, owner.scope)
    gateway = MemoryGateway(db_engine, profile.actor, profile.scope, "chatgpt")
    assert not gateway.status()["art_write"]
    payload = {"domain": "film", "fields": {"title": "Synthetic film", "form": "feature"}}
    with pytest.raises(PermissionError):
        await gateway.art_mutate("create", payload)
    music_access(db_engine, workflow.identity, profile, enabled=True)
    with pytest.raises(PermissionError):
        await gateway.art_mutate("create", payload)
    music_access(db_engine, workflow.identity, profile, enabled=True, capability="art_write")
    assert gateway.status()["art_write"]
    film = (await gateway.art_mutate("create", payload))["item"]
    patch = {
        "domain": "film",
        "id": film["id"],
        "revision": film["revision"],
        "fields": {"summary": "A summary"},
    }
    changed = (await gateway.art_mutate("update", patch))["item"]
    assert changed["title"] == film["title"] and changed["form"] == "feature"
    with pytest.raises(ValueError):
        await gateway.art_mutate("update", patch)
    with pytest.raises(ValueError):
        await gateway.art_mutate("update", {**patch, "fields": {"scope_id": str(profile.scope)}})
    with pytest.raises(ValueError):
        await gateway.art_mutate(
            "update",
            {
                **patch,
                "revision": changed["revision"],
                "fields": {"video_sources": [{"type": "local", "address": "C:/private.mp4"}]},
            },
        )
    _, other = services(db_engine, tmp_path / "other")
    outsider = ArtAgentService(db_engine, other.actor, other.scope)
    with pytest.raises(ValueError):
        run(outsider, "detail", domain="film", work=changed)
    music_access(db_engine, workflow.identity, profile, enabled=False, capability="art_write")
    assert gateway.status()["music_write"] and not gateway.status()["art_write"]
    with pytest.raises(PermissionError):
        await gateway.art_mutate("create", payload)


@pytest.mark.integration
def test_art_ranked_list_keeps_domain_filters_and_explicit_sort(db_engine, tmp_path, monkeypatch):
    from shiros import domain_search

    _, owner = services(db_engine, tmp_path)
    art = ArtAgentService(db_engine, owner.actor, owner.scope)
    correct = make(art, title="Estuary", personal_notes="Private art note")
    make(art, domain="film", title="Estuary")
    monkeypatch.setattr(domain_search, "expand_query", lambda _: "Estuary")
    observed = []

    def encode(texts):
        observed.extend(texts)
        return [[1.0] for _ in texts]

    monkeypatch.setattr(domain_search, "encode_passages", encode)
    monkeypatch.setattr(domain_search, "encode_query", lambda _: [1.0])
    monkeypatch.setattr(domain_search, "score_pairs", lambda q, texts: [1.0] * len(texts))
    result = run(art, "list", fields={"query": "where a river meets the sea", "mode": "deep"})
    assert result["search"]["mode"] == "deep"
    assert [str(i["id"]) for i in result["items"]] == [str(correct["id"])]
    assert result["total"] == 1 and all("Private art note" not in p for p in observed)
    native = run(art, "list", fields={"query": "Estuary", "sort": "title_asc"})
    assert native["total"] == 1 and "search" not in native

    # A full native head can still gain a rewritten match. Native records that
    # spill out of the ranking window must remain pageable exactly once.
    from shiros.domains import art_agent

    monkeypatch.setattr(art_agent, "DOMAIN_POOL_LIMIT", 3)
    monkeypatch.setattr(domain_search, "DOMAIN_POOL_LIMIT", 3)
    literal = [make(art, title=f"Sable {i}")["id"] for i in range(4)]
    paged = [
        run(art, "list", fields={"query": "Sable", "offset": off, "limit": 2})
        for off in (0, 2, 4)
    ]
    all_ids = [str(item["id"]) for pg in paged for item in pg["items"]]
    assert all(pg["total"] == 5 for pg in paged)
    assert len(all_ids) == len(set(all_ids)) == 5
    assert set(all_ids) == {str(i) for i in [correct["id"], *literal]}


@pytest.mark.integration
def test_all_domains_patch_and_reversible_deletion(db_engine: Engine, tmp_path: Path):
    _, owner = services(db_engine, tmp_path)
    s = ArtAgentService(db_engine, owner.actor, owner.scope)
    for domain in (
        "painting",
        "photography",
        "sculpture",
        "architecture",
        "stage",
        "film",
        "literature",
    ):
        schema = run(s, "schema", domain=domain)
        assert domain in schema["domains"]
        # Use each domain's declared first form rather than assume shared field semantics.
        forms = schema["forms"][domain]
        form = next(iter(forms))
        work = run(
            s,
            "create",
            domain=domain,
            fields={"title": "Synthetic " + domain, "form": form, "summary": "Keep this"},
        )["item"]
        work = run(s, "update", domain=domain, work=work, fields={"title": "Changed " + domain})[
            "item"
        ]
        assert work["summary"] == "Keep this"
        deleted = run(s, "delete", domain=domain, work=work)
        assert run(s, "list", domain=domain)["total"] == 0
        with pytest.raises(ValueError):
            run(s, "detail", domain=domain, work=work)
        restored = run(s, "restore", domain=domain, work=deleted)
        assert restored["archived"] is False
        assert run(s, "detail", domain=domain, work=restored)["item"]["title"] == work["title"]


def merge(s, source, target, domain="painting", people=False):
    action = "people-merge" if people else "merge"
    params = {"target_id": target["id"], "target_revision": target["revision"]}
    plan = run(s, action + "-preview", domain=domain, work=source, **params)
    return run(
        s,
        action,
        domain=domain,
        work=source,
        **params,
        preview_token=plan["preview_token"],
        resolutions={k: "target" for k in plan["conflicts"]},
    )


@pytest.mark.integration
def test_merge_preserves_reviews_references_and_redirects(db_engine: Engine, tmp_path: Path):
    _, owner = services(db_engine, tmp_path)
    s = ArtAgentService(db_engine, owner.actor, owner.scope)
    forms = run(s, "schema")["forms"]["painting"]
    form = next(iter(forms))
    first = make(s, form=form)
    second = make(s, form=form)
    first = run(s, "review", work=first, fields={"rating": 7, "comment": "First review"})["item"]
    second = run(s, "review", work=second, fields={"rating": 6, "comment": "Second review"})["item"]
    with db_engine.connect() as c:
        original = set(
            c.execute(
                text("SELECT id FROM art_reviews WHERE scope_id=:s"), {"s": owner.scope}
            ).scalars()
        )
    photo_forms = run(s, "schema", domain="photography")["forms"]["photography"]
    photograph = make(
        s,
        "photography",
        form=next(iter(photo_forms)),
        relations=[
            {"target_domain": "painting", "target_id": str(first["id"]), "role": "拍摄对象"}
        ],
    )
    with pytest.raises(ValueError):
        run(s, "merge", work=first, target_id=second["id"], target_revision=second["revision"])
    merge(s, first, second)
    detail = run(s, "detail", work=first)["item"]
    assert str(detail["id"]) == str(second["id"])
    assert {r["comment"] for r in detail["review_history"]} == {"First review", "Second review"}
    assert str(
        run(s, "detail", domain="photography", work=photograph)["item"]["relations"][0]["target_id"]
    ) == str(second["id"])
    with db_engine.connect() as c:
        assert (
            set(
                c.execute(
                    text("SELECT id FROM art_reviews WHERE scope_id=:s"), {"s": owner.scope}
                ).scalars()
            )
            == original
        )
    assert len(run(s, "history", work=second)["items"]) >= 4


@pytest.mark.integration
def test_literary_merge_keeps_text_ids_and_bookmarks(db_engine: Engine, tmp_path: Path):
    _, owner = services(db_engine, tmp_path)
    s = ArtAgentService(db_engine, owner.actor, owner.scope)
    first = make(s, "literature")
    second = make(s, "literature")
    first = run(
        s,
        "text-save",
        domain="literature",
        work=first,
        fields={
            "kind": "original",
            "language": "en",
            "body": "First paragraph\n\nSecond paragraph",
        },
    )["item"]
    original = first["texts"][0]["id"]
    first = run(
        s,
        "bookmark-save",
        domain="literature",
        work=first,
        fields={"text_id": str(original), "section_id": "section-1", "paragraph_index": 1},
    )["item"]
    mark = first["bookmarks"][0]["id"]
    merge(s, first, second, "literature")
    detail = run(s, "detail", domain="literature", work=first)["item"]
    assert detail["texts"][0]["id"] == original and detail["bookmarks"][0]["id"] == mark
    third = make(s, "literature")
    third = run(
        s,
        "text-save",
        domain="literature",
        work=third,
        fields={"kind": "original", "language": "en", "body": "Different original"},
    )["item"]
    with pytest.raises(ValueError, match="original_text_conflict"):
        run(
            s,
            "merge-preview",
            domain="literature",
            work=third,
            target_id=detail["id"],
            target_revision=detail["revision"],
        )


@pytest.mark.integration
def test_people_merge_keeps_author_and_credit_roles(db_engine: Engine, tmp_path: Path):
    _, owner = services(db_engine, tmp_path)
    s = ArtAgentService(db_engine, owner.actor, owner.scope)
    a = run(
        s,
        "people-create",
        domain="literature",
        fields={"title": "Synthetic author", "kind": "person"},
    )["item"]
    b = run(
        s,
        "people-create",
        domain="literature",
        fields={"title": "Synthetic other", "kind": "person"},
    )["item"]
    work = make(s, "literature", author_id=str(a["id"]))
    with pytest.raises(ValueError, match="person_in_use"):
        run(s, "people-delete", domain="literature", work=a)
    merge(s, a, b, "literature", True)
    detail = run(s, "detail", domain="literature", work=work)["item"]
    assert str(detail["author"]["id"]) == str(b["id"])
    assert str(run(s, "people-detail", domain="literature", work=a)["item"]["id"]) == str(b["id"])


@pytest.mark.integration
@pytest.mark.asyncio
async def test_real_mcp_art_contract_and_stale_merge(db_engine: Engine, tmp_path: Path):
    from shiros.adapters.mcp.server import create_server

    workflow, owner = services(db_engine, tmp_path)
    profile = client(db_engine, owner.scope)
    music_access(db_engine, workflow.identity, profile, enabled=True, capability="art_write")
    gateway = MemoryGateway(db_engine, profile.actor, profile.scope, "chatgpt")
    server = create_server(gateway)
    assert "domain" in str(
        await server.call_tool("art_query", {"action": "schema", "payload": {"domain": "film"}})
    )
    response = str(
        await server.call_tool(
            "art_mutate",
            {
                "action": "create",
                "payload": {
                    "domain": "film",
                    "fields": {"title": "MCP synthetic film", "form": "feature"},
                },
            },
        )
    )
    assert "MCP synthetic film" in response
    assert "art.identity_in_fields" in str(
        await server.call_tool(
            "art_mutate",
            {"action": "create", "payload": {"domain": "film", "fields": {"scope_id": "forged"}}},
        )
    )
    s = ArtAgentService(db_engine, owner.actor, owner.scope)
    form = next(iter(run(s, "schema")["forms"]["painting"]))
    a = make(s, form=form)
    b = make(s, form=form)
    plan = run(s, "merge-preview", work=a, target_id=b["id"], target_revision=b["revision"])
    updated = run(s, "update", work=b, fields={"summary": "Changed after preview"})["item"]
    with pytest.raises(ValueError, match="revision_conflict"):
        run(
            s,
            "merge",
            work=a,
            target_id=b["id"],
            target_revision=b["revision"],
            preview_token=plan["preview_token"],
        )
    assert run(s, "detail", work=a)["item"]["id"] == a["id"]
    with pytest.raises(ValueError, match="merge_preview_required"):
        run(
            s,
            "merge",
            work=a,
            target_id=b["id"],
            target_revision=updated["revision"],
            preview_token=plan["preview_token"],
        )
