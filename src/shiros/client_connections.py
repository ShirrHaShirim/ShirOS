"""Owner-visible MCP presence: authenticated client identity and process lifetime."""

import ctypes
import json
import os
import threading
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import UUID

from sqlalchemy import Engine, text

from shiros.adapters.database.records import lock_writes
from shiros.identity import DatabasePermissions, audit

CAPABILITIES = frozenset(
    {"music_write", "art_write", "file_write", "finance_write", "kb_write", "lean_verify"}
)

ROOT = Path(__file__).resolve().parents[2] / ".local/client-connections"
_lock = threading.Lock()


def process_token(pid: int) -> str | None:
    if os.name != "nt":
        try:
            return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[19]
        except OSError:
            return None
    from ctypes import wintypes

    kernel = ctypes.windll.kernel32
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.GetProcessTimes.argtypes = [wintypes.HANDLE] + [ctypes.POINTER(wintypes.FILETIME)] * 4
    handle = kernel.OpenProcess(0x1000, False, pid)
    if not handle:
        return None
    times = [wintypes.FILETIME() for _ in range(4)]
    try:
        if not kernel.GetProcessTimes(handle, *(ctypes.byref(t) for t in times)):
            return None
        return str(times[0].dwHighDateTime << 32 | times[0].dwLowDateTime)
    finally:
        kernel.CloseHandle(handle)


def touch(gateway: Any, model_name: str | None = None) -> None:
    gateway._require()
    if model_name is not None and (
        not model_name.strip() or len(model_name) > 100 or any(ord(c) < 32 for c in model_name)
    ):
        raise ValueError("client.invalid_model_name")
    directory = ROOT / str(gateway.scope)
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{gateway.actor}-{os.getpid()}.json"
    with _lock:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            data = {}
        now = datetime.now(UTC).isoformat()
        data.update(
            client=gateway.client,
            actor=str(gateway.actor),
            scope=str(gateway.scope),
            pid=os.getpid(),
            process_token=process_token(os.getpid()),
            last_activity=now,
            connected_at=data.get("connected_at", now),
        )
        if model_name is not None:
            data["model_name"] = model_name.strip()
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps(data), encoding="utf-8")
        temporary.replace(path)


def connections(engine: Engine, actor: UUID, scope: UUID) -> dict[str, Any]:
    with engine.connect() as c:
        p = DatabasePermissions(c)
        p.require(actor, scope, "admin")
        clients = c.execute(
            text(
                "SELECT i.id,i.principal,g.role FROM local_identities i "
                "JOIN local_grants g ON g.actor_id=i.id WHERE g.scope_id=:s "
                "AND i.principal LIKE 'mcp:%' ORDER BY i.principal"
            ),
            {"s": scope},
        ).fetchall()
        result = []
        for raw_id, raw_principal, raw_role in clients:
            identifier = UUID(str(raw_id))
            principal = str(raw_principal)
            role = str(raw_role)
            client = principal.split(":")[1]
            sessions = []
            for path in (ROOT / str(scope)).glob(f"{identifier}-*.json"):
                try:
                    d = json.loads(path.read_text(encoding="utf-8"))
                    if (d["actor"], d["scope"], d["client"]) != (
                        str(identifier),
                        str(scope),
                        client,
                    ):
                        continue
                    alive = (
                        bool(d.get("process_token"))
                        and process_token(int(d["pid"])) == d["process_token"]
                    )
                    sessions.append(
                        {
                            "connected": alive,
                            "model_name": d.get("model_name"),
                            "last_activity": d["last_activity"],
                            "connected_at": d["connected_at"],
                        }
                    )
                except (OSError, ValueError, KeyError, TypeError):
                    continue
            sessions.sort(key=lambda d: d["last_activity"], reverse=True)
            result.append(
                {
                    "client": client,
                    "role": role,
                    "status": "connected"
                    if any(s["connected"] for s in sessions)
                    else "disconnected"
                    if sessions
                    else "unobserved",
                    "sessions": sessions[:10],
                    "memory_read": p.has(identifier, scope, "read"),
                    "art_write": p.has(identifier, scope, "art_write"),
                    "music_write": p.has(identifier, scope, "music_write"),
                    "file_write": p.has(identifier, scope, "file_write"),
                    "finance_write": p.has(identifier, scope, "finance_write"),
                    "kb_write": p.has(identifier, scope, "kb_write"),
                    "lean_verify": p.has(identifier, scope, "lean_verify"),
                }
            )
        return {"items": result}


def set_client_capability(
    engine: Engine,
    owner: object,
    scope: object,
    client: str,
    capability: str,
    enabled: bool,
) -> dict[str, object]:
    """Owner-only capability toggle for registered MCP clients (e.g. ChatGPT, Gemini)."""
    if capability not in CAPABILITIES:
        raise ValueError("client.invalid_capability")
    if not client or ":" in client or len(client) > 64:
        raise ValueError("client.invalid")
    owner_id = UUID(str(owner))
    scope_id = UUID(str(scope))
    with engine.begin() as c:
        p = DatabasePermissions(c)
        p.require(owner_id, scope_id, "admin")
        lock_writes(c, scope_id)
        row = (
            c.execute(
                text(
                    "SELECT i.id,i.principal,g.role FROM local_identities i "
                    "JOIN local_grants g ON g.actor_id=i.id "
                    "WHERE g.scope_id=:s AND i.principal LIKE :prefix "
                    "ORDER BY i.principal LIMIT 1"
                ),
                {"s": scope_id, "prefix": f"mcp:{client}:%"},
            )
            .mappings()
            .first()
        )
        if row is None:
            raise ValueError("client.not_found")
        actor_id = UUID(str(row["id"]))
        if not p.has(actor_id, scope_id, "read"):
            raise PermissionError("profile.revoked")
        if enabled:
            c.execute(
                text(
                    "INSERT INTO client_capability_grants(actor_id,scope_id,capability,granted_by) "
                    "VALUES (:a,:s,:cap,:owner) ON CONFLICT DO NOTHING"
                ),
                {"a": actor_id, "s": scope_id, "cap": capability, "owner": owner_id},
            )
        else:
            c.execute(
                text(
                    "DELETE FROM client_capability_grants WHERE actor_id=:a AND scope_id=:s "
                    "AND capability=:cap"
                ),
                {"a": actor_id, "s": scope_id, "cap": capability},
            )
        audit(c, owner_id, scope_id, actor_id, "grant" if enabled else "revoke")
    items = connections(engine, owner_id, scope_id)["items"]
    matched = next((item for item in items if item["client"] == client), None)
    return {"status": "applied", "client": matched}
