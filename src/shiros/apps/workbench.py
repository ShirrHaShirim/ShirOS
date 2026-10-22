"""Loopback browser adapter. Browser clients never select their identity or scope."""

import asyncio
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Event as ThreadEvent
from typing import Any, Literal
from urllib.parse import quote
from uuid import UUID

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Engine, text
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from shiros import tags
from shiros.core.retrieval import SearchRequest
from shiros.domains.art import ArtRequest, ArtService
from shiros.domains.art_objects import ArtObjectService, ObjectRequest
from shiros.domains.music import MusicRequest, MusicService
from shiros.file_library import FileLibrary, FileRequest
from shiros.identity import DatabasePermissions, LocalIdentity
from shiros.markdown_export import memory_markdown
from shiros.memory_limits import MAX_MEMORY_CHARS, MAX_MEMORY_REQUEST_BYTES
from shiros.review_workflow import ReviewWorkflow
from shiros.shared_memory import build_shared_memory
from shiros.visibility import visible_memory

WEB_ROOT = Path(__file__).parent / "web"


class BrowserGuard:
    def __init__(self, app: ASGIApp, port: int, token: str) -> None:
        self.app, self.port, self.token = app, port, token

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = dict(scope["headers"])
        host = headers.get(b"host", b"").decode("latin1")
        origin = headers.get(b"origin", b"").decode("latin1")
        allowed = f"127.0.0.1:{self.port}"
        api = scope["path"].startswith("/ui-api/")
        capture = scope["path"].startswith("/capture/")
        extension_origin = capture and origin.startswith(
            ("chrome-extension://", "moz-extension://")
        )
        client = scope.get("client")
        denied = (
            host != allowed
            or (client is not None and client[0] not in ("127.0.0.1", "::1", "testclient"))
            or (origin and origin != f"http://{allowed}" and not extension_origin)
            or (headers.get(b"sec-fetch-site") == b"cross-site" and not extension_origin)
            or (
                api
                and not secrets.compare_digest(
                    headers.get(b"x-shiros-token", b""), self.token.encode("ascii")
                )
            )
        )
        if denied:
            await JSONResponse({"error": "permission.denied"}, status_code=403)(
                scope, receive, send
            )
            return
        if api or capture:
            if scope["method"] != "POST" or not headers.get(b"content-type", b"").startswith(
                b"application/json"
            ):
                await JSONResponse({"error": "request.invalid"}, status_code=400)(
                    scope, receive, send
                )
                return
            body = bytearray()
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return
                body.extend(message.get("body", b""))
                limit = (
                    70_000_000
                    if capture
                    or scope["path"]
                    in {
                        "/ui-api/files/upload",
                        "/ui-api/files/conversation-import",
                        "/ui-api/conversations/import",
                    }
                    else 12000000
                    if scope["path"] == "/ui-api/music/image-upload"
                    else 135000000
                    if scope["path"]
                    in {
                        "/ui-api/art/visual/create",
                        "/ui-api/art/visual/metadata-save",
                        "/ui-api/art/film/create",
                        "/ui-api/art/film/metadata-save",
                    }
                    else MAX_MEMORY_REQUEST_BYTES
                )
                if len(body) > limit:
                    await JSONResponse({"error": "intake.too_large"}, status_code=413)(
                        scope, receive, send
                    )
                    return
                if not message.get("more_body", False):
                    break

            async def buffered() -> Message:
                return {"type": "http.request", "body": bytes(body), "more_body": False}

            receive = buffered

        async def protected(message: Message) -> None:
            if message["type"] == "http.response.start":
                message["headers"] = list(message.get("headers", [])) + [
                    (b"cache-control", b"no-store"),
                    (b"x-content-type-options", b"nosniff"),
                    (b"referrer-policy", b"no-referrer"),
                    (b"cross-origin-resource-policy", b"same-origin"),
                    (
                        b"content-security-policy",
                        b"default-src 'self'; script-src 'self'; "
                        b"style-src 'self'; img-src 'self' blob:; connect-src 'self'; "
                        b"frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
                    ),
                ]
            await send(message)

        await self.app(scope, receive, protected)


class BrowserInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID | None = None
    title: str = Field(default="note.txt", max_length=250)
    sources: list[dict[str, Any]] | None = Field(default=None, max_length=30)
    text: str = Field(default="", max_length=MAX_MEMORY_CHARS)
    query: str = Field(default="", max_length=1000)
    mode: Literal["keyword", "semantic", "hybrid", "structured"] = "keyword"
    kind: Literal["text", "markdown", "json", "csv", "intake_source", "memory"] = "text"
    hidden: bool = False
    revision: int | None = Field(default=None, ge=1)
    name: str = Field(default="", max_length=64)
    parent_id: UUID | None = None
    tag_id: UUID | None = None
    untagged: bool = False
    tag_ids: list[UUID] = Field(default_factory=list, max_length=30)
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=20, ge=1, le=100)


def create_workbench(
    engine: Engine,
    identity: LocalIdentity,
    scope_id: UUID,
    port: int = 8001,
    token: str | None = None,
    music_enabled: bool = True,
) -> FastAPI:
    from shiros.capture import CaptureInput, CaptureService, CaptureSnapshot
    from shiros.capture_worker import CaptureWorker

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        worker = CaptureWorker(engine, scope_id)
        worker.start()
        try:
            yield
        finally:
            worker.close()

    app = FastAPI(
        title="ShirOS Workbench",
        version="0.8.7",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )
    token = token or secrets.token_urlsafe(32)
    workflow = ReviewWorkflow(engine, identity, Path(".local/inbox"))
    app.add_middleware(BrowserGuard, port=port, token=token)
    app.mount("/assets", StaticFiles(directory=WEB_ROOT), name="assets")

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, __: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": "request.invalid"}, status_code=422)

    @app.get("/", response_class=HTMLResponse)
    def index() -> str:
        html = (WEB_ROOT / "index.html").read_text(encoding="utf-8")
        if not music_enabled:
            html = html.replace('<script src="/assets/music.js" defer></script>', "")
            html = html.replace(
                '<button class="nav-item" data-view="art">',
                '<button hidden class="nav-item" data-view="disabled-art">',
            )
        return html

    @app.get("/workbench-health")
    def health() -> dict[str, str]:
        return {"service": "ShirOS Workbench", "stage": "local-workbench", "version": "0.8.7"}

    @app.post("/ui-api/capture/{action}")
    def capture_manage(action: str, value: CaptureInput) -> JSONResponse:
        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "read")
            return JSONResponse(
                jsonable_encoder(CaptureService(engine, actor, scope_id).manage(action, value))
            )
        except PermissionError as error:
            return JSONResponse({"error": str(error)}, status_code=403)
        except ValueError as error:
            return JSONResponse({"error": str(error)}, status_code=400)

    @app.post("/capture/{grant_id}/authorize")
    def capture_authorize(grant_id: UUID, value: CaptureInput, request: Request) -> JSONResponse:
        try:
            secret = request.headers.get("X-Capture-Token", "")
            if not secret:
                raise PermissionError("capture.not_authorized")
            with engine.begin() as c:
                grant = CaptureService.authorize(c, grant_id, secret)
                if grant["scope_id"] != scope_id:
                    raise PermissionError("capture.not_authorized")
            return JSONResponse(
                {
                    "provider": grant["provider"],
                    "conversation_id": grant["conversation_id"],
                    "all_conversations": grant["is_bulk"],
                    "include_files": grant["include_files"],
                }
            )
        except PermissionError as error:
            return JSONResponse({"error": str(error)}, status_code=403)
        except Exception:
            return JSONResponse({"error": "capture.storage_unavailable"}, status_code=503)

    @app.post("/capture/{grant_id}")
    def capture_receive(grant_id: UUID, value: CaptureSnapshot, request: Request) -> JSONResponse:
        try:
            secret = request.headers.get("X-Capture-Token", "")
            if not secret:
                raise PermissionError("capture.not_authorized")
            with engine.connect() as c:
                grant = (
                    c.execute(
                        text(
                            "SELECT actor_id,scope_id FROM capture_grants WHERE id=:id "
                            "AND scope_id=:scope"
                        ),
                        {"id": grant_id, "scope": scope_id},
                    )
                    .mappings()
                    .first()
                )
            if grant is None:
                raise PermissionError("capture.not_authorized")
            service = CaptureService(engine, grant["actor_id"], scope_id)
            return JSONResponse(jsonable_encoder(service.ingest(grant_id, value, secret)))
        except PermissionError as error:
            return JSONResponse({"error": str(error)}, status_code=403)
        except ValueError as error:
            return JSONResponse({"error": str(error)}, status_code=400)
        except Exception as error:
            # Never echo database statements, payloads or the default HTML/text 500 response.
            code = getattr(getattr(error, "orig", None), "sqlstate", None)
            return JSONResponse(
                {
                    "error": "capture.schema_not_ready"
                    if code in {"42703", "42P01"}
                    else "capture.storage_unavailable"
                },
                status_code=503,
            )

    from shiros.knowledge import KnowledgeRequest, KnowledgeService
    from shiros.preferences import ThemeRequest, preference

    @app.post("/ui-api/preferences/theme")
    def theme_preference(value: ThemeRequest) -> JSONResponse:
        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "read")
            return JSONResponse(preference(engine, actor, scope_id, value))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)

    @app.post("/ui-api/knowledge/{action}")
    def knowledge_action(action: str, value: KnowledgeRequest) -> JSONResponse:
        from fastapi.encoders import jsonable_encoder

        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "read")
            result = KnowledgeService(engine, actor, scope_id).run(
                action, value, trusted_review=True
            )
            return JSONResponse(jsonable_encoder(result))
        except PermissionError as error:
            return JSONResponse({"error": str(error)}, status_code=403)
        except ValueError as error:
            return JSONResponse({"error": str(error)}, status_code=400)

    @app.post("/ui-api/conversations/import")
    def conversation_import(value: FileRequest) -> JSONResponse:
        from shiros.capture_export import import_export

        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "admin")
            return JSONResponse(jsonable_encoder(import_export(engine, actor, scope_id, value)))
        except PermissionError as error:
            return JSONResponse({"error": str(error)}, status_code=403)
        except ValueError as error:
            return JSONResponse({"error": str(error)}, status_code=400)

    @app.post("/ui-api/files/{action}")
    def files_action(action: str, value: FileRequest) -> Response:
        try:
            with engine.connect() as connection:
                actor = workflow._actor(connection, scope_id, "read")
            result = FileLibrary(engine, actor, scope_id).run(action, value)
            if action == "read":
                return Response(
                    result["content"],
                    media_type="application/octet-stream",
                    headers={
                        "Content-Disposition": "attachment; filename*=UTF-8''"
                        + quote(result["filename"])
                    },
                )
            return JSONResponse(jsonable_encoder(result))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError as error:
            return JSONResponse({"error": str(error)}, status_code=400)
        except Exception:
            return JSONResponse({"error": "files.operation_failed"}, status_code=503)

    @app.post("/ui-api/music/{action}")
    async def music_action(request: Request, action: str, value: MusicRequest) -> Response:
        if not music_enabled:
            return JSONResponse({"error": "music.disabled"}, status_code=404)
        try:
            cancelled = ThreadEvent() if action == "list" and value.query.strip() else None

            def perform() -> dict[str, Any]:
                with engine.connect() as connection:
                    actor = workflow._actor(connection, scope_id, "read")
                return MusicService(engine, actor, scope_id).run(action, value, cancelled=cancelled)

            job = asyncio.create_task(asyncio.to_thread(perform))
            try:
                if cancelled is not None:
                    while not job.done():
                        if await request.is_disconnected():
                            cancelled.set()
                            try:
                                await job
                            except Exception:
                                pass
                            return Response(status_code=499)
                        await asyncio.wait({job}, timeout=0.05)
                result = await job
            finally:
                if cancelled is not None:
                    cancelled.set()
            if action == "image-read":
                return Response(content=result["data"], media_type=result["media_type"])
            return JSONResponse(jsonable_encoder(result))
        except PermissionError as error:
            return JSONResponse({"error": str(error)}, status_code=403)
        except ValueError as error:
            code = str(error)
            return JSONResponse(
                {"error": code if code.startswith("music.") else "music.invalid_request"},
                status_code=400,
            )
        except Exception:
            return JSONResponse({"error": "music.operation_failed"}, status_code=503)

    def art_action(section: str, action: str, value: ArtRequest) -> JSONResponse:
        try:
            with engine.connect() as connection:
                actor = workflow._actor(connection, scope_id, "read")
            service = ArtService(engine, actor, scope_id)
            result = (
                service.people(action, value) if section == "people" else service.run(action, value)
            )
            return JSONResponse(jsonable_encoder(result))
        except PermissionError as error:
            return JSONResponse({"error": str(error)}, status_code=403)
        except ValueError as error:
            code = str(error)
            status = (
                409
                if code.endswith("revision_conflict")
                else 404
                if code.endswith("not_found")
                else 400
            )
            return JSONResponse({"error": code}, status_code=status)
        except Exception:
            return JSONResponse({"error": "art.storage_unavailable"}, status_code=503)

    @app.post("/ui-api/art/literature/{action}")
    def literature_action(action: str, value: ArtRequest) -> JSONResponse:
        return art_action("literature", action, value)

    @app.post("/ui-api/art/people/{action}")
    def art_people_action(action: str, value: ArtRequest) -> JSONResponse:
        return art_action("people", action, value)

    @app.post("/ui-api/art/works/detail")
    def art_work_detail(value: ArtRequest) -> JSONResponse:
        with engine.connect() as connection:
            domain = connection.scalar(
                text("SELECT domain FROM art_works WHERE scope_id=:s AND id=:id"),
                {"s": scope_id, "id": value.id},
            )
        if domain == "literature":
            return art_action("literature", "detail", value)
        return object_action("visual", "detail", ObjectRequest(id=value.id, domain=domain))

    def object_service() -> ArtObjectService:
        with engine.connect() as connection:
            actor = workflow._actor(connection, scope_id, "read")
        service = ArtObjectService(engine, actor, scope_id)
        service.media_secret = token
        return service

    @app.post("/ui-api/art/{section}/{action}")
    def object_action(section: str, action: str, value: ObjectRequest) -> JSONResponse:
        if section not in {"film", "visual"}:
            return JSONResponse({"error": "art.unknown_action"}, status_code=404)
        try:
            return JSONResponse(
                jsonable_encoder(object_service().run_object(section, action, value))
            )
        except PermissionError as error:
            return JSONResponse({"error": str(error)}, status_code=403)
        except ValueError as error:
            code = str(error)
            return JSONResponse(
                {"error": code},
                status_code=409
                if code.endswith("revision_conflict")
                else 404
                if code.endswith("not_found")
                else 400,
            )
        except Exception:
            return JSONResponse({"error": "art.storage_unavailable"}, status_code=503)

    @app.get("/art-media/{work_id}/{source_id}")
    def art_media(work_id: UUID, source_id: UUID, key: str) -> Response:
        try:
            return FileResponse(object_service().local_video(work_id, source_id, key))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError:
            return JSONResponse({"error": "art.source_not_found"}, status_code=404)

    @app.post("/ui-api/{action}")
    def action(action: str, value: BrowserInput) -> Response:
        try:
            result: Any
            if action == "export-md":
                with engine.connect() as connection:
                    actor = workflow._actor(connection, scope_id, "read")
                output = []
                if value.id is not None:
                    memory = workflow.memory(scope_id, value.id)
                    if memory is None:
                        raise ValueError("source.not_found")
                    from shiros.memory_metadata import details

                    with engine.connect() as connection:
                        item = {**memory.model_dump(mode="json"), **details(connection, memory)}
                    item["tags"] = tags.memory_tags(engine, actor, scope_id, value.id)
                    output.append(memory_markdown(item))
                else:
                    offset = 0
                    while True:
                        page = tags.library(engine, actor, scope_id, offset=offset, limit=100)
                        output.extend(memory_markdown(item) for item in page["items"])
                        offset += 100
                        if offset >= page["total"]:
                            break
                return Response(
                    "\n\n---\n\n".join(output) or "# ShirOS\n\n暂无记忆。\n",
                    media_type="text/markdown; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="shiros-memories.md"'},
                )
            if action in (
                "tags",
                "tag-create",
                "tag-update",
                "tag-delete",
                "memory-tags",
                "set-memory-tags",
                "library",
            ):
                with engine.connect() as connection:
                    actor = workflow._actor(connection, scope_id, "read")
                if action == "tags":
                    result = {"items": tags.list_tags(engine, actor, scope_id)}
                elif action == "tag-create":
                    result = tags.create_tag(engine, actor, scope_id, value.name, value.parent_id)
                elif action == "library":
                    result = tags.library(
                        engine,
                        actor,
                        scope_id,
                        value.tag_id,
                        value.offset,
                        value.limit,
                        value.untagged,
                    )
                else:
                    if value.id is None:
                        raise ValueError("request.invalid")
                    if action == "tag-update":
                        result = tags.update_tag(
                            engine, actor, scope_id, value.id, value.name, value.parent_id
                        )
                    elif action == "tag-delete":
                        result = tags.delete_tag(engine, actor, scope_id, value.id)
                    elif action == "memory-tags":
                        result = {"items": tags.memory_tags(engine, actor, scope_id, value.id)}
                    else:
                        result = {
                            "items": tags.set_memory_tags(
                                engine, actor, scope_id, value.id, value.tag_ids
                            )
                        }
            elif action in ("session", "memories"):
                with engine.connect() as connection:
                    actor = workflow._actor(connection, scope_id, "read")
                    services = build_shared_memory(engine, DatabasePermissions(connection))
                    if action == "session":
                        count = connection.scalar(
                            text(
                                "SELECT count(*) FROM memories m WHERE scope_id=:scope AND "
                                "NOT EXISTS(SELECT 1 FROM memories n "
                                "WHERE n.supersedes_id=m.id) AND " + visible_memory()
                            ),
                            {"scope": scope_id},
                        )
                        result = {
                            "scope": scope_id,
                            "locale": "zh-CN",
                            "principal": "local",
                            "stats": {
                                "memories": count,
                                "candidates": len(workflow.queue(scope_id)),
                            },
                        }
                    else:
                        hits = asyncio.run(
                            services.retrieval.search(
                                actor,
                                SearchRequest(
                                    scope_ids=(scope_id,),
                                    query=value.query,
                                    mode=value.mode,
                                    limit=value.limit,
                                ),
                            )
                        )
                        from shiros.memory_metadata import details

                        result = {
                            "items": [
                                {
                                    **hit.memory.model_dump(mode="json"),
                                    **details(connection, hit.memory),
                                    "text": hit.memory.text[:2000],
                                    "text_length": len(hit.memory.text),
                                    "truncated": len(hit.memory.text) > 2000,
                                }
                                for hit in hits
                            ]
                        }
            elif action == "queue":
                candidates = workflow.queue(scope_id)
                with engine.connect() as connection:
                    sources = {
                        row.id: row
                        for row in connection.execute(
                            text(
                                "SELECT id,title,kind FROM review_sources WHERE "
                                "scope_id=:scope AND id=ANY(CAST(:ids AS uuid[]))"
                            ),
                            {"scope": scope_id, "ids": [item.source_id for item in candidates]},
                        )
                    }
                result = {
                    "items": [
                        {
                            **item.model_dump(mode="json"),
                            "text": item.text[:2000],
                            "original_text": item.original_text[:2000],
                            "text_length": len(item.text),
                            "truncated": len(item.text) > 2000,
                            "title": item.proposed_title or sources[item.source_id].title,
                            "kind": sources[item.source_id].kind,
                        }
                        for item in candidates
                    ]
                }
            elif action == "preview":
                suffix = {"text": ".txt", "markdown": ".md", "json": ".json", "csv": ".csv"}.get(
                    value.kind
                )
                if suffix is None:
                    raise ValueError("intake.invalid_type")
                title = value.title if Path(value.title).suffix else value.title + suffix
                result = workflow.preview_text(scope_id, title, value.text)
            else:
                if value.id is None:
                    raise ValueError("request.invalid")
                if action == "stage":
                    result = workflow.stage(scope_id, value.id)
                elif action == "inspect":
                    result = workflow.inspect(scope_id, value.id)
                    result["candidate"]["title"] = result["source"]["title"]
                elif action == "edit":
                    result = workflow.edit(
                        scope_id,
                        value.id,
                        value.text,
                        value.title if "title" in value.model_fields_set else None,
                        value.sources,
                    )
                elif action == "approve":
                    if value.revision is None:
                        raise ValueError("request.invalid")
                    result = workflow.approve(scope_id, value.id, value.revision)
                elif action == "reject":
                    result = workflow.reject(scope_id, value.id)
                elif action == "memory":
                    memory = workflow.memory(scope_id, value.id)
                    result = {"memory": None}
                    if memory:
                        with engine.connect() as connection:
                            actor = workflow._actor(connection, scope_id, "read")
                            services = build_shared_memory(engine, DatabasePermissions(connection))
                            source = asyncio.run(
                                services.retrieval.source(
                                    actor, scope_id, memory.provenance.source_id
                                )
                            )
                        from shiros.memory_metadata import details

                        with engine.connect() as connection:
                            metadata = details(connection, memory)
                        result = {
                            "memory": {
                                **memory.model_dump(mode="json"),
                                **metadata,
                                "tags": tags.memory_tags(engine, actor, scope_id, memory.memory_id),
                            },
                            "source": source,
                        }
                elif action == "revoke":
                    workflow.revoke(scope_id, value.id, value.kind)
                    result = {"ok": True}
                elif action == "hide":
                    workflow.hide(scope_id, value.id, value.hidden)
                    result = {"ok": True}
                else:
                    raise ValueError("request.invalid")
            return JSONResponse(jsonable_encoder(result))
        except PermissionError as error:
            return JSONResponse({"error": str(error)}, status_code=403)
        except ValueError as error:
            code = str(error)
            allowed = {
                "candidate.not_found",
                "candidate.closed",
                "candidate.revision_conflict",
                "intake.invalid_path",
                "intake.invalid_type",
                "intake.too_large",
                "intake.invalid_content",
                "intake.empty",
                "request.invalid",
                "source.not_found",
                "memory.empty_content",
                "memory.revision_conflict",
                "memory.invalid_metadata",
                "memory.invalid_title",
                "memory.invalid_source_id",
                "memory.too_many_sources",
            }
            return JSONResponse(
                {"error": code if code in allowed else "request.invalid"}, status_code=400
            )
        except Exception:
            return JSONResponse({"error": "operation.failed"}, status_code=503)

    return app
