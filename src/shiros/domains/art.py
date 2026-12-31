"""Art-owned works and texts; shared entity IDs and actor-owned reading records."""

from __future__ import annotations

import base64
import io
import json
import re
from typing import Any, Literal, get_args
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Engine, text

from shiros.adapters.database.records import insert_record, lock_writes
from shiros.content_review import review_mutation, transaction
from shiros.core.records import EntityRecord
from shiros.domains.music import _provenance, _safe
from shiros.identity import DatabasePermissions

Domain = Literal[
    "music", "literature", "film", "painting", "sculpture", "photography", "architecture", "stage"
]
Form = Literal[
    "short_story",
    "novella",
    "novel",
    "poetry",
    "essay",
    "drama",
    "biography",
    "diary_letters",
    "travelogue",
    "reportage",
    "mythology",
    "fairy_tale",
    "classics",
    "history",
    "treatise",
    "other",
    "unclassified",
]
LITERATURE_FORMS = list(get_args(Form))
MAX_LITERATURE_TEXT_CHARS = 10_000_000
# A quoted book is source material, not a statement about the owner's privacy.
# Keep concrete credential checks without interpreting fictional "secret:" or
# "confidentially" as a confidentiality declaration or rewriting printed prose.
_TEXT_CREDENTIAL = re.compile(
    r"(?i)(?:\b(?:api[_ -]?key|(?:access|refresh|auth)[_ -]?token|client[_ -]?secret|"
    r"password|passwd|authorization|cookie)\b\s*[:=]\s*\S+|\bBearer\s+\S+|"
    r"\bsk-[\w-]{8,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)"
)


class ArtSource(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(max_length=500)
    note: str = Field(default="", max_length=20000)


class ChapterEdit(BaseModel):
    """Offsets address the original chapter body in browser UTF-16 units."""

    model_config = ConfigDict(extra="forbid")
    start: int = Field(ge=0)
    end: int = Field(ge=0)
    body: str = Field(max_length=MAX_LITERATURE_TEXT_CHARS)


class ChapterPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    section_id: str = Field(min_length=1, max_length=100)
    title: str | None = Field(default=None, min_length=1, max_length=500)
    edits: list[ChapterEdit] = Field(default_factory=list, max_length=1000)


class ArtRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID | None = None
    revision: int | None = Field(default=None, ge=1)
    query: str = Field(default="", max_length=250)
    domain: Domain | None = None
    kind: str | None = Field(default=None, max_length=30)
    include_members: bool = False
    sort: Literal["newest", "title_asc", "rating_desc"] = "newest"
    limit: int = Field(default=24, ge=1, le=1000)
    offset: int = Field(default=0, ge=0)
    collection: Literal["featured", "frequent"] | None = None
    active: bool | None = None
    form: Form | None = None
    status: Literal["", "wishlist", "reading", "read", "resume"] | None = None
    title: str = Field(default="", max_length=500)
    original_title: str = Field(default="", max_length=500)
    author_id: UUID | None = None
    author_ids: list[UUID] = Field(default_factory=list, max_length=50)
    forms: list[Form] = Field(default_factory=list, max_length=30)
    member_ids: list[UUID] = Field(default_factory=list, max_length=1000)
    language: str = Field(default="", max_length=100)
    year: str = Field(default="", max_length=100)
    summary: str = Field(default="", max_length=20000)
    background: str = Field(default="", max_length=20000)
    work_information: str = Field(default="", max_length=20000)
    personal_notes: str = Field(default="", max_length=20000)
    tags: list[str] = Field(default_factory=list, max_length=50)
    themes: list[str] = Field(default_factory=list, max_length=50)
    sources: list[ArtSource] = Field(default_factory=list, max_length=30)
    rating: int | None = Field(default=None, ge=1, le=7)
    comment: str = Field(default="", max_length=20000)
    text_id: UUID | None = None
    translator_id: UUID | None = None
    body: str = Field(default="", max_length=MAX_LITERATURE_TEXT_CHARS)
    chapters: list[ChapterPatch] = Field(default_factory=list, max_length=1000)
    section_id: str = Field(default="", max_length=100)
    paragraph_index: int = Field(default=0, ge=0)
    text_offset: int = Field(default=0, ge=0)
    bookmark_id: UUID | None = None
    annotation_id: UUID | None = None
    end_paragraph_index: int | None = Field(default=None, ge=0)
    end_offset: int = Field(default=0, ge=0)
    quote: str = Field(default="", max_length=20000)
    content: str = Field(default="", max_length=20000)
    annotation_source: Literal["human", "ai"] = "human"
    model: str = Field(default="", max_length=200)
    description: str = Field(default="", max_length=20000)
    biography: str = Field(default="", max_length=20000)
    image: str = Field(default="", max_length=2_000_000)
    country: str = Field(default="", max_length=200)
    original_name: str = Field(default="", max_length=500)
    aliases: list[str] = Field(default_factory=list, max_length=50)
    location: str = Field(default="", max_length=500)
    languages: list[str] = Field(default_factory=list, max_length=30)
    born_on: str = Field(default="", max_length=100)
    died_on: str = Field(default="", max_length=100)
    founded_on: str = Field(default="", max_length=100)
    dissolved_on: str = Field(default="", max_length=100)


def _json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, default=str)


def _rows(c: Connection, sql: str, **params: Any) -> list[dict[str, Any]]:
    return [dict(row) for row in c.execute(text(sql), params).mappings()]


def parse_body(body: str) -> list[dict[str, Any]]:
    """Plain paragraphs, preserving poetry line breaks and optional # headings."""
    sections: list[dict[str, Any]] = []
    current: dict[str, Any] = {"id": "section-1", "title": "正文", "paragraphs": []}
    buffer: list[str] = []

    def flush() -> None:
        if buffer:
            current["paragraphs"].append("\n".join(buffer))
            buffer.clear()

    for line in body.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        heading = re.match(r"^#{1,3}\s+(.+)$", line)
        if heading:
            flush()
            if current["paragraphs"]:
                sections.append(current)
            current = {"id": f"section-{len(sections) + 1}", "title": heading[1], "paragraphs": []}
        elif not line.strip():
            flush()
        else:
            buffer.append(line)
    flush()
    if current["paragraphs"]:
        sections.append(current)
    return sections


def _excerpt(value: str, start: int, count: int = 56) -> str:
    # The reader stores DOM/JavaScript UTF-16 offsets, not Python code point counts.
    return value.encode("utf-16-le")[start * 2 : (start + count) * 2].decode(
        "utf-16-le", errors="ignore"
    )


def _avatar(raw: str, size: int = 400) -> str:
    """Normalize an uploaded portrait into a square WebP data URL."""
    from PIL import Image, ImageOps

    value = raw.strip()
    header, _, encoded = value.partition(",")
    if not encoded or header not in {
        "data:image/png;base64",
        "data:image/jpeg;base64",
        "data:image/webp;base64",
    }:
        raise ValueError("art.invalid_image")
    try:
        data = base64.b64decode(encoded, validate=True)
    except ValueError:
        raise ValueError("art.invalid_image") from None
    if not data or len(data) > 8 * 1024 * 1024:
        raise ValueError("art.invalid_image")
    try:
        with Image.open(io.BytesIO(data)) as image:
            image.load()
            if image.width * image.height > 30_000_000:
                raise ValueError("art.invalid_image")
            picture = ImageOps.exif_transpose(image).convert("RGB")
    except ValueError as error:
        if str(error) == "art.invalid_image":
            raise
        raise ValueError("art.invalid_image") from None
    except Exception:
        raise ValueError("art.invalid_image") from None
    side = min(picture.width, picture.height)
    if not side:
        raise ValueError("art.invalid_image")
    left = (picture.width - side) // 2
    top = int((picture.height - side) * 0.2)
    square = picture.crop((left, top, left + side, top + side)).resize(
        (size, size), Image.Resampling.LANCZOS
    )
    output = io.BytesIO()
    square.save(output, format="WEBP", quality=82, method=1)
    return "data:image/webp;base64," + base64.b64encode(output.getvalue()).decode()


PARTIES = """WITH participation AS (
 SELECT a.id AS person_id,a.scope_id,jsonb_array_elements_text(
   COALESCE(a.data->'domains','["literature"]'::jsonb)) AS domain FROM art_parties a
  UNION SELECT author_id,scope_id,'literature' FROM art_works
    WHERE domain='literature' AND author_id IS NOT NULL
  UNION SELECT (jsonb_array_elements_text(COALESCE(data->'author_ids','[]')))::uuid,
    scope_id,'literature' FROM art_works WHERE domain='literature'
 UNION SELECT translator_id,scope_id,'literature' FROM art_texts WHERE translator_id IS NOT NULL
 UNION SELECT (cr->>'person_id')::uuid,w.scope_id,w.domain
   FROM art_works w CROSS JOIN LATERAL jsonb_array_elements(COALESCE(w.data->'credits','[]')) cr
), parties AS (
 SELECT m.id,m.scope_id,m.kind,m.title,m.revision,m.image_id,
 ARRAY['music'] || COALESCE((SELECT array_agg(DISTINCT p.domain) FROM participation p
   WHERE p.person_id=m.id AND p.scope_id=m.scope_id),ARRAY[]::text[]) AS domains,
 NULL::text AS image
 FROM music_objects m WHERE m.kind IN ('person','group','organization')
 UNION ALL SELECT a.id,a.scope_id,a.kind,a.title,a.revision,NULL::uuid,
 COALESCE((SELECT array_agg(DISTINCT p.domain) FROM participation p WHERE
   p.person_id=a.id AND p.scope_id=a.scope_id),ARRAY[]::text[]),
 a.data->>'image'
 FROM art_parties a WHERE a.music_id IS NULL
) """


class ArtService:
    def __init__(self, engine: Engine, actor: UUID, scope: UUID) -> None:
        self.engine, self.actor, self.scope = engine, actor, scope

    def _caps(self, c: Connection) -> dict[str, bool]:
        editable = DatabasePermissions(c).has(self.actor, self.scope, "art_write")
        return {
            "editing": editable,
            "chapter_editing": editable,
            "create_works": editable,
            "delete_works": editable,
            "collections": editable,
            "literature_hierarchy": True,
        }

    def _history(
        self, c: Connection, identifier: UUID, revision: int, action: str, payload: Any
    ) -> None:
        c.execute(
            text(
                "INSERT INTO art_history(scope_id,entity_id,actor_id,revision,action,payload) "
                "VALUES (:s,:id,:a,:r,:action,CAST(:p AS jsonb))"
            ),
            {
                "s": self.scope,
                "id": identifier,
                "a": self.actor,
                "r": revision,
                "action": action,
                "p": _json(payload),
            },
        )

    def _new_entity(self, c: Connection, kind: str, title: str, body: str) -> UUID:
        provenance, privacy = _provenance(c, self.actor, self.scope, title, body)
        identifier = uuid4()
        insert_record(
            c,
            "entities",
            EntityRecord(
                id=identifier,
                scope_id=self.scope,
                kind="art." + kind,
                title=title,
                provenance=provenance,
                privacy=privacy,
            ),
        )
        return identifier

    def _party_ref(self, c: Connection, identifier: UUID | None) -> None:
        if identifier is None:
            return
        if c.scalar(
            text("SELECT 1 FROM art_parties WHERE id=:id AND scope_id=:s"),
            {"id": identifier, "s": self.scope},
        ):
            return
        rows = _rows(
            c,
            "SELECT kind FROM music_objects WHERE id=:id AND scope_id=:s "
            "AND kind IN ('person','group','organization')",
            id=identifier,
            s=self.scope,
        )
        if not rows:
            raise ValueError("art.person_not_found")
        c.execute(
            text("INSERT INTO art_parties(id,scope_id,kind,music_id) VALUES (:id,:s,:k,:id)"),
            {"id": identifier, "s": self.scope, "k": rows[0]["kind"]},
        )

    def people(self, action: str, r: ArtRequest) -> dict[str, Any]:
        if action != "save":
            return self._people_execute(action, r)
        return review_mutation(self, "people", action, r, lambda: self._people_execute(action, r))

    def _people_execute(self, action: str, r: ArtRequest) -> dict[str, Any]:
        if action not in {"list", "detail", "save"}:
            raise ValueError("art.unknown_action")
        with transaction(self.engine) as c:
            permissions = DatabasePermissions(c)
            permissions.require(self.actor, self.scope, "read")
            if action == "save":
                permissions.require(self.actor, self.scope, "art_write")
                lock_writes(c, self.scope)
                return self._save_person(c, r)
            if action == "detail":
                return {"item": self._person(c, r.id, r.domain), "capabilities": self._caps(c)}
            return self._people(c, r)

    def _people(
        self, c: Connection, r: ArtRequest, *, exclude_ids: tuple[UUID, ...] = ()
    ) -> dict[str, Any]:
        where = "scope_id=:s"
        args: dict[str, Any] = {"s": self.scope, "limit": r.limit, "offset": r.offset}
        if exclude_ids:
            where += " AND NOT (id=ANY(CAST(:exclude_ids AS uuid[])))"
            args["exclude_ids"] = list(exclude_ids)
        if r.domain:
            where += " AND :domain=ANY(domains)"
            args["domain"] = r.domain
        if r.kind:
            if r.kind not in {"person", "group", "organization"}:
                raise ValueError("art.invalid_kind")
            where += " AND kind=:kind"
            args["kind"] = r.kind
        if r.query.strip():
            where += " AND strpos(lower(title),lower(:q))>0"
            args["q"] = r.query.strip()
        total = c.scalar(text(PARTIES + "SELECT count(*) FROM parties WHERE " + where), args)
        rows = _rows(
            c,
            PARTIES
            + "SELECT * FROM parties WHERE "
            + where
            + " ORDER BY lower(title),id LIMIT :limit OFFSET :offset",
            **args,
        )
        return {"items": rows, "total": total, "capabilities": self._caps(c)}

    def _person(
        self, c: Connection, identifier: UUID | None, domain: str | None = None
    ) -> dict[str, Any]:
        identifier = (
            c.scalar(
                text("SELECT target_id FROM art_redirects WHERE old_id=:id AND scope_id=:s"),
                {"id": identifier, "s": self.scope},
            )
            or identifier
        )
        args = {"id": identifier, "s": self.scope}
        rows = _rows(c, PARTIES + "SELECT * FROM parties WHERE id=:id AND scope_id=:s", **args)
        if not rows:
            archived = _rows(
                c,
                "SELECT * FROM art_party_records WHERE id=:id AND scope_id=:s AND archived",
                **args,
            )
            if archived:
                person = archived[0]
                return {
                    **person["data"],
                    "id": person["id"],
                    "title": person["title"],
                    "kind": person["kind"],
                    "archived": True,
                    "domains": person["data"].get("domains", []),
                    "contributions": [],
                }
        if not rows or (domain and domain not in rows[0]["domains"]):
            raise ValueError("art.person_not_found")
        item = rows[0]
        native = c.scalar(
            text("SELECT data FROM art_parties WHERE id=:id AND scope_id=:s AND music_id IS NULL"),
            args,
        )
        music = c.scalar(text("SELECT data FROM music_profiles WHERE id=:id AND scope_id=:s"), args)
        data = native if native is not None else music or {}
        for key in (
            "description",
            "biography",
            "country",
            "born_on",
            "died_on",
            "original_name",
            "aliases",
            "location",
            "languages",
            "sources",
            "founded_on",
            "dissolved_on",
        ):
            if key in data:
                item[key] = data[key]
        if not item.get("biography") and data.get("description"):
            item["biography"] = data["description"]
        item["contributions"] = _rows(
            c,
            """SELECT DISTINCT w.id,w.title,'literature' AS domain,
          COALESCE(w.data->>'entity_type','work') AS kind,
          CASE WHEN w.author_id=:id OR w.data->'author_ids' ? CAST(:id AS text)
            THEN '作者' ELSE '译者' END AS role
          FROM art_works w LEFT JOIN art_texts t ON t.work_id=w.id AND t.scope_id=w.scope_id
          WHERE w.scope_id=:s AND (w.author_id=:id OR t.translator_id=:id
            OR w.data->'author_ids' ? CAST(:id AS text))
          ORDER BY w.title,w.id LIMIT 200""",
            **args,
        )
        from shiros.domains.art_objects import CONFIGS, FILM_ROLES

        extra = _rows(
            c,
            """SELECT w.id,w.title,w.domain,
          COALESCE(w.data->>'entity_type','work') AS kind,cr->>'role' AS role,
          (SELECT i->>'thumbnail' FROM jsonb_array_elements(
            COALESCE(w.data->'images','[]')) i
            WHERE i->>'kind'='poster' LIMIT 1) AS image
          FROM art_works w CROSS JOIN LATERAL
          jsonb_array_elements(COALESCE(w.data->'credits','[]')) cr
          WHERE w.scope_id=:s AND cr->>'person_id'=:person ORDER BY w.title,w.id LIMIT 200""",
            s=self.scope,
            person=str(identifier),
        )
        for credit in extra:
            roles = (
                FILM_ROLES
                if credit["domain"] == "film"
                else CONFIGS.get(credit["domain"], {}).get("roles", {})
            )
            credit["role"] = roles.get(credit["role"], credit["role"])
        seen_credits: set[str] = set()
        for credit in extra:
            # The client merges one card per work; do not repeat the same poster
            # bytes for every separate responsibility on that work.
            if credit["id"] in seen_credits:
                credit["image"] = None
            else:
                seen_credits.add(credit["id"])
        item["contributions"] += extra
        if domain != "literature" and "music" in item["domains"]:
            item["contributions"] += _rows(
                c,
                """SELECT DISTINCT o.id,o.title,'music' AS domain,
              o.kind,r.role FROM music_relations r JOIN music_objects o ON o.id=r.subject_id
              AND o.scope_id=r.scope_id WHERE r.scope_id=:s AND r.object_id=:id
              AND o.kind IN ('work','recording','release') ORDER BY o.title,o.id LIMIT 100""",
                **args,
            )
        if domain:
            item["contributions"] = [x for x in item["contributions"] if x["domain"] == domain]
        return item

    def _save_person(self, c: Connection, r: ArtRequest) -> dict[str, Any]:
        title, kind = r.title.strip(), r.kind or "person"
        if not title or kind not in {"person", "group", "organization"}:
            raise ValueError("art.invalid_person")
        data = {
            "description": r.description.strip(),
            "biography": r.biography.strip(),
            "country": r.country.strip(),
            "sources": [x.model_dump() for x in r.sources],
        }
        data.update(
            {
                key: getattr(r, key)
                for key in (
                    "original_name",
                    "aliases",
                    "location",
                    "languages",
                    "born_on",
                    "died_on",
                    "founded_on",
                    "dissolved_on",
                )
            }
        )
        if r.image:
            data["image"] = _avatar(r.image)
        if r.id:
            data = {key: value for key, value in data.items() if key in r.model_fields_set}
        _safe(
            _json({key: value for key, value in {"title": title, **data}.items() if key != "image"})
        )
        identifier = r.id
        data["domains"] = [r.domain or "literature"]
        if identifier:
            rows = _rows(
                c,
                "SELECT * FROM art_parties WHERE scope_id=:s AND id=:id FOR UPDATE",
                s=self.scope,
                id=identifier,
            )
            if not rows:
                raise ValueError("art.person_not_found")
            before = rows[0]
            data = {**before["data"], **data}
            data["domains"] = before["data"].get("domains", ["literature"])
            if before["music_id"]:
                raise ValueError("art.edit_music_person_in_music")
            if before["revision"] != r.revision:
                raise ValueError("literature.revision_conflict")
            if before["kind"] != kind:
                raise ValueError("art.invalid_kind")
            c.execute(
                text(
                    "UPDATE art_parties SET title=:title,data=CAST(:data AS jsonb),"
                    "revision=revision+1,updated_at=now() WHERE id=:id AND scope_id=:s"
                ),
                {"id": identifier, "s": self.scope, "title": title, "data": _json(data)},
            )
            revision = before["revision"] + 1
        else:
            identifier = self._new_entity(c, kind, title, _json(data))
            c.execute(
                text(
                    "INSERT INTO art_parties(id,scope_id,kind,title,data) "
                    "VALUES (:id,:s,:kind,:title,CAST(:data AS jsonb))"
                ),
                {
                    "id": identifier,
                    "s": self.scope,
                    "kind": kind,
                    "title": title,
                    "data": _json(data),
                },
            )
            revision = 1
        self._history(c, identifier, revision, "person.save", {"title": title, **data})
        return {"item": self._person(c, identifier), "capabilities": self._caps(c)}

    def run(self, action: str, r: ArtRequest) -> dict[str, Any]:
        if action in {"list", "detail", "people", "history"}:
            return self._execute(action, r)
        return review_mutation(self, "literature", action, r, lambda: self._execute(action, r))

    def _execute(self, action: str, r: ArtRequest) -> dict[str, Any]:
        reads = {"list", "detail", "people", "history"}
        writes = {
            "create",
            "metadata-save",
            "delete",
            "text-save",
            "text-chapters-save",
            "status",
            "review",
            "progress",
            "bookmark-clear",
            "collection",
            "annotation-save",
            "annotation-delete",
        }
        if action not in reads | writes:
            raise ValueError("art.unknown_action")
        with transaction(self.engine) as c:
            permissions = DatabasePermissions(c)
            permissions.require(self.actor, self.scope, "read")
            if action in writes:
                permissions.require(self.actor, self.scope, "art_write")
                if action == "text-save" and _TEXT_CREDENTIAL.search(r.body):
                    raise PermissionError("literature.unsafe_text")
                if action == "text-chapters-save" and any(
                    _TEXT_CREDENTIAL.search(edit.body)
                    for chapter in r.chapters
                    for edit in chapter.edits
                ):
                    raise PermissionError("literature.unsafe_text")
                _safe(
                    _json(
                        r.model_dump(
                            exclude_none=True,
                            exclude={
                                "id",
                                "revision",
                                "author_id",
                                "translator_id",
                                "text_id",
                                "bookmark_id",
                                *(["body"] if action == "text-save" else []),
                                *(["chapters"] if action == "text-chapters-save" else []),
                            },
                        )
                    )
                )
                lock_writes(c, self.scope)
            if action == "people":
                return self._people(c, r)
            if action == "list":
                return self._list(c, r)
            if action == "create":
                return self._create(c, r)
            if action in reads and r.id:
                identifier = c.scalar(
                    text("SELECT target_id FROM art_redirects WHERE old_id=:id AND scope_id=:s"),
                    {"id": r.id, "s": self.scope},
                )
                if identifier:
                    r = r.model_copy(update={"id": identifier})
            rows = _rows(
                c,
                "SELECT * FROM art_works WHERE id=:id AND scope_id=:s "
                "AND domain='literature'" + (" FOR UPDATE" if action in writes else ""),
                id=r.id,
                s=self.scope,
            )
            if not rows:
                raise ValueError("literature.work_not_found")
            work = rows[0]
            if action == "detail":
                return {"item": self._detail(c, work), "capabilities": self._caps(c)}
            if action == "history":
                return {
                    "items": _rows(
                        c,
                        "SELECT * FROM art_history WHERE scope_id=:s AND "
                        "(entity_id=:id OR entity_id IN (SELECT old_id FROM art_redirects "
                        "WHERE scope_id=:s AND target_id=:id)) AND "
                        "(action NOT LIKE 'personal.%' OR actor_id=:a) "
                        "ORDER BY sequence LIMIT :limit OFFSET :offset",
                        s=self.scope,
                        id=r.id,
                        a=self.actor,
                        limit=r.limit,
                        offset=r.offset,
                    )
                }
            if r.revision != work["revision"]:
                raise ValueError("literature.revision_conflict")
            if work["data"].get("entity_type") == "collection" and action not in {
                "metadata-save",
                "delete",
                "collection",
            }:
                raise ValueError("literature.collection_has_no_text")
            if action == "delete":
                c.execute(
                    text(
                        "UPDATE art_work_records SET archived=true,revision=revision+1,"
                        "updated_at=now() WHERE id=:id AND scope_id=:s AND domain='literature'"
                    ),
                    {"id": work["id"], "s": self.scope},
                )
                self._history(
                    c,
                    work["id"],
                    work["revision"] + 1,
                    "delete",
                    {"title": work["title"], "archived": True},
                )
                return {
                    "deleted": True,
                    "id": work["id"],
                    "revision": work["revision"] + 1,
                    "capabilities": self._caps(c),
                }
            payload = self._mutate(c, action, r, work)
            c.execute(
                text(
                    "UPDATE art_works SET revision=revision+1,updated_at=now() "
                    "WHERE id=:id AND scope_id=:s"
                ),
                {"id": r.id, "s": self.scope},
            )
            self._history(
                c,
                work["id"],
                work["revision"] + 1,
                (
                    "personal."
                    if action in {"status", "review", "progress", "bookmark-clear", "collection"}
                    else ""
                )
                + action,
                payload,
            )
            work["revision"] += 1
            if action == "text-chapters-save":
                return {
                    "revision": work["revision"],
                    **payload["result"],
                    "capabilities": self._caps(c),
                }
            return {"item": self._detail(c, work), "capabilities": self._caps(c)}

    def _metadata(
        self, c: Connection, r: ArtRequest, work: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        from shiros.domains.literature_features import metadata

        data = metadata(c, self.scope, r, work)
        for identifier in data["author_ids"]:
            self._party_ref(c, UUID(identifier))
        return data

    def _create(self, c: Connection, r: ArtRequest) -> dict[str, Any]:
        data = self._metadata(c, r)
        author = UUID(data["author_ids"][0]) if data["author_ids"] else None
        identifier = self._new_entity(c, "work", r.title.strip(), _json(data))
        c.execute(
            text(
                "INSERT INTO art_works(id,scope_id,domain,title,author_id,data) "
                "VALUES (:id,:s,'literature',:title,:author,CAST(:data AS jsonb))"
            ),
            {
                "id": identifier,
                "s": self.scope,
                "title": r.title.strip(),
                "author": author,
                "data": _json(data),
            },
        )
        self._history(
            c, identifier, 1, "create", {"title": r.title.strip(), "author_id": author, **data}
        )
        work = _rows(c, "SELECT * FROM art_works WHERE id=:id", id=identifier)[0]
        return {"item": self._detail(c, work), "capabilities": self._caps(c)}

    def _author(self, c: Connection, identifier: UUID | None) -> dict[str, Any]:
        if not identifier:
            return {"id": None, "title": "作者待补充"}
        rows = _rows(
            c,
            "SELECT a.id,COALESCE(m.title,a.title) AS title FROM art_parties a "
            "LEFT JOIN music_object_records m ON m.id=a.music_id AND m.scope_id=a.scope_id "
            "WHERE a.id=:id AND a.scope_id=:s",
            id=identifier,
            s=self.scope,
        )
        if not rows:
            raise ValueError("art.person_not_found")
        return rows[0]

    def _detail(self, c: Connection, work: dict[str, Any]) -> dict[str, Any]:
        args = {"id": work["id"], "s": self.scope, "a": self.actor}
        item = {
            **work["data"],
            "id": work["id"],
            "revision": work["revision"],
            "title": work["title"],
            "author": self._author(c, work["author_id"]),
        }
        from shiros.domains.literature_features import author_ids, collection_details

        item["authors"] = [self._author(c, UUID(x)) for x in author_ids(work)]
        item["forms"] = item.get("forms", [item["form"]])
        item["languages"] = item.get("languages", [item["language"]])
        item["annotations"] = [n for n in item.get("annotations", []) if not n.get("deleted")]
        from shiros.domains.art_objects import personal

        item["domain"] = "literature"
        item["kind"] = item.get("entity_type", "work")
        collection_details(c, self.scope, item)
        item["text_limits"] = {"max_chars": MAX_LITERATURE_TEXT_CHARS}
        item["collections"] = personal(c, self.scope, self.actor, work["id"]).get("collections", [])
        item["texts"] = _rows(
            c,
            "SELECT id,kind,language,translator_id,sections,revision "
            "FROM art_texts WHERE work_id=:id AND scope_id=:s ORDER BY created_at,id",
            **args,
        )
        for row in item["texts"]:
            row["translator"] = (
                self._author(c, row.pop("translator_id")) if row["kind"] == "translation" else None
            )
            row.pop("translator_id", None)
        item["bookmarks"] = _rows(
            c,
            "SELECT id,text_id,section_id,paragraph_index,text_offset,"
            "saved_sequence,created_at,updated_at FROM art_bookmarks WHERE "
            "scope_id=:s AND actor_id=:a AND work_id=:id ORDER BY saved_sequence",
            **args,
        )
        item["bookmark"] = item["bookmarks"][-1] if item["bookmarks"] else None
        states = _rows(
            c,
            "SELECT read_completed,reading_intent FROM art_reading_states "
            "WHERE scope_id=:s AND actor_id=:a AND work_id=:id",
            **args,
        )
        item.update(states[0] if states else {"read_completed": False, "reading_intent": ""})
        item["status"] = (
            "read"
            if item["read_completed"]
            else "reading"
            if item["bookmark"]
            else item["reading_intent"]
        )
        item["review_history"] = _rows(
            c,
            "SELECT id,rating,comment,created_at FROM art_effective_reviews "
            "WHERE scope_id=:s AND actor_id=:a AND work_id=:id ORDER BY sequence",
            **args,
        )
        item["rating"] = item["review_history"][-1]["rating"] if item["review_history"] else None
        item["related_people"] = [{**author, "role": "作者"} for author in item["authors"]]
        item["related_people"] += [
            {**t["translator"], "role": "译者"} for t in item["texts"] if t["translator"]
        ]
        return item

    def _list(
        self, c: Connection, r: ArtRequest, *, exclude_ids: tuple[UUID, ...] = ()
    ) -> dict[str, Any]:
        # List queries never fetch full text; one separate global bookmark lookup
        # determines resume independently of filters, sort and pagination.
        if r.kind not in {None, "work", "collection"}:
            raise ValueError("literature.invalid_kind")
        prefix = """WITH summaries AS (
          SELECT w.id,w.revision,w.title,w.data,
          jsonb_build_object('id',w.author_id,
            'title',COALESCE(m.title,pa.title,'作者待补充')) AS author,
          CASE WHEN COALESCE(p.read_completed,false) THEN 'read'
          WHEN EXISTS(SELECT 1 FROM art_bookmarks b WHERE b.scope_id=:s AND b.actor_id=:a
            AND b.work_id=w.id) THEN 'reading' ELSE COALESCE(p.reading_intent,'') END AS status,
          (SELECT rating FROM art_effective_reviews v WHERE v.scope_id=:s AND v.actor_id=:a
            AND v.work_id=w.id ORDER BY sequence DESC LIMIT 1) AS rating,
          (SELECT count(*) FROM art_texts t WHERE t.work_id=w.id AND t.scope_id=:s) AS text_count,
          (SELECT count(*) FROM art_texts t WHERE t.work_id=w.id AND t.scope_id=:s
            AND t.kind='translation') AS translation_count,w.created_at
          FROM art_works w LEFT JOIN art_parties pa ON pa.id=w.author_id AND pa.scope_id=w.scope_id
          LEFT JOIN music_object_records m ON m.id=pa.music_id AND m.scope_id=pa.scope_id
          LEFT JOIN art_reading_states p ON p.work_id=w.id AND p.scope_id=w.scope_id
            AND p.actor_id=:a
          WHERE w.scope_id=:s AND w.domain='literature'
        ) """
        where = "true"
        args: dict[str, Any] = {
            "s": self.scope,
            "a": self.actor,
            "limit": r.limit,
            "offset": r.offset,
        }
        if r.collection:
            where += """ AND EXISTS(SELECT 1 FROM art_personal_states cp WHERE
              cp.scope_id=:s AND cp.actor_id=:a AND cp.work_id=summaries.id
              AND COALESCE(cp.data->'collections','[]'::jsonb) ? :collection)"""
            args["collection"] = r.collection
        if r.status:
            where += " AND status=:status"
            args["status"] = r.status
        if r.forms or r.form:
            where += (
                " AND COALESCE(data->'forms',jsonb_build_array(data->>'form'))"
                " ?| CAST(:forms AS text[])"
            )
            args["forms"] = r.forms or [r.form]
        if r.languages:
            where += (
                " AND COALESCE(data->'languages',jsonb_build_array(data->>'language'))"
                " ?| CAST(:languages AS text[])"
            )
            args["languages"] = r.languages
        if r.author_ids:
            where += (
                " AND COALESCE(data->'author_ids',jsonb_build_array(author->>'id'))"
                " ?| CAST(:authors AS text[])"
            )
            args["authors"] = [str(x) for x in r.author_ids]
        if r.query.strip():
            where += (
                " AND strpos(lower(title||' '||COALESCE(data->>'original_title','')||' '||"
                "(author->>'title')||' '||COALESCE(data->>'tags','')||' '||COALESCE(("
                "SELECT string_agg(COALESCE(mp.title,ap.title),' ') FROM art_parties ap "
                "LEFT JOIN music_object_records mp ON mp.id=ap.music_id "
                "AND mp.scope_id=ap.scope_id WHERE ap.scope_id=:s "
                "AND summaries.data->'author_ids' ? ap.id::text),'')),lower(:q))>0"
            )
            args["q"] = r.query.strip()
        # Filter before projecting the hierarchy. A matching member surfaces its
        # collection, never a second loose card, even during search or filtering.
        selection = """(r.id IN (SELECT id FROM matched) OR (
          r.data->>'entity_type'='collection' AND EXISTS (
            SELECT 1 FROM matched member WHERE
            COALESCE(member.data->>'entity_type','work')='work'
            AND r.data->'member_ids' ? member.id::text)))"""
        if exclude_ids:
            selection += " AND NOT (r.id=ANY(CAST(:exclude_ids AS uuid[])))"
            args["exclude_ids"] = list(exclude_ids)
        if r.kind:
            selection += " AND COALESCE(r.data->>'entity_type','work')=:entity_type"
            args["entity_type"] = r.kind
        if not r.include_members:
            selection += """ AND (r.data->>'entity_type'='collection' OR NOT EXISTS (
              SELECT 1 FROM summaries parent WHERE parent.data->>'entity_type'='collection'
              AND parent.data->'member_ids' ? r.id::text))"""
        prefix += (
            ", matched AS (SELECT * FROM summaries WHERE " + where + "), "
            "listing AS (SELECT * FROM summaries r WHERE " + selection + ") "
        )
        order = {
            "newest": "created_at DESC,id",
            "title_asc": "lower(title),id",
            "rating_desc": "rating DESC NULLS LAST,lower(title),id",
        }[r.sort]
        total = c.scalar(text(prefix + "SELECT count(*) FROM listing"), args)
        items = _rows(
            c,
            prefix + "SELECT * FROM listing ORDER BY " + order + " LIMIT :limit OFFSET :offset",
            **args,
        )
        for item in items:
            data = item.pop("data")
            item.pop("created_at")
            item.update(
                {
                    key: data.get(key, "")
                    for key in (
                        "original_title",
                        "form",
                        "language",
                        "summary",
                        "forms",
                        "languages",
                    )
                }
            )
            item["kind"] = data.get("entity_type", "work")
            item["forms"] = data.get("forms", [data.get("form", "unclassified")])
            item["languages"] = data.get(
                "languages", [data["language"]] if data.get("language") else []
            )
            item["author_ids"] = data.get(
                "author_ids", [str(item["author"]["id"])] if item["author"]["id"] else []
            )
            item["member_count"] = len(data.get("member_ids", []))
        return {
            "items": items,
            "total": total,
            "resume": self._resume(c, r.collection),
            "capabilities": self._caps(c),
        }

    def _resume(self, c: Connection, collection: str | None = None) -> dict[str, Any] | None:
        rows = _rows(
            c,
            """SELECT b.*,w.title,t.sections FROM art_bookmarks b
          JOIN art_works w ON w.id=b.work_id AND w.scope_id=b.scope_id AND w.domain='literature'
          JOIN art_texts t ON t.id=b.text_id AND t.scope_id=b.scope_id
          WHERE b.scope_id=:s AND b.actor_id=:a
          AND (CAST(:collection AS text) IS NULL OR EXISTS(
            SELECT 1 FROM art_personal_states cp WHERE
            cp.scope_id=:s AND cp.actor_id=:a AND cp.work_id=b.work_id
            AND COALESCE(cp.data->'collections','[]'::jsonb) ? :collection))
          ORDER BY b.saved_sequence DESC LIMIT 1""",
            s=self.scope,
            a=self.actor,
            collection=collection,
        )
        if not rows:
            return None
        mark = rows[0]
        section = next(x for x in mark["sections"] if x["id"] == mark["section_id"])
        return {
            "work_id": mark["work_id"],
            "title": mark["title"],
            "bookmark_id": mark["id"],
            "text_id": mark["text_id"],
            "section_title": section["title"],
            "excerpt": _excerpt(
                section["paragraphs"][mark["paragraph_index"]], mark["text_offset"]
            ),
            "saved_at": mark["updated_at"],
        }

    def _mutate(
        self, c: Connection, action: str, r: ArtRequest, work: dict[str, Any]
    ) -> dict[str, Any]:
        args = {"id": r.id, "s": self.scope, "a": self.actor}
        if action == "collection":
            from shiros.domains.art_objects import personal, save_personal

            if r.collection is None or r.active is None:
                raise ValueError("art.invalid_collection")
            state = personal(c, self.scope, self.actor, work["id"])
            selected = set(state.get("collections", []))
            selected.add(r.collection) if r.active else selected.discard(r.collection)
            state["collections"] = sorted(selected)
            save_personal(c, self.scope, self.actor, work["id"], state)
            return {"collection": r.collection, "active": r.active}
        if action == "metadata-save":
            data = self._metadata(c, r, work)
            author = UUID(data["author_ids"][0]) if data["author_ids"] else None
            c.execute(
                text(
                    "UPDATE art_works SET title=:title,author_id=:author,data=CAST(:data AS jsonb) "
                    "WHERE id=:id AND scope_id=:s"
                ),
                {**args, "title": r.title.strip(), "author": author, "data": _json(data)},
            )
            before = {"title": work["title"], "author_id": work["author_id"], **work["data"]}
            work.update(title=r.title.strip(), author_id=author, data=data)
            return {
                "before": before,
                "after": {"title": work["title"], "author_id": author, **data},
            }
        if action in {"annotation-save", "annotation-delete"}:
            from shiros.domains.literature_features import mutate_annotation

            return mutate_annotation(c, self.scope, self.actor, action, r, work)
        if action == "text-save":
            return self._save_text(c, r, work)
        if action == "text-chapters-save":
            return self._save_chapters(c, r, work)
        if action == "review":
            identifier = uuid4()
            c.execute(
                text(
                    "INSERT INTO art_reviews(id,scope_id,actor_id,work_id,rating,comment) "
                    "VALUES (:review,:s,:a,:id,:rating,:comment)"
                ),
                {**args, "review": identifier, "rating": r.rating, "comment": r.comment.strip()},
            )
            return {"id": identifier, "rating": r.rating, "comment": r.comment.strip()}
        if action == "progress":
            texts = _rows(
                c,
                "SELECT sections FROM art_texts WHERE id=:t AND scope_id=:s AND work_id=:id",
                **args,
                t=r.text_id,
            )
            section = (
                next((x for x in texts[0]["sections"] if x["id"] == r.section_id), None)
                if texts
                else None
            )
            if not section or r.paragraph_index >= len(section["paragraphs"]):
                raise ValueError("literature.invalid_location")
            paragraph = section["paragraphs"][r.paragraph_index]
            if r.text_offset >= len(paragraph.encode("utf-16-le")) // 2:
                raise ValueError("literature.invalid_location")
            row = (
                c.execute(
                    text("""INSERT INTO art_bookmarks
              (id,scope_id,actor_id,work_id,text_id,section_id,paragraph_index,text_offset)
              VALUES (:mark,:s,:a,:id,:t,:section,:paragraph,:offset)
              ON CONFLICT(scope_id,actor_id,text_id,section_id,paragraph_index,text_offset)
              DO UPDATE SET updated_at=clock_timestamp(),
                saved_sequence=nextval('art_bookmark_order')
              RETURNING id,saved_sequence"""),
                    {
                        **args,
                        "mark": uuid4(),
                        "t": r.text_id,
                        "section": r.section_id,
                        "paragraph": r.paragraph_index,
                        "offset": r.text_offset,
                    },
                )
                .mappings()
                .one()
            )
            return {
                **dict(row),
                "text_id": r.text_id,
                "section_id": r.section_id,
                "paragraph_index": r.paragraph_index,
                "text_offset": r.text_offset,
            }
        if action == "bookmark-clear":
            identifier = r.bookmark_id or c.scalar(
                text(
                    "SELECT id FROM art_bookmarks WHERE "
                    "scope_id=:s AND actor_id=:a AND work_id=:id "
                    "ORDER BY saved_sequence DESC LIMIT 1"
                ),
                args,
            )
            deleted = c.execute(
                text(
                    "DELETE FROM art_bookmarks WHERE id=:mark AND scope_id=:s "
                    "AND actor_id=:a AND work_id=:id RETURNING id"
                ),
                {**args, "mark": identifier},
            ).scalar_one_or_none()
            if not deleted:
                raise ValueError("literature.bookmark_not_found")
            return {"bookmark_id": deleted}
        if action == "status":
            if r.status not in {"", "wishlist", "read", "resume"}:
                raise ValueError("literature.invalid_status")
            bookmarked = c.scalar(
                text(
                    "SELECT 1 FROM art_bookmarks WHERE scope_id=:s "
                    "AND actor_id=:a AND work_id=:id LIMIT 1"
                ),
                args,
            )
            if bookmarked and r.status not in {"read", "resume"}:
                raise ValueError("literature.bookmark_sets_reading")
            c.execute(
                text(
                    "INSERT INTO art_reading_states(scope_id,actor_id,work_id) "
                    "VALUES (:s,:a,:id) ON CONFLICT DO NOTHING"
                ),
                args,
            )
            c.execute(
                text(
                    "UPDATE art_reading_states SET read_completed=:read,"
                    "reading_intent=CASE WHEN :replace THEN :intent ELSE reading_intent END,"
                    "updated_at=now() WHERE scope_id=:s AND actor_id=:a AND work_id=:id"
                ),
                {
                    **args,
                    "read": r.status == "read",
                    "replace": r.status in {"", "wishlist"},
                    "intent": r.status if r.status in {"", "wishlist"} else "",
                },
            )
            return {"status": r.status}
        raise ValueError("art.unknown_action")

    def _save_chapters(self, c: Connection, r: ArtRequest, work: dict[str, Any]) -> dict[str, Any]:
        rows = _rows(
            c,
            "SELECT * FROM art_texts WHERE id=:t AND work_id=:w AND scope_id=:s",
            t=r.text_id,
            w=work["id"],
            s=self.scope,
        )
        if not rows:
            raise ValueError("literature.text_not_found")
        old = rows[0]
        sections = [dict(section) for section in old["sections"]]
        by_id = {section["id"]: section for section in sections}
        seen: set[str] = set()
        invalidated: list[str] = []
        history: list[dict[str, Any]] = []
        for patch in r.chapters:
            if patch.section_id in seen or patch.section_id not in by_id:
                raise ValueError("literature.invalid_chapter")
            seen.add(patch.section_id)
            section = by_id[patch.section_id]
            body = "\n\n".join(section["paragraphs"])
            raw = body.encode("utf-16-le")
            parts: list[str] = []
            before: list[dict[str, Any]] = []
            cursor = 0
            for edit in sorted(patch.edits, key=lambda item: item.start):
                if edit.start < cursor or edit.end < edit.start or edit.end * 2 > len(raw):
                    raise ValueError("literature.invalid_chapter_range")
                try:
                    parts.extend(
                        [
                            raw[cursor * 2 : edit.start * 2].decode("utf-16-le"),
                            edit.body.replace("\r\n", "\n").replace("\r", "\n"),
                        ]
                    )
                    before.append(
                        {
                            "start": edit.start,
                            "end": edit.end,
                            "body": raw[edit.start * 2 : edit.end * 2].decode("utf-16-le"),
                        }
                    )
                except UnicodeDecodeError as error:
                    raise ValueError("literature.invalid_chapter_range") from error
                cursor = edit.end
            try:
                parts.append(raw[cursor * 2 :].decode("utf-16-le"))
            except UnicodeDecodeError as error:
                raise ValueError("literature.invalid_chapter_range") from error
            updated = "".join(parts)
            if _TEXT_CREDENTIAL.search(updated):
                raise PermissionError("literature.unsafe_text")
            title = section["title"] if patch.title is None else patch.title.strip()
            if not updated.strip() or not title:
                raise ValueError("literature.invalid_text")
            _safe(title)
            changed = updated != body
            if changed or title != section["title"]:
                history.append(
                    {
                        "section_id": patch.section_id,
                        "before": {"title": section["title"], "edits": before},
                        "after": patch.model_dump(exclude_none=True),
                    }
                )
            if changed:
                # Chapter IDs outside the edit stay stable; literal # lines stay prose.
                paragraphs, buffer = [], []
                for line in updated.split("\n"):
                    if line.strip():
                        buffer.append(line)
                    elif buffer:
                        paragraphs.append("\n".join(buffer))
                        buffer = []
                if buffer:
                    paragraphs.append("\n".join(buffer))
                section["paragraphs"] = paragraphs
                invalidated.append(patch.section_id)
            section["title"] = title
        if sum(len("\n\n".join(section["paragraphs"])) for section in sections) > (
            MAX_LITERATURE_TEXT_CHARS
        ):
            raise ValueError("literature.text_too_large")
        language = r.language.strip() if "language" in r.model_fields_set else old["language"]
        translator = (
            (r.translator_id if "translator_id" in r.model_fields_set else old["translator_id"])
            if old["kind"] == "translation"
            else None
        )
        if not language or (old["kind"] == "translation" and not translator):
            raise ValueError("literature.invalid_text")
        self._party_ref(c, translator)
        c.execute(
            text(
                "UPDATE art_texts SET sections=CAST(:sections AS jsonb),language=:language,"
                "translator_id=:translator,revision=revision+1,updated_at=now() "
                "WHERE id=:t AND scope_id=:s"
            ),
            {
                "sections": _json(sections),
                "language": language,
                "translator": translator,
                "t": r.text_id,
                "s": self.scope,
            },
        )
        for identifier in invalidated:
            c.execute(
                text(
                    "DELETE FROM art_bookmarks WHERE scope_id=:s AND text_id=:t "
                    "AND section_id=:section"
                ),
                {"s": self.scope, "t": r.text_id, "section": identifier},
            )
        from shiros.domains.literature_features import invalidate_annotations

        annotations = invalidate_annotations(c, self.scope, work, old["id"], invalidated)
        return {
            "text_id": r.text_id,
            "chapters": history,
            "before": {"language": old["language"], "translator_id": old["translator_id"]},
            "after": {"language": language, "translator_id": translator},
            "result": {
                "text_revision": old["revision"] + 1,
                "invalidated_sections": invalidated,
                "annotations": annotations,
            },
        }

    def _save_text(self, c: Connection, r: ArtRequest, work: dict[str, Any]) -> dict[str, Any]:
        sections = parse_body(r.body)
        if not sections or not r.language.strip():
            raise ValueError("literature.invalid_text")
        old = (
            _rows(
                c,
                "SELECT * FROM art_texts WHERE id=:t AND work_id=:w AND scope_id=:s",
                t=r.text_id,
                w=r.id,
                s=self.scope,
            )
            if r.text_id
            else []
        )
        if r.text_id and not old:
            raise ValueError("literature.text_not_found")
        target = old[0] if old else None
        kind = target["kind"] if target else r.kind
        if kind not in {"original", "translation"}:
            raise ValueError("literature.invalid_text_kind")
        if (
            kind == "original"
            and not target
            and c.scalar(
                text(
                    "SELECT 1 FROM art_texts WHERE scope_id=:s AND work_id=:id AND kind='original'"
                ),
                {"s": self.scope, "id": r.id},
            )
        ):
            raise ValueError("literature.original_exists")
        if kind == "translation" and not r.translator_id:
            raise ValueError("literature.translator_required")
        translator = r.translator_id if kind == "translation" else None
        self._party_ref(c, translator)
        identifier = target["id"] if target else uuid4()
        args = {
            "t": identifier,
            "s": self.scope,
            "w": work["id"],
            "kind": kind,
            "language": r.language.strip(),
            "translator": translator,
            "sections": _json(sections),
        }
        if target:
            c.execute(
                text(
                    "UPDATE art_texts SET language=:language,translator_id=:translator,"
                    "sections=CAST(:sections AS jsonb),revision=revision+1,updated_at=now() "
                    "WHERE id=:t AND scope_id=:s"
                ),
                args,
            )
            c.execute(text("DELETE FROM art_bookmarks WHERE text_id=:t AND scope_id=:s"), args)
            from shiros.domains.literature_features import invalidate_annotations

            invalidate_annotations(c, self.scope, work, identifier)
        else:
            c.execute(
                text(
                    "INSERT INTO art_texts"
                    "(id,scope_id,work_id,kind,language,translator_id,sections) "
                    "VALUES (:t,:s,:w,:kind,:language,:translator,CAST(:sections AS jsonb))"
                ),
                args,
            )
        return {
            "text_id": identifier,
            "before": target,
            "after": {
                "kind": kind,
                "language": r.language.strip(),
                "translator_id": translator,
                "sections": sections,
            },
        }
