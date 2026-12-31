"""OAuth transport tests use only synthetic grants and a fake memory gateway."""

import base64
import hashlib
import html
import json
import re
import secrets
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from test_mcp_server import FakeGateway

from shiros.adapters.mcp.remote import (
    OwnerOAuthProvider,
    RequestDiagnostics,
    create_remote_app,
    password_hash,
)

ORIGIN = "https://shiros.example"
PASSWORD = "synthetic-owner-password"


def provider_at(path: Path, origin: str = ORIGIN) -> OwnerOAuthProvider:
    salt = "ab" * 16
    return OwnerOAuthProvider(path, origin, salt, password_hash(PASSWORD, salt))


async def register(client: httpx.AsyncClient) -> dict:
    response = await client.post(
        "/register",
        json={
            "client_name": "Synthetic Gemini",
            "redirect_uris": ["https://client.example/callback"],
            "token_endpoint_auth_method": "none",
            "grant_types": ["authorization_code", "refresh_token"],
            "scope": "shiros",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def pending_consent(client: httpx.AsyncClient, registration: dict) -> tuple[dict, dict]:
    verifier = secrets.token_urlsafe(48)
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    )
    parameters = {
        "client_id": registration["client_id"],
        "redirect_uri": "https://client.example/callback",
        "response_type": "code",
        "scope": "shiros",
        "state": "synthetic-state",
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "resource": ORIGIN + "/mcp",
    }
    response = await client.get("/authorize", params=parameters)
    assert response.status_code == 302, response.text
    page = await client.get(response.headers["location"])
    assert page.status_code == 200
    assert page.headers["referrer-policy"] == "same-origin"
    assert "form-action 'self';" in page.headers["content-security-policy"]
    assert len(page.headers.get_list("content-security-policy")) == 1
    assert "Synthetic Gemini" in page.text
    form = {
        key: re.search(rf'name="{key}" value="([^"]+)"', page.text).group(1)
        for key in ("request", "csrf")
    }
    exchange = {
        "client_id": registration["client_id"],
        "grant_type": "authorization_code",
        "redirect_uri": parameters["redirect_uri"],
        "code_verifier": verifier,
        "resource": parameters["resource"],
    }
    return form, exchange


async def authorize(client: httpx.AsyncClient, registration: dict) -> dict:
    form, exchange = await pending_consent(client, registration)
    response = await client.post(
        "/consent",
        data={**form, "password": PASSWORD, "decision": "allow"},
        headers={"Origin": ORIGIN},
    )
    assert response.status_code == 200, response.text
    assert "location" not in response.headers
    assert 'http-equiv="refresh"' in response.text
    target = re.search(r'id="return-to-client" href="([^"]+)"', response.text)
    assert target
    query = parse_qs(urlsplit(html.unescape(target.group(1))).query)
    assert query["state"] == ["synthetic-state"]
    exchange["code"] = query["code"][0]
    return exchange


@pytest.mark.asyncio
async def test_oauth_pkce_mcp_rotation_replay_and_revocation(tmp_path: Path) -> None:
    provider = provider_at(tmp_path / "oauth.db")
    app = create_remote_app(FakeGateway(), provider)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app, client=("127.0.0.1", 1234)),
            base_url=ORIGIN,
        ) as client:
            denied = await client.post("/mcp", json={})
            assert denied.status_code == 401
            assert "resource_metadata" in denied.headers["www-authenticate"]
            metadata = (await client.get("/.well-known/oauth-authorization-server")).json()
            assert metadata["issuer"] == ORIGIN
            assert metadata["registration_endpoint"] == ORIGIN + "/register"
            resource = (await client.get("/.well-known/oauth-protected-resource/mcp")).json()
            assert resource["resource"] == ORIGIN + "/mcp"
            registration = await register(client)
            exchange = await authorize(client, registration)
            wrong = await client.post("/token", data={**exchange, "code_verifier": "wrong"})
            assert wrong.status_code == 400
            response = await client.post("/token", data=exchange)
            assert response.status_code == 200, response.text
            tokens = response.json()
            assert (await client.post("/token", data=exchange)).status_code == 400
            headers = {
                "Authorization": "Bearer " + tokens["access_token"],
                "Accept": "application/json, text/event-stream",
            }
            initialized = await client.post(
                "/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": {
                        "protocolVersion": "2025-11-25",
                        "capabilities": {},
                        "clientInfo": {"name": "synthetic-gemini", "version": "1"},
                    },
                },
            )
            assert initialized.status_code == 200, initialized.text
            assert initialized.json()["result"]["serverInfo"]["name"] == "ShirOS"
            listing = await client.post(
                "/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 2,
                    "method": "tools/list",
                    "params": {},
                },
            )
            assert {"status", "search", "rag_search", "rag_read", "music_query"} <= {
                tool["name"] for tool in listing.json()["result"]["tools"]
            }
            call = await client.post(
                "/mcp",
                headers=headers,
                json={
                    "jsonrpc": "2.0",
                    "id": 3,
                    "method": "tools/call",
                    "params": {"name": "search", "arguments": {"query": "synthetic"}},
                },
            )
            assert not call.json()["result"].get("isError")
            assert tokens["access_token"].encode() not in (tmp_path / "oauth.db").read_bytes()
            # A server restart must preserve grants, without trusting a different resource.
            restarted = provider_at(tmp_path / "oauth.db")
            assert await restarted.load_access_token(tokens["access_token"])
            other_origin = provider_at(tmp_path / "oauth.db", "https://other.example")
            assert await other_origin.load_access_token(tokens["access_token"]) is None
            refreshed = await client.post(
                "/token",
                data={
                    "grant_type": "refresh_token",
                    "client_id": registration["client_id"],
                    "refresh_token": tokens["refresh_token"],
                },
            )
            assert refreshed.status_code == 200, refreshed.text
            rotated = refreshed.json()
            assert rotated["refresh_token"] != tokens["refresh_token"]
            replay = await client.post(
                "/token",
                data={
                    "grant_type": "refresh_token",
                    "client_id": registration["client_id"],
                    "refresh_token": tokens["refresh_token"],
                },
            )
            assert replay.status_code == 400
            assert await provider.load_access_token(rotated["access_token"]) is None
            exchange = await authorize(client, registration)
            tokens = (await client.post("/token", data=exchange)).json()
            access = await provider.load_access_token(tokens["access_token"])
            assert access
            await provider.revoke_token(access)
            assert await provider.load_access_token(tokens["access_token"]) is None
            client_info = await provider.get_client(registration["client_id"])
            assert client_info
            assert await provider.load_refresh_token(client_info, tokens["refresh_token"]) is None


@pytest.mark.asyncio
async def test_consent_requires_owner_password_csrf_and_single_use(tmp_path: Path) -> None:
    provider = provider_at(tmp_path / "oauth.db")
    app = create_remote_app(FakeGateway(), provider)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app, client=("127.0.0.1", 1234)),
        base_url=ORIGIN,
    ) as client:
        registration = await register(client)
        form, _ = await pending_consent(client, registration)
        valid = {**form, "decision": "allow", "password": PASSWORD}
        assert (await client.post("/consent", data=valid)).status_code == 403
        assert (
            await client.post("/consent", data=valid, headers={"Origin": "null"})
        ).status_code == 403
        assert (
            await client.post("/consent", data=valid, headers={"Origin": "https://evil.example"})
        ).status_code == 403
        assert (
            await client.post(
                "/consent", data={**valid, "csrf": "forged"}, headers={"Origin": ORIGIN}
            )
        ).status_code == 403
        assert (
            await client.post(
                "/consent", data={**valid, "password": "wrong"}, headers={"Origin": ORIGIN}
            )
        ).status_code == 403
        response = await client.post("/consent", data=valid, headers={"Origin": ORIGIN})
        assert response.status_code == 200
        assert (
            await client.post("/consent", data=valid, headers={"Origin": ORIGIN})
        ).status_code == 403


@pytest.mark.asyncio
async def test_remote_rejects_wrong_hosts_peers_bodies_and_redirects(tmp_path: Path) -> None:
    app = create_remote_app(FakeGateway(), provider_at(tmp_path / "oauth.db"))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app, client=("127.0.0.1", 1234)),
        base_url=ORIGIN,
    ) as client:
        assert (await client.get("/healthz", headers={"Host": "evil.example"})).status_code == 400
        assert (await client.post("/register", content="x" * 17000)).status_code == 413
        invalid = await client.post(
            "/register",
            json={
                "redirect_uris": ["http://localhost/callback"],
                "token_endpoint_auth_method": "none",
            },
        )
        assert invalid.status_code == 400
        for _ in range(10):
            await client.post("/register", json={})
        assert (await client.post("/register", json={})).status_code == 429
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app, client=("203.0.113.4", 1234)),
        base_url=ORIGIN,
    ) as client:
        assert (await client.get("/healthz")).status_code == 403


@pytest.mark.asyncio
async def test_diagnostics_redact_payloads_and_rotate(tmp_path: Path) -> None:
    provider = provider_at(tmp_path / "oauth.db")
    path = tmp_path / "requests.jsonl"
    app = create_remote_app(FakeGateway(), provider, diagnostics_path=path)
    secret = "PRIVATE-QUERY-OR-CLIENT-SUPPLIED-LABEL"
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app, client=("127.0.0.1", 1234)),
            base_url=ORIGIN,
        ) as client:
            registration = await register(client)
            exchange = await authorize(client, registration)
            token = (await client.post("/token", data=exchange)).json()["access_token"]
            headers = {
                "Authorization": "Bearer " + token,
                "Accept": "application/json, text/event-stream",
            }

            async def call(name: str, arguments: dict) -> dict:
                response = await client.post(
                    "/mcp?private=" + secret,
                    headers=headers,
                    json={
                        "jsonrpc": "2.0",
                        "id": secret,
                        "method": "tools/call",
                        "params": {"name": name, "arguments": arguments},
                    },
                )
                assert response.status_code == 200
                return json.loads(path.read_text().splitlines()[-1])

            event = await call("search", {"query": secret})
            assert event["tool"] == "search" and event["tool_error"] is False
            failed = await call("search", {"query": ""})
            assert failed["tool_error"] is True
            unknown = await call(secret, {})
            assert unknown["tool"] == "other" and unknown["tool_error"] is True
            records = path.read_text()
            for private in (secret, token, PASSWORD, exchange["code"], exchange["code_verifier"]):
                assert private not in records
            assert {record["path"] for record in map(json.loads, records.splitlines())} >= {
                "/token",
                "/consent",
                "/mcp",
            }
            path.write_text("x" * RequestDiagnostics.MAX_FILE_BYTES)
            await call("search", {"query": "synthetic"})
            assert (
                path.with_suffix(".previous.jsonl").stat().st_size
                == RequestDiagnostics.MAX_FILE_BYTES
            )
            assert len(path.read_text().splitlines()) == 1
            # Unwritable diagnostics must not take down the endpoint.
            path.unlink()
            path.mkdir()
            response = await client.post("/mcp", headers={"Host": "evil.example"}, json={})
            assert response.status_code == 400
