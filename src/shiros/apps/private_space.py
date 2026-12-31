"""Private-space access for the owner workbench and explicitly bound MCP profiles."""

import base64
import hmac
import json
import os
import re
import secrets
from pathlib import Path
from typing import Literal
from uuid import UUID

from fastapi import HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel, Field

from shiros.private_space import PrivateSpace, password_digest


def directory(scope: UUID) -> Path:
    return Path(os.environ["LOCALAPPDATA"]) / "ShirOS" / "PrivateSpace" / str(scope)


def initialize(scope: UUID, password: str):
    import win32crypt

    root = directory(scope)
    root.mkdir(parents=True, exist_ok=True)
    salt = secrets.token_bytes(16)
    material = secrets.token_bytes(32) + salt + password_digest(password, salt)
    protected = win32crypt.CryptProtectData(
        material, "ShirOS Private Space", scope.bytes, None, None, 1
    )
    with (root / "vault.key").open("xb") as target:
        target.write(protected)


def unlock(scope: UUID):
    import win32crypt

    root = directory(scope)
    protected = (root / "vault.key").read_bytes()
    _, material = win32crypt.CryptUnprotectData(protected, scope.bytes, None, None, 1)
    return PrivateSpace(root / "vault.sqlite", material[:32]), material[32:48], material[48:]


class Entry(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    mime: str = Field(max_length=128)
    data: str = Field(max_length=16 * 1024 * 1024)
    id: UUID | None = None
    section: Literal["profile", "secrets", "gallery", "files", "passwords"] | None = None
    folder: str | None = Field(default=None, max_length=180)
    revision: int | None = Field(default=None, ge=1)


def operate(space, action: str, item: UUID | None, entry: Entry | None):
    if action == "passkey":
        return {"passkey": space.hourly_passkey()}
    if action == "list":
        return space.entries()
    if action == "save" and entry:
        data = base64.b64decode(entry.data, validate=True)
        return {
            "id": str(
                space.save(
                    entry.name,
                    entry.mime,
                    data,
                    entry.id,
                    section=entry.section,
                    folder=entry.folder,
                    revision=entry.revision,
                )
            )
        }
    if action in {"read", "thumbnail"} and item:
        return space.view(item, thumbnail=action == "thumbnail")
    if action == "delete" and item:
        space.delete(item)
        return {"deleted": True}
    raise ValueError("private.invalid_action")


def native_appearance() -> dict:
    root = Path(".local")
    try:
        saved = json.loads((root / "native-appearance.json").read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        saved = None
    if isinstance(saved, dict) and "mode" in saved:
        try:
            hue = max(0, min(5, int(saved.get("hue", 0))))
        except (TypeError, ValueError, OverflowError):
            hue = 0
        state = {
            "mode": "dark" if saved["mode"] == "dark" else "light",
            "style": "neumorphic" if saved.get("style") == "neumorphic" else "flat",
            "hue": hue,
        }
        if str(saved.get("custom")).lower() == "true" and all(
            re.fullmatch(r"#[0-9a-fA-F]{6}", str(saved.get(key))) for key in ("accent", "canvas")
        ):
            state.update(custom=True, accent=saved["accent"], canvas=saved["canvas"])
        return state
    try:
        mode, style, hue_text, *_ = (
            (root / "native-appearance.txt").read_text(encoding="utf-8-sig").splitlines()
        )
        hue = int(hue_text)
    except (OSError, ValueError):
        return {}
    if 0 <= hue < 6:
        return {
            "mode": "dark" if mode == "dark" else "light",
            "style": "neumorphic" if style == "relief" else "flat",
            "hue": hue,
        }
    return {}


def mount_owner(app, scope, *, read_workspace_theme=None):
    @app.get("/private-appearance")
    def appearance(source: Literal["desktop", "web"] = "desktop"):
        if source == "desktop":
            native = native_appearance()
            if native:
                return native
        theme = read_workspace_theme() if read_workspace_theme else None
        if theme in {"white", "graphite", "neumorphic"}:
            return {
                "mode": "dark" if theme == "graphite" else "light",
                "style": "neumorphic" if theme == "neumorphic" else "flat",
                "hue": 0,
            }
        return {}

    @app.get("/private-space", response_class=HTMLResponse)
    def page():
        return HTMLResponse(
            Path(__file__).with_name("private_space.html").read_text(encoding="utf8"),
            headers={"Cache-Control": "no-store", "X-Frame-Options": "DENY"},
        )

    @app.post("/private-owner/{action}")
    @app.post("/private-owner/{action}/{item}")
    def owner(request: Request, action: str, item: UUID | None = None, entry: Entry | None = None):
        if action not in {
            "login",
            "logout",
            "list",
            "save",
            "read",
            "delete",
            "organize",
            "thumbnail",
        }:
            raise HTTPException(404)
        try:
            space, salt, verifier = unlock(scope)
            token = request.headers.get("x-private-session", "")
            if action == "logout":
                space.end_session(token)
                return JSONResponse({"locked": True}, headers={"Cache-Control": "no-store"})
            if action == "login" or not token:
                key = request.headers.get("x-passkey", "").encode()
                if not hmac.compare_digest(key, space.hourly_passkey().encode()):
                    raise HTTPException(403)
                passwd = base64.b64decode(
                    request.headers.get("x-passwd", ""), validate=True
                ).decode()
                if not hmac.compare_digest(password_digest(passwd, salt), verifier):
                    raise HTTPException(403)
            elif not space.has_session(token):
                raise HTTPException(403)
            if action == "login":
                result = {"session": space.start_session()}
            elif action == "organize":
                if item is None or entry is None or entry.revision is None or entry.folder is None:
                    raise HTTPException(400)
                space.organize(item, entry.name, entry.folder, entry.revision)
                result = {"id": str(item)}
            else:
                result = operate(space, action, item, entry)
        except KeyError as exc:
            raise HTTPException(404) from exc
        except ValueError as exc:
            if str(exc) == "private.revision_conflict":
                raise HTTPException(409) from exc
            raise HTTPException(400) from exc
        except OSError as exc:
            raise HTTPException(503) from exc
        return JSONResponse(
            result, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
        )


def approval_binding(client, action, item, entry):
    import hashlib

    value = [client, action, str(item), entry.model_dump(mode="json") if entry else None]
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).digest()


def request_approval(space, client, action, item, entry):
    import sqlite3
    import time
    from contextlib import closing

    target = entry.name if entry else str(item or "")
    binding = approval_binding(client, action, item, entry)
    ticket = secrets.token_hex(24)
    label = json.dumps([client, action, target], ensure_ascii=False).encode()
    with closing(sqlite3.connect(space.database)) as db, db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS approvals(id TEXT PRIMARY KEY, binding BLOB,"
            " label BLOB, expiry REAL, approved INTEGER)"
        )
        db.execute("DELETE FROM approvals WHERE expiry <= ?", (time.time(),))
        db.execute(
            "INSERT INTO approvals VALUES(?,?,?,?,0)",
            (ticket, binding, space._seal(label, ticket.encode()), time.time() + 300),
        )
    return ticket


def redeem(space, ticket, client, action, item, entry):
    import sqlite3
    import time
    from contextlib import closing

    binding = approval_binding(client, action, item, entry)
    with closing(sqlite3.connect(space.database)) as db, db:
        return (
            db.execute(
                "DELETE FROM approvals WHERE id=? AND approved=1 AND binding=? AND expiry>?",
                (ticket, binding, time.time()),
            ).rowcount
            == 1
        )


def mount_approval(app, scope):
    import sqlite3
    import time
    from contextlib import closing

    @app.get("/private-approval", response_class=HTMLResponse)
    def approval_page():
        return HTMLResponse(
            Path(__file__).with_name("private_approval.html").read_text(encoding="utf8"),
            headers={"Cache-Control": "no-store", "X-Frame-Options": "DENY"},
        )

    @app.post("/private-confirm/{ticket}")
    def confirm(request: Request, ticket: str):
        if len(ticket) != 48 or request.headers.get("x-shiros-approval") != "1":
            raise HTTPException(403)
        space, salt, verifier = unlock(scope)
        with closing(sqlite3.connect(space.database)) as db, db:
            row = db.execute(
                "SELECT label FROM approvals WHERE id=? AND expiry>? AND approved=0",
                (ticket, time.time()),
            ).fetchone()
            if not row:
                raise HTTPException(404)
            password = request.headers.get("x-passwd")
            if password is None:
                return JSONResponse(
                    json.loads(space._open(row[0], ticket.encode())),
                    headers={"Cache-Control": "no-store"},
                )
            try:
                value = base64.b64decode(password, validate=True).decode()
            except ValueError as exc:
                raise HTTPException(403) from exc
            if not hmac.compare_digest(password_digest(value, salt), verifier):
                raise HTTPException(403)
            db.execute("UPDATE approvals SET approved=1 WHERE id=?", (ticket,))
            return {"approved": True}
