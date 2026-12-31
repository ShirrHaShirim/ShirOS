"""Bounded content suggestions for the authenticated workbench command palette."""

from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Engine, text

from shiros import tags
from shiros.domains.art_objects import DOMAINS
from shiros.file_library import FileLibrary, FileRequest
from shiros.identity import DatabasePermissions
from shiros.knowledge_base import KBRequest, KnowledgeBaseService

SearchKind = Literal["all", "memory", "card", "file", "work", "recording", "art"]


class JumpRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    query: str = Field(min_length=1, max_length=120)
    kind: SearchKind = "all"


def sections(kind: SearchKind, arts_enabled: bool) -> list[str]:
    available = ["memory", "card", "file"]
    if arts_enabled:
        available.extend(("work", "recording", "art"))
    return [part for part in available if kind in ("all", part)]


def suggestions(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    section: str,
    query: str,
    limit: int,
) -> list[dict[str, Any]]:
    if section == "memory":
        rows = tags.library(engine, actor, scope, query=query, limit=limit, preview_chars=64)
        return [
            dict(kind=section, id=r["memory_id"], title=r["title"] or r["text"])
            for r in rows["items"]
        ]

    # These native catalogues use ILIKE. User input in the palette is literal.
    pattern = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    if section == "card":
        page = KnowledgeBaseService(engine, actor, scope).run(
            "catalog-page",
            KBRequest(query=pattern, limit=limit, sort="updated", mode="light", rank_matches=True),
        )
        return [
            dict(kind=section, id=r["id"], title=r["title"], subtitle=r["code"])
            for r in page["items"]
        ]
    if section == "file":
        page = FileLibrary(engine, actor, scope).run(
            "list", FileRequest(query=pattern, limit=limit)
        )
        return [
            dict(
                kind=section,
                id=r["id"],
                title=r["filename"],
                revision=r["revision"],
                size=r["size"],
                folder_id=r["folder_id"],
                subtitle="/".join(p["name"] for p in r["folder_path"]),
            )
            for r in page["items"]
        ]

    # The art relation picker uses these live, scope-bound catalogue tables.
    # Return only names and stable targets, without loading detail projections.
    args: dict[str, Any] = {
        "scope": scope,
        "pattern": "%" + pattern + "%",
        "prefix": pattern + "%",
        "query": query,
        "limit": limit,
    }
    if section in ("work", "recording"):
        selection = "SELECT id,title,'music' AS domain FROM music_objects WHERE kind=:kind"
        args["kind"] = section
    elif section == "art":
        selection = "SELECT id,title,domain FROM art_works WHERE domain=ANY(:domains)"
        args["domains"] = sorted(DOMAINS | {"literature"})
    else:
        raise ValueError("search.invalid_kind")
    with engine.connect() as c:
        DatabasePermissions(c).require(actor, scope, "read")
        matches = c.execute(
            text(
                selection + " AND scope_id=:scope AND title ILIKE :pattern "
                "ORDER BY lower(title)=lower(:query) DESC,title ILIKE :prefix DESC,title,id "
                "LIMIT :limit"
            ),
            args,
        ).mappings()
        return [dict(kind=section, **r) for r in matches]
