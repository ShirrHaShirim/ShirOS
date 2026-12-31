"""Per-scope modes and transactional, revision-checked art review lifecycle."""

import hashlib
import json
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Connection, Engine, text

from shiros.content_reviewer import (
    LOCAL_MODEL,
    MODEL_DIGEST,
    POLICY_VERSION,
    LocalGemmaReviewer,
    approved_content,
    changed_fields,
    inspect_fields,
)
from shiros.identity import DatabasePermissions, audit

_CONNECTION: ContextVar[Connection | None] = ContextVar("art_review_connection", default=None)
_ACTIVE: ContextVar[bool] = ContextVar("art_review_active", default=False)


def dumps(value: Any) -> str:
    return json.dumps(value, sort_keys=True, ensure_ascii=True, default=str)


@contextmanager
def transaction(engine: Engine, *, repeatable: bool = False):
    connection = _CONNECTION.get()
    if connection is not None:
        yield connection
        return
    with engine.connect() as connection:
        if repeatable:
            connection = connection.execution_options(isolation_level="REPEATABLE READ")
        with connection.begin():
            yield connection


@contextmanager
def binding(connection: Connection):
    token = _CONNECTION.set(connection)
    active = _ACTIVE.set(True)
    try:
        with approved_content():
            yield
    finally:
        _ACTIVE.reset(active)
        _CONNECTION.reset(token)


def art_safe(value: str) -> str:
    """During a domain transaction only credentials remain a hard text rejection."""
    inspect_fields(value)  # hard credential denial even when review is off
    return value


def active() -> bool:
    return _ACTIVE.get()


def mode(connection: Connection, scope: UUID, library: str) -> str:
    return (
        connection.scalar(
            text("SELECT mode FROM content_review_settings WHERE scope_id=:s AND library=:l"),
            {"s": scope, "l": library},
        )
        or "manual"
    )


def local_review(connection: Connection, before: dict[str, Any], proposed: dict[str, Any]):
    """One local review across ShirOS writer processes sharing this database."""
    if not connection.scalar(text("SELECT pg_try_advisory_xact_lock(73194026)")):
        return {
            "reviewer": "llama.cpp",
            "model": LOCAL_MODEL,
            "model_digest": MODEL_DIGEST,
            "policy": POLICY_VERSION,
            "verdict": "needs_human",
            "reason_code": "reviewer_busy",
        }
    return LocalGemmaReviewer().review(before, proposed)


def settings(connection: Connection, actor: UUID, scope: UUID) -> dict[str, Any]:
    permissions = DatabasePermissions(connection)
    permissions.require(actor, scope, "read")
    rows = {
        r.library: r
        for r in connection.execute(
            text("SELECT library,mode,revision FROM content_review_settings WHERE scope_id=:s"),
            {"s": scope},
        )
    }
    return {
        "can_admin": permissions.has(actor, scope, "admin"),
        "policy": POLICY_VERSION,
        "model": LOCAL_MODEL,
        "libraries": {
            library: {
                "mode": rows[library].mode if library in rows else "manual",
                "revision": rows[library].revision if library in rows else 0,
            }
            for library in ("art", "memory")
        },
    }


def set_mode(
    connection: Connection, actor: UUID, scope: UUID, library: str, selected: str, revision: int
) -> dict[str, Any]:
    permissions = DatabasePermissions(connection)
    permissions.require(actor, scope, "admin")
    if library not in ("art", "memory") or selected not in ("off", "manual", "local_ai"):
        raise ValueError("content_review.invalid_mode")
    # Narrow setting lock also covers the first insert.
    connection.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key,0))"),
        {"key": f"review-setting:{scope}:{library}"},
    )
    current = settings(connection, actor, scope)["libraries"][library]
    if current["revision"] != revision:
        raise ValueError("content_review.revision_conflict")
    connection.execute(
        text(
            "INSERT INTO content_review_settings(scope_id,library,mode,revision,actor_id) "
            "VALUES (:s,:l,:m,:r,:a) ON CONFLICT(scope_id,library) DO UPDATE "
            "SET mode=:m,revision=:r,actor_id=:a"
        ),
        {"s": scope, "l": library, "m": selected, "r": revision + 1, "a": actor},
    )
    connection.execute(
        text(
            "INSERT INTO "
            "content_review_setting_history(id,scope_id,library,mode,revision,actor_id) "
            "VALUES (:id,:s,:l,:m,:r,:a)"
        ),
        {"id": uuid4(), "s": scope, "l": library, "m": selected, "r": revision + 1, "a": actor},
    )
    audit(connection, actor, scope, scope, "edit")
    return settings(connection, actor, scope)


def _before(c: Connection, scope: UUID, route: str, request: Any) -> dict[str, Any]:
    identifier = getattr(request, "id", None)
    if identifier is None:
        return {}
    if route == "music":
        from shiros.domains.music import _detail

        record = (
            c.execute(
                text("SELECT * FROM music_object_records WHERE id=:id AND scope_id=:s"),
                {"id": identifier, "s": scope},
            )
            .mappings()
            .first()
        )
        # Taxonomy IDs are not object IDs; bare recordings intentionally lack
        # their typed row until recording-initialize validates and creates it.
        if record is None:
            return {}
        table = {
            "work": "music_works",
            "release": "music_releases",
            "recording": "music_recordings",
            "track": "music_tracks",
        }.get(record["kind"])
        typed = table is None or c.scalar(
            text(f"SELECT EXISTS(SELECT 1 FROM {table} WHERE id=:id)"), {"id": identifier}
        )
        item = _detail(c, scope, identifier, include_related=False) if typed else dict(record)
        profile_restore_before = {}
        if getattr(request, "profile_restore", None) is not None:
            profile_restore_before = (
                c.scalar(
                    text("SELECT data FROM music_profiles WHERE id=:id AND scope_id=:s"),
                    {"id": identifier, "s": scope},
                )
                or {}
            )
        return json.loads(
            dumps(
                {
                    "profile_restore": profile_restore_before,
                    "id": identifier,
                    "revision": item["revision"],
                    "object": item,
                    "track": item,
                    **item,
                }
            )
        )
    tables = (
        ["music_object_records"] if route == "music" else ["art_work_records", "art_party_records"]
    )
    for table in tables:
        row = (
            c.execute(
                text(f"SELECT * FROM {table} WHERE id=:id AND scope_id=:s"),
                {"id": identifier, "s": scope},
            )
            .mappings()
            .first()
        )
        if row:
            result = dict(row.get("data") or {})
            result.update({k: v for k, v in dict(row).items() if k != "data"})
            if route == "music":
                profile = c.scalar(
                    text("SELECT data FROM music_profiles WHERE id=:id AND scope_id=:s"),
                    {"id": identifier, "s": scope},
                )
                result["profile"] = profile or {}
                # Music's request nests the catalogue patch under object.
                result = {"id": str(identifier), "revision": result["revision"], "object": result}
            return json.loads(dumps(result))
    return {}


def _relevant_before(before: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    return {
        key: (
            _relevant_before(before[key], value)
            if isinstance(value, dict) and isinstance(before.get(key), dict)
            else before[key]
        )
        for key, value in payload.items()
        if key in before
    }


def _public_payload(request: Any) -> dict[str, Any]:
    value = request.model_dump(mode="json", exclude_unset=True)
    # Confirmation tokens are authorization machinery, never content or reviewer input.
    # They are not accepted into reviewable candidates below.
    return {k: v for k, v in value.items() if k not in {"token", "image_data", "image"}}


@contextmanager
def _review_connection(engine: Engine, connection: Connection | None):
    if connection is None:
        with engine.begin() as c:
            yield c
    else:
        with connection.begin():
            yield connection


def review_mutation(
    service: Any,
    route: str,
    action: str,
    request: Any,
    perform: Any,
    *,
    connection: Connection | None = None,
) -> dict[str, Any]:
    if active():
        return perform()
    with _review_connection(service.engine, connection) as c, binding(c):
        # Resolve authorization before parsing or recording candidate content.
        permissions = DatabasePermissions(c)
        permissions.require(service.actor, service.scope, "read")
        permissions.require(
            service.actor, service.scope, "music_write" if route == "music" else "art_write"
        )
        selected = mode(c, service.scope, "art")
        payload = _public_payload(request)
        # Inspect originals before attempting writes; no credential goes to audit/AI/queue.
        inspect_fields(payload)
        full = request.model_dump(mode="json", exclude_unset=True)
        digest = hashlib.sha256(dumps([route, action, full]).encode()).hexdigest()
        existing = c.scalar(
            text(
                "SELECT id FROM art_review_candidates WHERE "
                "scope_id=:s AND actor_id=:a AND input_hash=:h"
            ),
            {"s": service.scope, "a": service.actor, "h": digest},
        )
        if existing:
            return _upload_receipt(c, service, action, request, _receipt(c, existing))
        if selected == "off":
            return _upload_receipt(c, service, action, request, perform())
        before = _relevant_before(_before(c, service.scope, route, request), payload)
        delta = changed_fields(before, payload)
        reasons = inspect_fields(delta)
        reviewer = {
            "reviewer": "deterministic",
            "policy": POLICY_VERSION,
            "verdict": "needs_human" if reasons else "approve",
        }
        # Validate the actual domain mutation, all integrity checks and revisions. A
        # pending candidate rolls back ALL object, rating, provenance and event writes.
        savepoint = c.begin_nested()
        try:
            result = perform()
            if selected == "local_ai":
                if action == "image-upload" and getattr(request, "upload_request_id", None):
                    from shiros.domains.music_upload_requests import timed_review

                    reviewer = timed_review(lambda: local_review(c, before, payload))
                else:
                    reviewer = local_review(c, before, payload)
            if reviewer["verdict"] == "approve":
                subject = (
                    getattr(request, "id", None)
                    or (result.get("item") or {}).get("id")
                    or service.scope
                )
                decision = {
                    **reviewer,
                    "route": route,
                    "action": action,
                    "expected_revision": getattr(request, "revision", None),
                    "input_hash": digest,
                }
                c.execute(
                    text(
                        "INSERT INTO content_review_decisions"
                        "(id,scope_id,subject_id,library,decision) "
                        "VALUES (:id,:s,:subject,'art',CAST(:decision AS jsonb))"
                    ),
                    {
                        "id": uuid4(),
                        "s": service.scope,
                        "subject": subject,
                        "decision": dumps(decision),
                    },
                )
                savepoint.commit()
                return _upload_receipt(c, service, action, request, result)
            savepoint.rollback()
        except BaseException:
            if savepoint.is_active:
                savepoint.rollback()
            raise
        # Irreversible lifecycle requests and confirmation tokens cannot be replayed
        # by this content-review mechanism. They retain their original explicit path.
        if getattr(request, "token", "") or action in {
            "delete",
            "delete-commit",
            "merge-commit",
            "purge",
        }:
            raise PermissionError("content_review.manual_action_required")
        full = request.model_dump(mode="json", exclude_unset=True)
        digest = hashlib.sha256(dumps([route, action, full]).encode()).hexdigest()
        # Stable ID and same actor+scope+input result across retries, even after closure.
        c.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key,0))"),
            {"key": f"art-review:{service.scope}:{service.actor}:{digest}"},
        )
        existing = c.scalar(
            text(
                "SELECT id FROM art_review_candidates WHERE "
                "scope_id=:s AND actor_id=:a AND input_hash=:h"
            ),
            {"s": service.scope, "a": service.actor, "h": digest},
        )
        if existing:
            return _upload_receipt(c, service, action, request, _receipt(c, existing))
        candidate = uuid4()
        title = str(
            getattr(request, "title", "")
            or payload.get("object", {}).get("title", "")
            or before.get("title")
            or before.get("object", {}).get("title")
            or "Art change"
        )
        domain = (
            "music" if route == "music" else str(getattr(request, "domain", None) or "literature")
        )
        c.execute(
            text(
                "INSERT INTO "
                "art_review_candidates(id,scope_id,actor_id,route,action,domain,object_id,title,"
                "payload,before_state,delta,reasons,reviewer,input_hash) VALUES "
                "(:id,:s,:a,:route,:action,:domain,:object,:title,CAST(:payload AS jsonb),"
                "CAST(:before AS jsonb),CAST(:delta AS "
                "jsonb),CAST(:reasons AS jsonb),CAST(:reviewer AS jsonb),:hash)"
            ),
            {
                "id": candidate,
                "s": service.scope,
                "a": service.actor,
                "route": route,
                "action": action,
                "domain": domain,
                "object": getattr(request, "id", None),
                "title": title,
                "payload": dumps(full),
                "before": dumps(before),
                "delta": dumps(delta),
                "reasons": dumps(
                    reasons
                    or [{"rule": reviewer.get("reason_code", "needs_human"), "field": "content"}]
                ),
                "reviewer": dumps(reviewer),
                "hash": digest,
            },
        )
        _state(c, candidate, service.actor, 1, "pending")
        audit(c, service.actor, service.scope, candidate, "stage")
        return _upload_receipt(c, service, action, request, _receipt(c, candidate))


def _upload_receipt(c: Connection, service: Any, action: str, request: Any, result: dict[str, Any]):
    if action == "image-upload" and getattr(request, "upload_request_id", None):
        from shiros.domains.music_upload_requests import finish_in_transaction

        finish_in_transaction(c, service, request, result)
    return result


def _state(
    c: Connection, candidate: UUID, actor: UUID, revision: int, status: str, result: Any = None
):
    c.execute(
        text(
            "INSERT INTO art_review_states(id,candidate_id,actor_id,revision,status,result) "
            "VALUES (:id,:c,:a,:r,:s,CAST(:result AS jsonb))"
        ),
        {
            "id": uuid4(),
            "c": candidate,
            "a": actor,
            "r": revision,
            "s": status,
            "result": dumps(result),
        },
    )


def _receipt(c: Connection, candidate: UUID) -> dict[str, Any]:
    row = c.execute(
        text(
            "SELECT status FROM art_review_states WHERE "
            "candidate_id=:id ORDER BY revision DESC LIMIT 1"
        ),
        {"id": candidate},
    ).one()
    return {
        "candidate_id": str(candidate),
        "status": row.status,
        "review_required": row.status == "pending",
        "library": "art",
        "edited": row.status == "approved",
    }


_PENDING_ART_FROM = (
    " FROM art_review_candidates q JOIN LATERAL "
    "(SELECT * FROM art_review_states WHERE candidate_id=q.id "
    "ORDER BY revision DESC LIMIT 1) s ON true WHERE q.scope_id=:s AND s.status='pending'"
)


class ArtReviewQueue:
    def __init__(self, engine: Engine, actor: UUID, scope: UUID):
        self.engine, self.actor, self.scope = engine, actor, scope

    def _permission(self, c: Connection):
        p = DatabasePermissions(c)
        for action in ("read", "admin", "review", "approve"):
            p.require(self.actor, self.scope, action)

    def queue_count(self, c: Connection) -> int:
        self._permission(c)
        return c.execute(
            text("SELECT count(*) FROM (SELECT 1" + _PENDING_ART_FROM + " LIMIT 100) pending"),
            {"s": self.scope},
        ).scalar_one()

    def queue(self) -> list[dict[str, Any]]:
        with self.engine.connect() as c:
            self._permission(c)
            return [
                dict(r)
                for r in c.execute(
                    text(
                        "SELECT q.id,q.title,q.domain,q.object_id,q.created_at,s.revision,s.status,"
                        "'art' AS library,'art.'||q.domain AS "
                        "kind,q.action,q.reasons,q.reviewer" + _PENDING_ART_FROM
                        + " ORDER BY q.created_at LIMIT 100"
                    ),
                    {"s": self.scope},
                ).mappings()
            ]

    def inspect(self, candidate: UUID) -> dict[str, Any]:
        with self.engine.connect() as c:
            self._permission(c)
            row = (
                c.execute(
                    text("SELECT * FROM art_review_candidates WHERE id=:id AND scope_id=:s"),
                    {"id": candidate, "s": self.scope},
                )
                .mappings()
                .first()
            )
            if not row:
                raise ValueError("candidate.not_found")
            states = [
                dict(r)
                for r in c.execute(
                    text(
                        "SELECT * FROM art_review_states WHERE candidate_id=:id ORDER BY revision"
                    ),
                    {"id": candidate},
                ).mappings()
            ]
            return {
                "candidate": {
                    **dict(row),
                    "library": "art",
                    "revision": states[-1]["revision"],
                    "status": states[-1]["status"],
                },
                "history": states,
            }

    def decide(self, candidate: UUID, expected_revision: int, approve: bool) -> dict[str, Any]:
        with self.engine.begin() as c, binding(c):
            self._permission(c)
            row = (
                c.execute(
                    text(
                        "SELECT * FROM art_review_candidates "
                        "WHERE id=:id AND scope_id=:s FOR UPDATE"
                    ),
                    {"id": candidate, "s": self.scope},
                )
                .mappings()
                .first()
            )
            if not row:
                raise ValueError("candidate.not_found")
            state = (
                c.execute(
                    text(
                        "SELECT * FROM art_review_states WHERE "
                        "candidate_id=:id ORDER BY revision DESC LIMIT 1"
                    ),
                    {"id": candidate},
                )
                .mappings()
                .one()
            )
            wanted = "approved" if approve else "rejected"
            if state["status"] == wanted and expected_revision in (
                state["revision"],
                state["revision"] - 1,
            ):
                return {"candidate_id": str(candidate), "status": wanted, "result": state["result"]}
            if state["revision"] != expected_revision:
                raise ValueError("candidate.revision_conflict")
            if state["status"] != "pending":
                raise ValueError("candidate.closed")
            result = None
            if approve:
                result = json.loads(dumps(self._apply(row)))
            _state(c, candidate, self.actor, state["revision"] + 1, wanted, result)
            audit(c, self.actor, self.scope, candidate, "approve" if approve else "reject")
            return {"candidate_id": str(candidate), "status": wanted, "result": result}

    def _apply(self, row: Any) -> dict[str, Any]:
        # Reuse domain writers as original actor: rechecks grants, revisions,
        # relations and protected user review ownership at approval time.
        from shiros.domains.art import ArtRequest, ArtService
        from shiros.domains.art_agent import AgentRequest, ArtAgentService
        from shiros.domains.art_objects import ArtObjectService, ObjectRequest
        from shiros.domains.music import MusicRequest, MusicService

        route, payload, action = row["route"], row["payload"], row["action"]
        actor = row["actor_id"]
        if route == "music":
            return MusicService(self.engine, actor, self.scope).run(
                action, MusicRequest.model_validate(payload)
            )
        if route == "agent":
            return ArtAgentService(self.engine, actor, self.scope).run(
                action, AgentRequest.model_validate(payload)
            )
        if route in ("film", "visual"):
            return ArtObjectService(self.engine, actor, self.scope).run_object(
                route, action, ObjectRequest.model_validate(payload)
            )
        service = ArtService(self.engine, actor, self.scope)
        return (service.people if route == "people" else service.run)(
            action, ArtRequest.model_validate(payload)
        )
