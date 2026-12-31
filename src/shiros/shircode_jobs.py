"""Private, durable ShirCode queues. One runner per (scope, actor) across workbenches."""

import hashlib
import json
import logging
import os
import re
from contextlib import contextmanager
from threading import Event, Lock, Thread
from uuid import uuid4

from fastapi.encoders import jsonable_encoder
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from shiros.ai_credentials import load_settings
from shiros.ai_models import ModelError, PolicyDenied
from shiros.knowledge_base import _check_no_secrets

log = logging.getLogger(__name__)

# A sidecar schema installed on first authorized use. No change to the main Alembic revision.
_TABLES = (
    """CREATE TABLE IF NOT EXISTS shircode_projects(
      scope_id uuid, actor_id uuid, id uuid, name text NOT NULL, notes text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(scope_id,actor_id,id))""",
    """CREATE TABLE IF NOT EXISTS shircode_jobs(
      scope_id uuid, actor_id uuid, id uuid, project_id uuid, retry_of uuid,
      request_hash text NOT NULL, payload jsonb NOT NULL,
      status text NOT NULL CHECK(status IN
        ('queued','running','stopping','stopped','interrupted','failed','done')),
      events jsonb NOT NULL DEFAULT '[]', result jsonb NOT NULL DEFAULT '{}', error text,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      started_at timestamptz, finished_at timestamptz,
      PRIMARY KEY(scope_id,actor_id,id),
      FOREIGN KEY(scope_id,actor_id,project_id) REFERENCES shircode_projects,
      FOREIGN KEY(scope_id,actor_id,retry_of) REFERENCES shircode_jobs)""",
    """CREATE INDEX IF NOT EXISTS shircode_history
       ON shircode_jobs(scope_id,actor_id,created_at DESC,id)""",
    """CREATE INDEX IF NOT EXISTS shircode_queue
       ON shircode_jobs(scope_id,actor_id,created_at,id)
       WHERE status IN ('queued','running','stopping')""",
)
_OWNER = "scope_id=:s AND actor_id=:a"
_COLUMNS = """id,project_id,retry_of,created_at,updated_at,started_at,finished_at,status,error,
    payload->>'query' AS query,payload->>'mode' AS mode,payload->>'profile' AS profile,
    payload->>'reviewer' AS reviewer,
    payload->'sources' AS sources, payload->>'workspace' AS workspace"""
_ACTIVE = "status IN ('queued','running','stopping')"


class JobError(Exception):
    """Only stable, non-sensitive codes are emitted to the caller."""


def _require(value):
    if value is None:
        raise JobError("not_found")
    return value


def _json(value):
    return json.dumps(jsonable_encoder(value), ensure_ascii=False, allow_nan=False)


def _identifier(value):
    return (
        value
        if isinstance(value, str) and re.fullmatch(r"[a-zA-Z][\w.:-]{0,74}", value)
        else "execution_failed"
    )


def _public_result(event):
    # Explicit allowlists exclude prompts, credentials, private reasoning and tool arguments.
    def fields(rows, keys):
        return [{k: r[k] for k in keys if k in r} for r in rows]

    return _json(
        dict(
            text=event["text"],
            mode=event["mode"],
            warnings=event.get("warnings", []),
            agents=event.get("agents", []),
            refs=fields(
                event.get("refs", []),
                (
                    "source",
                    "id",
                    "title",
                    "tokens",
                    "revision",
                    "fingerprint",
                    "anchor",
                    "n",
                    "start",
                    "end",
                    "hit_start",
                    "citation",
                    "full",
                    "evidence",
                ),
            ),
            calls=fields(
                event.get("calls", []),
                (
                    "role",
                    "agent",
                    "model",
                    "input",
                    "output",
                    "cost",
                    "ms",
                    "status",
                    "provider",
                ),
            ),
        )
    )


def install(engine):
    with engine.begin() as c:
        c.execute(text("SELECT pg_advisory_xact_lock(hashtextextended('shircode.ddl.v1',0))"))
        for ddl in _TABLES:
            c.execute(text(ddl))


class Jobs:
    def __init__(self, engine, scope, actor, sources):
        self.engine = engine
        self.args = dict(s=scope, a=actor)
        self.sources = frozenset(sources)

    def project(self, name, notes, project_id):
        _check_no_secrets(name, notes)
        args = dict(**self.args, id=project_id or uuid4(), name=name, notes=notes)
        stmt = (
            f"UPDATE shircode_projects SET name=:name,notes=:notes,updated_at=now() "
            f"WHERE {_OWNER} AND id=:id"
            if project_id
            else "INSERT INTO shircode_projects(scope_id,actor_id,id,name,notes)"
            " VALUES (:s,:a,:id,:name,:notes)"
        )
        with self.engine.begin() as c:
            row = c.execute(text(stmt + " RETURNING id,name,notes,created_at,updated_at"), args)
            return dict(project=dict(_require(row.mappings().first())))

    def listing(self, project_id, limit, offset):
        args = dict(**self.args, p=project_id, n=limit, off=offset)
        where = _OWNER + (" AND project_id=:p" if project_id else "")
        with self.engine.connect() as c:
            projects = (
                c.execute(
                    text(
                        "SELECT id,name,notes,created_at,updated_at FROM shircode_projects "
                        f"WHERE {_OWNER}"
                        " ORDER BY updated_at DESC,id"
                    ),
                    args,
                )
                .mappings()
                .all()
            )
            jobs = (
                c.execute(
                    text(
                        f"SELECT {_COLUMNS} FROM shircode_jobs WHERE {where}"
                        " ORDER BY created_at DESC,id LIMIT :n OFFSET :off"
                    ),
                    args,
                )
                .mappings()
                .all()
            )
            total = c.scalar(text(f"SELECT count(*) FROM shircode_jobs WHERE {where}"), args)
        return dict(projects=list(map(dict, projects)), jobs=list(map(dict, jobs)), total=total)

    def detail(self, job_id):
        with self.engine.connect() as c:
            row = (
                c.execute(
                    text(
                        f"SELECT {_COLUMNS},payload->>'project_notes' AS project_notes, "
                        "events,result "
                        f"FROM shircode_jobs WHERE {_OWNER} AND id=:id"
                    ),
                    dict(**self.args, id=job_id),
                )
                .mappings()
                .first()
            )
        job = dict(_require(row))
        if not set(job.get("sources") or []) <= self.sources:
            job.update(result={}, events=[], error="invalid_sources")
        for ref in job["result"].get("refs", []):
            ref.pop("text", None)
        job["text"] = job["result"].pop("text", "")
        job["calls"] = job["result"].pop("calls", [])
        return dict(job=job)

    def stop(self, job_id):
        with self.engine.begin() as c:
            c.execute(
                text(
                    "UPDATE shircode_jobs SET updated_at=now(),"
                    " finished_at=CASE WHEN status='queued' THEN now() END,"
                    " status=CASE WHEN status='queued' THEN 'stopped' ELSE 'stopping' END"
                    f" WHERE {_OWNER} AND id=:id AND status IN ('queued','running')"
                ),
                dict(**self.args, id=job_id),
            )
        return self.detail(job_id)

    def _check(self, c, payload):
        if not set(payload["sources"]) <= self.sources:
            raise JobError("invalid_sources")
        _check_no_secrets(payload["query"], payload["project_notes"])
        if name := payload.get("workspace"):
            from shiros.shircode_workspace import authorized_root

            try:
                root = authorized_root(name)
            except PermissionError:
                raise JobError("workspace.denied") from None
            fingerprint = hashlib.sha256(os.path.normcase(str(root)).encode()).hexdigest()
            if payload.setdefault("_workspace", fingerprint) != fingerprint:
                raise JobError("workspace.changed")
        saved = c.scalar(text(f"SELECT settings FROM assistant_settings WHERE {_OWNER}"), self.args)
        revision = hashlib.sha256(
            json.dumps(saved, sort_keys=True, separators=(",", ":")).encode()
        ).hexdigest()
        requested = payload["settings_revision"]
        if requested is not None and requested != revision:
            raise JobError("settings.changed")
        for name in {payload["profile"], payload.get("reviewer")}:
            if not name:
                continue
            profile = load_settings(saved, self.args["s"], self.args["a"]).profiles.get(name)
            if not profile or not profile.enabled or not profile.managed_local or profile.fallback:
                raise JobError("local_only")
            if not requested:
                raise JobError("settings.changed")
        payload["settings_revision"] = revision

    def enqueue(self, request):
        # An explicit retry creates another immutable attempt, never rewrites a past result.
        args = dict(
            **self.args,
            id=request.get("request_id") or uuid4(),
            old=request.get("id"),
            p=request.get("project_id"),
        )
        args["digest"] = hashlib.sha256(_json(request).encode()).hexdigest()
        with self.engine.begin() as c:
            c.execute(
                text("SELECT pg_advisory_xact_lock(hashtextextended(:key,0))"),
                {"key": f"shircode.enqueue.{args['s']}.{args['a']}"},
            )
            existing = c.scalar(
                text(f"SELECT request_hash FROM shircode_jobs WHERE {_OWNER} AND id=:id"), args
            )
            if existing:
                if existing != args["digest"]:
                    raise JobError("id_conflict")
                return args["id"]
            if (
                c.scalar(
                    text(f"SELECT COUNT(*) FROM shircode_jobs WHERE {_OWNER} AND {_ACTIVE}"), args
                )
                >= 32
            ):
                raise JobError("queue_full")
            if args["old"]:
                old = _require(
                    c.execute(
                        text(
                            "SELECT project_id,status,payload FROM shircode_jobs "
                            f"WHERE {_OWNER} AND id=:old"
                        ),
                        args,
                    )
                    .mappings()
                    .first()
                )
                if old["status"] not in ("interrupted", "stopped", "failed"):
                    raise JobError("not_retryable")
                if c.scalar(
                    text(
                        f"SELECT 1 FROM shircode_jobs WHERE {_OWNER}"
                        f" AND retry_of=:old AND {_ACTIVE}"
                    ),
                    args,
                ):
                    raise JobError("already_running")
                args["p"] = old["project_id"]
                payload = old["payload"]
                if request.get("settings_revision") is not None:
                    payload["settings_revision"] = request["settings_revision"]
            else:
                notes = ""
                if args["p"]:
                    notes = _require(
                        c.scalar(
                            text(
                                f"SELECT notes FROM shircode_projects WHERE {_OWNER}"
                                " AND id=:p FOR SHARE"
                            ),
                            args,
                        )
                    )
                payload = {
                    k: request[k]
                    for k in (
                        "query",
                        "mode",
                        "sources",
                        "profile",
                        "settings_revision",
                        "workspace",
                    )
                }
                payload["project_notes"] = notes
                payload["reviewer"] = request.get("reviewer", "")
            self._check(c, payload)
            c.execute(
                text(
                    "INSERT INTO shircode_jobs "
                    "(scope_id,actor_id,id,project_id,retry_of,request_hash,payload,status)"
                    " VALUES (:s,:a,:id,:p,:old,:digest,CAST(:payload AS jsonb),'queued')"
                ),
                dict(**args, payload=_json(payload)),
            )
            if args["p"]:
                c.execute(
                    text(f"UPDATE shircode_projects SET updated_at=now() WHERE {_OWNER} AND id=:p"),
                    args,
                )
            return args["id"]

    def pending(self):
        with self.engine.connect() as c:
            if not c.scalar(text("SELECT to_regclass('shircode_jobs')")):
                return False
            return bool(
                c.scalar(
                    text(f"SELECT 1 FROM shircode_jobs WHERE {_OWNER} AND {_ACTIVE} LIMIT 1"),
                    self.args,
                )
            )

    @contextmanager
    def lock(self):
        # A session-level lock survives step commits, but not a process crash. Always release
        # before returning the physical connection to the pool, including exception paths.
        key = dict(key=f"shircode.run.{self.args['s']}.{self.args['a']}")
        with self.engine.connect() as c:
            try:
                with c.begin():
                    owned = c.scalar(
                        text("SELECT pg_try_advisory_lock(hashtextextended(:key,0))"), key
                    )
            except SQLAlchemyError:
                # A commit error after acquisition must never return a locked session.
                c.invalidate()
                raise
            if not owned:
                yield None
                return
            try:
                yield c
            finally:
                try:
                    c.rollback()
                    c.execute(text("SELECT pg_advisory_unlock(hashtextextended(:key,0))"), key)
                except SQLAlchemyError:
                    c.invalidate()

    def claim(self, c):
        with c.begin():
            # No live runner can own this queue while we hold the owner lock. Preserve old
            # steps, but never replay a partially executed task without explicit approval.
            c.execute(
                text(
                    "UPDATE shircode_jobs SET status=CASE WHEN status='stopping' THEN 'stopped'"
                    " ELSE 'interrupted' END,"
                    " error=CASE WHEN status='running' THEN 'interrupted' END,"
                    f" finished_at=now(),updated_at=now() WHERE {_OWNER}"
                    " AND status IN ('running','stopping')"
                ),
                self.args,
            )
            row = (
                c.execute(
                    text(
                        "UPDATE shircode_jobs SET status='running',"
                        "started_at=now(),updated_at=now()"
                        f" WHERE {_OWNER} AND id=(SELECT id FROM shircode_jobs WHERE {_OWNER}"
                        " AND status='queued' ORDER BY created_at,id LIMIT 1 FOR UPDATE)"
                        " AND status='queued' RETURNING id,payload"
                    ),
                    self.args,
                )
                .mappings()
                .first()
            )
            return row

    def running(self, job_id):
        with self.engine.connect() as c:
            return c.scalar(
                text(f"SELECT status='running' FROM shircode_jobs WHERE {_OWNER} AND id=:id"),
                dict(**self.args, id=job_id),
            )

    def record(self, c, job_id, event):
        step = {k: event[k] for k in ("step", "agent", "detail") if k in event}
        with c.begin():
            return c.scalar(
                text(
                    "UPDATE shircode_jobs SET events=events || CAST(:step AS jsonb),"
                    "updated_at=now()"
                    f" WHERE {_OWNER} AND id=:id AND status='running' RETURNING 1"
                ),
                dict(**self.args, id=job_id, step=_json([step])),
            )

    def finish(self, c, job_id, status, error=None, result="{}"):
        with c.begin():
            c.execute(
                text(
                    "UPDATE shircode_jobs SET updated_at=now(),finished_at=now(),"
                    " status=CASE WHEN status='stopping' THEN 'stopped' ELSE :status END,"
                    " error=CASE WHEN status='running' THEN CAST(:error AS text) END,"
                    " result=CASE WHEN status='running' THEN CAST(:result AS jsonb) ELSE '{}' END"
                    f" WHERE {_OWNER} AND id=:id AND status IN ('running','stopping')"
                ),
                dict(**self.args, id=job_id, status=status, error=error, result=result),
            )


class Runner:
    """Wake on startup/submission and go idle after draining the current local user's queue."""

    def __init__(self, engine, scope, guard, execute, sources):
        self.engine = engine
        self.scope = scope
        self.guard = guard
        self.execute = execute
        self.sources = sources
        self.closing = Event()
        self.mutex = Lock()
        self.thread = None
        self.requested = False

    def jobs(self):
        return Jobs(self.engine, self.scope, self.guard(True), self.sources)

    def wake(self):
        with self.mutex:
            if self.closing.is_set():
                return
            self.requested = True
            if self.thread is None:
                self.thread = Thread(target=self._drain, name="shircode-queue", daemon=True)
                self.thread.start()

    def close(self):
        self.closing.set()
        with self.mutex:
            worker = self.thread
        if worker is not None:
            worker.join(timeout=2)

    def _drain(self):
        try:
            while not self.closing.is_set():
                with self.mutex:
                    self.requested = False
                jobs = self.jobs()
                if jobs.pending():
                    with jobs.lock() as connection:
                        if connection is None:
                            # Another instance is still processing; remain available for takeover.
                            self.closing.wait(1)
                            continue
                        job = jobs.claim(connection)
                        if job is not None:
                            self._run(jobs, connection, job)
                            continue
                with self.mutex:
                    if not self.requested:
                        return
        except PermissionError:
            pass
        except Exception as exc:
            log.warning("ShirCode queue paused (%s)", type(exc).__name__)
        finally:
            with self.mutex:
                self.thread = None
                again = self.requested
            if again:
                self.wake()

    def _run(self, jobs, c, job):
        stop = Event()
        complete = Event()
        denied = Event()
        job_id = job["id"]
        payload = job["payload"]
        actor = jobs.args["a"]

        def check_owner():
            if self.guard(True) != actor:
                raise PermissionError()

        def watch():
            # Stop can come from a second process. Do not wait for the next streamed token.
            while not complete.wait(0.35):
                try:
                    check_owner()
                    if self.closing.is_set() or not jobs.running(job_id):
                        stop.set()
                        return
                except Exception:
                    denied.set()
                    stop.set()
                    return

        watcher = Thread(target=watch, name="shircode-stop", daemon=True)
        watcher.start()
        error = "execution_failed"
        result = "{}"
        try:
            check_owner()
            with c.begin():
                jobs._check(c, payload)
            if self.closing.is_set() or not jobs.running(job_id):
                stop.set()
            if not stop.is_set():
                payload.pop("_workspace", None)
                events = self.execute(payload, actor, self.scope, self.engine, stop)
                try:
                    for event in events:
                        if stop.is_set() or self.closing.is_set():
                            break
                        if event.get("error"):
                            error = _identifier(event["error"])
                            break
                        if event.get("done"):
                            check_owner()
                            result = _public_result(event)
                            error = None
                            break
                        if event.get("step") and not jobs.record(c, job_id, event):
                            stop.set()
                            break
                finally:
                    if hasattr(events, "close"):
                        events.close()
        except JobError as exc:
            error = str(exc)
        except (ModelError, PolicyDenied) as exc:
            error = _identifier(str(exc))
        except PermissionError:
            error = "permission.denied"
        except Exception as exc:
            log.warning("ShirCode execution failed (%s)", type(exc).__name__)
            error = "execution_failed"
        finally:
            complete.set()
            watcher.join(timeout=1)
        if denied.is_set():
            error = "permission.denied"
        if self.closing.is_set():
            jobs.finish(c, job_id, "interrupted", "interrupted")
        elif error is not None or stop.is_set():
            jobs.finish(c, job_id, "failed", error or "execution_failed")
        else:
            jobs.finish(c, job_id, "done", result=result)
