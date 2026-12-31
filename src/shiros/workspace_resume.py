"""Typed desktop reader positions. Keep titles, text, URLs and credentials out of storage."""

from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, text

from shiros.knowledge_base import EntryKind


class Position(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    scroll: int = Field(default=0, ge=0, le=10_000_000)


class Folder(Position):
    kind: Literal["folder"]
    offset: int = Field(default=0, ge=0, le=10_000_000)
    sort_by: Literal["name", "time", "size"] | None = None
    sort_dir: Literal["asc", "desc"] | None = None
    file_type: Literal["all", "image", "document", "audio", "video", "archive", "other"] = "all"


class Card(Position):
    kind: Literal["card"]
    project_id: UUID | None = None
    group: Literal["catalog", "formal", "work", "literature"] | None = None
    entry_kind: EntryKind | None = None
    lean_status: (
        Literal["none", "pending", "verified", "sorry", "failed", "timeout", "rejected"] | None
    ) = None
    sort: Literal["code", "title", "updated"] = "code"


class Book(Position):
    kind: Literal["book"]
    chapter: UUID | None = None
    reading: UUID | None = None


class Lecture(Position):
    kind: Literal["lecture"]


class Recording(Position):
    kind: Literal["recording"]
    panel: bool = False
    section: Literal["recordings", "release", "work"] | None = None


Location = Annotated[Folder | Card | Book | Lecture | Recording, Field(discriminator="kind")]


class ResumeWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=0)
    location: Location | None


def read_resume(c: Connection, actor: UUID, scope: UUID) -> dict[str, Any]:
    row = (
        c.execute(
            text(
                "SELECT revision, location FROM workspace_resume WHERE actor_id=:a AND scope_id=:s"
            ),
            {"a": actor, "s": scope},
        )
        .mappings()
        .first()
    )
    if not row:
        return {"revision": 0, "location": None}
    location = row["location"]
    if location:
        title = c.scalar(text(_TITLE_QUERY[location["kind"]]), {"s": scope, "id": location["id"]})
        if title:
            location = {**location, "title": title}
    return {"revision": row["revision"], "location": location}


_TITLE_QUERY = {
    "folder": "SELECT name FROM library_folders WHERE scope_id=:s AND id=:id",
    "card": """
        SELECT e.title FROM kb_entries e WHERE e.scope_id=:s AND e.id=:id AND NOT e.deleted
        AND (e.project_id IS NULL OR EXISTS (
            SELECT 1 FROM kb_projects p WHERE p.id=e.project_id AND p.scope_id=e.scope_id
            AND NOT p.deleted
        ))
    """,
    "lecture": "SELECT title FROM kb_lectures WHERE scope_id=:s AND id=:id AND NOT deleted",
    "book": "SELECT name FROM kb_projects WHERE scope_id=:s AND id=:id AND NOT deleted",
    "recording": (
        "SELECT title FROM music_objects WHERE scope_id=:s AND id=:id AND kind='recording'"
    ),
}


def write_resume(c: Connection, actor: UUID, scope: UUID, value: ResumeWrite) -> bool:
    params = {
        "a": actor,
        "s": scope,
        "revision": value.revision,
        "location": value.location.model_dump_json(exclude_none=True) if value.location else None,
    }
    if value.revision == 0:
        sql = """
            INSERT INTO workspace_resume(scope_id,actor_id,revision,location)
            VALUES (:s,:a,1,CAST(:location AS jsonb)) ON CONFLICT DO NOTHING
        """
    else:
        sql = """
            UPDATE workspace_resume SET location=CAST(:location AS jsonb),revision=revision+1
            WHERE scope_id=:s AND actor_id=:a AND revision=:revision
        """
    return c.execute(text(sql), params).rowcount == 1
