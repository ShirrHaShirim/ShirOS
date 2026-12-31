"""Loopback browser adapter. Browser clients never select their identity or scope."""

import asyncio
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Event as ThreadEvent
from threading import Thread
from typing import Any, Literal
from unicodedata import normalize
from urllib.parse import quote
from uuid import UUID

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Engine, text
from starlette.middleware.gzip import GZipMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from shiros import __version__, tags
from shiros.apps.workbench_search import JumpRequest, sections, suggestions
from shiros.content_review import ArtReviewQueue, set_mode
from shiros.content_review import settings as review_settings
from shiros.core.retrieval import SearchRequest
from shiros.domains.art import ArtRequest, ArtService
from shiros.domains.art_objects import ArtObjectService, ObjectRequest
from shiros.domains.music import MusicRequest, MusicService
from shiros.file_library import FileLibrary, FileRequest
from shiros.file_thumbnails import ThumbnailRequest, file_thumbnail
from shiros.file_writes import (
    FileManageRequest,
    FileWrite,
    file_versions,
    manage_file,
    write_file,
)
from shiros.finance import FinanceRequest, FinanceService
from shiros.identity import DatabasePermissions, LocalIdentity
from shiros.knowledge_base import KBRequest, KnowledgeBaseService, promote_entry_to_memory
from shiros.lean_verifier import (
    LeanRunsQuery,
    LeanService,
    LeanStatusRequest,
    LeanVerifyRequest,
)
from shiros.markdown_export import memory_markdown
from shiros.memory_limits import MAX_MEMORY_CHARS, MAX_MEMORY_REQUEST_BYTES
from shiros.python_runner import (
    PythonLabService,
    PythonRunRequest,
    PythonStopRequest,
    PythonRunsQuery,
    PythonStatusRequest,
)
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
        workspace_page = scope["path"] == "/workspace-page"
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
                workspace_page
                and (
                    scope["method"] != "GET"
                    or headers.get(b"sec-fetch-site") != b"same-origin"
                    or headers.get(b"sec-fetch-dest") != b"iframe"
                )
            )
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
        private_owner = scope["path"].startswith("/private-owner/")
        if api or capture or private_owner:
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
                    if capture or private_owner
                    or scope["path"]
                    in {
                        "/ui-api/assistant/chat","/ui-api/assistant/search","/ui-api/files/upload",
                        "/ui-api/files/create-text",
                        "/ui-api/files/save-text",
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

            upstream = receive
            replayed = False

            async def buffered() -> Message:
                nonlocal replayed
                if replayed:
                    return await upstream()
                replayed = True
                return {"type": "http.request", "body": bytes(body), "more_body": False}

            receive = buffered

        async def protected(message: Message) -> None:
            if message["type"] == "http.response.start":
                # Only the dedicated child document can be framed. It cannot
                # embed a second workbench, even from this origin.
                frames = (
                    b"frame-ancestors 'self'; frame-src 'none'; "
                    if workspace_page and message["status"] == 200
                    else b"frame-ancestors 'none'; "
                )
                static_asset = (
                    scope["path"].startswith("/assets/")
                    and scope["method"] in {"GET", "HEAD"}
                    and message["status"] in {200, 206, 304}
                )
                message["headers"] = list(message.get("headers", [])) + [
                    (b"cache-control", b"private, no-cache" if static_asset else b"no-store"),
                    (b"x-content-type-options", b"nosniff"),
                    (b"referrer-policy", b"no-referrer"),
                    (b"cross-origin-resource-policy", b"same-origin"),
                    (
                        b"content-security-policy",
                        b"default-src 'self'; script-src 'self'; "
                        b"style-src 'self'; img-src 'self' blob:; connect-src 'self'; "
                        + frames + b"base-uri 'none'; form-action 'self'",
                    ),
                ]
            await send(message)

        await self.app(scope, receive, protected)


class BrowserInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID | None = None
    request_id: UUID | None = None
    title: str = Field(default="note.txt", max_length=250)
    sources: list[dict[str, Any]] | None = Field(default=None, max_length=30)
    text: str = Field(default="", max_length=MAX_MEMORY_CHARS)
    query: str = Field(default="", max_length=1000)
    memory_mode: Literal["keyword", "light", "medium", "deep"] = "keyword"
    mode: Literal["keyword", "semantic", "hybrid", "structured"] = "keyword"
    kind: Literal["text", "markdown", "json", "csv", "intake_source", "memory"] = "text"
    hidden: bool = False
    revision: int | None = Field(default=None, ge=1)
    name: str = Field(default="", max_length=64)
    parent_id: UUID | None = None
    tag_id: UUID | None = None
    untagged: bool = False
    diary_month: str = Field(default="", max_length=7)
    diary_day: str | None = Field(default=None, max_length=10)
    diary: bool = False
    conversations: bool = False
    personal_archive: Literal["ai_diary", "person_note"] | None = None
    person_relation: tags.PersonRelation | None = None
    personal_entry: Literal["diary", "person_note", "report"] | None = None
    tag_ids: list[UUID] = Field(default_factory=list, max_length=30)
    memory_ids: list[UUID] = Field(default_factory=list, max_length=200)
    target_code: Literal["E1", "E2", "E3", "E4", "E5"] = "E5"
    stability: Literal["permanent", "long", "phase", "transient"] | None = None
    log_category: str | None = Field(default=None, max_length=64)
    text_offset: int = Field(default=0, ge=0)
    text_limit: int = Field(default=8000, ge=1, le=16000)
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=20, ge=1, le=100)


class ContentReviewInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID | None = None
    revision: int | None = Field(default=None, ge=0)
    library: str | None = None
    mode: str | None = None


class ClientPermissionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    client: str = Field(min_length=1, max_length=64)
    capability: str = Field(min_length=1, max_length=40)
    enabled: bool


class FileTextInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID | None = None
    request_id: UUID | None = None
    filename: str = Field(default="", max_length=250)
    content: str = Field(default="", max_length=20_000_000)
    folder_id: UUID | None = None
    expected_revision: int | None = Field(default=None, ge=1)
    target_revision: int | None = Field(default=None, ge=1)
    revision: int | None = Field(default=None, ge=1)
    summary: str = Field(default="", max_length=500)
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=50, ge=1, le=100)


def create_workbench(
    engine: Engine,
    identity: LocalIdentity,
    scope_id: UUID,
    port: int = 8001,
    token: str | None = None,
    music_enabled: bool = True,
    warm: bool = False,
) -> FastAPI:
    from shiros.capture import CaptureInput, CaptureService, CaptureSnapshot
    from shiros.capture_worker import CaptureWorker

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        worker = CaptureWorker(engine, scope_id)
        worker.start()
        from shiros.rag_worker import PassageIndexWorker

        passage_worker = PassageIndexWorker(engine, scope_id)
        passage_worker.start()
        if warm and music_enabled:
            # The first association search otherwise builds the adjacency index
            # in the request path (about two seconds on the full library).
            def prewarm() -> None:
                from shiros.domains import music_images, music_search

                try:
                    music_images.warm()
                    with engine.connect() as connection:
                        music_search._graph(connection, scope_id)
                except Exception:
                    pass

            Thread(target=prewarm, name="music-prewarm", daemon=True).start()
        try:
            yield
        finally:
            passage_worker.close()
            worker.close()

    app = FastAPI(
        title="ShirOS Workbench",
        version=__version__,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )
    token = token or secrets.token_urlsafe(32)
    workflow = ReviewWorkflow(engine, identity, Path(".local/inbox"))
    app.add_middleware(BrowserGuard, port=port, token=token)
    from shiros.apps.private_space import mount_approval, mount_owner
    from shiros.preferences import ThemeRequest, preference
    from shiros.workspace_resume import ResumeWrite, read_resume, write_resume

    def workspace_theme(value: ThemeRequest) -> dict[str, str | bool]:
        with engine.connect() as c:
            actor = workflow._actor(c, scope_id, "read")
        return preference(engine, actor, scope_id, value)

    def read_workspace_theme() -> str | bool | None:
        try:
            result = workspace_theme(ThemeRequest())
        except PermissionError:
            return None
        return result["theme"] if result["saved"] else None

    mount_owner(app, scope_id, read_workspace_theme=read_workspace_theme)
    mount_approval(app, scope_id)
    from shiros.apps.assistant import mount as mount_assistant
    from shiros.lean_studio import mount_lean_studio

    mount_assistant(app, engine, workflow, scope_id, music_enabled)
    mount_lean_studio(app, engine, workflow, scope_id)
    static_assets = GZipMiddleware(
        StaticFiles(directory=WEB_ROOT), minimum_size=1500, compresslevel=4
    )
    app.mount("/assets", static_assets, name="assets")

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, __: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": "request.invalid"}, status_code=422)

    @app.get("/", response_class=HTMLResponse)
    @app.get("/workspace-page", response_class=HTMLResponse)
    def index() -> str:
        html = (WEB_ROOT / "index.html").read_text(encoding="utf-8")
        if not music_enabled:
            html = html.replace('<script src="/assets/music.js" defer></script>', "")
            html = html.replace(
                '<button class="nav-item" data-view="art">',
                '<button hidden class="nav-item" data-view="disabled-art">',
            )
        return html

    @app.post("/ui-api/quick-jump")
    async def quick_jump(request: Request, value: JumpRequest) -> Response:
        def identity_for_search() -> UUID:
            with engine.connect() as c:
                return workflow._actor(c, scope_id, "read")

        try:
            actor = await asyncio.to_thread(identity_for_search)
            items = []
            limit = 4 if value.kind == "all" else 24
            for section in sections(value.kind, music_enabled):
                if await request.is_disconnected():
                    return Response(status_code=499)
                items.extend(await asyncio.to_thread(
                    suggestions, engine, actor, scope_id, section, value.query, limit,
                ))
            folded = value.query.casefold()
            items.sort(key=lambda item: (item["title"].casefold() != folded,
                                         not item["title"].casefold().startswith(folded)))
            return JSONResponse(jsonable_encoder({"items": items}))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)

    @app.post("/ui-api/client-connections")
    def client_connections() -> JSONResponse:
        from shiros.client_connections import connections

        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "admin")
            return JSONResponse(connections(engine, actor, scope_id))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)

    @app.post("/ui-api/client-permissions")
    def client_permissions(value: ClientPermissionInput) -> JSONResponse:
        from shiros.client_connections import set_client_capability

        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "admin")
            return JSONResponse(
                set_client_capability(
                    engine, actor, scope_id, value.client, value.capability, value.enabled
                )
            )
        except PermissionError as error:
            return JSONResponse({"error": str(error)}, status_code=403)
        except ValueError as error:
            return JSONResponse({"error": str(error)}, status_code=400)

    @app.get("/workbench-health")
    def health() -> dict[str, str]:
        return {"service": "ShirOS Workbench", "stage": "local-workbench", "version": app.version}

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

    @app.post("/ui-api/content-review/{action}")
    def content_review_action(action: str, value: ContentReviewInput) -> JSONResponse:
        try:
            with engine.begin() as connection:
                actor = workflow._actor(connection, scope_id, "read")
                if action == "settings":
                    result = review_settings(connection, actor, scope_id)
                elif action == "set-mode":
                    if value.revision is None:
                        raise ValueError("request.invalid")
                    result = set_mode(
                        connection, actor, scope_id, value.library, value.mode, value.revision
                    )
                else:
                    result = None
            if result is None:
                queue = ArtReviewQueue(engine, actor, scope_id)
                if action == "queue":
                    result = {"items": queue.queue()}
                elif action == "inspect" and value.id:
                    result = queue.inspect(value.id)
                elif action in {"approve", "reject"} and value.id and value.revision is not None:
                    result = queue.decide(value.id, value.revision, action == "approve")
                else:
                    raise ValueError("request.invalid")
            return JSONResponse(jsonable_encoder(result))
        except PermissionError as error:
            code = (
                "privacy.credential_content_denied"
                if str(error) == "privacy.credential_content_denied"
                else "permission.denied"
            )
            return JSONResponse({"error": code}, status_code=403)
        except ValueError as error:
            allowed = {
                "candidate.not_found",
                "candidate.closed",
                "candidate.revision_conflict",
                "content_review.revision_conflict",
                "content_review.invalid_mode",
                "music.revision_conflict",
                "art.revision_conflict",
                "literature.revision_conflict",
            }
            code = str(error) if str(error) in allowed else "request.invalid"
            return JSONResponse({"error": code}, status_code=409 if "conflict" in code else 422)

    @app.post("/ui-api/preferences/resume")
    def resume_preference(value: ResumeWrite | None = None) -> JSONResponse:
        try:
            with engine.begin() as c:
                actor = workflow._actor(c, scope_id, "admin")
                applied = value is None or write_resume(c, actor, scope_id, value)
                return JSONResponse(
                    read_resume(c, actor, scope_id), status_code=200 if applied else 409
                )
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)

    @app.post("/ui-api/preferences/theme")
    def theme_preference(value: ThemeRequest) -> JSONResponse:
        try:
            return JSONResponse(workspace_theme(value))
        except PermissionError as error:
            code = (
                "privacy.credential_content_denied"
                if str(error) == "privacy.credential_content_denied"
                else "permission.denied"
            )
            return JSONResponse({"error": code}, status_code=403)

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

    @app.post("/ui-api/finance/{action}")
    def finance_action(action: str, value: FinanceRequest) -> JSONResponse:
        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "read")
            return JSONResponse(FinanceService(engine, actor, scope_id).run(action, value))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError as error:
            code = str(error)
            return JSONResponse(
                {"error": code}, status_code=409 if code.endswith("revision_conflict") else 400
            )

    class AcademicQuestion(BaseModel):
        model_config = ConfigDict(extra="forbid")
        query: str = Field(min_length=1, max_length=4000)
        mode: Literal["light", "medium", "deep", "hybrid", "keyword", "auto", "research"] = "deep"
        backend: Literal["llama.cpp"] = "llama.cpp"

    class AcademicPassage(BaseModel):
        model_config = ConfigDict(extra="forbid")
        citation: str = Field(min_length=1, max_length=512)

    @app.post("/ui-api/kb/passages/search")
    def academic_passages(value: AcademicQuestion) -> JSONResponse:
        from shiros.unified_search import passage_search as search

        try:
            with engine.connect() as c:
                workflow._actor(c, scope_id, "read")
            response = search(
                engine, scope_id, value.query, sources=("knowledge",), limit=6,
                context_chars=4200, mode=value.mode, backend=value.backend,
            )
            return JSONResponse(jsonable_encoder(response))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError:
            return JSONResponse({"error": "rag.invalid_query"}, status_code=400)

    @app.post("/ui-api/kb/passages/read")
    def academic_passage(value: AcademicPassage) -> JSONResponse:
        from shiros.rag_retrieval import read

        try:
            with engine.connect() as c:
                workflow._actor(c, scope_id, "read")
            response = read(
                engine, scope_id, value.citation, sources=("knowledge",),
                before=3, after=3, context_chars=4000,
            )
            return JSONResponse(jsonable_encoder(response))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError:
            return JSONResponse({"error": "rag.invalid_citation"}, status_code=400)

    @app.post("/ui-api/kb/{action}")
    def kb_action(action: str, value: KBRequest) -> JSONResponse:
        from uuid import uuid4

        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "read")
            if action == "promote-to-memory":
                if value.id is None:
                    raise ValueError("kb.entry_not_found")
                return JSONResponse(
                    jsonable_encoder(
                        promote_entry_to_memory(
                            engine,
                            actor,
                            scope_id,
                            value.id,
                            value.request_id or uuid4(),
                            workflow=workflow,
                        )
                    )
                )
            return JSONResponse(
                jsonable_encoder(KnowledgeBaseService(engine, actor, scope_id).run(action, value))
            )
        except PermissionError as error:
            code = (
                "privacy.credential_content_denied"
                if str(error) == "privacy.credential_content_denied"
                else "permission.denied"
            )
            return JSONResponse({"error": code}, status_code=403)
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

    @app.post("/ui-api/lean/status")
    def lean_status_route(value: LeanStatusRequest | None = None) -> JSONResponse:
        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "read")
            refresh = bool(value.refresh) if value is not None else False
            return JSONResponse(
                jsonable_encoder(LeanService(engine, actor, scope_id).status(refresh=refresh))
            )
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)

    @app.post("/ui-api/python/status")
    def python_status_route(value: PythonStatusRequest | None = None) -> JSONResponse:
        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "read")
            refresh = bool(value.refresh) if value is not None else False
            return JSONResponse(
                jsonable_encoder(
                    PythonLabService(engine, actor, scope_id).status(refresh=refresh)
                )
            )
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)

    @app.post("/ui-api/python/run")
    async def python_run_route(value: PythonRunRequest) -> JSONResponse:
        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "read")
            result = await asyncio.to_thread(
                PythonLabService(engine, actor, scope_id).run, value
            )
            return JSONResponse(jsonable_encoder(result))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError as error:
            return JSONResponse({"error": str(error)}, status_code=400)

    @app.post("/ui-api/python/stop")
    def python_stop_route(value: PythonStopRequest) -> JSONResponse:
        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "read")
            return JSONResponse(jsonable_encoder(PythonLabService(engine, actor, scope_id).stop(value)))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError as error:
            return JSONResponse({"error": str(error)}, status_code=400)

    @app.post("/ui-api/python/runs")
    def python_runs_route(value: PythonRunsQuery) -> JSONResponse:
        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "read")
            return JSONResponse(
                jsonable_encoder(PythonLabService(engine, actor, scope_id).list_runs(value))
            )
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError as error:
            code = str(error)
            return JSONResponse(
                {"error": code}, status_code=404 if code.endswith("not_found") else 400
            )

    @app.post("/ui-api/lean/verify")
    async def lean_verify_route(value: LeanVerifyRequest) -> JSONResponse:
        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "read")
            result = await asyncio.to_thread(
                LeanService(engine, actor, scope_id).verify, value
            )
            return JSONResponse(jsonable_encoder(result))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError as error:
            return JSONResponse({"error": str(error)}, status_code=400)

    @app.post("/ui-api/lean/runs")
    def lean_runs_route(value: LeanRunsQuery) -> JSONResponse:
        try:
            with engine.connect() as c:
                actor = workflow._actor(c, scope_id, "read")
            if value.id is not None:
                return JSONResponse(
                    jsonable_encoder(LeanService(engine, actor, scope_id).detail(value.id))
                )
            return JSONResponse(
                jsonable_encoder(LeanService(engine, actor, scope_id).list_runs(value))
            )
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError as error:
            code = str(error)
            return JSONResponse(
                {"error": code}, status_code=404 if code.endswith("not_found") else 400
            )

    @app.post("/ui-api/files/create-text")
    def files_create_text(value: FileTextInput) -> JSONResponse:
        from uuid import uuid4

        try:
            with engine.connect() as connection:
                actor = workflow._actor(connection, scope_id, "admin")
            result = write_file(
                engine,
                actor,
                scope_id,
                FileWrite(
                    request_id=value.request_id or uuid4(),
                    filename=value.filename.strip() or "untitled.md",
                    content=value.content,
                    format="text",
                    folder_id=value.folder_id,
                    origin="user_file",
                    summary=value.summary or "Created in ShirOS workbench",
                ),
                client=None,
            )
            return JSONResponse(jsonable_encoder(result))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError as error:
            return JSONResponse({"error": str(error)}, status_code=400)

    @app.post("/ui-api/files/save-text")
    def files_save_text(value: FileTextInput) -> JSONResponse:
        from uuid import uuid4

        try:
            if value.id is None:
                raise ValueError("files.not_found")
            with engine.connect() as connection:
                actor = workflow._actor(connection, scope_id, "admin")
            result = write_file(
                engine,
                actor,
                scope_id,
                FileWrite(
                    request_id=value.request_id or uuid4(),
                    filename=value.filename.strip() or "untitled.txt",
                    content=value.content,
                    format="text",
                    file_id=value.id,
                    expected_revision=value.expected_revision,
                    origin="user_file",
                    summary=value.summary or "Edited in ShirOS workbench",
                ),
                client=None,
                preserve_text_encoding=True,
            )
            return JSONResponse(jsonable_encoder(result))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError as error:
            code = str(error)
            return JSONResponse(
                {"error": code},
                status_code=409 if code.endswith("revision_conflict") else 400,
            )

    @app.post("/ui-api/files/versions")
    def files_versions_route(value: FileTextInput) -> JSONResponse:
        try:
            if value.id is None:
                raise ValueError("files.not_found")
            with engine.connect() as connection:
                actor = workflow._actor(connection, scope_id, "read")
            return JSONResponse(
                jsonable_encoder(
                    file_versions(engine, actor, scope_id, value.id, value.offset, value.limit)
                )
            )
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError as error:
            return JSONResponse({"error": str(error)}, status_code=400)

    @app.post("/ui-api/files/read-version")
    def files_read_version(value: FileTextInput) -> JSONResponse:
        from shiros.file_access import FileAccess

        try:
            if value.id is None:
                raise ValueError("files.not_found")
            with engine.connect() as connection:
                actor = workflow._actor(connection, scope_id, "read")
            return JSONResponse(
                jsonable_encoder(
                    FileAccess(engine, actor, scope_id).read(
                        value.id,
                        offset=value.offset,
                        limit=min(value.limit * 1000, 65536),
                        format="auto",
                        revision=value.revision,
                    )
                )
            )
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError as error:
            return JSONResponse({"error": str(error)}, status_code=400)

    @app.post("/ui-api/files/restore-version")
    def files_restore_version(value: FileTextInput) -> JSONResponse:
        from uuid import uuid4

        try:
            if value.id is None or value.target_revision is None:
                raise ValueError("files.invalid_request")
            with engine.connect() as connection:
                actor = workflow._actor(connection, scope_id, "admin")
            result = manage_file(
                engine,
                actor,
                scope_id,
                FileManageRequest(
                    request_id=value.request_id or uuid4(),
                    action="restore-version",
                    file_id=value.id,
                    target_revision=value.target_revision,
                    expected_revision=value.expected_revision,
                    summary=value.summary or f"Restored v{value.target_revision}",
                ),
                client=None,
            )
            return JSONResponse(jsonable_encoder(result))
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError as error:
            code = str(error)
            return JSONResponse(
                {"error": code},
                status_code=409 if code.endswith("revision_conflict") else 400,
            )

    @app.post("/ui-api/files/thumbnail")
    def files_thumbnail(value: ThumbnailRequest) -> Response:
        try:
            image = file_thumbnail(engine, identity, scope_id, value)
            return Response(image, media_type="image/jpeg")
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except TimeoutError:
            return JSONResponse(
                {"error": "files.thumbnail_busy"}, status_code=503, headers={"Retry-After": "1"}
            )
        except ValueError as error:
            code = str(error)
            status = 404 if code == "files.not_found" else 415
            return JSONResponse({"error": code}, status_code=status)

    class FilePassageQuery(BaseModel):
        model_config = ConfigDict(extra="forbid")
        query: str = Field(default="", max_length=250)

    @app.post("/ui-api/files/passages")
    def file_passages(value: FilePassageQuery) -> JSONResponse:
        from shiros.rag_files import file_issues, file_status, read_citation, search_files

        try:
            with engine.connect() as connection:
                workflow._actor(connection, scope_id, "read")
            query = value.query.strip()
            if query.startswith("shiros:file:"):
                result = {"results": [read_citation(engine, scope_id, query)]}
            elif query:
                result = search_files(engine, scope_id, query)
            else:
                result = {"issues": file_issues(engine, scope_id)}
            return JSONResponse(jsonable_encoder({
                **result, "status": file_status(engine, scope_id),
            }), headers={"Cache-Control": "no-store"})
        except PermissionError:
            return JSONResponse({"error": "permission.denied"}, status_code=403)
        except ValueError:
            return JSONResponse({"error": "files.invalid_citation"}, status_code=400)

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
        except PermissionError as error:
            code = (
                "privacy.credential_content_denied"
                if str(error) == "privacy.credential_content_denied"
                else "permission.denied"
            )
            return JSONResponse({"error": code}, status_code=403)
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
        except PermissionError as error:
            code = (
                "privacy.credential_content_denied"
                if str(error) == "privacy.credential_content_denied"
                else "permission.denied"
            )
            return JSONResponse({"error": code}, status_code=403)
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
                "diary-calendar",
            ):
                with engine.connect() as connection:
                    actor = workflow._actor(connection, scope_id, "read")
                if action == "tags":
                    result = {"items": tags.list_tags(engine, actor, scope_id)}
                elif action == "tag-create":
                    result = tags.create_tag(engine, actor, scope_id, value.name, value.parent_id)
                elif action == "diary-calendar":
                    result = tags.diary_calendar(engine, actor, scope_id, value.diary_month)
                elif action == "library":
                    result = tags.library(
                        engine,
                        actor,
                        scope_id,
                        value.tag_id,
                        value.offset,
                        value.limit,
                        value.untagged,
                        diary=value.diary,
                        diary_day=value.diary_day,
                        conversations=value.conversations,
                        personal_archive=value.personal_archive,
                        person_relation=value.person_relation,
                        preview_chars=400,
                        query=value.query,
                        passage_mode=value.memory_mode,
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
                    if action == "session":
                        count = connection.scalar(
                            text(
                                "SELECT count(*) FROM memories m WHERE scope_id=:scope AND "
                                "NOT EXISTS(SELECT 1 FROM memories n "
                                "WHERE n.supersedes_id=m.id OFFSET 0) AND " + visible_memory()
                            ),
                            {"scope": scope_id},
                        )
                        memory_pending = workflow.queue_count(connection, actor, scope_id)
                        art_pending = 0
                        owner = DatabasePermissions(connection).has(actor, scope_id, "admin")
                        if owner:
                            art_queue = ArtReviewQueue(engine, actor, scope_id)
                            art_pending = art_queue.queue_count(connection)
                        result = {
                            "scope": scope_id,
                            "locale": "zh-CN",
                            "principal": "local",
                            "resume": read_resume(connection, actor, scope_id) if owner else None,
                            "stats": {
                                "memories": count,
                                "candidates": memory_pending,
                                "queue_total": memory_pending + art_pending,
                            },
                        }
                    else:
                        services = build_shared_memory(engine, DatabasePermissions(connection))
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
                with engine.connect() as connection:
                    actor = workflow._actor(connection, scope_id, "read")
                    if DatabasePermissions(connection).has(actor, scope_id, "admin"):
                        art_items = ArtReviewQueue(engine, actor, scope_id).queue()
                        result["items"].extend(art_items)
            elif action in (
                "operational-logs",
                "evidence-backfill-queue",
                "evidence-confirm",
            ):
                from shiros.operational_logs import (
                    apply_local_evidence_decision,
                    backfill_queue,
                    list_operational_logs,
                )

                with engine.connect() as connection:
                    actor = workflow._actor(connection, scope_id, "read")
                if action == "operational-logs":
                    result = list_operational_logs(
                        engine,
                        actor,
                        scope_id,
                        category=value.log_category,
                        query=value.query,
                        offset=value.offset,
                        limit=value.limit,
                    )
                elif action == "evidence-backfill-queue":
                    result = backfill_queue(engine, actor, scope_id)
                else:
                    targets = value.memory_ids or ([value.id] if value.id else [])
                    result = apply_local_evidence_decision(
                        engine,
                        actor,
                        scope_id,
                        targets,
                        target_code=value.target_code,
                        stability=value.stability,
                    )
            elif action == "personal-entry-save":
                suffixes = {"diary": "日记", "person_note": "人物档案", "report": "工作报告"}
                subject = normalize("NFKC", value.title).strip()
                if (
                    value.personal_entry is None
                    or not subject
                    or not value.text.strip()
                    or any(char in subject for char in "|｜/\\\r\n")
                    or len(subject) > 180
                ):
                    raise ValueError("request.invalid")
                section = "工作" if value.personal_entry == "report" else "个人"
                title = f"{section}｜{subject}｜{suffixes[value.personal_entry]}"
                content = f"【主题】{subject}\n\n{value.text.strip()}"
                if value.id is not None:
                    if (
                        value.personal_entry != "person_note"
                        or value.revision is None
                        or value.request_id is None
                    ):
                        raise ValueError("request.invalid")
                    from shiros.memory_metadata import details
                    from shiros.memory_mutations import edit_memory

                    memory = workflow.memory(scope_id, value.id, preview_chars=1)
                    if memory is None:
                        raise ValueError("memory.not_found")
                    with engine.connect() as connection:
                        actor = workflow._actor(connection, scope_id, "read", "memory_edit")
                        old_title = details(connection, memory, include_sources=False)["title"]
                    if not old_title.replace("|", "｜").endswith("｜人物档案"):
                        raise ValueError("request.invalid")
                    result = edit_memory(
                        engine,
                        actor,
                        scope_id,
                        value.id,
                        value.revision,
                        content,
                        value.request_id,
                        title=title,
                    )
                else:
                    preview = workflow.preview_text(scope_id, title + ".txt", content, title=title)
                    candidate = workflow.stage(scope_id, preview.id)
                    if candidate.status == "approved":
                        memory = workflow.approve(scope_id, candidate.id)
                        result = {"status": "approved", "memory_id": memory.memory_id}
                    else:
                        result = {"status": candidate.status, "candidate_id": candidate.id}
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
                elif action == "memory-editor":
                    memory = workflow.memory(scope_id, value.id)
                    if memory is None:
                        raise ValueError("memory.not_found")
                    result = {"memory": memory.model_dump(mode="json")}
                elif action == "memory-edit":
                    if (
                        value.revision is None
                        or value.request_id is None
                        or "text" not in value.model_fields_set
                    ):
                        raise ValueError("request.invalid")
                    from shiros.memory_mutations import edit_memory

                    with engine.connect() as connection:
                        actor = workflow._actor(connection, scope_id, "read", "memory_edit")
                    result = edit_memory(
                        engine,
                        actor,
                        scope_id,
                        value.id,
                        value.revision,
                        value.text,
                        value.request_id,
                    )
                elif action == "memory-text":
                    if value.revision is None:
                        raise ValueError("request.invalid")
                    result = workflow.memory_text(
                        scope_id, value.id, value.revision, value.text_offset, value.text_limit
                    )
                elif action == "memory-preview":
                    memory = workflow.memory(scope_id, value.id, preview_chars=8000)
                    if memory is None:
                        raise ValueError("memory.not_found")
                    from shiros.memory_metadata import details

                    with engine.connect() as connection:
                        actor = workflow._actor(connection, scope_id, "read")
                        metadata = details(connection, memory, include_sources=False)
                    result = {
                        "memory": {
                            **memory.model_dump(mode="json"),
                            **metadata,
                            "tags": tags.memory_tags(engine, actor, scope_id, memory.memory_id),
                        },
                        "next_offset": len(memory.text),
                        "has_more": len(memory.text) == 8000,
                    }
                elif action == "memory-sources":
                    memory = workflow.memory(scope_id, value.id, preview_chars=1)
                    if memory is None:
                        raise ValueError("memory.not_found")
                    if value.revision != memory.revision:
                        raise ValueError("memory.revision_conflict")
                    from shiros.memory_metadata import details

                    with engine.connect() as connection:
                        actor = workflow._actor(connection, scope_id, "read")
                        services = build_shared_memory(engine, DatabasePermissions(connection))
                        source = asyncio.run(
                            services.retrieval.source(actor, scope_id, memory.provenance.source_id)
                        )
                        metadata = details(connection, memory)
                    result = {"source": source, "source_records": metadata["source_records"]}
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
                "memory.not_found",
                "memory.empty_content",
                "memory.idempotency_conflict",
                "memory.too_large",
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
