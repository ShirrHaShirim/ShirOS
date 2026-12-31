"""One scope-bound agent contract for non-music art and shared art identities."""

from __future__ import annotations

import hashlib
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Engine, text

from shiros.adapters.database.records import lock_writes
from shiros.content_review import review_mutation, transaction
from shiros.domain_search import DOMAIN_POOL_LIMIT, DomainCandidate, search_domain
from shiros.domains.art import (
    LITERATURE_FORMS,
    MAX_LITERATURE_TEXT_CHARS,
    ArtRequest,
    _json,
    _rows,
)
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
        "text-chapters-save",
        "annotation-save",
        "annotation-delete",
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
        if action in READS:
            return self._execute(action, r)
        return review_mutation(self, "agent", action, r, lambda: self._execute(action, r))

    def _execute(self, action: str, r: AgentRequest) -> dict[str, Any]:
        if action not in READS | WRITES:
            raise ValueError("art.invalid_action")
        with transaction(self.engine) as c:
            permissions = DatabasePermissions(c)
            permissions.require(self.actor, self.scope, "read")
            if action in WRITES:
                permissions.require(self.actor, self.scope, "art_write")
        if action == "schema":
            return {
                "domains": ["literature", *sorted(DOMAINS)],
                "forms": {
                    "literature": LITERATURE_FORMS,
                    "film": FILM_FORMS,
                    **{k: v["forms"] for k, v in CONFIGS.items()},
                },
                "read_actions": sorted(READS),
                "search": {"actions": ["list", "people-list"], "fields": ["query", "mode"],
                           "modes": ["light", "medium", "deep"], "default": "deep",
                           "sort": "Explicit sort retains native catalog order."},
                "write_actions": sorted(WRITES),
                "delete_policy": "reversible_archive",
                "merge_policy": "preview_token_and_both_revisions",
                "patch_policy": "omitted_fields_preserved",
                "literature_text_max_chars": MAX_LITERATURE_TEXT_CHARS,
                "literature_chapter_edit": {
                    "action": "text-chapters-save",
                    "text_id_required": True,
                    "chapters": "section_id, optional title, edits [{start,end,body}]",
                    "offset_units": "UTF-16 in original paragraphs joined by two newlines",
                    "response": "revision, text_revision, invalidated_sections (no full text)",
                },
                "literature_metadata": {
                    "multi_value": ["author_ids", "languages", "forms"],
                    "optional": ["work_information", "background"],
                    "legacy_primary_fields": ["author_id", "language", "form"],
                    "collections": (
                        "create with kind=collection and ordered member_ids; update to edit members"
                    ),
                    "list": (
                        "default: collections and uncollected works together; matching members "
                        "surface their collections. Use kind=work,include_members=true for "
                        "a complete work picker; kind=collection for collections only"
                    ),
                },
                "literature_annotations": {
                    "save": "annotation-save",
                    "delete": "annotation-delete",
                    "fields": [
                        "text_id",
                        "section_id",
                        "paragraph_index",
                        "text_offset",
                        "end_paragraph_index",
                        "end_offset",
                        "quote",
                        "content",
                        "model",
                    ],
                    "offset_units": (
                        "UTF-16, end exclusive; one chapter, multiple paragraphs allowed"
                    ),
                    "source": "ai (server assigned on agent writes)",
                    "update": "annotation_id plus content; omit location to preserve anchor",
                    "stale": "text edits retain annotations but mark affected anchors stale",
                },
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
            with transaction(self.engine) as c:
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
            with transaction(self.engine) as c:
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
                    for singular, plural in (
                        ("author_id", "author_ids"),
                        ("language", "languages"),
                        ("form", "forms"),
                    ):
                        if (
                            singular in payload
                            and plural not in payload
                            and str(payload[singular] or "") != str(kept.get(singular) or "")
                        ):
                            kept.pop(plural, None)
                if people:
                    kept["kind"] = old["kind"]
                kept.update(payload)
                payload = kept
        if not people and r.domain != "literature":
            for video in r.fields.get("video_sources", []):
                if video.get("type") != "url":
                    raise ValueError("art.agent_local_file_forbidden")
        payload.update(id=r.id, revision=r.revision, domain=r.domain)
        if mapped == "list":
            mode = payload.pop("mode", "deep")
            if mode not in ("light", "medium", "deep"):
                raise ValueError("art.invalid_search_mode")
            model = ArtRequest if people or r.domain == "literature" else ObjectRequest
            request = model.model_validate(payload)
            if request.query.strip() and "sort" not in r.fields:
                return self._rank_list(request, people, mode)
        if people:
            return self.service.people(mapped, ArtRequest.model_validate(payload))
        if r.domain == "literature":
            if action == "viewing":
                raise ValueError("art.invalid_action")
            if action == "annotation-save":
                payload["annotation_source"] = "ai"
            return self.service.run(mapped, ArtRequest.model_validate(payload))
        if action.startswith(("text-", "bookmark-", "annotation-")):
            raise ValueError("art.invalid_action")
        return self.service.run_object(
            "film" if r.domain == "film" else "visual",
            mapped,
            ObjectRequest.model_validate(payload),
        )

    def _rank_list(
        self, request: ArtRequest | ObjectRequest, people: bool, mode: str
    ) -> dict[str, Any]:
        def listing(
            term: str, limit: int, offset: int = 0, exclude_ids: tuple[UUID, ...] = ()
        ) -> dict[str, Any]:
            page = request.model_copy(
                update={"query": term[:250], "limit": limit, "offset": offset}
            )
            with transaction(self.engine) as c:
                DatabasePermissions(c).require(self.actor, self.scope, "read")
                if isinstance(page, ObjectRequest):
                    assert page.domain is not None and page.domain in DOMAINS
                    return self.service._objects(c, page.domain, page, exclude_ids=exclude_ids)
                if people:
                    return self.service._people(c, page, exclude_ids=exclude_ids)
                return self.service._list(c, page, exclude_ids=exclude_ids)

        query = request.query.strip()
        original = listing(query, DOMAIN_POOL_LIMIT)
        pages = {query: original}

        def recall(term: str, limit: int) -> list[DomainCandidate]:
            if term not in pages:
                pages[term] = listing(term, limit)
            candidates = []
            for item in pages[term]["items"]:
                description = " ".join(str(item.get(k) or "") for k in
                                       ("original_title", "form", "year", "summary", "kind"))
                candidates.append(DomainCandidate(
                    str(item["id"]), item["title"], description[:1500], item
                ))
            return candidates

        ranked, search = search_domain(query, mode, recall, limit=DOMAIN_POOL_LIMIT)
        # The model pass may outlive a revocation, archive or edit. Reread
        # through the same permission- and filter-aware catalog operations.
        fresh: dict[str, dict[str, Any]] = {}
        for term in pages:
            page = listing(term, DOMAIN_POOL_LIMIT)
            fresh.update((str(row["id"]), row) for row in page["items"])
            if term == query:
                original = page
        head = [fresh[str(row["id"])] for row in ranked if str(row["id"]) in fresh]
        start, end = request.offset, request.offset + request.limit
        items = head[start:end]
        # All remaining literal matches follow the ranked window. Exclusion is
        # applied to the native listing after the literature collection projection.
        head_ids = tuple(row["id"] for row in head)
        total = len(head)
        if original["total"] > sum(row["id"] in head_ids for row in original["items"]):
            remaining = request.limit - len(items)
            tail = listing(query, max(1, remaining), max(0, start - len(head)), head_ids)
            items.extend(tail["items"][:remaining])
            total += tail["total"]
        return {**original, "items": items, "total": total, "search": search}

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
        with transaction(self.engine) as c:
            permissions = DatabasePermissions(c)
            permissions.require(self.actor, self.scope, "read")
            if action not in READS:
                permissions.require(self.actor, self.scope, "art_write")
                lock_writes(c, self.scope)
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
                        "(author_id=:id OR data->'author_ids' ? CAST(:id AS text) "
                        "OR data->'credits' @> CAST(:credit AS jsonb))) OR "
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
            if people and "author_ids" in data:
                data["author_ids"] = list(
                    dict.fromkeys(
                        str(target) if x == str(source) else x for x in data["author_ids"]
                    )
                )
            if not people and "member_ids" in data:
                data["member_ids"] = list(
                    dict.fromkeys(
                        str(target) if x == str(source) else x for x in data["member_ids"]
                    )
                )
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
        if not people and target["domain"] == "literature" and "author_ids" in data:
            data["author_ids"] = list(
                dict.fromkeys(([str(author)] if author else []) + data["author_ids"])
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
