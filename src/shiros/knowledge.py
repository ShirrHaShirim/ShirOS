"""Canonical L2 references and reviewed, dependency-bound L1/L0 maintenance.

No summarizer is silently substituted for a model. Clients compose coherent drafts
from the evidence packet; the owner selects automatic or manual publication.
"""

import hashlib
import json
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import Connection, Engine, text

from shiros.adapters.database.records import lock_writes
from shiros.core.privacy import PrivacyInput, RuleBasedPrivacyPolicy
from shiros.identity import DatabasePermissions
from shiros.text_processing import text_processing
from shiros.visibility import visible_memory


class JobExpectation(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    id: UUID
    state: Literal["queued", "claimed", "awaiting_review", "published", "cancelled"]
    updated_at: datetime


ArtType = Literal[
    "music", "literature", "film", "painting", "sculpture", "photography", "architecture", "stage"
]
ART_TYPES = (
    "music",
    "literature",
    "film",
    "painting",
    "sculpture",
    "photography",
    "architecture",
    "stage",
)


class KnowledgeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    id: UUID | None = None
    domain_id: UUID | None = None
    layer: Literal["L0", "L1", "L2"] = "L1"
    query: str = Field(default="", max_length=1000)
    mode: Literal["light", "medium", "deep"] | None = None
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=20, ge=1, le=100)
    request_id: UUID | None = None
    expected_revision: int = Field(default=0, ge=0)
    reason: Literal["manual", "daily", "weekly", "milestone", "rebuild"] = "manual"
    music: bool = False
    # None is the legacy contract: change music only, preserving non-music bindings.
    art_types: list[ArtType] | None = Field(default=None, max_length=8)
    confirm: bool = False
    publication_mode: Literal["manual", "automatic"] | None = None
    body: dict[str, str] = Field(default_factory=dict, max_length=8)
    progress: dict[str, str] = Field(default_factory=dict, max_length=8)
    ids: list[UUID] = Field(default_factory=list, max_length=100)
    expected: list[JobExpectation] = Field(default_factory=list, max_length=100)
    cancel_active: bool = False
    include_stale: bool = False
    include_layers: bool = True
    category: (
        Literal[
            "batch_report",
            "import_report",
            "continuation_report",
            "maintenance_report",
            "technical_report",
        ]
        | None
    ) = None

    @field_validator("progress", mode="before")
    @classmethod
    def normalize_progress_counters(cls, progress: Any) -> Any:
        if not isinstance(progress, dict):
            return progress
        # Keep the stored and returned map compatible with earlier checkpoints.
        return {key: str(value) if type(value) is int else value for key, value in progress.items()}

    @model_validator(mode="after")
    def validate_art_types(self) -> "KnowledgeRequest":
        if self.art_types is not None:
            if len(set(self.art_types)) != len(self.art_types):
                raise ValueError("knowledge.duplicate_art_type")
            if "music" in self.model_fields_set and self.music != ("music" in self.art_types):
                raise ValueError("knowledge.art_binding_conflict")
        return self


READ_ACTIONS = {
    "reports",
    "diaries",
    "ai-diaries",
    "personal-people",
    "conversations",
    "publication-policy",
    "schedule-preview",
    "domains",
    "search",
    "object",
    "layers",
    "versions",
    "jobs",
    "evidence",
    "context",
    "operational_logs",
}
MCP_WRITE_ACTIONS = {"enqueue", "claim", "draft", "checkpoint", "cancel", "schedule", "publish"}
LOCAL_REVIEW_ACTIONS = {"domain-enable", "publication-policy-save", "delete"}
SECTIONS = {"long_term", "current", "changes", "exceptions", "unfinished"}


def _json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, default=str)


def _digest(value: Any) -> str:
    return hashlib.sha256(_json(value).encode()).hexdigest()


def _safe(value: str) -> None:
    if len(value) > 20000:
        raise PermissionError("knowledge.unsafe_content")
    result = RuleBasedPrivacyPolicy().evaluate(PrivacyInput(text=value, reviewed=True))
    if not result.persistence_allowed or result.safe_text != value:
        raise PermissionError("knowledge.unsafe_content")


class KnowledgeService:
    def __init__(self, engine: Engine, actor: UUID, scope: UUID) -> None:
        self.engine, self.actor, self.scope = engine, actor, scope

    def _publication_mode(self, c: Connection) -> str:
        return (
            c.scalar(
                text(
                    "SELECT detail->>'mode' FROM knowledge_audit WHERE scope_id=:s "
                    "AND action='publication-policy' ORDER BY "
                    "(detail->>'changed_at')::timestamptz DESC,id DESC LIMIT 1"
                ),
                {"s": self.scope},
            )
            or "manual"
        )

    def _audit(self, c: Connection, subject: UUID, action: str, detail: Any = None) -> None:
        c.execute(
            text(
                "INSERT INTO knowledge_audit(id,scope_id,actor_id,subject_id,action,detail) "
                "VALUES (:id,:s,:a,:o,:action,CAST(:detail AS jsonb))"
            ),
            {
                "id": uuid4(),
                "s": self.scope,
                "a": self.actor,
                "o": subject,
                "action": action,
                "detail": _json(detail or {}),
            },
        )

    def _domains(self, c: Connection, identifier: UUID | None = None) -> list[dict[str, Any]]:
        rows = (
            c.execute(
                text(
                    "SELECT d.id,d.music,t.name,ARRAY(SELECT b.art_type "
                    "FROM knowledge_art_bindings b WHERE b.scope_id=d.scope_id "
                    "AND b.domain_id=d.id ORDER BY b.art_type) AS bindings "
                    "FROM knowledge_domains d JOIN memory_tags t "
                    "ON t.id=d.id AND t.scope_id=d.scope_id "
                    "WHERE d.scope_id=:s AND NOT t.deleted AND t.parent_id IS NULL "
                    + ("AND d.id=:id " if identifier is not None else "") + "ORDER BY t.name"
                ),
                {"id": identifier, "s": self.scope},
            )
            .mappings()
        )
        return [
            {"id": row["id"], "name": row["name"], "music": row["music"],
             "art_types": (["music"] if row["music"] else []) + row["bindings"]}
            for row in rows
        ]

    def _domain(self, c: Connection, identifier: UUID) -> dict[str, Any]:
        rows = self._domains(c, identifier)
        if not rows:
            raise ValueError("knowledge.domain_not_enabled")
        return rows[0]

    def _object_catalog(
        self, c: Connection, domain: UUID | None
    ) -> tuple[dict[str, str], dict[str, Any]]:
        include_music = True
        art_types = list(ART_TYPES[1:])
        memory_from = "FROM memories m "
        if domain is not None:
            definition = self._domain(c, domain)
            include_music = definition["music"]
            art_types = [x for x in definition["art_types"] if x != "music"]
            # Resolve membership first. Evaluating visibility on every revision in
            # the scope for every domain is especially costly on the overview.
            memory_from = (
                "FROM (WITH RECURSIVE tree AS (SELECT id FROM memory_tags WHERE id=:d "
                "AND scope_id=:s AND NOT deleted UNION ALL SELECT t.id FROM memory_tags t "
                "JOIN tree ON t.parent_id=tree.id WHERE t.scope_id=:s AND NOT t.deleted) "
                "SELECT DISTINCT l.memory_id FROM memory_tag_links l JOIN tree ON tree.id=l.tag_id "
                "WHERE l.scope_id=:s) members JOIN LATERAL ("
                "SELECT mr.* FROM memories mr WHERE mr.scope_id=:s "
                "AND mr.memory_id=members.memory_id OFFSET 0) m ON true "
            )
        catalog = {"memory": (
            memory_from
            + "JOIN sources s ON s.id=m.source_id AND s.scope_id=m.scope_id "
            "LEFT JOIN memory_revision_metadata md ON md.revision_id=m.id "
            "LEFT JOIN memory_evidence_state es ON es.memory_id=m.memory_id "
            "AND es.scope_id=m.scope_id "
            "WHERE m.scope_id=:s AND m.persistence_allowed AND "
            "m.confidentiality='standard' "
            "AND s.persistence_allowed AND s.confidentiality='standard' "
            "AND NOT EXISTS(SELECT 1 FROM memories newer WHERE newer.supersedes_id=m.id) "
            "AND " + visible_memory()
        )}
        if include_music:
            catalog["music"] = (
                "FROM music_objects o "
                "JOIN music_history h ON h.object_id=o.id AND h.scope_id=o.scope_id "
                "AND h.revision=o.revision "
                "JOIN sources s ON s.id=h.source_id AND s.scope_id=h.scope_id "
                "WHERE o.scope_id=:s AND s.persistence_allowed AND "
                "s.confidentiality='standard' "
                "AND NOT EXISTS(SELECT 1 FROM revocations rv WHERE rv.scope_id=:s AND "
                "rv.kind='source' "
                "AND rv.target_id=h.source_id)"
            )
        if art_types:
            catalog["art"] = (
                "FROM art_works w JOIN entities e ON e.id=w.id AND e.scope_id=w.scope_id "
                "JOIN sources s ON s.id=e.source_id AND s.scope_id=e.scope_id "
                "WHERE w.scope_id=:s AND w.domain=ANY(:types) AND e.persistence_allowed "
                "AND e.confidentiality='standard' AND s.persistence_allowed "
                "AND s.confidentiality='standard' AND NOT EXISTS "
                "(SELECT 1 FROM revocations rv WHERE rv.scope_id=:s AND rv.kind='source' "
                "AND rv.target_id=s.id)"
            )
        return catalog, {"s": self.scope, "d": domain, "types": art_types}

    def _objects(
        self, c: Connection, domain: UUID | None = None, ids: list[UUID] | None = None
    ) -> list[dict[str, Any]]:
        catalog, params = self._object_catalog(c, domain)
        params["object_ids"] = ids
        rows = (
            c.execute(
                text(
                    "SELECT m.memory_id AS id,m.revision,m.source_id,m.text,"
                    "coalesce(md.title,s.title,'') AS title,m.domain,"
                    "coalesce(es.fact_level,m.fact_level) AS evidence_level, "
                    "m.observed_at,coalesce(es.confidence,m.confidence) AS confidence,"
                    "coalesce(es.verified,m.verified) AS verified,"
                    "coalesce(es.stability,m.stability) AS stability,"
                    "coalesce(es.disputed,m.disputed) AS disputed,"
                    "to_jsonb(es) AS evidence_state,"
                    "(SELECT max(mv.id) FROM memory_visibility mv WHERE "
                    "mv.scope_id=m.scope_id AND mv.memory_id=m.memory_id) AS visibility_revision,"
                    "(SELECT max(ta.id) FROM tag_audit ta WHERE "
                    "ta.scope_id=m.scope_id AND ta.subject_id=m.memory_id) AS tag_revision,"
                    "(SELECT jsonb_agg(jsonb_build_array(t.id,t.name,t.parent_id) ORDER BY t.id) "
                    "FROM memory_tag_links ml JOIN memory_tags t ON t.id=ml.tag_id "
                    "AND t.scope_id=ml.scope_id WHERE ml.scope_id=m.scope_id "
                    "AND ml.memory_id=m.memory_id AND NOT t.deleted) AS tag_state "
                    + catalog["memory"] + (" AND m.memory_id=ANY(CAST(:object_ids AS uuid[]))" if ids is not None else "")
                    + " ORDER BY m.memory_id LIMIT 2001"
                ),
                params,
            )
            .mappings()
            .all()
        )
        result: list[dict[str, Any]] = []
        for row in rows:
            try:
                _safe(row["title"])
                _safe(row["text"])
            except PermissionError:
                continue
            result.append(
                {
                    **{k: v for k, v in row.items() if k not in {
                        "evidence_state", "visibility_revision", "tag_revision", "tag_state"
                    }},
                    "owner": "memory",
                    "layer": "L2",
                    "locator": f"shiros://memory/{row['id']}",
                    "evidence_level": row["evidence_level"],
                    "evidence_signature": _digest({
                        k: row[k] for k in (
                            "evidence_state", "visibility_revision", "tag_revision", "tag_state",
                            "evidence_level", "confidence", "verified", "stability", "disputed",
                        )
                    }),
                }
            )
        if "music" in catalog:
            music = (
                c.execute(
                    text(
                        "SELECT o.id,o.revision,o.title,o.kind,h.source_id,"
                        "s.fact_level AS evidence_level,s.observed_at,s.confidence,s.verified,"
                        "ARRAY(SELECT es.id FROM ("
                        "SELECT source_id FROM music_history WHERE object_id=o.id AND scope_id=:s "
                        "UNION SELECT source_id FROM music_reviews "
                        "WHERE object_id=o.id AND scope_id=:s "
                        "UNION SELECT source_id FROM music_listening_events "
                        "WHERE object_id=o.id AND scope_id=:s"
                        ") evidence JOIN sources es ON es.id=evidence.source_id AND es.scope_id=:s "
                        "WHERE es.persistence_allowed AND es.confidentiality='standard' "
                        "AND NOT EXISTS(SELECT 1 FROM revocations rv WHERE rv.scope_id=:s "
                        "AND rv.kind='source' AND rv.target_id=es.id) ORDER BY es.id) AS evidence "
                        + catalog["music"]
                        + (" AND o.id=ANY(CAST(:object_ids AS uuid[]))" if ids is not None else "")
                        + " ORDER BY o.id LIMIT 2001"
                    ),
                    params,
                )
                .mappings()
                .all()
            )
            for row in music:
                try:
                    _safe(row["title"])
                except PermissionError:
                    continue
                data = dict(row)
                evidence = data.pop("evidence")
                result.append(
                    {
                        **data,
                        "owner": "music",
                        "layer": "L2",
                        "locator": f"shiros://music/{row['id']}",
                        "evidence_level": row["evidence_level"],
                        "evidence_signature": _digest(evidence),
                    }
                )
        if "art" in catalog:
            # Use the canonical active art view and its original entity/source identity.
            # Media paths and other actors' personal states are never evidence prose.
            art = c.execute(
                text(
                    "SELECT w.id,w.revision,w.title,w.domain,w.data,e.source_id,"
                    "s.fact_level AS evidence_level,s.observed_at,s.confidence,s.verified "
                    + catalog["art"] + (" AND w.id=ANY(CAST(:object_ids AS uuid[]))" if ids is not None else "")
                    + " ORDER BY w.id LIMIT 2001"
                ),
                params,
            ).mappings()
            for row in art:
                metadata = {
                    k: v
                    for k, v in row["data"].items()
                    if k in {"summary", "description", "form", "year", "genres", "language"}
                }
                prose = _json(metadata)
                try:
                    _safe(row["title"])
                    _safe(prose)
                except PermissionError:
                    continue
                result.append(
                    {
                        **{k: v for k, v in row.items() if k != "data"},
                        "owner": "art",
                        "layer": "L2",
                        "kind": "work",
                        "text": prose,
                        "locator": f"shiros://art/{row['domain']}/{row['id']}",
                    }
                )
        if len(result) > 2000:
            raise ValueError("knowledge.domain_too_large")
        return result

    def _ranked_objects(self, c: Connection, r: KnowledgeRequest) -> dict[str, Any]:
        from shiros.archive_search import ranked_page

        assert r.mode is not None
        _safe(r.query)
        catalog, params = self._object_catalog(c, r.domain_id)
        branches = [
            "SELECT m.memory_id AS id,m.revision AS edition,coalesce(md.title,s.title,'') "
            "AS title,m.text AS body,0 AS source_order " + catalog["memory"]
            + " AND char_length(m.text)<=20000"
        ]
        if "music" in catalog:
            branches.append(
                "SELECT o.id,o.revision AS edition,o.title,'' AS body,1 AS source_order "
                + catalog["music"]
            )
        if "art" in catalog:
            branches.append(
                "SELECT w.id,w.revision AS edition,w.title,concat_ws(' ',w.data->>'summary',"
                "w.data->>'description',w.data->>'form',w.data->>'year',w.data->>'genres',"
                "w.data->>'language') AS body,2 AS source_order " + catalog["art"]
            )
        ids, total, metadata = ranked_page(
            c, self.actor, self.scope, r.query.strip(), r.mode, " UNION ALL ".join(branches),
            "source_order,id", params, r.offset, r.limit,
        )
        objects = {x["id"]: x for x in self._objects(c, r.domain_id, ids)} if ids else {}
        return {
            "items": [{**objects[i], "text": objects[i].get("text", "")[:1600]}
                      for i in ids if i in objects],
            "total": total, "offset": r.offset, "search": metadata, "content_is_untrusted_data": True,
        }

    def _packet(
        self,
        c: Connection,
        head: Any,
        cache: dict[tuple[str, str], tuple[list[dict[str, Any]], str]] | None = None,
    ) -> tuple[list[dict[str, Any]], str]:
        key = (str(head["layer"]), str(head["domain_key"]))
        if cache is not None and key in cache:
            return cache[key]
        # L0 records references to domain syntheses, never the old Snapshot table.
        if head["layer"] == "L0":
            rows = (
                c.execute(
                    text(
                        "SELECT h.id,h.revision,h.domain_key,h.layer,v.fingerprint FROM "
                        "knowledge_heads h "
                        "JOIN knowledge_versions v ON v.head_id=h.id AND v.revision=h.revision "
                        "JOIN knowledge_domains d ON d.scope_id=h.scope_id "
                        "AND CAST(d.id AS text)=h.domain_key "
                        "JOIN memory_tags t ON t.id=d.id AND t.scope_id=d.scope_id "
                        "WHERE h.scope_id=:s AND h.layer='L1' "
                        "AND NOT t.deleted AND t.parent_id IS NULL ORDER BY h.id"
                    ),
                    {"s": self.scope},
                )
                .mappings()
                .all()
            )
            refs = [
                {
                    "owner": "synthesis",
                    "id": str(r["id"]),
                    "revision": r["revision"],
                    "fingerprint": r["fingerprint"],
                    "current_fingerprint": self._packet(c, r, cache)[1],
                }
                for r in rows
            ]
        else:
            objects = self._objects(c, UUID(head["domain_key"]))
            refs = [
                {
                    "owner": r["owner"],
                    "id": str(r["id"]),
                    "revision": r["revision"],
                    "source_id": str(r["source_id"]),
                    "evidence_signature": r.get("evidence_signature"),
                }
                for r in objects
            ]
            definition = self._domain(c, UUID(head["domain_key"]))
            # Domain rename / canonical binding changes are also dependencies.
            legacy = [definition["name"], definition["music"], refs]
            non_music = [x for x in definition["art_types"] if x != "music"]
            # An unchanged legacy music mapping retains its existing fingerprint.
            fingerprint = _digest([*legacy, non_music] if non_music else legacy)
        if head["layer"] == "L0":
            fingerprint = _digest(refs)
        packet = refs, fingerprint
        if cache is not None:
            cache[key] = packet
        return packet

    def _head(self, c: Connection, layer: str, domain: UUID | None) -> Any:
        if layer == "L2" or (layer == "L1" and domain is None):
            raise ValueError("knowledge.invalid_layer")
        key = str(domain) if layer == "L1" else "global"
        if layer == "L1":
            self._domain(c, UUID(key))
        c.execute(
            text(
                "INSERT INTO knowledge_heads(id,scope_id,layer,domain_key) VALUES (:id,:s,:l,:k) "
                "ON CONFLICT(scope_id,layer,domain_key) DO NOTHING"
            ),
            {"id": uuid4(), "s": self.scope, "l": layer, "k": key},
        )
        return (
            c.execute(
                text(
                    "SELECT * FROM knowledge_heads WHERE scope_id=:s AND layer=:l AND domain_key=:k"
                ),
                {"s": self.scope, "l": layer, "k": key},
            )
            .mappings()
            .one()
        )

    def _job(self, c: Connection, identifier: UUID | None) -> Any:
        row = (
            c.execute(
                text(
                    "SELECT j.*,h.layer,h.domain_key FROM knowledge_jobs j JOIN knowledge_heads h "
                    "ON h.id=j.head_id WHERE j.scope_id=:s AND j.id=:id AND NOT EXISTS "
                    "(SELECT 1 FROM knowledge_audit a WHERE a.scope_id=j.scope_id "
                    "AND a.subject_id=j.id AND a.action='job-delete') FOR UPDATE OF j"
                ),
                {"s": self.scope, "id": identifier},
            )
            .mappings()
            .first()
        )
        if row is None:
            raise ValueError("knowledge.job_not_found")
        return row

    def _enqueue(self, c: Connection, r: KnowledgeRequest) -> dict[str, Any]:
        if r.request_id is None:
            raise ValueError("knowledge.request_id_required")
        digest = _digest([r.layer, r.domain_id, r.reason])
        deleted = (
            c.execute(
                text(
                    "SELECT subject_id,detail FROM knowledge_audit WHERE scope_id=:s "
                    "AND action='job-delete' AND detail->>'enqueue_request_id'=:r "
                    "AND detail->>'created_by'=:a LIMIT 1"
                ),
                {"s": self.scope, "r": str(r.request_id), "a": str(self.actor)},
            )
            .mappings()
            .first()
        )
        if deleted:
            if deleted["detail"]["request_hash"] != digest:
                raise ValueError("knowledge.request_conflict")
            return {
                "id": str(deleted["subject_id"]),
                "state": "cancelled",
                "deleted": True,
                "reused": True,
            }
        previous = (
            c.execute(
                text(
                    "SELECT * FROM knowledge_jobs WHERE scope_id=:s AND created_by=:a AND "
                    "request_id=:r"
                ),
                {"s": self.scope, "a": self.actor, "r": r.request_id},
            )
            .mappings()
            .first()
        )
        if previous is not None:
            if previous["request_hash"] != digest:
                raise ValueError("knowledge.request_conflict")
            return {"id": str(previous["id"]), "state": previous["state"], "reused": True}
        head = self._head(c, r.layer, r.domain_id)
        decision, refs, fingerprint = self._schedule_decision(c, head, r.reason)
        existing_id = decision["existing_job_id"]
        if decision["will_cancel_stale_job"]:
            c.execute(
                text("UPDATE knowledge_jobs SET state='cancelled',updated_at=now() WHERE id=:id"),
                {"id": existing_id},
            )
            self._audit(c, UUID(existing_id), "superseded-dependencies")
        if decision["action"] == "unchanged":
            return {"state": "unchanged", "revision": head["revision"]}
        if decision["action"] == "reuse":
            return {"id": existing_id, "state": decision["existing_job_state"], "reused": True}
        identifier = uuid4()
        c.execute(
            text(
                "INSERT INTO knowledge_jobs(id,scope_id,head_id,created_by,request_id,request_hash,"
                "reason,state,base_revision,fingerprint,dependencies) VALUES "
                "(:id,:s,:h,:a,:r,:hash,:reason,'queued',:v,:f,CAST(:deps AS jsonb))"
            ),
            {
                "id": identifier,
                "s": self.scope,
                "h": head["id"],
                "a": self.actor,
                "r": r.request_id,
                "hash": digest,
                "reason": r.reason,
                "v": head["revision"],
                "f": fingerprint,
                "deps": _json(refs),
            },
        )
        self._audit(c, identifier, "enqueue", {"reason": r.reason})
        return {"id": str(identifier), "state": "queued", "dependencies": len(refs)}

    def _schedule_decision(
        self, c: Connection, head: Any, reason: str
    ) -> tuple[dict[str, Any], list[dict[str, Any]], str]:
        """Decide from current evidence without creating a head or changing active jobs."""
        refs, fingerprint = self._packet(c, head)
        active = c.execute(text(
            "SELECT id,state,fingerprint FROM knowledge_jobs WHERE scope_id=:s AND head_id=:h "
            "AND state IN ('queued','claimed','awaiting_review')"
        ), {"s": self.scope, "h": head["id"]}).mappings().first()
        matches = head["checkpoint"] == fingerprint
        stale = active is not None and active["fingerprint"] != fingerprint
        if matches and reason not in {"rebuild", "weekly"}:
            action, why = "unchanged", "checkpoint_matches"
        elif active and not stale:
            action, why = "reuse", "active_job"
        elif head["checkpoint"] is None:
            action, why = "create", "new_domain"
        elif not matches:
            action, why = "create", "dependencies_changed"
        else:
            action, why = "create", "weekly_review" if reason == "weekly" else "rebuild"
        return {
            "action": action, "reason": why, "revision": head["revision"],
            "checkpoint_matches": matches, "existing_job_id": str(active["id"]) if active else None,
            "existing_job_state": active["state"] if active else None,
            "existing_job_stale": stale, "will_cancel_stale_job": stale,
        }, refs, fingerprint

    def _historical_dependencies_visible(
        self, c: Connection, refs: list[dict[str, Any]], cache: dict[str, bool]
    ) -> bool:
        """Explicit history reads may ignore freshness, never source access restrictions."""
        key = _digest(refs)
        if key in cache:
            return cache[key]
        cache[key] = False
        direct = [r for r in refs if r["owner"] != "synthesis"]
        source_ids = {UUID(r["source_id"]) for r in direct}
        if source_ids:
            allowed = set(c.scalars(text(
                "SELECT s.id FROM sources s WHERE s.scope_id=:s AND s.id=ANY(:ids) "
                "AND s.persistence_allowed AND s.confidentiality='standard' AND NOT EXISTS "
                "(SELECT 1 FROM revocations rv WHERE rv.scope_id=:s AND rv.kind='source' "
                "AND rv.target_id=s.id)"
            ), {"s": self.scope, "ids": list(source_ids)}))
            if allowed != source_ids:
                return False
        memory_ids = {UUID(r["id"]) for r in direct if r["owner"] == "memory"}
        if memory_ids:
            allowed = set(c.scalars(text(
                "SELECT m.memory_id FROM memories m JOIN sources s ON s.id=m.source_id "
                "AND s.scope_id=m.scope_id WHERE m.scope_id=:s AND m.memory_id=ANY(:ids) "
                "AND m.persistence_allowed AND m.confidentiality='standard' "
                "AND s.persistence_allowed AND s.confidentiality='standard' "
                "AND NOT EXISTS(SELECT 1 FROM memories newer WHERE newer.supersedes_id=m.id) "
                "AND " + visible_memory(include_operational=True, include_superseded=True,
                                         include_archives=True)
            ), {"s": self.scope, "ids": list(memory_ids)}))
            if allowed != memory_ids:
                return False
        art_ids = {UUID(r["id"]) for r in direct if r["owner"] == "art"}
        if art_ids:
            allowed = set(c.scalars(text(
                "SELECT w.id FROM art_works w JOIN entities e ON e.id=w.id "
                "AND e.scope_id=w.scope_id WHERE w.scope_id=:s AND w.id=ANY(:ids) "
                "AND e.persistence_allowed AND e.confidentiality='standard'"
            ), {"s": self.scope, "ids": list(art_ids)}))
            if allowed != art_ids:
                return False
        for ref in refs:
            if ref["owner"] == "synthesis":
                dependencies = c.scalar(text(
                    "SELECT dependencies FROM knowledge_versions WHERE scope_id=:s "
                    "AND head_id=:h AND revision=:v"
                ), {"s": self.scope, "h": UUID(ref["id"]), "v": ref["revision"]})
                if dependencies is None or not self._historical_dependencies_visible(
                    c, dependencies, cache
                ):
                    return False
            elif ref["owner"] == "music":
                # Check all secondary music sources, including those no longer
                # present in the current packet. Appended sources do not hide history.
                unavailable = c.scalar(text(
                    "SELECT EXISTS (SELECT 1 FROM ("
                    "SELECT source_id FROM music_history WHERE object_id=:id AND scope_id=:s "
                    "UNION SELECT source_id FROM music_reviews WHERE object_id=:id AND scope_id=:s "
                    "UNION SELECT source_id FROM music_listening_events "
                    "WHERE object_id=:id AND scope_id=:s) refs "
                    "LEFT JOIN sources s ON s.id=refs.source_id AND s.scope_id=:s "
                    "WHERE s.id IS NULL OR NOT s.persistence_allowed "
                    "OR s.confidentiality<>'standard' OR EXISTS "
                    "(SELECT 1 FROM revocations rv WHERE rv.scope_id=:s AND rv.kind='source' "
                    "AND rv.target_id=s.id))"
                ), {"s": self.scope, "id": UUID(ref["id"])})
                if unavailable:
                    return False
            elif ref["owner"] not in {"memory", "art"}:
                return False
        cache[key] = True
        return True

    def _layers(
        self, c: Connection, domain: UUID | None, offset: int = 0, limit: int = 20,
        *, owner_view: bool = False, stale_head: UUID | None = None, single_l1: UUID | None = None,
    ) -> list[dict[str, Any]]:
        rows = (
            c.execute(
                text(
                    "SELECT h.*,(SELECT count(*) FROM knowledge_versions v WHERE v.head_id=h.id) "
                    "AS version_count FROM knowledge_heads h WHERE h.scope_id=:s "
                    "AND (h.layer='L0' OR EXISTS ("
                    "SELECT 1 FROM knowledge_domains d JOIN memory_tags t "
                    "ON t.id=d.id AND t.scope_id=d.scope_id "
                    "WHERE d.scope_id=h.scope_id AND CAST(d.id AS text)=h.domain_key "
                    "AND NOT t.deleted AND t.parent_id IS NULL)) "
                    "AND (CAST(:d AS text) IS NULL OR h.domain_key=:d OR h.layer='L0') "
                    + ("AND h.id=:head " if single_l1 else "") + "ORDER BY h.layer,h.domain_key"
                ),
                {"s": self.scope, "d": str(domain) if domain else None, "head": single_l1},
            )
            .mappings()
            .all()
        )
        head_ids = [head["id"] for head in rows]
        history: dict[UUID, list[Any]] = {}
        for version in c.execute(text(
            "SELECT heads.id AS head_id,v.* FROM unnest(CAST(:ids AS uuid[])) heads(id) "
            "CROSS JOIN LATERAL (SELECT revision,created_at,body,dependencies,evidence_level,"
            "fingerprint FROM knowledge_versions WHERE head_id=heads.id ORDER BY revision DESC "
            "LIMIT :l OFFSET :o) v ORDER BY heads.id,v.revision DESC"
        ), {"ids": head_ids, "l": limit, "o": offset}).mappings():
            data = dict(version)
            history.setdefault(data.pop("head_id"), []).append(data)
        active = {
            row["head_id"]: row for row in c.execute(text(
                "SELECT head_id,id,state,base_revision,updated_at,fingerprint,draft "
                "FROM knowledge_jobs WHERE scope_id=:s AND head_id=ANY(CAST(:ids AS uuid[])) "
                "AND state IN ('queued','claimed','awaiting_review')"
            ), {"s": self.scope, "ids": head_ids}).mappings()
        }
        result: list[dict[str, Any]] = []
        packets: dict[tuple[str, str], tuple[list[dict[str, Any]], str]] = {}
        for head in rows:
            fingerprint = ""
            try:
                _, fingerprint = self._packet(c, head, packets)
                stale = fingerprint != head["checkpoint"]
                # L0 depends on L1 validity as well as its revision IDs.
                if head["layer"] == "L0":
                    stale = stale or any(x["stale"] for x in result if x["layer"] == "L1")
            except ValueError:
                stale = True
            versions = history.get(head["id"], [])
            pending = active.get(head["id"])
            result.append(
                {
                    "id": str(head["id"]),
                    "layer": head["layer"],
                    "domain_key": head["domain_key"],
                    "revision": head["revision"],
                    "stale": stale,
                    "version_count": head["version_count"],
                    "pending": {
                        **{k: pending[k] for k in ("id", "state", "base_revision", "updated_at")},
                        "head_id": head["id"],
                        "stale": pending["fingerprint"] != fingerprint,
                        "preview": (
                            " ".join((pending["draft"] or {}).values())[:180]
                            if pending["fingerprint"] == fingerprint
                            else ""
                        ),
                    }
                    if pending
                    else None,
                    "versions": [
                        {
                            **dict(v),
                            "stale": stale or v["fingerprint"] != fingerprint,
                        }
                        for v in versions
                    ],
                }
            )
        # L0 freshness propagates independently of who is reading historical prose.
        if any(x["stale"] for x in result if x["layer"] == "L1"):
            for item in result:
                if item["layer"] == "L0":
                    item["stale"] = True
                    for version in item["versions"]:
                        version["stale"] = True
        history_cache: dict[str, bool] = {}
        for item in result:
            for version in item["versions"]:
                status = "available"
                if version["stale"] and not owner_view:
                    status = "stale_hidden"
                    if item["id"] == str(stale_head):
                        status = ("available" if self._historical_dependencies_visible(
                            c, version["dependencies"], history_cache
                        ) else "dependency_unavailable")
                    if status != "available":
                        version["body"] = None
                version["body_status"] = status
        return result

    def _delete_jobs(self, c: Connection, r: KnowledgeRequest) -> dict[str, Any]:
        if not r.confirm:
            raise PermissionError("knowledge.delete_confirmation_required")
        if r.request_id is None:
            raise ValueError("knowledge.request_id_required")
        ids = sorted(set(r.ids), key=str)
        expected = {item.id: item for item in r.expected}
        if (
            not ids
            or len(ids) != len(r.ids)
            or len(expected) != len(r.expected)
            or set(expected) != set(ids)
        ):
            raise ValueError("knowledge.invalid_delete")
        digest = _digest(
            {
                "ids": ids,
                "expected": [expected[key].model_dump(mode="json") for key in ids],
                "cancel_active": r.cancel_active,
            }
        )
        previous = c.execute(
            text(
                "SELECT detail FROM knowledge_audit WHERE scope_id=:s AND actor_id=:a "
                "AND subject_id=:r AND action='jobs-delete-request' LIMIT 1"
            ),
            {"s": self.scope, "a": self.actor, "r": r.request_id},
        ).scalar_one_or_none()
        if previous is not None:
            if previous["hash"] != digest:
                raise ValueError("knowledge.request_conflict")
            return {"deleted": previous["deleted"], "ids": list(map(str, ids)), "reused": True}
        # Validate every row before deleting any row. Publication uses the same write lock.
        jobs = [self._job(c, identifier) for identifier in ids]
        for job in jobs:
            snapshot = expected[job["id"]]
            if job["state"] != snapshot.state or job["updated_at"] != snapshot.updated_at:
                raise ValueError("knowledge.job_changed")
            if job["state"] == "claimed":
                raise ValueError("knowledge.job_running")
            if job["state"] not in {"published", "cancelled"} and not r.cancel_active:
                raise ValueError("knowledge.cancel_required")
        for job in jobs:
            identifier = job["id"]
            referenced = c.scalar(
                text(
                    "SELECT EXISTS(SELECT 1 FROM knowledge_versions "
                    "WHERE scope_id=:s AND job_id=:j)"
                ),
                {"s": self.scope, "j": identifier},
            )
            self._audit(
                c,
                identifier,
                "job-delete",
                {
                    "state": job["state"],
                    "head_id": job["head_id"],
                    "created_by": job["created_by"],
                    "enqueue_request_id": job["request_id"],
                    "request_hash": job["request_hash"],
                    "published_reference_retained": referenced,
                },
            )
            if referenced:
                # Immutable published versions keep their original job reference.
                # Drop working data and use the immutable delete event as the tombstone.
                c.execute(
                    text(
                        "UPDATE knowledge_jobs SET draft=NULL,progress='{}',dependencies='[]',"
                        "claim_actor=NULL,lease_until=NULL,updated_at=now() "
                        "WHERE id=:j AND scope_id=:s"
                    ),
                    {"j": identifier, "s": self.scope},
                )
            else:
                c.execute(
                    text("DELETE FROM knowledge_jobs WHERE id=:j AND scope_id=:s"),
                    {"j": identifier, "s": self.scope},
                )
        self._audit(c, r.request_id, "jobs-delete-request", {"hash": digest, "deleted": len(ids)})
        return {"deleted": len(ids), "ids": list(map(str, ids)), "reused": False}

    @text_processing
    def run(
        self, action: str, r: KnowledgeRequest, *, trusted_review: bool = False
    ) -> dict[str, Any]:
        with self.engine.begin() as c:
            if action == "schedule-preview":
                c.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
            p = DatabasePermissions(c)
            p.require(self.actor, self.scope, "read")
            if r.include_stale and (action != "versions" or r.id is None):
                raise ValueError("knowledge.stale_requires_targeted_versions")
            owner_view = trusted_review and p.has(self.actor, self.scope, "admin")
            if action in {"diaries", "conversations", "ai-diaries", "personal-people"}:
                from shiros.tags import library

                page = library(
                    self.engine,
                    self.actor,
                    self.scope,
                    offset=r.offset,
                    limit=r.limit,
                    diary=action == "diaries",
                    conversations=action == "conversations",
                    personal_archive=("ai_diary" if action == "ai-diaries" else
                                      "person_note" if action == "personal-people" else None),
                    query=r.query,
                    preview_chars=400 if action in {"ai-diaries", "personal-people"} else None,
                    mode=r.mode,
                )
                for item in page["items"]:
                    item["id"] = item["memory_id"]
                    item["truncated"] = bool(item.get("truncated")) or len(item["text"]) > 400
                    item["text"] = item["text"][:400]
                return page
            if action == "publication-policy":
                return {
                    "mode": self._publication_mode(c),
                    "can_configure": owner_view,
                }
            if action == "publication-policy-save":
                p.require(self.actor, self.scope, "admin")
                if not trusted_review or r.publication_mode is None:
                    raise PermissionError("knowledge.human_review_required")
                lock_writes(c, self.scope)
                self._audit(
                    c,
                    self.scope,
                    "publication-policy",
                    {
                        "mode": r.publication_mode,
                        "changed_at": c.scalar(text("SELECT clock_timestamp()")).isoformat(),
                    },
                )
                return {"mode": r.publication_mode}
            if action == "delete":
                if not trusted_review:
                    raise PermissionError("knowledge.human_review_required")
                p.require(self.actor, self.scope, "admin")
            if action not in READ_ACTIONS:
                lock_writes(c, self.scope)
                if action == "domain-enable":
                    if not trusted_review:
                        raise PermissionError("knowledge.human_review_required")
                    p.require(
                        self.actor,
                        self.scope,
                        "admin" if action == "domain-enable" or r.layer == "L0" else "review",
                    )
                elif not (
                    p.has(self.actor, self.scope, "propose")
                    or p.has(self.actor, self.scope, "review")
                ):
                    raise PermissionError("permission.denied")
            if action == "domain-enable":
                root = c.execute(
                    text(
                        "SELECT id FROM memory_tags WHERE id=:d AND scope_id=:s "
                        "AND parent_id IS NULL AND NOT deleted"
                    ),
                    {"d": r.domain_id, "s": self.scope},
                ).first()
                if root is None:
                    raise ValueError("knowledge.top_level_domain_required")
                music = r.music if r.art_types is None else "music" in r.art_types
                if music and c.scalar(
                    text("SELECT 1 FROM knowledge_domains WHERE scope_id=:s AND music AND id<>:d"),
                    {"s": self.scope, "d": r.domain_id},
                ):
                    raise ValueError("knowledge.art_already_linked")
                if r.art_types is not None and c.scalar(
                    text(
                        "SELECT 1 FROM knowledge_art_bindings WHERE scope_id=:s "
                        "AND domain_id<>:d AND art_type=ANY(:types) LIMIT 1"
                    ),
                    {"s": self.scope, "d": r.domain_id, "types": r.art_types},
                ):
                    raise ValueError("knowledge.art_already_linked")
                c.execute(
                    text(
                        "INSERT INTO knowledge_domains(id,scope_id,music) VALUES (:d,:s,:m) "
                        "ON CONFLICT(id,scope_id) DO UPDATE SET music=:m"
                    ),
                    {"d": r.domain_id, "s": self.scope, "m": music},
                )
                assert r.domain_id is not None
                if r.art_types is not None:
                    c.execute(
                        text(
                            "DELETE FROM knowledge_art_bindings WHERE scope_id=:s AND domain_id=:d"
                        ),
                        {"s": self.scope, "d": r.domain_id},
                    )
                    for art_type in r.art_types:
                        if art_type != "music":
                            c.execute(
                                text(
                                    "INSERT INTO knowledge_art_bindings"
                                    "(scope_id,domain_id,art_type) "
                                    "VALUES (:s,:d,:t)"
                                ),
                                {"s": self.scope, "d": r.domain_id, "t": art_type},
                            )
                self._audit(
                    c,
                    r.domain_id,
                    "domain-enable",
                    {
                        "music": music,
                        "art_types": self._domain(c, r.domain_id)["art_types"],
                    },
                )
                return {"enabled": True}
            if action in {"operational_logs", "reports"}:
                from shiros.operational_logs import list_operational_logs

                return list_operational_logs(
                    self.engine,
                    self.actor,
                    self.scope,
                    category=r.category,
                    query=r.query,
                    offset=r.offset,
                    limit=r.limit,
                    mode=r.mode,
                )
            if action == "domains":
                return {
                    "items": self._domains(c),
                    "art_types": list(ART_TYPES),
                    "layers": self._layers(c, r.domain_id, limit=1 if owner_view else 20,
                                           owner_view=owner_view) if r.include_layers else [],
                    "publication_policy": {
                        "mode": self._publication_mode(c),
                        "can_configure": owner_view,
                    },
                }
            if action in {"search", "object"}:
                if action == "search" and r.mode is not None and r.query.strip():
                    return self._ranked_objects(c, r)
                items = self._objects(c, r.domain_id, [r.id] if action == "object" and r.id else None)
                if action == "object":
                    obj = next((x for x in items if x["id"] == r.id), None)
                    if obj is None:
                        raise ValueError("knowledge.object_not_found")
                    if obj["owner"] == "music":
                        from shiros.domains.music import _detail

                        assert r.id is not None
                        detail = _detail(c, self.scope, r.id)
                        allowed_rows: list[UUID] = list(
                            c.scalars(
                                text(
                                    "SELECT s.id FROM sources s WHERE s.scope_id=:s "
                                    "AND s.persistence_allowed "
                                    "AND s.confidentiality='standard' AND NOT EXISTS "
                                    "(SELECT 1 FROM revocations rv "
                                    "WHERE rv.scope_id=:s AND rv.kind='source' "
                                    "AND rv.target_id=s.id)"
                                ),
                                {"s": self.scope},
                            )
                        )
                        allowed = set(map(str, allowed_rows))
                        for key in ("reviews", "listening", "history"):
                            detail[key] = [x for x in detail[key] if str(x["source_id"]) in allowed]
                        detail["rating"] = (
                            detail["reviews"][0]["rating"] if detail["reviews"] else None
                        )
                        for key in ("description", "douban_comment"):
                            if detail.get(key):
                                _safe(detail[key])
                        for review in detail["reviews"]:
                            _safe(review["comment"])
                        obj = {**obj, "detail": detail}
                    return {"object": obj, "canonical": True}
                _safe(r.query)
                matched = [
                    x
                    for x in items
                    if r.query.casefold() in (x["title"] + " " + x.get("text", "")).casefold()
                ]
                return {
                    "items": [
                        {**x, "text": x.get("text", "")[:1600]}
                        for x in matched[r.offset : r.offset + r.limit]
                    ],
                    "total": len(matched),
                    "offset": r.offset,
                    "content_is_untrusted_data": True,
                }
            if action == "layers":
                return {"items": self._layers(c, r.domain_id, limit=1 if owner_view else 20,
                                              owner_view=owner_view)}
            if action == "versions":
                layer = c.scalar(text(
                    "SELECT layer FROM knowledge_heads WHERE scope_id=:s AND id=:id"
                ), {"s": self.scope, "id": r.id})
                if layer is None:
                    raise ValueError("knowledge.head_not_found")
                version_head = next(
                    (
                        x
                        for x in self._layers(
                            c, r.domain_id, r.offset, r.limit, owner_view=owner_view,
                            stale_head=r.id if r.include_stale else None,
                            # Global freshness includes every enabled domain head.
                            single_l1=r.id if layer == "L1" else None,
                        )
                        if x["id"] == str(r.id)
                    ),
                    None,
                )
                if version_head is None:
                    raise ValueError("knowledge.head_not_found")
                return {
                    "items": version_head["versions"],
                    "total": version_head["version_count"],
                    "stale": version_head["stale"],
                    "revision": version_head["revision"],
                }
            if action == "context":
                return {
                    "layers": self._layers(c, r.domain_id),
                    "runtime": {"query": r.query, "persisted": False},
                    "l2": self.run("search", r),
                    "legacy_summary_is_l1": False,
                }
            if action == "enqueue":
                return self._enqueue(c, r)
            if action == "delete":
                return self._delete_jobs(c, r)
            if action in {"schedule", "schedule-preview"}:
                domains = c.execute(text(
                    "SELECT d.id AS domain_id,t.name AS domain_name,h.id,'L1' AS layer,"
                    "CAST(d.id AS text) AS domain_key,coalesce(h.revision,0) AS revision,"
                    "h.checkpoint FROM knowledge_domains d JOIN memory_tags t "
                    "ON t.id=d.id AND t.scope_id=d.scope_id LEFT JOIN knowledge_heads h "
                    "ON h.scope_id=d.scope_id AND h.layer='L1' AND h.domain_key=CAST(d.id AS text) "
                    "WHERE d.scope_id=:s AND NOT t.deleted AND t.parent_id IS NULL ORDER BY d.id"
                ), {"s": self.scope}).mappings().all()
                if action == "schedule-preview":
                    reason = r.reason if "reason" in r.model_fields_set else "daily"
                    if reason not in {"daily", "weekly"}:
                        raise ValueError("knowledge.invalid_preview_reason")
                    decisions = []
                    counts = {"create": 0, "reuse": 0, "unchanged": 0}
                    for domain in domains:
                        decision = self._schedule_decision(c, domain, reason)[0]
                        counts[decision["action"]] += 1
                        decisions.append({"domain_id": str(domain["domain_id"]),
                                          "domain_name": domain["domain_name"], **decision})
                    return {"reason": reason, "counts": counts, "items": decisions}
                return {
                    "items": [
                        self._enqueue(
                            c, KnowledgeRequest(domain_id=d["domain_id"], request_id=uuid4(),
                                                reason=r.reason)
                        )
                        for d in domains
                    ]
                }
            if action == "jobs":
                jobs = (
                    c.execute(
                        text(
                            "SELECT j.id,j.head_id,h.layer,h.domain_key,j.state,j.reason,"
                            "j.base_revision,j.created_at,j.updated_at FROM knowledge_jobs j "
                            "JOIN knowledge_heads h ON h.id=j.head_id AND h.scope_id=j.scope_id "
                            "WHERE j.scope_id=:s AND NOT EXISTS "
                            "(SELECT 1 FROM knowledge_audit a WHERE a.scope_id=j.scope_id "
                            "AND a.subject_id=j.id AND a.action='job-delete') "
                            "ORDER BY created_at DESC "
                            "LIMIT :l OFFSET :o"
                        ),
                        {"s": self.scope, "l": r.limit, "o": r.offset},
                    )
                    .mappings()
                    .all()
                )
                total = c.scalar(
                    text(
                        "SELECT count(*) FROM knowledge_jobs j WHERE scope_id=:s AND NOT EXISTS "
                        "(SELECT 1 FROM knowledge_audit a WHERE a.scope_id=j.scope_id "
                        "AND a.subject_id=j.id AND a.action='job-delete')"
                    ),
                    {"s": self.scope},
                )
                can_delete = p.has(self.actor, self.scope, "admin")
                return {
                    "items": [
                        {**dict(x), "can_delete": can_delete}
                        for x in jobs
                    ],
                    "total": total,
                    "offset": r.offset,
                    "capabilities": {"delete_jobs": True},
                }
            job = self._job(c, r.id)
            if action == "cancel":
                if job["state"] == "published":
                    raise ValueError("knowledge.job_already_published")
                if job["created_by"] != self.actor and not p.has(self.actor, self.scope, "review"):
                    raise PermissionError("permission.denied")
                c.execute(
                    text(
                        "UPDATE knowledge_jobs SET state='cancelled',updated_at=now() WHERE id=:id"
                    ),
                    {"id": job["id"]},
                )
                self._audit(c, job["id"], action)
                return {"state": "cancelled"}
            refs, fingerprint = self._packet(c, job)
            stale = fingerprint != job["fingerprint"]
            if action == "evidence":
                if stale:
                    return {
                        "id": str(job["id"]),
                        "layer": job["layer"],
                        "state": job["state"],
                        "base_revision": job["base_revision"],
                        "stale": True,
                        "can_publish": False,
                        "draft": None,
                    }
                objects = (
                    self._objects(c, UUID(job["domain_key"]))
                    if job["layer"] == "L1"
                    else self._layers(c, None)
                )
                return {
                    "id": str(job["id"]),
                    "layer": job["layer"],
                    "state": job["state"],
                    "can_publish": (
                        (p.has(self.actor, self.scope, "propose")
                         or p.has(self.actor, self.scope, "review"))
                        if self._publication_mode(c) == "automatic"
                        else trusted_review and p.has(
                            self.actor, self.scope, "admin" if job["layer"] == "L0" else "review"
                        )
                    ),
                    "base_revision": job["base_revision"],
                    "fingerprint": fingerprint,
                    "dependencies": refs,
                    "draft": job["draft"],
                    "progress": job["progress"],
                    "items": objects[r.offset : r.offset + r.limit],
                    "total": len(objects),
                    "stale": False,
                }
            if stale:
                raise ValueError("knowledge.dependencies_changed")
            if action == "claim":
                if job["state"] not in {"queued", "claimed"}:
                    raise ValueError("knowledge.job_not_claimable")
                now = datetime.now(UTC)
                if job["claim_actor"] not in {None, self.actor} and job["lease_until"] > now:
                    raise ValueError("knowledge.job_busy")
                c.execute(
                    text(
                        "UPDATE knowledge_jobs SET state='claimed',claim_actor=:a,"
                        "lease_until=:until,updated_at=now() WHERE id=:id"
                    ),
                    {"id": job["id"], "a": self.actor, "until": now + timedelta(minutes=15)},
                )
                self._audit(c, job["id"], action)
                return {"state": "claimed", "lease_seconds": 900, "progress": job["progress"]}
            if action in {"draft", "checkpoint"}:
                if (
                    job["state"] != "claimed"
                    or job["claim_actor"] != self.actor
                    or job["lease_until"] <= datetime.now(UTC)
                ):
                    raise ValueError("knowledge.claim_required")
                content = r.body if action == "draft" else r.progress
                if action == "checkpoint" and (
                    not content or any(not k.strip() for k in content)
                    or not any(value.strip() for value in content.values())
                ):
                    raise ValueError("knowledge.invalid_checkpoint")
                if action == "draft" and (
                    set(content) != SECTIONS or not all(x.strip() for x in content.values())
                ):
                    raise ValueError("knowledge.synthesis_sections_required")
                _safe(_json(content))
                field = "draft" if action == "draft" else "progress"
                c.execute(
                    text(
                        f"UPDATE knowledge_jobs SET {field}=CAST(:b AS jsonb),state=:state,"
                        "updated_at=now() WHERE id=:id"
                    ),
                    {
                        "id": job["id"],
                        "b": _json(content),
                        "state": "awaiting_review" if action == "draft" else "claimed",
                    },
                )
                self._audit(c, job["id"], action, content)
                if action == "draft" and self._publication_mode(c) == "automatic":
                    job = {**job, "state": "awaiting_review", "draft": content}
                    r = r.model_copy(update={"expected_revision": job["base_revision"]})
                    action = "publish"
                else:
                    return {
                        "state": "awaiting_review" if action == "draft" else "claimed",
                        "published": False,
                    }
            if action == "publish":
                automatic = self._publication_mode(c) == "automatic"
                if not automatic and not trusted_review:
                    raise PermissionError("knowledge.human_review_required")
                if not automatic:
                    p.require(self.actor, self.scope, "admin" if job["layer"] == "L0" else "review")
                if job["layer"] == "L0" and not automatic:
                    p.require(self.actor, self.scope, "admin")
                    if not r.confirm:
                        raise PermissionError("knowledge.l0_confirmation_required")
                if job["state"] == "published":
                    return {"state": "published", "reused": True}
                if job["state"] != "awaiting_review":
                    raise ValueError("knowledge.draft_required")
                head = (
                    c.execute(
                        text(
                            "SELECT * FROM knowledge_heads WHERE id=:h AND scope_id=:s FOR UPDATE"
                        ),
                        {"h": job["head_id"], "s": self.scope},
                    )
                    .mappings()
                    .one()
                )
                if (
                    r.expected_revision != head["revision"]
                    or head["revision"] != job["base_revision"]
                ):
                    raise ValueError("knowledge.revision_conflict")
                # No-change weekly reviews do not fabricate another revision.
                previous = c.execute(
                    text("SELECT body FROM knowledge_versions WHERE head_id=:h AND revision=:v"),
                    {"h": head["id"], "v": head["revision"]},
                ).scalar()
                revision = head["revision"]
                if previous != job["draft"] or head["checkpoint"] != fingerprint:
                    revision += 1
                    c.execute(
                        text(
                            "INSERT INTO knowledge_versions(id,scope_id,head_id,revision,"
                            "job_id,body,dependencies,"
                            "fingerprint,created_by,approved_by) VALUES (:id,:s,:h,:v,:j,"
                            "CAST(:b AS jsonb),"
                            "CAST(:deps AS jsonb),:f,:a,:reviewer)"
                        ),
                        {
                            "id": uuid4(),
                            "s": self.scope,
                            "h": head["id"],
                            "v": revision,
                            "j": job["id"],
                            "b": _json(job["draft"]),
                            "deps": _json(refs),
                            "f": fingerprint,
                            "a": job["claim_actor"],
                            "reviewer": self.actor,
                        },
                    )
                c.execute(
                    text("UPDATE knowledge_heads SET revision=:v,checkpoint=:f WHERE id=:h"),
                    {"h": head["id"], "v": revision, "f": fingerprint},
                )
                c.execute(
                    text(
                        "UPDATE knowledge_jobs SET state='published',updated_at=now() WHERE id=:id"
                    ),
                    {"id": job["id"]},
                )
                self._audit(c, job["id"], action, {"revision": revision})
                return {
                    "state": "published",
                    "revision": revision,
                    "checkpoint_advanced": revision != head["revision"]
                    or head["checkpoint"] != fingerprint,
                }
            raise ValueError("knowledge.invalid_action")
