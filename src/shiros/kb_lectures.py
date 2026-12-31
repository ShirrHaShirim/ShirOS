"""Lecture manuscripts. The UUID array indexes occurrences, never copies of card text."""

from __future__ import annotations

import re
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Connection, text

_EMBED = re.compile(r" {0,3}!\[\[([^\]\n]*)\]\]\s*")
_FENCE = re.compile(r" {0,3}(\x60{3,}|~{3,})")
_UUID = re.compile(r"[\da-fA-F]{8}(?:-[\da-fA-F]{4}){3}-[\da-fA-F]{12}")


def references(body: str) -> list[tuple[int, UUID]]:
    """Locate standalone embeds, preserving examples in code and display math."""
    result = []
    fence = ""
    math = ""
    for line_no, line in enumerate(body.split("\n")):
        value = line.strip()
        if fence:
            if value.startswith(fence) and not value.strip(fence[0]):
                fence = ""
            continue
        if math:
            if value.endswith(math):
                math = ""
            continue
        if match := _FENCE.match(line):
            fence = match[1]
        elif value == r"\[":
            math = r"\]"
        elif value.startswith("$$"):
            if not value[2:].endswith("$$"):
                math = "$$"
        elif match := _EMBED.fullmatch(line):
            uid = match[1].partition("|")[0]
            if not _UUID.fullmatch(uid):
                raise ValueError("kb.invalid_card_reference")
            result.append((line_no, UUID(uid)))
    return result


def get_lecture(c: Connection, scope: UUID, ident: UUID | None) -> dict[str, Any]:
    row = c.execute(text("""
        SELECT id, title, body, entry_ids, revision, created_at, updated_at, created_by, updated_by
        FROM kb_lectures WHERE scope_id=:s AND id=:id AND NOT deleted
    """), {"s": scope, "id": ident}).mappings().first()
    if row is None:
        raise ValueError("kb.lecture_not_found")
    return dict(row)


def list_lectures(
    c: Connection, scope: UUID, query: str, offset: int, limit: int, entry_id: UUID | None
) -> dict[str, Any]:
    filters = ["scope_id=:s", "NOT deleted"]
    params: dict[str, Any] = {"s": scope, "offset": offset, "limit": limit}
    if entry_id:
        filters.append("entry_ids @> ARRAY[CAST(:entry AS uuid)]")
        params["entry"] = entry_id
    if query.strip():
        filters.append("(strpos(lower(title),lower(:q))>0 OR strpos(lower(body),lower(:q))>0)")
        params["q"] = query.strip()
    where = " AND ".join(filters)
    total = c.scalar(text(f"SELECT count(*) FROM kb_lectures WHERE {where}"), params)
    items = c.execute(text(f"""
        SELECT id, title, revision, updated_at, cardinality(entry_ids) AS occurrences,
               (SELECT count(DISTINCT ref) FROM unnest(entry_ids) AS ref) AS card_count
        FROM kb_lectures WHERE {where} ORDER BY updated_at DESC, id LIMIT :limit OFFSET :offset
    """), params).mappings()
    return {"items": [dict(row) for row in items], "total": total}


def lecture_content(c: Connection, scope: UUID, body: str) -> dict[str, Any]:
    refs = references(body)
    cards = []
    if refs:
        rows = c.execute(text("""
            SELECT id, title, code, kind, summary, body, revision FROM kb_entries
            WHERE scope_id=:s AND NOT deleted AND id=ANY(CAST(:ids AS uuid[]))
        """), {"s": scope, "ids": list({uid for _, uid in refs})}).mappings()
        cards = [dict(row) for row in rows]
    return {"cards": cards, "references": [{"line": n, "entry_id": uid} for n, uid in refs]}


def write_lecture(
    c: Connection, scope: UUID, actor: UUID, ident: UUID | None, revision: int,
    title: str, body: str, *, delete: bool,
) -> dict[str, Any]:
    if delete and not ident:
        raise ValueError("kb.lecture_not_found")
    previous = get_lecture(c, scope, ident) if ident else None
    if (previous["revision"] if previous else 0) != revision:
        raise ValueError("kb.revision_conflict")
    params: dict[str, Any] = {"s": scope, "id": ident or uuid4(), "actor": actor}
    if delete:
        change = "deleted=true"
    else:
        if not title.strip():
            raise ValueError("kb.invalid_lecture")
        body = body.replace("\r\n", "\n").replace("\r", "\n")
        ids = [uid for _, uid in references(body)]
        # Deleted cards keep their place in old manuscripts. New links must be live.
        new_ids = set(ids) - set(previous["entry_ids"] if previous else ())
        if new_ids:
            count = c.scalar(text("""
                SELECT count(*) FROM kb_entries WHERE scope_id=:s AND NOT deleted
                AND id=ANY(CAST(:ids AS uuid[]))
            """), {"s": scope, "ids": list(new_ids)})
            if count != len(new_ids):
                raise ValueError("kb.invalid_card_reference")
        params.update(title=title.strip(), body=body, ids=ids)
        change = "title=:title, body=:body, entry_ids=CAST(:ids AS uuid[])"
    if previous:
        c.execute(text(f"""
            UPDATE kb_lectures SET {change}, updated_by=:actor, updated_at=now(),
                revision=revision+1 WHERE scope_id=:s AND id=:id
        """), params)
    else:
        c.execute(text("""
            INSERT INTO kb_lectures(id,scope_id,title,body,entry_ids,created_by,updated_by)
            VALUES (:id,:s,:title,:body,CAST(:ids AS uuid[]),:actor,:actor)
        """), params)
    return {"id": params["id"], "revision": revision + 1, "deleted": delete}
