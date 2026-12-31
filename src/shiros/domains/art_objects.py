"""Persisted film, visual art and optional stage hierarchies in the shared catalogue."""

from __future__ import annotations

import base64
import hashlib
import hmac
import io
import json
from collections.abc import Sequence
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any, Literal
from uuid import UUID, uuid4

from PIL import Image
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, text

from shiros.adapters.database.records import lock_writes
from shiros.content_review import review_mutation, transaction
from shiros.domains.art import ArtRequest, ArtService, _json, _rows
from shiros.domains.music import _public_url, _safe
from shiros.domains.music_images import normalize
from shiros.identity import DatabasePermissions

SCHEMA = json.loads(
    (Path(__file__).parents[1] / "apps/web/art-object-schema.json").read_text(encoding="utf-8")
)
CONFIGS = SCHEMA["configs"]
FILM_FORMS = dict(
    feature="电影",
    short="短片",
    documentary="纪录片",
    animation="动画",
    series="剧集",
    season="季",
    episode="集",
)
FILM_ROLES = dict(
    director="导演",
    writer="编剧",
    actor="演员",
    composer="配乐",
    producer="制片",
    production="制作机构",
)
DOMAINS = {"film", *CONFIGS}


class ObjectRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID | None = None
    revision: int | None = Field(default=None, ge=1)
    domain: str | None = None
    query: str = Field(default="", max_length=250)
    sort: Literal["newest", "title_asc", "rating_desc", "year_desc"] = "newest"
    limit: int = Field(default=24, ge=1, le=1000)
    offset: int = Field(default=0, ge=0)
    form: str = Field(default="", max_length=100)
    genre: str = Field(default="", max_length=100)
    status: Literal["", "wishlist", "watching", "watched"] = ""
    collection: Literal["", "featured", "frequent", "wishlist"] = ""
    active: bool | None = None
    title: str = Field(default="", max_length=500)
    original_title: str = Field(default="", max_length=500)
    summary: str = Field(default="", max_length=20000)
    background: str = Field(default="", max_length=20000)
    personal_notes: str = Field(default="", max_length=20000)
    created_on: str = Field(default="", max_length=250)
    medium: str = Field(default="", max_length=250)
    support: str = Field(default="", max_length=250)
    dimensions: str = Field(default="", max_length=250)
    holding: str = Field(default="", max_length=250)
    period: str = Field(default="", max_length=250)
    style: str = Field(default="", max_length=250)
    shot_on: str = Field(default="", max_length=250)
    location: str = Field(default="", max_length=250)
    process: str = Field(default="", max_length=250)
    equipment: str = Field(default="", max_length=250)
    technique: str = Field(default="", max_length=250)
    designed_on: str = Field(default="", max_length=250)
    completed_on: str = Field(default="", max_length=250)
    function: str = Field(default="", max_length=250)
    structure: str = Field(default="", max_length=250)
    site_area: str = Field(default="", max_length=250)
    floor_area: str = Field(default="", max_length=250)
    premiere_on: str = Field(default="", max_length=250)
    language: str = Field(default="", max_length=250)
    running_time: str = Field(default="", max_length=250)
    venue: str = Field(default="", max_length=250)
    year: str = Field(default="", max_length=100)
    countries: list[str] = Field(default_factory=list, max_length=30)
    languages: list[str] = Field(default_factory=list, max_length=30)
    genres: list[str] = Field(default_factory=list, max_length=30)
    tags: list[str] = Field(default_factory=list, max_length=50)
    credits: list[dict[str, Any]] = Field(default_factory=list, max_length=100)
    relations: list[dict[str, Any]] = Field(default_factory=list, max_length=100)
    sources: list[dict[str, str]] = Field(default_factory=list, max_length=30)
    images: list[dict[str, Any]] = Field(default_factory=list, max_length=12)
    child_drafts: list[dict[str, Any]] = Field(default_factory=list, max_length=20)
    parent_id: UUID | None = None
    entity_type: Literal["work", "production", "performance"] = "work"
    duration_minutes: int | None = Field(default=None, ge=1, le=5000)
    rating: int | None = Field(default=None, ge=1, le=7)
    comment: str = Field(default="", max_length=20000)
    watched_on: str = Field(default="", max_length=10)
    note: str = Field(default="", max_length=20000)
    video_address: str = Field(default="", max_length=4000)
    kind: Literal["person", "group", "organization"] = "person"


def personal(c: Connection, scope: UUID, actor: UUID, identifier: UUID) -> dict[str, Any]:
    return dict(
        c.scalar(
            text(
                "SELECT data FROM art_personal_states WHERE "
                "scope_id=:s AND actor_id=:a AND work_id=:id"
            ),
            {"s": scope, "a": actor, "id": identifier},
        )
        or {}
    )


def save_personal(
    c: Connection, scope: UUID, actor: UUID, identifier: UUID, value: dict[str, Any]
) -> None:
    c.execute(
        text(
            "INSERT INTO art_personal_states(scope_id,actor_id,work_id,data) "
            "VALUES (:s,:a,:id,CAST(:d AS jsonb)) ON CONFLICT(scope_id,actor_id,work_id) "
            "DO UPDATE SET data=EXCLUDED.data,updated_at=now()"
        ),
        {"s": scope, "a": actor, "id": identifier, "d": _json(value)},
    )


class ArtObjectService(ArtService):
    media_secret: str = ""

    def media_key(self, identifier: UUID | str, source: str) -> str:
        return hmac.new(
            self.media_secret.encode(),
            f"{self.scope}:{identifier}:{source}".encode(),
            hashlib.sha256,
        ).hexdigest()

    def _work(
        self, c: Connection, identifier: UUID | None, domain: str | None = None, write: bool = False
    ) -> dict[str, Any]:
        if identifier and not write:
            identifier = (
                c.scalar(
                    text("SELECT target_id FROM art_redirects WHERE old_id=:id AND scope_id=:s"),
                    {"id": identifier, "s": self.scope},
                )
                or identifier
            )
        found = _rows(
            c,
            "SELECT * FROM art_works WHERE id=:id AND scope_id=:s"
            + (" FOR UPDATE" if write else ""),
            id=identifier,
            s=self.scope,
        )
        if (
            not found
            or found[0]["domain"] not in DOMAINS
            or (domain and found[0]["domain"] != domain)
        ):
            raise ValueError("art.work_not_found")
        return found[0]

    def run_object(self, section: str, action: str, r: ObjectRequest) -> dict[str, Any]:
        if action in {"list", "detail", "options", "history"}:
            return self._execute_object(section, action, r)
        return review_mutation(
            self, section, action, r, lambda: self._execute_object(section, action, r)
        )

    def _execute_object(self, section: str, action: str, r: ObjectRequest) -> dict[str, Any]:
        domain = "film" if section == "film" else r.domain
        if action != "options" and domain is not None and domain not in DOMAINS:
            raise ValueError("art.invalid_domain")
        if action == "people-save":
            if domain is None:
                raise ValueError("art.invalid_domain")
            return self.people("save", ArtRequest(title=r.title, kind=r.kind, domain=domain))
        writes = {"create", "metadata-save", "review", "collection", "status", "viewing"}
        if action not in writes | {"list", "detail", "options", "history"}:
            raise ValueError("art.unknown_action")
        with transaction(self.engine) as c:
            permissions = DatabasePermissions(c)
            permissions.require(self.actor, self.scope, "read")
            if action in writes:
                permissions.require(self.actor, self.scope, "art_write")
                lock_writes(c, self.scope)
            if action == "list":
                if domain is None:
                    raise ValueError("art.invalid_domain")
                return self._objects(c, domain, r)
            if action == "options":
                return {"items": self._options(c, r.domain, r.query, r.limit)}
            if action == "create":
                if domain is None:
                    raise ValueError("art.invalid_domain")
                w = self._create_object(c, domain, r)
                return {"item": self._object_detail(c, w), "capabilities": self._caps(c)}
            w = self._work(c, r.id, domain, action in writes)
            if action == "detail":
                return {"item": self._object_detail(c, w), "capabilities": self._caps(c)}
            if action == "history":
                return {
                    "items": _rows(
                        c,
                        "SELECT * FROM art_history WHERE scope_id=:s AND "
                        "(entity_id=:id OR entity_id IN (SELECT old_id FROM art_redirects "
                        "WHERE scope_id=:s AND target_id=:id)) AND (action NOT LIKE 'personal.%' "
                        "OR actor_id=:a) ORDER BY sequence LIMIT :limit OFFSET :offset",
                        s=self.scope,
                        id=w["id"],
                        a=self.actor,
                        limit=r.limit,
                        offset=r.offset,
                    )
                }
            if r.revision != w["revision"]:
                raise ValueError("art.revision_conflict")
            if action == "metadata-save":
                data = self._object_metadata(c, w["domain"], r, w)
                children = self._drafts(c, w, r.child_drafts)
                before = dict(w["data"])
                c.execute(
                    text(
                        "UPDATE art_works SET title=:t,data=CAST(:d AS jsonb) "
                        "WHERE id=:id AND scope_id=:s"
                    ),
                    {"t": r.title.strip(), "d": _json(data), "id": w["id"], "s": self.scope},
                )
                w.update(title=r.title.strip(), data=data)
                for draft in children:
                    self._create_object(c, "stage", draft)
                payload = {"before": before, "after": data, "children_added": len(children)}
            else:
                payload = self._personal_change(c, w, action, r)
            c.execute(
                text(
                    "UPDATE art_works SET revision=revision+1,updated_at=now() "
                    "WHERE id=:id AND scope_id=:s"
                ),
                {"id": w["id"], "s": self.scope},
            )
            w["revision"] += 1
            self._history(
                c,
                w["id"],
                w["revision"],
                ("" if action == "metadata-save" else "personal.") + action,
                payload,
            )
            return {"item": self._object_detail(c, w), "capabilities": self._caps(c)}

    def _options(
        self, c: Connection, domain: str | None, query: str = "", limit: int = 100
    ) -> list[dict[str, Any]]:
        if domain == "music":
            return _rows(
                c,
                "SELECT id,title,kind,'music' AS domain FROM music_objects WHERE "
                "scope_id=:s AND kind IN ('work','recording','release') "
                "AND strpos(lower(title),lower(:q))>0 ORDER BY title,id LIMIT :n",
                s=self.scope,
                q=query.strip(),
                n=limit,
            )
        if domain not in DOMAINS | {"literature"}:
            raise ValueError("art.invalid_domain")
        return _rows(
            c,
            "SELECT id,title,'work' AS kind,domain FROM art_works WHERE scope_id=:s "
            "AND domain=:d AND strpos(lower(title),lower(:q))>0 ORDER BY title,id LIMIT :n",
            s=self.scope,
            d=domain,
            q=query.strip(),
            n=limit,
        )

    def _target(self, c: Connection, domain: str, identifier: UUID) -> dict[str, Any]:
        if domain == "music":
            rows = _rows(
                c,
                "SELECT id,title,kind,'music' AS domain FROM music_objects WHERE "
                "scope_id=:s AND id=:id AND kind IN ('work','recording','release')",
                s=self.scope,
                id=identifier,
            )
        elif domain in DOMAINS | {"literature"}:
            rows = _rows(
                c,
                "SELECT id,title,'work' AS kind,domain FROM art_works WHERE "
                "scope_id=:s AND id=:id AND domain=:d",
                s=self.scope,
                id=identifier,
                d=domain,
            )
        else:
            rows = []
        if not rows and domain != "music":
            rows = _rows(
                c,
                "SELECT id,title,domain,archived,'work' AS kind FROM art_work_records WHERE "
                "scope_id=:s AND id=:id AND domain=:d",
                s=self.scope,
                id=identifier,
                d=domain,
            )
        if not rows:
            raise ValueError("art.target_not_found")
        return rows[0]

    def _images(self, r: ObjectRequest, domain: str, old: dict[str, Any]) -> list[dict[str, Any]]:
        known = {str(i["id"]): i for i in old.get("images", [])}
        kinds = (
            {"poster": "海报", "still": "剧照"}
            if domain == "film"
            else (CONFIGS[domain].get("imageKinds") or {"photo": "图片", "detail": "局部"})
        )
        result: list[dict[str, Any]] = []
        for entry in r.images:
            existing = known.get(str(entry.get("id", "")))
            if "data_url" not in entry and existing is None:
                raise ValueError("art.invalid_image")
            image = dict(existing or {})
            kind = entry.get("kind", image.get("kind", "photo"))
            caption = entry.get("caption", image.get("caption", ""))
            if kind not in kinds or not isinstance(caption, str) or len(caption) > 250:
                raise ValueError("art.invalid_image")
            _safe(caption)
            if "data_url" in entry:
                raw = entry["data_url"]
                if not isinstance(raw, str) or not raw.startswith(
                    ("data:image/png;base64,", "data:image/jpeg;base64,", "data:image/webp;base64,")
                ):
                    raise ValueError("art.invalid_image")
                normalized, _, _ = normalize(raw.split(",", 1)[1])
                with Image.open(io.BytesIO(normalized)) as bitmap:
                    # List and credit cards render posters near 200 CSS px wide;
                    # 480 px keeps them sharp on high-density displays without
                    # embedding the full normalized poster in every list response.
                    bitmap.thumbnail((480, 720))
                    thumbnail = io.BytesIO()
                    bitmap.save(thumbnail, format="WEBP", quality=82)
                image = {
                    "id": str(uuid4()),
                    "data_url": "data:image/webp;base64," + base64.b64encode(normalized).decode(),
                    "thumbnail": "data:image/webp;base64,"
                    + base64.b64encode(thumbnail.getvalue()).decode(),
                }
            image.update(kind=kind, caption=caption)
            if not any(i["id"] == image["id"] for i in result):
                result.append(image)
        if domain == "film" and sum(i["kind"] == "poster" for i in result) > 1:
            raise ValueError("art.invalid_image")
        return result

    def _object_metadata(
        self, c: Connection, domain: str, r: ObjectRequest, previous: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        old = (previous or {}).get("data", {})
        forms = FILM_FORMS if domain == "film" else CONFIGS[domain]["forms"]
        roles = FILM_ROLES if domain == "film" else CONFIGS[domain]["roles"]
        if not r.title.strip() or r.form not in forms:
            raise ValueError("art.invalid_metadata")
        data = {key: getattr(r, key).strip() for key in SCHEMA["fields"]}
        data.update(
            form=r.form,
            year=r.year.strip(),
            tags=r.tags,
            countries=r.countries,
            languages=r.languages,
            genres=r.genres,
            duration_minutes=r.duration_minutes,
            entity_type=r.entity_type,
        )
        if any(
            not isinstance(v, str) or len(v) > 100
            for name in ("tags", "countries", "languages", "genres")
            for v in data[name]
        ):
            raise ValueError("art.invalid_metadata")
        parent_id = (
            old.get("parent_id") if previous else (str(r.parent_id) if r.parent_id else None)
        )
        if (
            previous
            and "parent_id" in r.model_fields_set
            and (str(r.parent_id) if r.parent_id else None) != parent_id
        ):
            raise ValueError("art.invalid_parent")
        entity_type = old.get("entity_type", "work") if previous else r.entity_type
        if r.entity_type != entity_type:
            raise ValueError("art.invalid_parent")
        if domain != "stage" and entity_type != "work":
            raise ValueError("art.invalid_parent")
        if parent_id:
            parent = self._work(c, UUID(parent_id), domain)
            p = parent["data"]
            valid = (
                domain == "stage"
                and p.get("entity_type", "work")
                == (
                    "work"
                    if entity_type == "production"
                    else "production"
                    if entity_type == "performance"
                    else ""
                )
                or domain == "film"
                and (
                    r.form == "season"
                    and p["form"] == "series"
                    or r.form == "episode"
                    and p["form"] in {"series", "season"}
                )
            )
            if not valid:
                raise ValueError("art.invalid_parent")
        elif entity_type != "work" or domain == "film" and r.form in {"season", "episode"}:
            raise ValueError("art.invalid_parent")
        if (
            previous
            and r.form != old.get("form")
            and c.scalar(
                text(
                    "SELECT 1 FROM art_works WHERE scope_id=:s AND data->>'parent_id'=:id LIMIT 1"
                ),
                {"s": self.scope, "id": str(previous["id"])},
            )
        ):
            raise ValueError("art.invalid_parent")
        data.update(
            entity_type=entity_type,
            parent_id=parent_id,
            position=old.get("position")
            or (
                int(
                    c.scalar(
                        text(
                            "SELECT count(*) FROM "
                            "art_works WHERE scope_id=:s AND data->>'parent_id'=:p"
                        ),
                        {"s": self.scope, "p": parent_id},
                    )
                    or 0
                )
                + 1
                if parent_id
                else None
            ),
        )
        if domain == "film" and r.year and (len(r.year) != 4 or not r.year.isdigit()):
            raise ValueError("art.invalid_metadata")
        data["credits"] = []
        for credit in r.credits:
            identifier = UUID(str(credit.get("person_id", "")))
            if credit.get("role") not in roles:
                raise ValueError("art.invalid_credit")
            found = c.execute(
                text(
                    "SELECT kind FROM music_objects WHERE scope_id=:s AND id=:id "
                    "AND kind IN ('person','group','organization')"
                ),
                {"s": self.scope, "id": identifier},
            ).scalar()
            if found:
                c.execute(
                    text(
                        "INSERT INTO art_parties(id,scope_id,kind,music_id,data) "
                        "VALUES (:id,:s,:kind,:id,'{\"domains\":[]}'::jsonb) ON CONFLICT DO NOTHING"
                    ),
                    {"id": identifier, "s": self.scope, "kind": found},
                )
            self._person(c, identifier)
            character = credit.get("character", "")
            if not isinstance(character, str) or len(character) > 100:
                raise ValueError("art.invalid_credit")
            clean = {"person_id": str(identifier), "role": credit["role"], "character": character}
            if clean not in data["credits"]:
                data["credits"].append(clean)
        data["relations"] = []
        for relation in r.relations:
            target = UUID(str(relation.get("target_id", "")))
            if (
                previous
                and target == previous["id"]
                or relation.get("role") not in SCHEMA["relationRoles"]
            ):
                raise ValueError("art.invalid_relation")
            target_domain = str(relation.get("target_domain", ""))
            target_item = self._target(c, target_domain, target)
            if relation["role"] == "使用录音" and target_item["kind"] != "recording":
                raise ValueError("art.invalid_relation")
            clean = {
                "target_id": str(target),
                "target_domain": target_domain,
                "role": relation["role"],
            }
            if clean not in data["relations"]:
                data["relations"].append(clean)
        data["sources"] = []
        for source in r.sources:
            value = {key: source.get(key, "").strip() for key in ("title", "url", "note")}
            if value["url"]:
                _public_url(value["url"])
            _safe(_json({"title": value["title"], "note": value["note"]}))
            data["sources"].append(value)
        inspected = {k: v for k, v in data.items() if k != "sources"}
        _safe(_json(inspected))
        data["images"] = self._images(r, domain, old)
        data["video_sources"] = old.get("video_sources", [])
        if domain == "film" and "video_address" in r.model_fields_set:
            address = r.video_address.strip().strip('"')
            known = next((s for s in data["video_sources"] if s["address"] == address), None)
            data["video_sources"] = []
            if address:
                if known:
                    data["video_sources"] = [known]
                else:
                    remote = address.startswith(("https://", "http://"))
                    if remote:
                        _public_url(address)
                    else:
                        p = Path(address)
                        if (
                            not p.is_absolute()
                            or not p.is_file()
                            or p.suffix.lower()
                            not in {".mp4", ".webm", ".ogg", ".ogv", ".m4v", ".mov", ".mkv", ".avi"}
                        ):
                            raise ValueError("art.invalid_video")
                        address = str(p.resolve())
                    data["video_sources"] = [
                        {
                            "id": str(uuid4()),
                            "address": address,
                            "title": Path(address).name,
                            "type": "url" if remote else "local",
                        }
                    ]
        return data

    def _drafts(
        self, c: Connection, parent: dict[str, Any], drafts: list[dict[str, Any]]
    ) -> list[ObjectRequest]:
        if drafts and (
            parent["domain"] != "stage" or parent["data"].get("entity_type") == "performance"
        ):
            raise ValueError("art.invalid_parent")
        result = []
        for item in drafts:
            if item.get("images"):
                raise ValueError("art.invalid_image")
            draft = ObjectRequest.model_validate(
                {
                    **item,
                    "domain": "stage",
                    "parent_id": parent["id"],
                    "entity_type": "performance"
                    if parent["data"].get("entity_type") == "production"
                    else "production",
                }
            )
            self._object_metadata(c, "stage", draft)
            result.append(draft)
        return result

    def _create_object(self, c: Connection, domain: str, r: ObjectRequest) -> dict[str, Any]:
        if r.child_drafts:
            raise ValueError("art.save_parent_first")
        data = self._object_metadata(c, domain, r)
        # Typed references remain in art_works/history. Source prose contains
        # descriptive facts, avoiding a second free-text interpretation of UUIDs.
        inspected = {
            k: v
            for k, v in data.items()
            if k not in {"images", "video_sources", "parent_id", "credits", "relations"}
        }
        identifier = self._new_entity(
            c, data.get("entity_type", "work"), r.title.strip(), _json(inspected)
        )
        c.execute(
            text(
                "INSERT INTO art_works(id,scope_id,domain,title,data) "
                "VALUES (:id,:s,:domain,:title,CAST(:d AS jsonb))"
            ),
            {
                "id": identifier,
                "s": self.scope,
                "domain": domain,
                "title": r.title.strip(),
                "d": _json(data),
            },
        )
        self._history(c, identifier, 1, "create", data)
        return self._work(c, identifier)

    def _personal_change(
        self, c: Connection, w: dict[str, Any], action: str, r: ObjectRequest
    ) -> dict[str, Any]:
        state = personal(c, self.scope, self.actor, w["id"])
        payload: dict[str, Any]
        if action == "review":
            _safe(r.comment)
            payload = {"id": uuid4(), "rating": r.rating, "comment": r.comment.strip()}
            c.execute(
                text(
                    "INSERT INTO art_reviews(id,scope_id,actor_id,work_id,rating,comment) "
                    "VALUES (:id,:s,:a,:w,:rating,:comment)"
                ),
                {**payload, "s": self.scope, "a": self.actor, "w": w["id"]},
            )
        elif action == "collection":
            if r.collection not in {"featured", "frequent"} or r.active is None:
                raise ValueError("art.invalid_collection")
            selected = set(state.get("collections", []))
            selected.add(r.collection) if r.active else selected.discard(r.collection)
            state["collections"] = sorted(selected)
            payload = {"collection": r.collection, "active": r.active}
        elif action == "status":
            if w["domain"] not in {"film", "stage"}:
                raise ValueError("art.invalid_status")
            state["status"] = r.status
            payload = {"status": r.status}
        else:
            if w["domain"] != "film":
                raise ValueError("art.invalid_status")
            date.fromisoformat(r.watched_on)
            _safe(r.note)
            entry = {
                "id": str(uuid4()),
                "watched_on": r.watched_on,
                "note": r.note.strip(),
                "created_at": datetime.now(UTC).isoformat(),
            }
            state.setdefault("viewings", []).append(entry)
            state["status"] = "watched"
            payload = entry
        save_personal(c, self.scope, self.actor, w["id"], state)
        return payload

    def _summary(self, w: dict[str, Any]) -> dict[str, Any]:
        d, state = w["data"], w.get("personal", {})
        images = d.get("images", [])
        thumbnail = w.get("thumbnail") or (images[0].get("thumbnail") if images else None)
        item = {
            "id": w["id"],
            "domain": w["domain"],
            "kind": d.get("entity_type", "work"),
            "entity_type": d.get("entity_type", "work"),
            "parent_id": d.get("parent_id"),
            "revision": w["revision"],
            "title": w["title"],
            "form": d.get("form", ""),
            "original_title": d.get("original_title", ""),
            "rating": w.get("rating"),
            "created_at": w["created_at"],
            "status": state.get("status", ""),
            "collections": state.get("collections", []),
            "cover": {"src": thumbnail} if thumbnail else None,
            "poster": {"data_url": thumbnail} if thumbnail else None,
            "year": d.get("year", ""),
        }
        return item

    def _objects(
        self, c: Connection, domain: str, r: ObjectRequest, *, exclude_ids: tuple[UUID, ...] = ()
    ) -> dict[str, Any]:
        args: dict[str, Any] = {
            "s": self.scope,
            "a": self.actor,
            "d": domain,
            "limit": r.limit,
            "offset": r.offset,
        }
        where = "w.scope_id=:s AND w.domain=:d"
        if exclude_ids:
            where += " AND NOT (w.id=ANY(CAST(:exclude_ids AS uuid[])))"
            args["exclude_ids"] = list(exclude_ids)
        if not r.status and not r.collection:
            where += " AND (w.data->>'parent_id') IS NULL"
        if r.collection:
            if r.collection not in {"featured", "frequent"}:
                raise ValueError("art.invalid_collection")
            where += " AND COALESCE(p.data->'collections','[]'::jsonb) ? :collection"
            args["collection"] = r.collection
        if r.status:
            where += " AND COALESCE(p.data->>'status','')=:status"
            args["status"] = r.status
        if r.form:
            where += " AND w.data->>'form'=:form"
            args["form"] = r.form
        if r.genre:
            where += " AND COALESCE(w.data->'genres','[]'::jsonb) ? :genre"
            args["genre"] = r.genre
        if r.query.strip():
            where += (
                " AND strpos(lower(w.title||' '||COALESCE(w.data->>'original_title','')||' '||"
                "COALESCE(w.data->>'tags','')||' '||COALESCE(w.data->>'location','')||' '||"
                "COALESCE((SELECT string_agg(COALESCE(m.title,pa.title),' ') FROM "
                "jsonb_array_elements(COALESCE(w.data->'credits','[]')) cr "
                "JOIN art_parties pa ON pa.id::text=cr->>'person_id' AND pa.scope_id=w.scope_id "
                "LEFT JOIN music_objects m ON m.id=pa.music_id AND m.scope_id=pa.scope_id),'')),"
                "lower(:q))>0"
            )
            args["q"] = r.query.strip()
        joins = (
            " FROM art_works w LEFT JOIN art_personal_states p ON p.work_id=w.id "
            "AND p.scope_id=w.scope_id AND p.actor_id=:a LEFT JOIN LATERAL "
            "(SELECT rating FROM art_effective_reviews WHERE scope_id=w.scope_id AND actor_id=:a "
            "AND work_id=w.id ORDER BY sequence DESC LIMIT 1) v ON true "
        )
        total = c.scalar(text("SELECT count(*)" + joins + "WHERE " + where), args)
        order = {
            "newest": "w.created_at DESC,w.id",
            "title_asc": "lower(w.title),w.id",
            "rating_desc": "v.rating DESC NULLS LAST,lower(w.title),w.id",
            "year_desc": "w.data->>'year' DESC NULLS LAST,w.id",
        }[r.sort]
        rows = _rows(
            c,
            "SELECT w.id,w.domain,w.revision,w.title,w.created_at,w.data-'images' AS data,"
            "COALESCE((SELECT i->>'thumbnail' FROM jsonb_array_elements("
            "COALESCE(w.data->'images','[]')) i WHERE i->>'kind'='poster' LIMIT 1),"
            "w.data->'images'->0->>'thumbnail') AS thumbnail,"
            "COALESCE(p.data,'{}') AS personal,v.rating"
            + joins
            + "WHERE "
            + where
            + " ORDER BY "
            + order
            + " LIMIT :limit OFFSET :offset",
            **args,
        )
        genres: Sequence[str] = (
            c.execute(
                text(
                    "SELECT DISTINCT jsonb_array_elements_text(COALESCE(data->'genres','[]')) "
                    "FROM art_works WHERE scope_id=:s AND domain=:d"
                ),
                args,
            )
            .scalars()
            .all()
        )
        return {
            "items": [self._summary(w) for w in rows],
            "total": total,
            "genres": genres,
            "capabilities": self._caps(c),
        }

    def _object_detail(self, c: Connection, w: dict[str, Any]) -> dict[str, Any]:
        state = personal(c, self.scope, self.actor, w["id"])
        reviews = _rows(
            c,
            "SELECT id,rating,comment,created_at FROM art_effective_reviews WHERE scope_id=:s "
            "AND actor_id=:a AND work_id=:id ORDER BY sequence",
            s=self.scope,
            a=self.actor,
            id=w["id"],
        )
        item = {
            **w["data"],
            **self._summary({**w, "personal": state}),
            "kind": "work",
            "rating": reviews[-1]["rating"] if reviews else None,
            "review_history": reviews,
            "viewings": state.get("viewings", []),
        }
        item["images"] = [
            {
                "id": i["id"],
                "kind": i["kind"],
                "caption": i["caption"],
                "src": i["data_url"],
                **({"data_url": i["data_url"]} if w["domain"] == "film" else {}),
            }
            for i in w["data"].get("images", [])
        ]
        item.pop("cover", None)
        item["poster"] = next((i for i in item["images"] if i["kind"] == "poster"), None)
        item["credits"] = [
            {**credit, "person": self._person(c, UUID(credit["person_id"]))}
            for credit in w["data"].get("credits", [])
        ]
        item["relations"] = [
            {**r, "target": self._target(c, r["target_domain"], UUID(r["target_id"]))}
            for r in w["data"].get("relations", [])
        ]
        parents: list[dict[str, Any]] = []
        parent_id = item.get("parent_id")
        while parent_id and len(parents) < 3:
            parent = self._work(c, UUID(parent_id), w["domain"])
            parents.insert(0, self._summary(parent))
            parent_id = parent["data"].get("parent_id")
        item["parents"] = parents
        children = _rows(
            c,
            "SELECT * FROM art_works WHERE scope_id=:s AND "
            "data->>'parent_id'=:id ORDER BY (data->>'position')::integer NULLS LAST,created_at,id",
            s=self.scope,
            id=str(w["id"]),
        )
        item["children"] = [self._summary(child) for child in children]
        item["video_sources"] = []
        for source in w["data"].get("video_sources", []):
            src = (
                source["address"]
                if source["type"] == "url"
                else (
                    f"/art-media/{w['id']}/{source['id']}?key="
                    f"{self.media_key(w['id'], source['id'])}"
                )
            )
            item["video_sources"].append({**source, "src": src})
        return item

    def local_video(self, identifier: UUID, source_id: UUID, key: str) -> Path:
        if not self.media_secret or not hmac.compare_digest(
            key, self.media_key(identifier, str(source_id))
        ):
            raise PermissionError("permission.denied")
        with transaction(self.engine) as c:
            DatabasePermissions(c).require(self.actor, self.scope, "read")
            work = self._work(c, identifier, "film")
            source = next(
                (
                    s
                    for s in work["data"].get("video_sources", [])
                    if s["id"] == str(source_id) and s["type"] == "local"
                ),
                None,
            )
            if not source:
                raise ValueError("art.source_not_found")
            target = Path(source["address"])
            if not target.is_file():
                raise ValueError("art.source_not_found")
            return target
