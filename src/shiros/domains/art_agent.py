"""One scope-bound agent contract for non-music art and shared art identities."""

from __future__ import annotations

import hashlib
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Engine, text

from shiros.adapters.database.records import lock_writes
from shiros.domains.art import ArtRequest, _json, _rows
from shiros.domains.art_objects import CONFIGS, DOMAINS, FILM_FORMS, ArtObjectService, ObjectRequest
from shiros.domains.music import _safe
from shiros.identity import DatabasePermissions

ArtDomain = Literal[
    "literature", "film", "painting", "sculpture", "photography", "architecture", "stage"
]
READS = frozenset(
    {
        "schema",
        "list",
        "detail",
        "history",
        "people-list",
        "people-detail",
        "archived",
        "merge-preview",
        "people-merge-preview",
    }
)
WRITES = frozenset(
    {
        "create",
        "update",
        "review",
        "collection",
        "status",
        "viewing",
        "text-save",
        "bookmark-save",
        "bookmark-delete",
        "people-create",
        "people-update",
        "delete",
        "restore",
        "merge",
        "people-delete",
        "people-restore",
        "people-merge",
    }
)


class AgentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    domain: ArtDomain
    id: UUID | None = None
    revision: int | None = Field(default=None, ge=1)
    target_id: UUID | None = None
    target_revision: int | None = Field(default=None, ge=1)
    preview_token: str = Field(default="", max_length=64)
    resolutions: dict[str, Literal["source", "target"]] = Field(default_factory=dict)
    fields: dict[str, Any] = Field(default_factory=dict)
    reason: str = Field(default="", max_length=2000)
    cascade: bool = False


class ArtAgentService:
    def __init__(self, engine: Engine, actor: UUID, scope: UUID) -> None:
        self.engine, self.actor, self.scope = engine, actor, scope
        self.service = ArtObjectService(engine, actor, scope)

    def _record(
        self, c: Connection, identifier: UUID | None, people: bool, *, archived: bool = False
    ) -> dict[str, Any]:
        table = "art_party_records" if people else "art_work_records"
        rows = _rows(
            c, f"SELECT * FROM {table} WHERE id=:id AND scope_id=:s", id=identifier, s=self.scope
        )
        if not rows or (rows[0]["archived"] and not archived):
            raise ValueError("art.person_not_found" if people else "art.work_not_found")
        if people and rows[0]["music_id"] is not None:
            raise ValueError("art.shared_music_identity_use_music")
        return rows[0]

    def run(self, action: str, r: AgentRequest) -> dict[str, Any]:
        if action not in READS | WRITES:
            raise ValueError("art.invalid_action")
        with self.engine.connect() as c:
            permissions = DatabasePermissions(c)
            permissions.require(self.actor, self.scope, "read")
            if action in WRITES:
                permissions.require(self.actor, self.scope, "art_write")
        if action == "schema":
            return {
                "domains": ["literature", *sorted(DOMAINS)],
                "forms": {
                    "literature": ["short_story", "novel", "essay", "poetry"],
                    "film": FILM_FORMS,
                    **{k: v["forms"] for k, v in CONFIGS.items()},
                },
                "read_actions": sorted(READS),
                "write_actions": sorted(WRITES),
                "delete_policy": "reversible_archive",
                "merge_policy": "preview_token_and_both_revisions",
                "patch_policy": "omitted_fields_preserved",
            }
        if action in {
            "archived",
            "merge-preview",
            "people-merge-preview",
            "merge",
            "people-merge",
            "delete",
            "people-delete",
            "restore",
            "people-restore",
        }:
            return self._lifecycle(action, r)
        people = action.startswith("people-")
        if action in {"detail", "history", "people-detail"} and r.id:
            with self.engine.connect() as c:
                target = c.scalar(
                    text("SELECT target_id FROM art_redirects WHERE scope_id=:s AND old_id=:id"),
                    {"s": self.scope, "id": r.id},
                )
            if target:
                r = r.model_copy(update={"id": target})
        mapped = {
            "update": "metadata-save",
            "people-list": "list",
            "people-detail": "detail",
            "people-create": "save",
            "people-update": "save",
            "bookmark-save": "progress",
            "bookmark-delete": "bookmark-clear",
        }.get(action, action)
        payload = dict(r.fields)
        # These fields are server-controlled. Pydantic also rejects all unknown keys.
        if any(
            key in payload
            for key in (
                "id",
                "revision",
                "domain",
                "actor",
                "actor_id",
                "scope",
                "scope_id",
                "target_id",
            )
        ):
            raise ValueError("art.identity_in_fields")
        if action in {"update", "people-update"}:
            with self.engine.connect() as c:
                old = self._record(c, r.id, people)
                if not people and old["domain"] != r.domain:
                    raise ValueError("art.invalid_domain")
                if old["revision"] != r.revision:
                    raise ValueError("art.revision_conflict")
                model = ArtRequest if people or r.domain == "literature" else ObjectRequest
                kept = {k: v for k, v in old["data"].items() if k in model.model_fields}
                kept["title"] = old["title"]
                if not people and r.domain == "literature":
                    kept["author_id"] = old["author_id"]
                if people:
                    kept["kind"] = old["kind"]
                kept.update(payload)
                payload = kept
        if not people and r.domain != "literature":
            for video in r.fields.get("video_sources", []):
                if video.get("type") != "url":
                    raise ValueError("art.agent_local_file_forbidden")
        payload.update(id=r.id, revision=r.revision, domain=r.domain)
        if people:
            return self.service.people(mapped, ArtRequest.model_validate(payload))
        if r.domain == "literature":
            if action == "viewing":
                raise ValueError("art.invalid_action")
            return self.service.run(mapped, ArtRequest.model_validate(payload))
        if action.startswith("text-") or action.startswith("bookmark-"):
            raise ValueError("art.invalid_action")
        return self.service.run_object(
            "film" if r.domain == "film" else "visual",
            mapped,
            ObjectRequest.model_validate(payload),
        )

    def _plan(
        self, c: Connection, r: AgentRequest, people: bool
    ) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
        source = self._record(c, r.id, people)
        target = self._record(c, r.target_id, people)
        if source["id"] == target["id"]:
            raise ValueError("art.merge_same_id")
        if source["revision"] != r.revision or target["revision"] != r.target_revision:
            raise ValueError("art.revision_conflict")
        if people:
            compatible = source["kind"] == target["kind"]
        else:
            compatible = source["domain"] == target["domain"] == r.domain and all(
                source["data"].get(k) == target["data"].get(k)
                for k in ("entity_type", "form", "parent_id")
            )
        if not compatible:
            raise ValueError("art.merge_incompatible")
        if (
            not people
            and r.domain == "literature"
            and c.scalar(
                text(
                    "SELECT count(*) FROM art_texts WHERE scope_id=:s AND work_id IN "
                    "(:source,:target) AND kind='original'"
                ),
                {"s": self.scope, "source": r.id, "target": r.target_id},
            )
            > 1
        ):
            raise ValueError("art.merge_original_text_conflict")
        conflicts = [
            k
            for k, v in source["data"].items()
            if v
            and target["data"].get(k)
            and target["data"][k] != v
            and not isinstance(v, list)
            and k not in {"cover", "poster", "parent_id", "entity_type", "form"}
        ]
        if (
            not people
            and source.get("author_id")
            and target.get("author_id")
            and source["author_id"] != target["author_id"]
        ):
            conflicts.append("author_id")
        token = hashlib.sha256(_json([self.scope, people, source, target]).encode()).hexdigest()
        plan = {
            "source_id": r.id,
            "target_id": r.target_id,
            "source_revision": r.revision,
            "target_revision": r.target_revision,
            "conflicts": conflicts,
            "preview_token": token,
            "old_id_redirect": True,
            "review_history_preserved": True,
        }
        return source, target, plan

    def _lifecycle(self, action: str, r: AgentRequest) -> dict[str, Any]:
        people = action.startswith("people-")
        table = "art_party_records" if people else "art_work_records"
        with self.engine.begin() as c:
            permissions = DatabasePermissions(c)
            permissions.require(self.actor, self.scope, "read")
            if action not in READS:
                permissions.require(self.actor, self.scope, "art_write")
                lock_writes(c)
            if action == "archived":
                return {
                    "items": _rows(
                        c,
                        "SELECT id,title,domain,revision,updated_at FROM art_work_records WHERE"
                        " scope_id=:s AND domain=:d AND archived ORDER BY updated_at DESC LIMIT"
                        " 100",
                        s=self.scope,
                        d=r.domain,
                    )
                }
            if "merge" in action:
                source, target, plan = self._plan(c, r, people)
                if action.endswith("preview"):
                    return plan
                if r.preview_token != plan["preview_token"]:
                    raise ValueError("art.merge_preview_required")
                if any(k not in r.resolutions for k in plan["conflicts"]):
                    raise ValueError("art.merge_resolutions_required")
                self._merge(c, r, source, target, people)
                return {
                    "id": target["id"],
                    "revision": target["revision"] + 1,
                    "merged_id": source["id"],
                    "redirect": True,
                }
            record = self._record(c, r.id, people, archived=True)
            if not people and record["domain"] != r.domain:
                raise ValueError("art.invalid_domain")
            if record["revision"] != r.revision:
                raise ValueError("art.revision_conflict")
            if c.scalar(
                text("SELECT 1 FROM art_redirects WHERE old_id=:id AND scope_id=:s"),
                {"id": r.id, "s": self.scope},
            ):
                raise ValueError("art.merged_identity")
            archived = action.endswith("delete")
            identifiers = [record["id"]]
            if not people and archived:
                children = _rows(
                    c,
                    "WITH RECURSIVE children AS (SELECT id FROM art_works WHERE scope_id=:s AND"
                    " data->>'parent_id'=:id UNION SELECT w.id FROM art_works w JOIN children p"
                    " ON w.data->>'parent_id'=p.id::text WHERE w.scope_id=:s) SELECT id FROM "
                    "children",
                    s=self.scope,
                    id=str(r.id),
                )
                if children and not r.cascade:
                    raise ValueError("art.children_require_explicit_cascade")
                identifiers += [w["id"] for w in children]
            if people and archived:
                used = c.scalar(
                    text(
                        "SELECT EXISTS(SELECT 1 FROM art_works WHERE scope_id=:s AND "
                        "(author_id=:id OR data->'credits' @> CAST(:credit AS jsonb))) OR "
                        "EXISTS(SELECT 1 FROM art_texts WHERE scope_id=:s AND "
                        "translator_id=:id)"
                    ),
                    {"s": self.scope, "id": r.id, "credit": _json([{"person_id": str(r.id)}])},
                )
                if used:
                    raise ValueError("art.person_in_use")
            _safe(r.reason)
            for identifier in identifiers:
                old = self._record(c, identifier, people, archived=True)
                c.execute(
                    text(
                        f"UPDATE {table} SET archived=:v,revision=revision+1,updated_at=now() "
                        f"WHERE scope_id=:s AND id=:id"
                    ),
                    {"v": archived, "s": self.scope, "id": identifier},
                )
                self.service._history(
                    c,
                    identifier,
                    old["revision"] + 1,
                    "art.delete" if archived else "art.restore",
                    {"before": old, "reason": r.reason, "root": r.id},
                )
            return {
                "id": r.id,
                "revision": record["revision"] + 1,
                "archived": archived,
                "affected_ids": identifiers,
            }

    def _rewrite(self, c: Connection, source: UUID, target: UUID, people: bool) -> None:
        # Rewrite structured references only; prose and source evidence stay unchanged.
        for work in _rows(c, "SELECT * FROM art_works WHERE scope_id=:s", s=self.scope):
            if not people and work["id"] in {source, target}:
                continue
            data = dict(work["data"])
            if people and "credits" in data:
                data["credits"] = [
                    {**credit, "person_id": str(target)}
                    if credit.get("person_id") == str(source)
                    else credit
                    for credit in data.get("credits", [])
                ]
            elif not people:
                data["relations"] = [
                    {**link, "target_id": str(target)}
                    if link.get("target_id") == str(source)
                    else link
                    for link in data.get("relations", [])
                ]
                data["relations"] = [
                    link for link in data["relations"] if link.get("target_id") != str(work["id"])
                ]
                if data.get("parent_id") == str(source):
                    data["parent_id"] = str(target)
            author = target if people and work.get("author_id") == source else work.get("author_id")
            if data != work["data"] or author != work.get("author_id"):
                c.execute(
                    text(
                        "UPDATE art_works SET data=CAST(:d AS "
                        "jsonb),author_id=:author,revision=revision+1,updated_at=now() WHERE "
                        "scope_id=:s AND id=:id"
                    ),
                    {"d": _json(data), "author": author, "s": self.scope, "id": work["id"]},
                )
                self.service._history(
                    c,
                    work["id"],
                    work["revision"] + 1,
                    "art.merge-reference",
                    {"source_id": source, "target_id": target, "before": work},
                )
        if people:
            c.execute(
                text(
                    "UPDATE art_texts SET "
                    "translator_id=:target,revision=revision+1,updated_at=now() WHERE "
                    "scope_id=:s AND translator_id=:source"
                ),
                {"s": self.scope, "source": source, "target": target},
            )

    def _merge(
        self,
        c: Connection,
        r: AgentRequest,
        source: dict[str, Any],
        target: dict[str, Any],
        people: bool,
    ) -> None:
        _safe(r.reason)
        data = dict(target["data"])
        for key, value in source["data"].items():
            if isinstance(value, list) and isinstance(data.get(key, []), list):
                union = {_json(v): v for v in [*data.get(key, []), *value]}
                data[key] = list(union.values())
            elif not data.get(key) or r.resolutions.get(key) == "source":
                data[key] = value
        self._rewrite(c, source["id"], target["id"], people)
        if not people and "relations" in data:
            data["relations"] = [
                {**v, "target_id": str(target["id"])}
                if v.get("target_id") == str(source["id"])
                else v
                for v in data["relations"]
            ]
            data["relations"] = [
                v for v in data["relations"] if v.get("target_id") != str(target["id"])
            ]
        table = "art_party_records" if people else "art_work_records"
        author = (
            source.get("author_id")
            if r.resolutions.get("author_id") == "source" or not target.get("author_id")
            else target.get("author_id")
        )
        extra = "" if people else ",author_id=:author"
        c.execute(
            text(
                f"UPDATE {table} SET data=CAST(:d AS "
                f"jsonb),revision=revision+1,updated_at=now(){extra} WHERE scope_id=:s AND "
                f"id=:id"
            ),
            {"d": _json(data), "author": author, "s": self.scope, "id": target["id"]},
        )
        if not people:
            c.execute(text("SET CONSTRAINTS art_bookmarks_text_id_scope_id_work_id_fkey DEFERRED"))
            c.execute(
                text(
                    "UPDATE art_bookmarks SET work_id=:target WHERE scope_id=:s AND work_id=:source"
                ),
                {"s": self.scope, "source": source["id"], "target": target["id"]},
            )
            c.execute(
                text("UPDATE art_texts SET work_id=:target WHERE scope_id=:s AND work_id=:source"),
                {"s": self.scope, "source": source["id"], "target": target["id"]},
            )
            for state in _rows(
                c,
                "SELECT * FROM art_personal_states WHERE scope_id=:s AND work_id=:id",
                s=self.scope,
                id=source["id"],
            ):
                existing = (
                    c.scalar(
                        text(
                            "SELECT data FROM art_personal_states WHERE scope_id=:s AND "
                            "actor_id=:a AND work_id=:id"
                        ),
                        {"s": self.scope, "a": state["actor_id"], "id": target["id"]},
                    )
                    or {}
                )
                merged = {**state["data"], **existing}
                merged["collections"] = list(
                    dict.fromkeys(
                        [*existing.get("collections", []), *state["data"].get("collections", [])]
                    )
                )
                merged["viewings"] = list(
                    {
                        _json(v): v
                        for v in [*existing.get("viewings", []), *state["data"].get("viewings", [])]
                    }.values()
                )
                c.execute(
                    text(
                        "INSERT INTO art_personal_states(scope_id,actor_id,work_id,data) VALUES"
                        " (:s,:a,:id,CAST(:d AS jsonb)) ON CONFLICT(scope_id,actor_id,work_id) "
                        "DO UPDATE SET data=EXCLUDED.data,updated_at=now()"
                    ),
                    {
                        "s": self.scope,
                        "a": state["actor_id"],
                        "id": target["id"],
                        "d": _json(merged),
                    },
                )
            c.execute(
                text(
                    "INSERT INTO "
                    "art_reading_states(scope_id,actor_id,work_id,read_completed,reading_intent)"
                    " SELECT scope_id,actor_id,:target,read_completed,reading_intent FROM "
                    "art_reading_states WHERE scope_id=:s AND work_id=:source ON "
                    "CONFLICT(scope_id,actor_id,work_id) DO UPDATE SET "
                    "read_completed=art_reading_states.read_completed OR "
                    "EXCLUDED.read_completed,reading_intent=CASE WHEN "
                    "art_reading_states.reading_intent='' THEN EXCLUDED.reading_intent ELSE "
                    "art_reading_states.reading_intent END,updated_at=now()"
                ),
                {"s": self.scope, "source": source["id"], "target": target["id"]},
            )
        c.execute(
            text(
                "UPDATE art_redirects SET target_id=:target WHERE scope_id=:s AND target_id=:source"
            ),
            {"s": self.scope, "source": source["id"], "target": target["id"]},
        )
        c.execute(
            text(
                "INSERT INTO art_redirects(scope_id,old_id,target_id,entity_type,actor_id) "
                "VALUES (:s,:source,:target,:kind,:a)"
            ),
            {
                "s": self.scope,
                "source": source["id"],
                "target": target["id"],
                "kind": "person" if people else "work",
                "a": self.actor,
            },
        )
        c.execute(
            text(
                f"UPDATE {table} SET archived=true,revision=revision+1,updated_at=now() WHERE "
                f"id=:id AND scope_id=:s"
            ),
            {"s": self.scope, "id": source["id"]},
        )
        for record in (source, target):
            self.service._history(
                c,
                record["id"],
                record["revision"] + 1,
                "art.merge",
                {
                    "before": record,
                    "source_id": source["id"],
                    "target_id": target["id"],
                    "resolutions": r.resolutions,
                    "reason": r.reason,
                },
            )
