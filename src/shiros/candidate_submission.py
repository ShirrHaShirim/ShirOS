"""Untrusted models may propose sanitized candidates, never approve memories."""

import json
from contextlib import nullcontext
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Connection, Engine
from sqlalchemy import text as sql

from shiros.adapters.database.records import lock_writes
from shiros.auto_review import approve_new_candidate, review_reason
from shiros.content_reviewer import prepare_content
from shiros.evidence_policy import EvidenceInput, client_ceiling, grant, rank_of
from shiros.identity import DatabasePermissions, audit
from shiros.intake import content_hash
from shiros.memory_limits import MAX_MEMORY_CHARS
from shiros.operational_logs import resolve_evidence
from shiros.text_processing import text_processing
from shiros.visibility import memory_visible


def _result(connection: Connection, candidate: UUID, request: UUID) -> dict[str, Any]:
    row = (
        connection.execute(
            sql(
                "SELECT c.source_id,c.scope_id,c.target_memory_id,c.fact_level,"
                "c.evidence_meta,s.status,s.memory_revision_id,s.reason_code "
                "FROM memory_candidates c JOIN "
                "LATERAL (SELECT status,memory_revision_id,reason_code FROM "
                "candidate_states WHERE candidate_id=c.id ORDER BY revision DESC "
                "LIMIT 1) s ON true WHERE c.id=:id"
            ),
            {"id": candidate},
        )
        .mappings()
        .one()
    )
    revoked = connection.scalar(
        sql("SELECT 1 FROM revocations WHERE kind='intake_source' AND target_id=:id"),
        {"id": row["source_id"]},
    )
    invisible = row["memory_revision_id"] and not memory_visible(
        connection, row["memory_revision_id"]
    )
    if row["target_memory_id"]:
        target = connection.scalar(
            sql(
                "SELECT id FROM memories WHERE memory_id=:id AND scope_id=:s "
                "ORDER BY revision DESC LIMIT 1"
            ),
            {"id": row["target_memory_id"], "s": row["scope_id"]},
        )
        invisible = invisible or target is None or not memory_visible(connection, target)
    # The resulting memory id lets the proposer organize its own approved memory.
    memory_id = ""
    effective_level = str(row["fact_level"])
    effective_verified = False
    if row["memory_revision_id"] and not invisible:
        mem_row = (
            connection.execute(
                sql(
                    "SELECT m.memory_id,coalesce(es.fact_level,m.fact_level) AS fact_level,"
                    "coalesce(es.verified,m.verified) AS verified "
                    "FROM memories m LEFT JOIN memory_evidence_state es "
                    "ON es.scope_id=m.scope_id AND es.memory_id=m.memory_id "
                    "WHERE m.id=:id"
                ),
                {"id": row["memory_revision_id"]},
            )
            .mappings()
            .first()
        )
        if mem_row:
            memory_id = str(mem_row["memory_id"] or "")
            effective_level = str(mem_row["fact_level"])
            effective_verified = bool(mem_row["verified"])
    meta = dict(row["evidence_meta"] or {})
    return {
        "request_id": str(request),
        "candidate_id": str(candidate),
        "source_id": str(row["source_id"]),
        "status": "invalidated" if revoked or invisible else str(row["status"]),
        "review_reason": str(row["reason_code"]),
        "memory_id": memory_id,
        "granted_level": f"E{rank_of(effective_level, effective_verified)}",
        "downgrade_reasons": list(meta.get("downgrade_reasons") or []),
    }


def proposal_status(engine: Engine, actor: UUID, scope: UUID, request_id: UUID) -> dict[str, Any]:
    with engine.begin() as connection:
        DatabasePermissions(connection).require(actor, scope, "propose")
        candidate = connection.scalar(
            sql(
                "SELECT candidate_id FROM proposal_receipts WHERE actor_id=:a AND "
                "scope_id=:s AND request_id=:r"
            ),
            {"a": actor, "s": scope, "r": request_id},
        )
        if candidate is None:
            raise ValueError("proposal.not_found")
        return _result(connection, candidate, request_id)


@text_processing
def submit(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    title: str,
    text: str,
    request_id: UUID,
    *,
    connection: Connection | None = None,
    capture_grant: UUID | None = None,
    evidence: dict[str, Any] | EvidenceInput | None = None,
    client: str | None = None,
) -> dict[str, Any]:
    if not title.strip() or not text.strip() or len(title) > 250 or len(text) > MAX_MEMORY_CHARS:
        raise ValueError("proposal.invalid_input")
    parsed_evidence: EvidenceInput | None = None
    if evidence is not None:
        parsed_evidence = (
            evidence
            if isinstance(evidence, EvidenceInput)
            else EvidenceInput.model_validate(evidence)
        )
    with engine.begin() if connection is None else nullcontext(connection) as connection:
        lock_writes(connection, scope)
        permissions = DatabasePermissions(connection)
        if capture_grant is None:
            permissions.require(actor, scope, "propose")
        else:
            # This internal path requires an existing, enabled owner-approved capture grant.
            permissions.require(actor, scope, "admin")
            if not connection.scalar(
                sql(
                    "SELECT 1 FROM capture_grants WHERE id=:id AND scope_id=:s AND "
                    "actor_id=:a AND enabled"
                ),
                {"id": capture_grant, "s": scope, "a": actor},
            ):
                raise PermissionError("capture.not_authorized")
        safe, sensitivity = prepare_content(text)
        safe_title, _ = prepare_content(title)
        safe_quote: str | None = None
        if parsed_evidence and parsed_evidence.quote:
            safe_quote, quote_sens = prepare_content(parsed_evidence.quote)
            if quote_sens.value == "personal":
                sensitivity = quote_sens
        title_parts = [part.strip() for part in safe_title.split("|")]
        if len(title_parts) == 3 and all(title_parts):
            safe_title = "｜".join(title_parts)
        if len(safe) > MAX_MEMORY_CHARS or len(safe_title) > 250:
            raise ValueError("proposal.invalid_input")
        # Fingerprints are calculated only after the privacy gate, never from raw input.
        payload_items: list[Any] = [safe_title, safe]
        if parsed_evidence is not None:
            payload_items.append(
                {
                    "claim": parsed_evidence.claim,
                    "quote": safe_quote,
                    "quote_observed_at": (
                        parsed_evidence.quote_observed_at.isoformat()
                        if parsed_evidence.quote_observed_at
                        else None
                    ),
                    "evidence_ids": list(parsed_evidence.evidence_ids),
                    "stability": parsed_evidence.stability,
                    "supersedes": (
                        str(parsed_evidence.supersedes) if parsed_evidence.supersedes else None
                    ),
                }
            )
        fingerprint = content_hash(json.dumps(payload_items, ensure_ascii=True, sort_keys=True))
        params = {"a": actor, "s": scope, "r": request_id}
        receipt = (
            connection.execute(
                sql(
                    "SELECT candidate_id,payload_hash FROM proposal_receipts WHERE "
                    "actor_id=:a AND scope_id=:s AND request_id=:r"
                ),
                params,
            )
            .mappings()
            .first()
        )
        if receipt:
            if receipt["payload_hash"] != fingerprint:
                raise ValueError("proposal.request_conflict")
            return _result(connection, receipt["candidate_id"], request_id)
        if parsed_evidence and parsed_evidence.supersedes is not None:
            exists = connection.scalar(
                sql("SELECT 1 FROM memories WHERE scope_id=:s AND memory_id=:m LIMIT 1"),
                {"s": scope, "m": parsed_evidence.supersedes},
            )
            if not exists:
                raise ValueError("evidence.supersede_target_not_found")
        ceiling = client_ceiling(client if client is not None else "antigravity")
        resolved = resolve_evidence(connection, scope, parsed_evidence)
        granted = grant(parsed_evidence, ceiling, resolved)
        stability = parsed_evidence.stability if parsed_evidence else "long"
        supersedes = parsed_evidence.supersedes if parsed_evidence else None
        meta_dict: dict[str, Any] = {}
        if parsed_evidence is not None:
            meta_dict = {
                "claimed": parsed_evidence.claim,
                "granted_level": granted.code,
                "downgrade_reasons": list(granted.reasons),
                "evidence_ids": list(parsed_evidence.evidence_ids),
                "resolved_evidence": [
                    {
                        "ref": entry.ref,
                        "rank": entry.rank,
                        "revision": entry.revision,
                        "sha256": entry.sha256,
                    }
                    for entry in resolved
                    if entry.revision is not None
                ],
            }
            if safe_quote and granted.rank == 4 and parsed_evidence.quote_observed_at is not None:
                meta_dict["quote_record"] = {
                    "id": str(uuid4()),
                    "kind": "conversation",
                    "title": "用户亲述原话",
                    "text": safe_quote,
                    "locator": f"client:{client or 'interactive'}",
                    "observed_at": parsed_evidence.quote_observed_at.isoformat(),
                }
        digest = content_hash(safe)
        candidate = connection.scalar(
            sql(
                "SELECT c.id FROM memory_candidates c JOIN review_sources r ON "
                "r.id=c.source_id WHERE r.scope_id=:s AND r.content_hash=:h"
            ),
            {"s": scope, "h": digest},
        )
        if candidate:
            result = _result(connection, candidate, request_id)
            if result["status"] == "invalidated":
                raise PermissionError("source.revoked")
            if result["status"] == "rejected":
                raise ValueError("candidate.closed")
        else:
            source, candidate = uuid4(), uuid4()
            originals = (
                (title, text, parsed_evidence.quote)
                if (parsed_evidence and parsed_evidence.quote)
                else (title, text)
            )
            connection.execute(
                sql(
                    "INSERT INTO review_sources(id,scope_id,kind,origin,title,text,"
                    "content_hash,observed_at,created_by,privacy_state,"
                    "sensitivity) VALUES (:id,:s,'text','model-proposal',:title,"
                    ":text,:hash,:observed,:a,'staging_allowed',:sensitivity)"
                ),
                {
                    "id": source,
                    "s": scope,
                    "title": safe_title,
                    "text": safe,
                    "hash": digest,
                    "observed": datetime.now(UTC),
                    "a": actor,
                    "sensitivity": sensitivity.value,
                },
            )
            connection.execute(
                sql(
                    "INSERT INTO memory_candidates(id,scope_id,source_id,"
                    "original_text,fact_level,confidence,stability,"
                    "supersedes_memory_id,evidence_meta,created_by) VALUES (:id,"
                    ":s,:source,:text,:level,:conf,:stability,:supersedes,"
                    "CAST(:meta AS jsonb),:a)"
                ),
                {
                    "id": candidate,
                    "s": scope,
                    "source": source,
                    "text": safe,
                    "level": granted.level.value,
                    "conf": granted.confidence,
                    "stability": stability,
                    "supersedes": supersedes,
                    "meta": json.dumps(meta_dict, ensure_ascii=False),
                    "a": actor,
                },
            )
            connection.execute(
                sql(
                    "INSERT INTO candidate_states(id,candidate_id,revision,status,"
                    "text,actor_id,reason_code) VALUES (:id,:c,1,'pending',:text,"
                    ":a,:reason)"
                ),
                {
                    "id": uuid4(),
                    "c": candidate,
                    "text": safe,
                    "a": actor,
                    "reason": review_reason(*originals),
                },
            )
            audit(connection, actor, scope, candidate, "stage")
            approve_new_candidate(engine, connection, actor, scope, candidate, originals=originals)
        connection.execute(
            sql(
                "INSERT INTO proposal_receipts(actor_id,scope_id,request_id,"
                "candidate_id,payload_hash) VALUES (:a,:s,:r,:c,:h)"
            ),
            {**params, "c": candidate, "h": fingerprint},
        )
        return _result(connection, candidate, request_id)
