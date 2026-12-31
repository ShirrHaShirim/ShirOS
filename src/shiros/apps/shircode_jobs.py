"""Authenticated owner-only API for local projects, queue history and explicit retries."""

from contextlib import asynccontextmanager
from threading import Event, Lock
from typing import Literal
from uuid import UUID

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from shiros.rag_domains import ALL
from shiros.shircode_jobs import JobError, Runner, install


class Request(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True, str_strip_whitespace=True)


class Listing(Request):
    project_id: UUID | None = None
    limit: int = Field(default=40, ge=1, le=100)
    offset: int = Field(default=0, ge=0, le=1_000_000)


class Project(Request):
    project_id: UUID | None = None
    name: str = Field(min_length=1, max_length=100)
    notes: str = Field(default="", max_length=8000)


class Detail(Request):
    id: UUID


class Retry(Detail):
    request_id: UUID | None = None
    settings_revision: str | None = Field(default=None, max_length=64)


class Submit(Request):
    request_id: UUID | None = None
    project_id: UUID | None = None
    query: str = Field(min_length=1, max_length=32000)
    mode: Literal["plan", "research", "execute", "review", "auto"] = "auto"
    workspace: str = Field(default="", max_length=64)
    profile: str = Field(default="", max_length=64)
    reviewer: str = Field(default="", max_length=64)
    settings_revision: str | None = Field(default=None, max_length=64)
    sources: list[str] = Field(default_factory=list, max_length=12)


_SCHEMAS = {
    "list": Listing,
    "project": Project,
    "submit": Submit,
    "detail": Detail,
    "stop": Detail,
    "retry": Retry,
}


def mount(app, engine, scope, guard, execute, sources=()):
    sources = tuple(s for s in sources if s in ALL)
    ready = Event()
    ddl = Lock()
    runner = Runner(engine, scope, guard, execute, sources)

    @asynccontextmanager
    async def lifespan(_app):
        nonlocal runner
        if runner.closing.is_set():
            runner = Runner(engine, scope, guard, execute, sources)
        runner.wake()
        try:
            yield
        finally:
            await run_in_threadpool(runner.close)

    router = APIRouter(lifespan=lifespan)

    @router.post("/ui-api/shircode/{action}")
    def tasks(action: str, value: dict):
        try:
            jobs = runner.jobs()
            if action not in _SCHEMAS:
                raise JobError("not_found")
            args = _SCHEMAS[action].model_validate(value).model_dump()
            if any("\x00" in field for field in args.values() if isinstance(field, str)):
                raise JobError("request.invalid")
            if not ready.is_set():
                with ddl:
                    if not ready.is_set():
                        install(engine)
                        ready.set()
            if action == "project":
                return jobs.project(**args)
            if action == "list":
                from shiros.shircode_workspace import list_workspaces

                reply = jobs.listing(**args)
                reply["workspaces"] = list_workspaces()
                if any(j["status"] in ("running", "stopping", "queued") for j in reply["jobs"]):
                    runner.wake()
                return reply
            if action in ("submit", "retry"):
                job_id = jobs.enqueue(args)
                runner.wake()
                return jobs.detail(job_id)
            if action == "stop":
                return jobs.stop(args["id"])
            return jobs.detail(args["id"])
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, 403)
        except JobError as exc:
            code = str(exc)
            status = {
                "not_found": 404,
                "settings.changed": 409,
                "id_conflict": 409,
                "already_running": 409,
                "not_retryable": 409,
                "workspace.denied": 403,
                "workspace.changed": 409,
                "local_only": 403,
                "queue_full": 429,
            }.get(code, 400)
            return JSONResponse({"error": code}, status)
        except (ValidationError, ValueError):
            return JSONResponse({"error": "request.invalid"}, 422)
        except SQLAlchemyError:
            return JSONResponse({"error": "jobs.unavailable"}, 503)

    app.include_router(router)
