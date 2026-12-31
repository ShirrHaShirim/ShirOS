"""Task deletion preserves published evidence and rejects stale or unauthorized operations."""

from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from test_knowledge import actor_of
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench
from shiros.knowledge import SECTIONS, KnowledgeRequest, KnowledgeService


def owner(engine, root):
    workflow, scope = setup(engine, root)
    return workflow, KnowledgeService(engine, actor_of(workflow, engine), scope)


def enqueue(service):
    request = KnowledgeRequest(layer="L0", request_id=uuid4(), reason="rebuild")
    return service.run("enqueue", request), request


def deletion(service, ids, **extra):
    jobs = service.run("jobs", KnowledgeRequest(limit=100))["items"]
    selected = [j for j in jobs if j["id"] in ids]
    return KnowledgeRequest(
        ids=ids,
        expected=[{key: j[key] for key in ("id", "state", "updated_at")} for j in selected],
        request_id=uuid4(),
        confirm=True,
        **extra,
    )


@pytest.mark.integration
def test_queued_delete_is_physical_atomic_and_idempotent(db_engine: Engine, tmp_path: Path):
    _, s = owner(db_engine, tmp_path)
    one, enqueue_request = enqueue(s)
    identifier = UUID(one["id"])
    request = deletion(s, [identifier], cancel_active=True)
    with pytest.raises(PermissionError, match="human_review_required"):
        s.run("delete", request)
    first = s.run("delete", request, trusted_review=True)
    assert first["deleted"] == 1
    assert s.run("delete", request, trusted_review=True)["reused"]
    assert s.run("enqueue", enqueue_request)["deleted"]
    listing = s.run("jobs", KnowledgeRequest())
    assert listing["items"] == [] and listing["total"] == 0
    with db_engine.connect() as c:
        assert (
            c.scalar(text("SELECT count(*) FROM knowledge_jobs WHERE id=:id"), {"id": identifier})
            == 0
        )
        assert (
            c.scalar(
                text(
                    "SELECT count(*) FROM knowledge_audit WHERE scope_id=:s AND action='job-delete'"
                ),
                {"s": s.scope},
            )
            == 1
        )
    with pytest.raises(ValueError, match="job_not_found"):
        s.run("claim", KnowledgeRequest(id=identifier))
    conflict = request.model_copy(update={"cancel_active": False})
    with pytest.raises(ValueError, match="request_conflict"):
        s.run("delete", conflict, trusted_review=True)


@pytest.mark.integration
def test_running_stale_and_bulk_validation_do_not_partially_delete(
    db_engine: Engine, tmp_path: Path
):
    _, s = owner(db_engine, tmp_path)
    one, _ = enqueue(s)
    first = UUID(one["id"])
    stale = deletion(s, [first], cancel_active=True)
    s.run("claim", KnowledgeRequest(id=first))
    with pytest.raises(ValueError, match="job_changed"):
        s.run("delete", stale, trusted_review=True)
    with pytest.raises(ValueError, match="job_running"):
        s.run("delete", deletion(s, [first], cancel_active=True), trusted_review=True)
    s.run("cancel", KnowledgeRequest(id=first))
    two, _ = enqueue(s)
    second = UUID(two["id"])
    request = deletion(s, [first, second], cancel_active=True)
    s.run("claim", KnowledgeRequest(id=second))
    with pytest.raises(ValueError, match="job_changed"):
        s.run("delete", request, trusted_review=True)
    assert s.run("jobs", KnowledgeRequest())["total"] == 2
    s.run("cancel", KnowledgeRequest(id=second))
    assert s.run("delete", deletion(s, [first, second]), trusted_review=True)["deleted"] == 2
    assert s.run("jobs", KnowledgeRequest())["total"] == 0


@pytest.mark.integration
def test_published_versions_remain_readable_after_task_removal(db_engine: Engine, tmp_path: Path):
    _, s = owner(db_engine, tmp_path)
    job, _ = enqueue(s)
    identifier = UUID(job["id"])
    s.run("claim", KnowledgeRequest(id=identifier))
    s.run(
        "draft", KnowledgeRequest(id=identifier, body={k: "Synthetic synthesis" for k in SECTIONS})
    )
    s.run("publish", KnowledgeRequest(id=identifier, confirm=True), trusted_review=True)
    before = s.run("layers", KnowledgeRequest())
    s.run("delete", deletion(s, [identifier]), trusted_review=True)
    assert s.run("layers", KnowledgeRequest()) == before
    assert s.run("jobs", KnowledgeRequest())["total"] == 0
    with pytest.raises(ValueError, match="job_not_found"):
        s.run("evidence", KnowledgeRequest(id=identifier))
    with db_engine.connect() as c:
        row = (
            c.execute(
                text("SELECT draft,progress,claim_actor FROM knowledge_jobs WHERE id=:id"),
                {"id": identifier},
            )
            .mappings()
            .one()
        )
        assert row["draft"] is None and row["progress"] == {} and row["claim_actor"] is None


@pytest.mark.integration
def test_http_delete_capability_token_and_scope_boundaries(db_engine: Engine, tmp_path: Path):
    workflow, s = owner(db_engine, tmp_path)
    job, _ = enqueue(s)
    identifier = UUID(job["id"])
    request = deletion(s, [identifier], cancel_active=True)
    app = create_workbench(db_engine, workflow.identity, s.scope, token="synthetic-delete-test")
    with TestClient(app, base_url="http://127.0.0.1:8001") as client:
        assert (
            client.post(
                "/ui-api/knowledge/delete", json=request.model_dump(mode="json")
            ).status_code
            == 403
        )
        headers = {"X-Shiros-Token": "synthetic-delete-test"}
        jobs = client.post("/ui-api/knowledge/jobs", json={}, headers=headers).json()
        assert jobs["capabilities"]["delete_jobs"] and jobs["items"][0]["can_delete"]
        assert (
            client.post(
                "/ui-api/knowledge/delete", json=request.model_dump(mode="json"), headers=headers
            ).json()["deleted"]
            == 1
        )
    _, other = owner(db_engine, tmp_path)
    other_job, _ = enqueue(other)
    foreign_request = deletion(other, [UUID(other_job["id"])], cancel_active=True)
    with pytest.raises(ValueError, match="job_not_found"):
        s.run("delete", foreign_request, trusted_review=True)
    assert other.run("jobs", KnowledgeRequest())["total"] == 1
    missing = request.model_copy(
        update={"ids": [UUID(other_job["id"])], "expected": [], "request_id": uuid4()}
    )
    with pytest.raises(ValueError, match="invalid_delete"):
        s.run("delete", missing, trusted_review=True)
    reader = uuid4()
    with db_engine.begin() as c:
        c.execute(
            text("INSERT INTO local_identities(id,principal) VALUES (:a,:p)"),
            {"a": reader, "p": "synthetic:" + str(reader)},
        )
        c.execute(
            text("INSERT INTO local_grants VALUES (:a,:s,'reader')"),
            {"a": reader, "s": other.scope},
        )
    restricted = KnowledgeService(db_engine, reader, other.scope)
    assert not restricted.run("jobs", KnowledgeRequest())["items"][0]["can_delete"]
    with pytest.raises(PermissionError):
        restricted.run(
            "delete",
            deletion(other, [UUID(other_job["id"])], cancel_active=True),
            trusted_review=True,
        )
