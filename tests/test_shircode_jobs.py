"""Queue integration tests use a new, private schema on an explicit *_test database."""

import json
import os
import time
from threading import Event
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, make_url, text

from shiros.apps.assistant import _revision
from shiros.apps.shircode_jobs import Submit, mount
from shiros.shircode_jobs import Jobs, install

pytestmark = pytest.mark.integration
API = "/ui-api/shircode/"


@pytest.fixture(scope="module")
def db():
    url = make_url(os.environ["SHIROS_TEST_DATABASE_URL"])
    assert url.database and url.database.endswith("_test")
    schema = "shircode_queue_test_" + uuid4().hex
    engine = create_engine(url, connect_args={"options": f"-c search_path={schema}"})
    with engine.begin() as c:
        c.execute(text(f"CREATE SCHEMA {schema}"))
        c.execute(
            text("CREATE TABLE assistant_settings(scope_id uuid,actor_id uuid,settings jsonb)")
        )
    try:
        yield engine
    finally:
        with engine.begin() as c:
            c.execute(text(f"DROP SCHEMA {schema} CASCADE"))
        engine.dispose()


def client(engine, scope, actor, execute, allowed=lambda: True):
    def guard(admin=False):
        assert admin
        if not allowed():
            raise PermissionError()
        return actor

    app = FastAPI()
    mount(app, engine, scope, guard, execute, sources=["memory", "file"])
    return TestClient(app)


def post(ui, action, code=200, **kw):
    response = ui.post(API + action, json=kw)
    assert response.status_code == code, response.text
    return response.json()


def wait(ui, id, state):
    until = time.monotonic() + 7
    while time.monotonic() < until:
        row = post(ui, "detail", id=id)["job"]
        if row["status"] == state:
            return row
        time.sleep(0.04)
    pytest.fail(str(row))


def test_history_isolation_receipts_and_whitelist(db):
    scope, actor = uuid4(), uuid4()
    seen = []

    def execute(payload, who, where, engine, stop):
        assert (who, where, engine) == (actor, scope, db)
        assert payload["sources"] == ["file"] and payload["project_notes"] == "Keep scope"
        assert payload["settings_revision"] == _revision(None)
        seen.append(payload["query"])
        yield {"agent": "planner", "step": "scan", "raw": "ignored"}
        yield {"delta": "ignored"}
        yield dict(
            done=True,
            text="Answer",
            mode="plan",
            agents=["planner"],
            raw="ignored",
            calls=[{"provider": "local", "input": 1, "prompt": "ignored"}],
            refs=[
                {
                    "title": "Test",
                    "source": "file",
                    "n": 1,
                    "start": 5,
                    "token": "ignored",
                    "text": "ignored",
                }
            ],
        )

    with client(db, scope, actor, execute) as ui:
        project = post(ui, "project", name="Demo", notes="Keep scope")["project"]["id"]
        body = dict(
            request_id=str(uuid4()),
            query="Build",
            mode="plan",
            sources=["file"],
            project_id=project,
        )
        task = post(ui, "submit", **body)["job"]["id"]
        row = wait(ui, task, "done")
        assert row["events"] == [dict(step="scan", agent="planner")]
        assert row["calls"] == [dict(provider="local", input=1)]
        assert row["text"] == "Answer" and row["result"]["refs"][0]["start"] == 5
        assert "ignored" not in json.dumps(row)
        assert post(ui, "submit", **body)["job"]["id"] == task
        post(ui, "submit", 409, **{**body, "query": "different"})
        post(ui, "retry", 409, id=task)
        assert post(ui, "list", project_id=project)["total"] == 1
        assert seen == ["Build"]
    for user, space in [(uuid4(), scope), (actor, uuid4())]:
        with client(db, space, user, execute) as ui:
            rows = post(ui, "list")
            assert not rows["jobs"] and not rows["projects"]
            post(ui, "detail", 404, id=task)
            post(ui, "stop", 404, id=task)
            post(ui, "retry", 404, id=task)
            post(ui, "submit", 404, query="x", project_id=project)
            post(ui, "project", 404, name="override", project_id=project)


def test_cross_process_stop_queue_retry_and_project_snapshot(db):
    actor, scope = uuid4(), uuid4()
    calls = []
    begin = Event()

    def execute(payload, who, where, engine, stop):
        calls.append(payload["project_notes"])
        yield dict(step="running", agent="builder")
        if len(calls) == 1:
            begin.set()
            assert stop.wait(6)
        yield dict(done=True, text="Validated", mode="review")

    with client(db, scope, actor, execute) as first, client(db, scope, actor, execute) as second:
        p = post(first, "project", name="Example", notes="before")["project"]["id"]
        job = post(first, "submit", query="check", project_id=p)["job"]["id"]
        assert begin.wait(5)
        other = post(second, "submit", query="queued")["job"]
        assert other["status"] == "queued"
        post(second, "project", name="Example", notes="after", project_id=p)
        assert post(first, "stop", id=other["id"])["job"]["status"] == "stopped"
        post(second, "stop", id=job)
        assert not wait(first, job, "stopped")["text"]
        request_id = str(uuid4())
        retry = post(second, "retry", id=job, request_id=request_id)["job"]
        assert retry["retry_of"] == job and retry["id"] != job
        assert post(first, "retry", id=job, request_id=request_id)["job"]["id"] == retry["id"]
        assert wait(first, retry["id"], "done")["text"] == "Validated"
        assert calls == ["before", "before"]
        assert post(first, "list", limit=1, offset=1)["total"] == 3


def test_restart_interrupts_unfinished_attempt_but_drains_unstarted_queue(db):
    actor, scope = uuid4(), uuid4()
    install(db)
    jobs = Jobs(db, scope, actor, ["memory"])
    old = jobs.enqueue(Submit(query="partially executed").model_dump())
    queued = jobs.enqueue(Submit(query="pending").model_dump())
    with jobs.lock() as c:
        assert jobs.claim(c)["id"] == old
        jobs.record(c, old, dict(step="last checkpoint", agent="planner"))
    calls = []

    def execute(payload, *args):
        calls.append(payload["query"])
        yield dict(done=True, mode="plan", text="complete")

    with client(db, scope, actor, execute) as ui:
        assert wait(ui, str(old), "interrupted")["events"][0]["step"] == "last checkpoint"
        assert wait(ui, str(queued), "done")["text"] == "complete"
        assert calls == ["pending"]
        retry = post(ui, "retry", id=str(old))["job"]["id"]
        wait(ui, retry, "done")
        assert calls == ["pending", "partially executed"]


def test_rejects_ungranted_profiles_and_sources_before_submission(db):
    actor, scope = uuid4(), uuid4()
    settings = {
        "profiles": {"remote": {"enabled": True, "provider": "openai", "model": "example"}},
        "roles": {"chat": "remote"},
    }
    with db.begin() as c:
        c.execute(
            text("INSERT INTO assistant_settings VALUES (:s,:a,CAST(:v AS jsonb))"),
            dict(s=scope, a=actor, v=json.dumps(settings)),
        )
    with client(db, scope, actor, None, allowed=lambda: False) as ui:
        post(ui, "list", 403)
        post(ui, "submit", 403, query="forbidden")
    with client(db, scope, actor, None) as ui:
        post(ui, "submit", 422, query="  ")
        post(ui, "submit", 422, query="x", scope_id=str(uuid4()))
        post(ui, "submit", 409, query="x", settings_revision="old")
        post(ui, "submit", 403, query="x", profile="remote", settings_revision=_revision(settings))
        post(ui, "submit", 403, query="x", reviewer="remote", settings_revision=_revision(settings))
        post(ui, "submit", 400, query="x", sources=["music"])
        post(ui, "submit", 403, query="password=synthetic-do-not-store")
        post(ui, "submit", 403, query="x", workspace="../outside")
        assert not post(ui, "list")["total"]


def test_revocation_cancels_and_hides_results(db):
    scope, actor = uuid4(), uuid4()
    permit, started, aborted = Event(), Event(), Event()
    permit.set()

    def execute(payload, who, where, engine, stop):
        started.set()
        assert stop.wait(7)
        aborted.set()
        yield dict(done=True, mode="review", text="sensitive")

    with client(db, scope, actor, execute, allowed=permit.is_set) as ui:
        job = post(ui, "submit", query="review")["job"]["id"]
        assert started.wait(4)
        permit.clear()
        assert aborted.wait(5)
        post(ui, "detail", 403, id=job)
        permit.set()
        row = wait(ui, job, "failed")
        assert row["error"] == "permission.denied" and not row["text"]


def test_exception_does_not_expose_private_content(db):
    scope, actor = uuid4(), uuid4()

    def execute(*args):
        raise RuntimeError("private model content")

    with client(db, scope, actor, execute) as ui:
        job = post(ui, "submit", query="answer")["job"]["id"]
        row = wait(ui, job, "failed")
        assert row["error"] == "execution_failed" and "private model content" not in json.dumps(row)


def test_queued_workspace_cannot_be_redirected(db, tmp_path, monkeypatch):
    scope, actor = uuid4(), uuid4()
    path = tmp_path / "first"
    alternate = tmp_path / "second"
    path.mkdir()
    alternate.mkdir()
    env = "SHIROS_CODE_WORKSPACES"
    monkeypatch.setenv(env, json.dumps({"Sources": str(path)}))
    install(db)
    jobs = Jobs(db, scope, actor, [])
    queued = jobs.enqueue(Submit(query="read", workspace="Sources").model_dump())
    monkeypatch.setenv(env, json.dumps({"Sources": str(alternate)}))
    seen = []

    def execute(payload, *args):
        seen.append(payload)
        yield dict(done=True, mode="review", text="OK")

    with client(db, scope, actor, execute) as ui:
        assert post(ui, "list")["workspaces"] == ["Sources"]
        row = wait(ui, str(queued), "failed")
        assert row["error"] == "workspace.changed" and not seen
        assert str(path) not in json.dumps(row)
        post(ui, "retry", 409, id=str(queued))
        accepted = post(ui, "submit", query="view", workspace="Sources")["job"]
        assert wait(ui, accepted["id"], "done")["workspace"] == "Sources"
        assert seen[0]["workspace"] == "Sources" and "_workspace" not in seen[0]


def test_settings_change_while_queued_fails_closed(db):
    scope, actor = uuid4(), uuid4()
    install(db)
    jobs = Jobs(db, scope, actor, [])
    task = jobs.enqueue(
        Submit(query="review", profile="GGUF", settings_revision=_revision(None)).model_dump()
    )
    with db.begin() as c:
        c.execute(
            text("INSERT INTO assistant_settings VALUES (:s,:a,'{}'::jsonb)"),
            dict(s=scope, a=actor),
        )

    def execute(payload, *args):
        assert payload["settings_revision"] == _revision({})
        yield dict(done=True, mode="review", text="OK")

    with client(db, scope, actor, execute) as ui:
        assert wait(ui, str(task), "failed")["error"] == "settings.changed"
        post(ui, "retry", 409, id=str(task))
        retry = post(ui, "retry", id=str(task), settings_revision=_revision({}))["job"]
        assert wait(ui, retry["id"], "done")["text"] == "OK"
