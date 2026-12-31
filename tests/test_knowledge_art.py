"""Synthetic domain bindings, immutable versions and art evidence visibility."""

from importlib import import_module
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from pydantic import ValidationError
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError
from test_art_objects import services

from shiros.domains.art_agent import AgentRequest, ArtAgentService, ArtDomain
from shiros.knowledge import ART_TYPES, SECTIONS, KnowledgeRequest, KnowledgeService, _digest
from shiros.tags import create_tag


def make_art(agent: ArtAgentService, domain: ArtDomain) -> dict[str, Any]:
    forms = {
        "literature": "novel",
        "film": "feature",
        "painting": "oil",
        "sculpture": "round",
        "photography": "documentary",
        "architecture": "residential",
        "stage": "drama",
    }
    fields = {"title": "Synthetic art", "form": forms[domain]}
    if domain == "literature":
        fields["language"] = "en"
    return dict(agent.run("create", AgentRequest(domain=domain, fields=fields))["item"])


def test_art_binding_request_contract() -> None:
    assert KnowledgeRequest(music=True).art_types is None
    assert KnowledgeRequest(art_types=[]).art_types == []
    for payload in (
        {"art_types": ["music", "music"]},
        {"art_types": ["unknown"]},
        {"music": True, "art_types": ["film"]},
        {"music": False, "art_types": ["music"]},
    ):
        with pytest.raises(ValidationError):
            KnowledgeRequest.model_validate(payload)


@pytest.mark.integration
def test_art_binding_migration_preserves_old_rows(db_engine: Engine) -> None:
    schema = "synthetic_binding_" + uuid4().hex
    first, second, scope = uuid4(), uuid4(), uuid4()
    with db_engine.connect() as c:
        try:
            c.execute(text(f'CREATE SCHEMA "{schema}"'))
            c.execute(text(f'SET LOCAL search_path TO "{schema}"'))
            c.execute(
                text(
                    "CREATE TABLE knowledge_domains (id uuid NOT NULL,scope_id uuid "
                    "NOT NULL,music boolean NOT NULL,PRIMARY KEY(id,scope_id))"
                )
            )
            c.execute(
                text("INSERT INTO knowledge_domains VALUES (:a,:s,true),(:b,:s,false)"),
                {"a": first, "b": second, "s": scope},
            )
            migration = import_module("migrations.versions.0045_knowledge_art_bindings")
            with Operations.context(MigrationContext.configure(c)):
                migration.upgrade()
            rows = c.execute(
                text("SELECT id,scope_id,music FROM knowledge_domains ORDER BY music DESC")
            ).all()
            assert rows == [(first, scope, True), (second, scope, False)]
            assert c.scalar(text("SELECT count(*) FROM knowledge_art_bindings")) == 0
            c.execute(
                text("INSERT INTO knowledge_art_bindings VALUES (:s,:d,'film')"),
                {"s": scope, "d": first},
            )
            with pytest.raises(IntegrityError), c.begin_nested():
                c.execute(
                    text("INSERT INTO knowledge_art_bindings VALUES (:s,:d,'film')"),
                    {"s": scope, "d": second},
                )
        finally:
            c.rollback()


@pytest.mark.integration
def test_old_music_binding_and_fingerprint_survive_new_contract(
    db_engine: Engine, tmp_path: Path
) -> None:
    _, art = services(db_engine, tmp_path)
    s = KnowledgeService(db_engine, art.actor, art.scope)
    domain = UUID(create_tag(db_engine, art.actor, art.scope, "Synthetic music domain")["id"])
    s.run("domain-enable", KnowledgeRequest(domain_id=domain, music=True), trusted_review=True)
    with db_engine.begin() as c:
        head = s._head(c, "L1", domain)
        refs, fingerprint = s._packet(c, head)
    assert fingerprint == _digest(["Synthetic music domain", True, refs])
    before = s.run("domains", KnowledgeRequest())
    assert before["items"][0]["art_types"] == ["music"]
    assert before["items"][0]["id"] == domain
    assert set(before["art_types"]) == set(ART_TYPES)
    s.run(
        "domain-enable",
        KnowledgeRequest(domain_id=domain, art_types=["music"]),
        trusted_review=True,
    )
    with db_engine.connect() as c:
        assert s._packet(c, head)[1] == fingerprint


@pytest.mark.integration
@pytest.mark.parametrize("art_type", ART_TYPES[1:])
def test_non_music_archive_is_canonical_and_scope_bound(
    db_engine: Engine, tmp_path: Path, art_type: ArtDomain
) -> None:
    workflow, art = services(db_engine, tmp_path)
    agent = ArtAgentService(db_engine, art.actor, art.scope)
    work = make_art(agent, art_type)
    s = KnowledgeService(db_engine, art.actor, art.scope)
    domain = UUID(create_tag(db_engine, art.actor, art.scope, "Synthetic art domain")["id"])
    request = KnowledgeRequest(domain_id=domain, art_types=[art_type])
    with pytest.raises(PermissionError, match="human_review_required"):
        s.run("domain-enable", request)
    s.run("domain-enable", request, trusted_review=True)
    found = s.run("search", KnowledgeRequest(domain_id=domain))["items"]
    assert len(found) == 1 and found[0]["id"] == work["id"]
    assert found[0]["owner"] == "art" and found[0]["domain"] == art_type
    assert found[0]["locator"] == f"shiros://art/{art_type}/{work['id']}"
    assert s.run("object", KnowledgeRequest(domain_id=domain, id=work["id"]))["canonical"]
    _, other_art = services(db_engine, tmp_path / "other")
    other = KnowledgeService(db_engine, other_art.actor, other_art.scope)
    assert not other.run("search", KnowledgeRequest())["items"]
    workflow.revoke(art.scope, found[0]["source_id"], "source")
    assert not s.run("search", KnowledgeRequest(domain_id=domain))["items"]


@pytest.mark.integration
def test_binding_conflicts_are_atomic_and_legacy_calls_keep_art(
    db_engine: Engine, tmp_path: Path
) -> None:
    _, art = services(db_engine, tmp_path)
    s = KnowledgeService(db_engine, art.actor, art.scope)
    roots = [
        UUID(create_tag(db_engine, art.actor, art.scope, name)["id"])
        for name in ("Synthetic one", "Synthetic two")
    ]
    s.run(
        "domain-enable",
        KnowledgeRequest(domain_id=roots[0], art_types=["music", "film"]),
        trusted_review=True,
    )
    for types in (["film", "painting"], ["music"]):
        with pytest.raises(ValueError, match="art_already_linked"):
            s.run(
                "domain-enable",
                KnowledgeRequest(domain_id=roots[1], art_types=types),
                trusted_review=True,
            )
    listing = s.run("domains", KnowledgeRequest())["items"]
    assert len(listing) == 1 and listing[0]["art_types"] == ["music", "film"]
    s.run("domain-enable", KnowledgeRequest(domain_id=roots[0], music=True), trusted_review=True)
    assert s.run("domains", KnowledgeRequest())["items"][0]["art_types"] == ["music", "film"]
    s.run("domain-enable", KnowledgeRequest(domain_id=roots[0], art_types=[]), trusted_review=True)
    assert s.run("domains", KnowledgeRequest())["items"][0]["art_types"] == []


@pytest.mark.integration
def test_art_changes_invalidate_pending_and_paged_published_versions(
    db_engine: Engine, tmp_path: Path
) -> None:
    _, art = services(db_engine, tmp_path)
    agent = ArtAgentService(db_engine, art.actor, art.scope)
    work = make_art(agent, "film")
    s = KnowledgeService(db_engine, art.actor, art.scope)
    domain = UUID(create_tag(db_engine, art.actor, art.scope, "Synthetic film domain")["id"])
    s.run(
        "domain-enable", KnowledgeRequest(domain_id=domain, art_types=["film"]), trusted_review=True
    )
    for revision in range(23):
        job = s.run(
            "enqueue", KnowledgeRequest(domain_id=domain, request_id=uuid4(), reason="rebuild")
        )
        identifier = UUID(job["id"])
        s.run("claim", KnowledgeRequest(id=identifier))
        s.run(
            "draft",
            KnowledgeRequest(
                id=identifier,
                body={key: f"Synthetic coherent text revision {revision}" for key in SECTIONS},
            ),
        )
        pending = s.run("layers", KnowledgeRequest())["items"][0]["pending"]
        assert pending["state"] == "awaiting_review" and not pending["stale"]
        with pytest.raises(PermissionError, match="human_review_required"):
            s.run("publish", KnowledgeRequest(id=identifier, expected_revision=revision))
        s.run(
            "publish",
            KnowledgeRequest(id=identifier, expected_revision=revision),
            trusted_review=True,
        )
    head = s.run("layers", KnowledgeRequest())["items"][0]
    assert head["revision"] == head["version_count"] == 23
    assert len(head["versions"]) == 20 and head["pending"] is None
    page = s.run("versions", KnowledgeRequest(id=UUID(head["id"]), offset=20))
    assert [v["revision"] for v in page["items"]] == [3, 2, 1]
    job = s.run("enqueue", KnowledgeRequest(domain_id=domain, request_id=uuid4(), reason="rebuild"))
    identifier = UUID(job["id"])
    s.run("claim", KnowledgeRequest(id=identifier))
    s.run(
        "draft", KnowledgeRequest(id=identifier, body={k: "Synthetic candidate" for k in SECTIONS})
    )
    agent.run(
        "update",
        AgentRequest(
            domain="film",
            id=work["id"],
            revision=work["revision"],
            fields={"summary": "Changed synthetic evidence"},
        ),
    )
    head = s.run("layers", KnowledgeRequest())["items"][0]
    assert head["stale"] and head["pending"]["stale"] and not head["pending"]["preview"]
    assert all(v["body"] is None for v in head["versions"])
    assert all(
        v["body"] is None
        for v in s.run("versions", KnowledgeRequest(id=UUID(head["id"]), offset=20))["items"]
    )
    assert s.run("evidence", KnowledgeRequest(id=identifier))["stale"]
    with pytest.raises(ValueError, match="dependencies_changed"):
        s.run("publish", KnowledgeRequest(id=identifier, expected_revision=23), trusted_review=True)
