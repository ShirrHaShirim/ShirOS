"""Single-owner OAuth boundary for a separately hosted Gemini MCP endpoint.

OAuth/PKCE protocol handling belongs to the MCP SDK. This provider stores bounded,
expiring grants in a private local SQLite file and requires owner consent.
"""

from __future__ import annotations

import hashlib
import html
import json
import secrets
import sqlite3
import time
from collections import deque
from collections.abc import Iterator
from contextlib import closing, contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from mcp.server.auth.provider import (
    AccessToken,
    AuthorizationCode,
    AuthorizationParams,
    AuthorizeError,
    OAuthAuthorizationServerProvider,
    RefreshToken,
    RegistrationError,
    TokenError,
)
from mcp.server.auth.settings import AuthSettings, ClientRegistrationOptions, RevocationOptions
from mcp.server.transport_security import TransportSecuritySettings
from mcp.shared.auth import OAuthClientInformationFull, OAuthToken
from pydantic import AnyHttpUrl, ConfigDict, TypeAdapter
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import HTMLResponse, JSONResponse, Response
from starlette.types import ASGIApp, Receive, Scope, Send

from shiros.adapters.mcp.server import MemoryGateway, create_server
from shiros.memory_limits import MAX_MEMORY_REQUEST_BYTES

_URL = TypeAdapter(AnyHttpUrl, config=ConfigDict(url_preserve_empty_path=True))


def public_origin(value: str) -> str:
    parts = urlsplit(value)
    if (
        parts.scheme != "https"
        or not parts.hostname
        or parts.username
        or parts.password
        or parts.path not in ("", "/")
        or parts.query
        or parts.fragment
    ):
        raise ValueError("remote.invalid_https_origin")
    return f"https://{parts.netloc.lower()}"


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def password_hash(password: str, salt: str) -> str:
    return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()


class OwnerOAuthProvider(
    OAuthAuthorizationServerProvider[AuthorizationCode, RefreshToken, AccessToken]
):
    def __init__(self, database: Path, origin: str, salt: str, owner_hash: str) -> None:
        self.origin = public_origin(origin)
        self.resource = self.origin + "/mcp"
        self.database, self.salt, self.owner_hash = database, salt, owner_hash
        with self._connect() as connection:
            connection.execute(
                "CREATE TABLE IF NOT EXISTS oauth (kind TEXT, key TEXT, payload TEXT NOT NULL, "
                "expires INTEGER NOT NULL, family TEXT NOT NULL, PRIMARY KEY(kind,key))"
            )
        self.failures: deque[float] = deque()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        with closing(sqlite3.connect(self.database, timeout=3)) as connection, connection:
            yield connection

    def _put(
        self, kind: str, key: str, payload: dict[str, Any], ttl: int, family: str = ""
    ) -> None:
        with self._connect() as connection:
            connection.execute("DELETE FROM oauth WHERE expires<=?", (int(time.time()),))
            connection.execute(
                "INSERT OR REPLACE INTO oauth VALUES (?,?,?,?,?)",
                (
                    kind,
                    _digest(key),
                    json.dumps({**payload, "_issuer": self.origin}),
                    int(time.time()) + ttl,
                    family,
                ),
            )

    def _get(self, kind: str, key: str, *, consume: bool = False) -> dict[str, Any] | None:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT payload,expires FROM oauth WHERE kind=? AND key=?", (kind, _digest(key))
            ).fetchone()
            if consume:
                connection.execute("DELETE FROM oauth WHERE kind=? AND key=?", (kind, _digest(key)))
        data: dict[str, Any] | None = json.loads(row[0]) if row and row[1] > time.time() else None
        if data and data.pop("_issuer", None) == self.origin:
            return data
        return None

    def _count(self, kind: str) -> int:
        with self._connect() as connection:
            return int(
                connection.execute(
                    "SELECT count(*) FROM oauth WHERE kind=? AND expires>?", (kind, time.time())
                ).fetchone()[0]
            )

    async def get_client(self, client_id: str) -> OAuthClientInformationFull | None:
        data = self._get("client", client_id)
        return OAuthClientInformationFull.model_validate(data) if data else None

    async def register_client(self, client_info: OAuthClientInformationFull) -> None:
        if self._count("client") >= 128:
            raise RegistrationError("invalid_client_metadata", "Registration capacity reached")
        uris = client_info.redirect_uris or []
        if not uris or len(uris) > 8:
            raise RegistrationError("invalid_redirect_uri", "HTTPS callback required")
        for uri in uris:
            parts = urlsplit(str(uri))
            if (
                parts.scheme != "https"
                or not parts.hostname
                or parts.fragment
                or parts.username
                or parts.password
            ):
                raise RegistrationError("invalid_redirect_uri", "HTTPS callback required")
        self._put("client", client_info.client_id, client_info.model_dump(mode="json"), 90 * 86400)

    async def authorize(
        self, client: OAuthClientInformationFull, params: AuthorizationParams
    ) -> str:
        if params.resource not in (None, self.resource):
            raise AuthorizeError("invalid_target", "Unexpected resource")
        if params.scopes != ["shiros"]:
            raise AuthorizeError("invalid_scope", "Use scope shiros")
        if self._count("pending") >= 64:
            raise AuthorizeError("temporarily_unavailable", "Try later")
        handle = secrets.token_urlsafe(32)
        self._put(
            "pending",
            handle,
            {
                "client_id": client.client_id,
                "params": params.model_dump(mode="json"),
                "csrf": secrets.token_urlsafe(32),
            },
            600,
        )
        return self.origin + "/consent?" + urlencode({"request": handle})

    async def consent(self, request: Request) -> Response:
        if request.method == "GET":
            handle = request.query_params.get("request", "")
            pending = self._get("pending", handle)
            if not pending:
                return HTMLResponse("授权请求已过期，请回 Gemini 重新连接。", status_code=400)
            client = await self.get_client(pending["client_id"])
            if not client:
                return HTMLResponse("客户端已失效。", status_code=400)
            name = html.escape(client.client_name or "MCP 客户端")
            callback = html.escape(pending["params"]["redirect_uri"])
            handle_html, csrf = html.escape(handle), html.escape(pending["csrf"])
            response = HTMLResponse(
                '<!doctype html><html lang="zh-CN"><meta charset="utf-8">'
                '<meta name="viewport" content="width=device-width,initial-scale=1">'
                "<title>连接 ShirOS</title><style>body{font:16px system-ui;max-width:540px;"
                "margin:8vh auto;padding:24px;line-height:1.7;background:#f8f7f4;color:#252525}"
                "input{box-sizing:border-box;width:100%;padding:12px}button{padding:10px 20px;"
                "margin:16px 8px 0 0}small{overflow-wrap:anywhere}</style><h1>连接 ShirOS</h1>"
                f"<p>允许 <b>{name}</b> 访问 ShirOS？</p>"
                "<p>访问范围为本机给该客户端授予的权限"
                "（包含记忆、文件库读写、知识库、Lean 形式验证与艺术库等已开启的能力）。</p>"
                f"<p><small>授权后返回：{callback}</small></p>"
                '<form action="/consent" method="post">'
                f'<input type="hidden" name="request" value="{handle_html}">'
                f'<input type="hidden" name="csrf" value="{csrf}">'
                '<label>ShirOS 接入密码<input name="password" type="password" '
                'autocomplete="off" maxlength="256"></label>'
                '<button name="decision" value="allow">允许连接</button>'
                '<button name="decision" value="deny">取消</button></form></html>',
            )
            response.set_cookie(
                "shiros_consent",
                pending["csrf"],
                secure=True,
                httponly=True,
                samesite="strict",
                max_age=600,
                path="/consent",
            )
            return response

        if request.headers.get("origin") != self.origin:
            return JSONResponse({"error": "consent.origin"}, status_code=403)
        form = await request.form()
        if any(len(form.getlist(key)) != 1 for key in ("request", "csrf", "decision")):
            return JSONResponse({"error": "consent.invalid"}, status_code=400)
        handle = str(form.get("request", ""))
        pending = self._get("pending", handle)
        csrf = str(form.get("csrf", ""))
        if not pending:
            return HTMLResponse(
                "<meta charset='utf-8'><h1>此授权请求已处理或过期</h1>"
                "<p>请返回 Gemini 重新发起连接。已处理的请求不能再次提交。</p>",
                status_code=403,
            )
        if not (
            secrets.compare_digest(csrf, pending["csrf"])
            and secrets.compare_digest(request.cookies.get("shiros_consent", ""), csrf)
        ):
            return JSONResponse({"error": "consent.invalid"}, status_code=403)
        params = AuthorizationParams.model_validate(pending["params"])
        if form.get("decision") == "deny":
            self._get("pending", handle, consume=True)
            return self._redirect(params, error="access_denied")
        now = time.monotonic()
        while self.failures and self.failures[0] < now - 300:
            self.failures.popleft()
        if len(self.failures) >= 10:
            return JSONResponse({"error": "consent.retry_later"}, status_code=429)
        password = str(form.get("password", ""))
        if (
            form.get("decision") != "allow"
            or len(password) > 256
            or not secrets.compare_digest(password_hash(password, self.salt), self.owner_hash)
        ):
            self.failures.append(now)
            return HTMLResponse("接入密码不正确，请返回重试。", status_code=403)
        pending = self._get("pending", handle, consume=True)
        if not pending:
            return JSONResponse({"error": "consent.expired"}, status_code=400)
        code = secrets.token_urlsafe(32)
        record = AuthorizationCode(
            code="",
            client_id=pending["client_id"],
            code_challenge=params.code_challenge,
            scopes=["shiros"],
            expires_at=time.time() + 120,
            redirect_uri=params.redirect_uri,
            redirect_uri_provided_explicitly=params.redirect_uri_provided_explicitly,
            resource=self.resource,
            subject="gemini-desktop",
        )
        self._put("code", code, record.model_dump(mode="json"), 120)
        return self._redirect(params, code=code)

    def _redirect(self, params: AuthorizationParams, **values: str) -> HTMLResponse:
        parts = urlsplit(str(params.redirect_uri))
        query = dict(parse_qsl(parts.query))
        query.update(values)
        if params.state is not None:
            query["state"] = params.state
        target = html.escape(urlunsplit(parts._replace(query=urlencode(query))), quote=True)
        message = "已授权" if "code" in values else "已取消授权"
        # A POST redirect keeps the originating form's CSP across Google's multi-hop
        # callback. Commit a same-origin result document first, then navigate normally.
        # This preserves form-action 'self' and gives the owner a visible fallback.
        response = HTMLResponse(
            '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<meta http-equiv="refresh" content="0;url={target}">'
            "<title>返回 Gemini</title></head><body>"
            f"<h1>{message}，正在返回 Gemini…</h1>"
            "<p>如果没有自动跳转，请点击下面的链接。无需再次输入密码。</p>"
            f'<a id="return-to-client" href="{target}">返回 Gemini</a>'
            "</body></html>",
        )
        response.delete_cookie("shiros_consent", path="/consent", secure=True, samesite="strict")
        return response

    async def load_authorization_code(
        self, client: OAuthClientInformationFull, authorization_code: str
    ) -> AuthorizationCode | None:
        data = self._get("code", authorization_code)
        if not data or data["client_id"] != client.client_id:
            return None
        return AuthorizationCode.model_validate({**data, "code": authorization_code})

    async def exchange_authorization_code(
        self, client: OAuthClientInformationFull, authorization_code: AuthorizationCode
    ) -> OAuthToken:
        data = self._get("code", authorization_code.code, consume=True)
        if not data or data["client_id"] != client.client_id:
            raise TokenError("invalid_grant")
        return self._issue(client.client_id, ["shiros"])

    def _issue(self, client_id: str, scopes: list[str], family: str | None = None) -> OAuthToken:
        family = family or secrets.token_hex(16)
        access, refresh = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        common = {
            "token": "",
            "client_id": client_id,
            "scopes": scopes,
            "resource": self.resource,
            "subject": "gemini-desktop",
            "family": family,
        }
        self._put("access", access, {**common, "expires_at": int(time.time()) + 3600}, 3600, family)
        self._put(
            "refresh",
            refresh,
            {**common, "expires_at": int(time.time()) + 30 * 86400},
            30 * 86400,
            family,
        )
        return OAuthToken(
            access_token=access, refresh_token=refresh, expires_in=3600, scope=" ".join(scopes)
        )

    def _revoke_family(self, family: str) -> None:
        with self._connect() as connection:
            connection.execute("DELETE FROM oauth WHERE family=?", (family,))

    async def load_refresh_token(
        self, client: OAuthClientInformationFull, refresh_token: str
    ) -> RefreshToken | None:
        data = self._get("refresh", refresh_token)
        if not data or data["client_id"] != client.client_id:
            return None
        if data.get("used"):
            self._revoke_family(data["family"])
            return None
        return RefreshToken.model_validate({**data, "token": refresh_token})

    async def exchange_refresh_token(
        self, client: OAuthClientInformationFull, refresh_token: RefreshToken, scopes: list[str]
    ) -> OAuthToken:
        data = self._get("refresh", refresh_token.token)
        if not data or data["client_id"] != client.client_id or data.get("used"):
            raise TokenError("invalid_grant")
        if not set(scopes) <= set(data["scopes"]):
            raise TokenError("invalid_scope")
        self._put(
            "refresh", refresh_token.token, {**data, "used": True}, 30 * 86400, data["family"]
        )
        return self._issue(client.client_id, scopes, data["family"])

    async def load_access_token(self, token: str) -> AccessToken | None:
        data = self._get("access", token)
        if not data or data["resource"] != self.resource:
            return None
        return AccessToken.model_validate({**data, "token": token})

    async def revoke_token(self, token: AccessToken | RefreshToken) -> None:
        data = self._get("access", token.token) or self._get("refresh", token.token)
        if data:
            self._revoke_family(data["family"])


class RequestDiagnostics:
    """Bounded local traces contain allowlisted protocol labels, never user payloads."""

    METHODS = frozenset(
        {
            "initialize",
            "ping",
            "tools/list",
            "tools/call",
            "notifications/initialized",
            "resources/list",
            "resources/templates/list",
            "prompts/list",
        }
    )
    TOOLS = frozenset(
        {
            "search",
            "rag_search",
            "rag_read",
            "fetch",
            "context",
            "status",
            "list_files",
            "read_file",
            "write_file",
            "edit_file",
            "manage_files",
            "file_versions",
            "finance_query",
            "finance_mutate",
            "kb_query",
            "kb_mutate",
            "lean_status",
            "lean_verify",
            "list_memories",
            "list_tags",
            "music_query",
            "music_mutate",
            "art_query",
            "art_mutate",
            "propose_memory",
            "create_ai_diary",
            "proposal_status",
            "create_tag",
            "add_memory_tags",
            "edit_memory",
            "set_evidence_level",
            "rename_memory",
            "get_memory_sources",
            "set_memory_sources",
            "migrate_memory_sources",
            "delete_memory",
            "delete_tag",
            "remove_memory_tags",
            "knowledge_query",
            "knowledge_maintain",
        }
    )
    PATHS = frozenset(
        {
            "/mcp",
            "/register",
            "/authorize",
            "/token",
            "/consent",
            "/revoke",
            "/.well-known/oauth-authorization-server",
            "/.well-known/oauth-protected-resource/mcp",
        }
    )
    MAX_FILE_BYTES = 2 * 1024 * 1024

    def __init__(self, app: ASGIApp, path: Path) -> None:
        self.app, self.path = app, path

    def _append(self, event: dict[str, Any]) -> None:
        try:
            if self.path.exists() and self.path.stat().st_size >= self.MAX_FILE_BYTES:
                self.path.replace(self.path.with_suffix(".previous.jsonl"))
            with self.path.open("a", encoding="utf-8") as stream:
                stream.write(json.dumps(event, separators=(",", ":")) + "\n")
        except OSError:
            # Diagnostics must not interrupt the connection, including during rotation.
            pass

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"] not in self.PATHS:
            await self.app(scope, receive, send)
            return
        started = time.monotonic()
        event: dict[str, Any] = {
            "time": datetime.now(UTC).isoformat(),
            "path": scope["path"],
            "http_method": scope["method"]
            if scope["method"] in {"GET", "POST", "DELETE"}
            else "other",
            "status": 0,
        }
        body, response = bytearray(), bytearray()
        response_large = False

        async def observe_receive() -> Any:
            message = await receive()
            if scope["path"] == "/mcp" and message["type"] == "http.request":
                chunk = message.get("body", b"")
                if len(body) + len(chunk) <= MAX_MEMORY_REQUEST_BYTES:
                    body.extend(chunk)
                if not message.get("more_body", False):
                    try:
                        request = json.loads(body)
                        if isinstance(request, dict):
                            method = request.get("method")
                            event["rpc"] = (
                                method
                                if isinstance(method, str) and method in self.METHODS
                                else "other"
                            )
                            params = request.get("params")
                            if method == "tools/call" and isinstance(params, dict):
                                name = params.get("name")
                                event["tool"] = (
                                    name
                                    if isinstance(name, str) and name in self.TOOLS
                                    else "other"
                                )
                    except (ValueError, UnicodeDecodeError):
                        pass
            return message

        async def observe_send(message: Any) -> None:
            nonlocal response_large
            if message["type"] == "http.response.start":
                event["status"] = message["status"]
            elif message["type"] == "http.response.body" and scope["path"] == "/mcp":
                chunk = message.get("body", b"")
                if len(response) + len(chunk) <= 8192 and not response_large:
                    response.extend(chunk)
                else:
                    response_large = True
                    response.clear()
            await send(message)

        try:
            await self.app(scope, observe_receive, observe_send)
        except Exception:
            event["transport_error"] = True
            raise
        finally:
            if event.get("rpc") == "tools/call" and not response_large:
                try:
                    payload = json.loads(response)
                    if isinstance(payload, dict):
                        result = payload.get("result", {})
                        if isinstance(result, dict):
                            structured = result.get("structuredContent", {})
                            event["tool_error"] = bool(
                                payload.get("error")
                                or result.get("isError")
                                or (isinstance(structured, dict) and structured.get("error"))
                            )
                except (ValueError, UnicodeDecodeError):
                    pass
            event["duration_ms"] = round((time.monotonic() - started) * 1000)
            self._append(event)


class RemoteBoundary:
    """Only the loopback tunnel may reach this app; every route has bounded bodies."""

    def __init__(self, app: ASGIApp, origin: str) -> None:
        self.app, self.origin = app, origin
        self.host = urlsplit(origin).netloc
        self.registrations: deque[float] = deque()

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = scope.get("headers", [])
        hosts = [v.decode("latin-1") for k, v in headers if k.lower() == b"host"]
        origins = [v.decode("latin-1") for k, v in headers if k.lower() == b"origin"]
        peer = (scope.get("client") or ("",))[0]
        status = 0
        if peer not in ("127.0.0.1", "::1"):
            status = 403
        elif hosts != [self.host]:
            status = 400
        elif origins and origins != [self.origin]:
            status = 403
        if status:
            await JSONResponse({"error": "remote.request_denied"}, status)(scope, receive, send)
            return
        if scope["path"] == "/register":
            now = time.monotonic()
            while self.registrations and self.registrations[0] < now - 60:
                self.registrations.popleft()
            if len(self.registrations) >= 10:
                await JSONResponse({"error": "remote.retry_later"}, 429)(scope, receive, send)
                return
            self.registrations.append(now)
        body = bytearray()
        limit = MAX_MEMORY_REQUEST_BYTES if scope["path"] == "/mcp" else 16384
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body.extend(message.get("body", b""))
            if len(body) > limit:
                await JSONResponse({"error": "remote.body_too_large"}, 413)(scope, receive, send)
                return
            if not message.get("more_body", False):
                break
        delivered = False

        async def replay() -> Any:
            nonlocal delivered
            if not delivered:
                delivered = True
                return {"type": "http.request", "body": bytes(body), "more_body": False}
            return await receive()

        async def secure_send(message: Any) -> None:
            if message["type"] == "http.response.start":
                response_headers = message.setdefault("headers", [])
                if not any(k.lower() == b"content-security-policy" for k, _ in response_headers):
                    response_headers.append(
                        (
                            b"content-security-policy",
                            b"default-src 'none'; style-src 'unsafe-inline'; "
                            b"form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
                        )
                    )
                response_headers.extend(
                    [
                        (b"cache-control", b"no-store"),
                        (b"x-content-type-options", b"nosniff"),
                        # no-referrer makes browser form POSTs send Origin: null.
                        # Keep same-origin form validation without leaking OAuth URLs
                        # to the external callback.
                        (b"referrer-policy", b"same-origin"),
                        (b"x-frame-options", b"DENY"),
                    ]
                )
            await send(message)

        await self.app(scope, replay, secure_send)


def create_remote_app(
    gateway: MemoryGateway,
    provider: OwnerOAuthProvider,
    *,
    diagnostics_path: Path | None = None,
) -> Starlette:
    server = create_server(
        gateway,
        auth_server_provider=provider,
        auth=AuthSettings(
            issuer_url=_URL.validate_python(provider.origin),
            resource_server_url=_URL.validate_python(provider.resource),
            validate_token_resource=True,
            required_scopes=["shiros"],
            client_registration_options=ClientRegistrationOptions(
                enabled=True,
                valid_scopes=["shiros"],
                default_scopes=["shiros"],
            ),
            revocation_options=RevocationOptions(enabled=True),
        ),
    )
    server.custom_route("/consent", methods=["GET", "POST"])(provider.consent)

    async def health(request: Request) -> Response:
        return JSONResponse({"service": "ShirOS Gemini MCP", "ready": True})

    server.custom_route("/healthz", methods=["GET"])(health)
    app = server.streamable_http_app(
        stateless_http=True,
        json_response=True,
        max_request_body_size=MAX_MEMORY_REQUEST_BYTES,
        transport_security=TransportSecuritySettings(
            enable_dns_rebinding_protection=True,
            allowed_hosts=[urlsplit(provider.origin).netloc],
            allowed_origins=[provider.origin],
        ),
    )
    app.add_middleware(RemoteBoundary, origin=provider.origin)
    if diagnostics_path is not None:
        app.add_middleware(RequestDiagnostics, path=diagnostics_path)
    return app
