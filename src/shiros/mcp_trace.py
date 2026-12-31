"""Bounded local execution history for MCP knowledge calls. Read with python -m shiros.mcp_trace."""

import argparse
import asyncio
import json
import sqlite3
import time
from collections import Counter
from collections.abc import Awaitable, Callable
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

import anyio

from shiros.knowledge import LOCAL_REVIEW_ACTIONS, MCP_WRITE_ACTIONS, READ_ACTIONS

DATABASE = Path(__file__).resolve().parents[2] / ".local/runtime/mcp-knowledge.sqlite3"
KEEP_EVENTS = 4096
_STATES = {
    "queued",
    "claimed",
    "awaiting_review",
    "published",
    "cancelled",
    "unchanged",
    "failed",
}
_ERROR_CODES = {
    "memory.invalid_request",
    "memory.access_denied",
    "memory.unavailable",
    "memory.operation_failed",
    "knowledge.invalid_action",
    "knowledge.wrong_tool",
    "knowledge.human_review_required",
    "knowledge.claim_required",
    "knowledge.job_not_found",
    "knowledge.job_not_claimable",
    "knowledge.job_busy",
    "knowledge.dependencies_changed",
    "knowledge.domain_not_enabled",
    "knowledge.domain_too_large",
    "knowledge.draft_required",
    "knowledge.revision_conflict",
    "knowledge.request_conflict",
    "knowledge.request_id_required",
    "knowledge.unsafe_content",
    "knowledge.synthesis_sections_required",
    "knowledge.l0_confirmation_required",
}
_VALIDATION_CODES = {
    "knowledge.invalid_payload",
    "knowledge.invalid_checkpoint",
    "knowledge.job_id_required",
}
_ISSUE_FIELDS = {"action", "payload", "id", "progress", "unexpected_field"}
_ISSUE_TYPES = {
    "missing",
    "uuid_type",
    "uuid_parsing",
    "uuid_version",
    "dict_type",
    "string_type",
    "extra_forbidden",
    "too_long",
    "string_too_long",
    "string_too_short",
    "literal_error",
    "nonempty_progress_map",
    "uuid_required",
    "object",
    "string",
}
_JSON_TYPES = {"missing", "null", "object", "array", "string", "boolean", "number"}


def _known_issue_value(value: Any, allowed: set[str]) -> str:
    return value if isinstance(value, str) and value in allowed else "other"


def _append(event: dict[str, Any]) -> None:
    # SQLite serializes writers from independent stdio and HTTP servers. Deleted pages are reused.
    DATABASE.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(DATABASE, timeout=0.4)) as db, db:
        db.execute("PRAGMA synchronous=NORMAL")
        db.execute("BEGIN IMMEDIATE")
        db.execute("CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, data TEXT NOT NULL)")
        db.execute("INSERT INTO events(data) VALUES (?)", (json.dumps(event),))
        db.execute("DELETE FROM events WHERE id <= last_insert_rowid() - ?", (KEEP_EVENTS,))


def _result_fields(tool: str, action: str, result: Any) -> dict[str, Any]:
    data = result if isinstance(result, dict) else getattr(result, "structured_content", None)
    data = data if isinstance(data, dict) else {}
    if "error" in data or getattr(result, "is_error", False):
        error = data.get("error")
        code = error.get("code") if isinstance(error, dict) else None
        safe_code = _known_issue_value(code, _ERROR_CODES | _VALIDATION_CODES)
        failure: dict[str, Any] = {"phase": "business_error", "code": safe_code}
        if (
            tool == "knowledge_maintain"
            and action in {"claim", "checkpoint"}
            and safe_code in _VALIDATION_CODES
            and isinstance(error.get("issues"), list)
        ):
            failure["issues"] = [
                {
                    "field": _known_issue_value(issue.get("field"), _ISSUE_FIELDS),
                    "type": _known_issue_value(issue.get("type"), _ISSUE_TYPES),
                    **(
                        {"input_type": _known_issue_value(issue["input_type"], _JSON_TYPES)}
                        if "input_type" in issue
                        else {}
                    ),
                }
                for issue in error["issues"][:8]
                if isinstance(issue, dict)
            ]
        return failure
    fields: dict[str, Any] = {"phase": "completed"}
    if tool == "knowledge_maintain" and action == "schedule":
        items = data.get("items")
        if isinstance(items, list):
            counts: Counter[str] = Counter()
            reused = created = 0
            for item in items:
                state = item.get("state") if isinstance(item, dict) else None
                counts[state if isinstance(state, str) and state in _STATES else "other"] += 1
                if isinstance(item, dict) and item.get("reused") is True:
                    reused += 1
                elif state == "queued":
                    created += 1
            fields.update(total=len(items), states=dict(counts), reused=reused, created=created)
    if tool == "knowledge_query" and action == "schedule-preview":
        counts = data.get("counts")
        if isinstance(counts, dict):
            fields["counts"] = {
                key: counts[key]
                for key in ("create", "reuse", "unchanged")
                if type(counts.get(key)) is int and 0 <= counts[key] <= 2147483647
            }
    return fields


async def observe(
    client: str, tool: str, raw_action: Any, operation: Callable[[], Awaitable[Any]]
) -> Any:
    known = READ_ACTIONS | MCP_WRITE_ACTIONS | LOCAL_REVIEW_ACTIONS | {"create-ai-diary"}
    action = raw_action if isinstance(raw_action, str) and raw_action in known else "unknown"
    base = {"call_id": uuid4().hex, "client": client, "tool": tool, "action": action}
    started = time.monotonic()

    async def emit(**fields: Any) -> None:
        try:
            event = {**base, "time": datetime.now(UTC).isoformat(), **fields}
            await asyncio.to_thread(_append, event)
        except Exception:
            # A local diagnostic failure must never interrupt or replace the tool response.
            pass

    start_write = asyncio.create_task(emit(phase="started"))
    terminal = {"phase": "failed"}
    try:
        await asyncio.shield(start_write)
        result = await operation()
        try:
            terminal = _result_fields(tool, action, result)
        except Exception:
            terminal = {"phase": "completed"}
        return result
    except asyncio.CancelledError:
        terminal = {"phase": "cancelled"}
        raise
    finally:
        elapsed = round(1000 * (time.monotonic() - started))
        # Finish both writes in order, including when an MCP cancel scope stopped the call.
        with anyio.CancelScope(shield=True):
            await start_write
            await emit(**terminal, duration_ms=elapsed)


def recent(limit: int) -> list[dict[str, Any]]:
    if not DATABASE.is_file():
        return []
    with closing(sqlite3.connect(DATABASE.as_uri() + "?mode=ro", uri=True)) as db:
        records = db.execute(
            "SELECT data FROM events ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
    return [json.loads(row[0]) for row in reversed(records)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Recent MCP knowledge calls (UTC, oldest first).")
    parser.add_argument("--limit", type=int, default=40)
    args = parser.parse_args()
    if not 1 <= args.limit <= KEEP_EVENTS:
        parser.error(f"limit must be between 1 and {KEEP_EVENTS}")
    for record in recent(args.limit):
        print(json.dumps(record))
