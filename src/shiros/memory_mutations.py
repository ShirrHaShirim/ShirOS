"""Delegated, audited mutation of existing memory; never approves new memory."""

import asyncio
import json
from contextlib import nullcontext
from typing import Any, cast
from uuid import UUID, uuid4

from sqlalchemy import Connection, Engine, text

from shiros.adapters.database.records import (
    PostgresMemoryRepository,
    lock_writes,
)
from shiros.content_review import local_review, mode
from shiros.content_reviewer import (
    POLICY_VERSION,
    approved_content,
    changed_fields,
    inspect_fields,
    prepare_content,
)
from shiros.core.memory import Memory
from shiros.core.records import PersistenceMetadata
from shiros.core.schemas import Provenance, utc_now
from shiros.evidence_policy import (
    LEVEL_FOR_RANK,
    LOCAL_HUMAN_CEILING,
    NOMINAL,
    Stability,
    label,
    rank_of,
)
from shiros.identity import DatabasePermissions, audit
from shiros.intake import content_hash
from shiros.memory_limits import MAX_MEMORY_CHARS
from shiros.memory_metadata import SourceRecord, details
from shiros.shared_memory import build_shared_memory
from shiros.visibility import memory_visible


def _require(connection: Connection, actor: UUID, scope: UUID, action: str) -> None:
    lock_writes(connection, scope)
    permissions = DatabasePermissions(connection)
    permissions.require(actor, scope, "read")
    if not (permissions.has(actor, scope, action) or permissions.has(actor, scope, "admin")):
        raise PermissionError("permission.denied")


def _result(memory: Memory) -> dict[str, Any]:
    return {
        "memory_id": str(memory.memory_id),
        "revision_id": str(memory.id),
        "revision": memory.revision,
        "edited": True,
        "status": "applied",
    }


def sanitize_metadata(
    engine: Engine,
    connection: Connection,
    title: str | None,
    sources: list[dict[str, Any]] | None,
) -> tuple[str, list[dict[str, Any]]]:
    if title is None or sources is None:
        raise ValueError("memory.invalid_metadata")
    clean_title, _ = prepare_content(title)
    if len(clean_title) > 250:
        raise ValueError("memory.invalid_title")
    if "|" in clean_title:
        parts = [part.strip() for part in clean_title.split("|")]
        if len(parts) != 3 or not all(parts):
            raise ValueError("memory.invalid_title")
        clean_title = "｜".join(parts)
    if len(sources) > 30:
        raise ValueError("memory.too_many_sources")
    safe_sources = []
    for value in sources:
        data = SourceRecord.model_validate(value).model_dump(mode="json")
        for key in ("title", "text", "locator"):
            if data[key]:
                data[key], _ = prepare_content(data[key])
        safe_sources.append(data)
    identifiers = [record["id"] for record in safe_sources if record["id"]]
    if len(set(identifiers)) != len(identifiers):
        raise ValueError("memory.invalid_source_id")
    if len(json.dumps(safe_sources, ensure_ascii=False).encode("utf-8")) > 65536:
        raise ValueError("memory.too_large")
    for record in safe_sources:
        if record["id"] is None:
            record["id"] = str(uuid4())
    return clean_title, safe_sources


def _approved_reuse(value: str, approved: str) -> bool:
    if value == approved:
        return True
    old_lines = {line.strip().lstrip("#>*- ") for line in approved.splitlines()}
    return all(
        not inspect_fields(line) or line.strip().lstrip("#>*- ") in old_lines
        for line in value.splitlines()
        if line.strip()
    )


def _review_fields(body, title, sources, current, old):
    reasons = [] if _approved_reuse(body, current.text) else inspect_fields(body, "body")
    delta = changed_fields(
        {"title": old["title"], "sources": old["source_records"]},
        {"title": title, "sources": sources},
    )
    # Moving an exact approved span into a source is a supported, audited operation.
    for record in delta.get("sources", []):
        if record.get("text") and record["text"] in current.text.splitlines():
            record.pop("text")
    return reasons + inspect_fields(delta)


def _needs_review(body, title, sources, current, old):
    return bool(_review_fields(body, title, sources, current, old))


def apply_revision(
    engine: Engine,
    connection: Connection,
    actor: UUID,
    current: Memory,
    body: str,
    title: str,
    sources: list[dict[str, Any]],
    request_id: UUID,
    digest: str,
    reviewer: UUID,
) -> Memory:
    """Internal transaction-bound apply after editor policy or human approval."""
    services = build_shared_memory(engine, DatabasePermissions(connection))
    safe, sensitivity = prepare_content(body)
    revision = Memory(
        memory_id=current.memory_id,
        entity_id=current.entity_id,
        revision=current.revision + 1,
        supersedes_id=current.id,
        scope_id=current.scope_id,
        provenance=Provenance(
            source_id=current.provenance.source_id,
            observed_at=current.provenance.observed_at,
            created_by=str(actor),
            level=current.provenance.level,
            confidence=current.provenance.confidence,
            verified=False,
        ),
        privacy=PersistenceMetadata(sensitivity=sensitivity, reviewed_by=reviewer),
        domain=current.domain,
        text=safe,
        stability=current.stability,
        superseded_by=current.superseded_by,
        disputed=current.disputed,
    )
    with approved_content():
        asyncio.run(PostgresMemoryRepository(connection).save(revision))
    connection.execute(
        text(
            "INSERT INTO memory_revision_metadata(revision_id,scope_id,title,source_records) "
            "VALUES (:id,:s,:t,CAST(:records AS jsonb))"
        ),
        {
            "id": revision.id,
            "s": current.scope_id,
            "t": title,
            "records": json.dumps(sources, ensure_ascii=True),
        },
    )
    from shiros.operational_logs import register_operational_log

    register_operational_log(connection, current.scope_id, revision, title, sources, actor)
    asyncio.run(services.memory.persist_embedding(connection, revision))
    asyncio.run(services.memory.append_event(connection, revision, "memory.revised"))
    connection.execute(
        text(
            "INSERT INTO memory_receipts(scope_id,actor_id,idempotency_key,input_hash,result_id) "
            "VALUES (:s,:a,:r,:h,:id)"
        ),
        {"s": current.scope_id, "a": actor, "r": request_id, "h": digest, "id": revision.id},
    )
    audit(connection, actor, current.scope_id, current.memory_id, "edit")
    return revision


def _stage_edit(
    connection: Connection,
    actor: UUID,
    current: Memory,
    body: str,
    title: str,
    sources: list[dict[str, Any]],
    request_id: UUID,
    digest: str,
    reason: str = "requires_sensitive_review",
) -> dict[str, Any]:
    source, candidate = uuid4(), uuid4()
    connection.execute(
        text(
            "INSERT INTO review_sources(id,scope_id,kind,origin,title,text,content_hash,"
            "observed_at,"
            "created_by,privacy_state,sensitivity) VALUES (:id,:s,'text','model-proposal',"
            ":t,:body,:h,:observed,:a,'staging_allowed','personal')"
        ),
        {
            "id": source,
            "s": current.scope_id,
            "t": title,
            "body": body,
            "h": content_hash(str(actor) + str(request_id) + digest),
            "observed": utc_now(),
            "a": actor,
        },
    )
    connection.execute(
        text(
            "INSERT INTO memory_candidates(id,scope_id,source_id,original_text,fact_level,"
            "confidence,"
            "created_by,target_memory_id,expected_memory_revision) "
            "VALUES (:id,:s,:source,:body,:level,:confidence,:a,:memory,:revision)"
        ),
        {
            "id": candidate,
            "s": current.scope_id,
            "source": source,
            "body": body,
            "level": current.provenance.level.value,
            "confidence": current.provenance.confidence,
            "a": actor,
            "memory": current.memory_id,
            "revision": current.revision,
        },
    )
    connection.execute(
        text(
            "INSERT INTO candidate_states(id,candidate_id,revision,status,text,actor_id,"
            "reason_code,"
            "proposed_title,proposed_sources) VALUES (:id,:c,1,'pending',:body,:a,"
            ":reason,:t,CAST(:records AS jsonb))"
        ),
        {
            "id": uuid4(),
            "c": candidate,
            "body": body,
            "a": actor,
            "t": title,
            "records": json.dumps(sources, ensure_ascii=True),
            "reason": "requires_sensitive_review",
        },
    )
    connection.execute(
        text(
            "INSERT INTO proposal_receipts(actor_id,scope_id,request_id,candidate_id,payload_hash) "
            "VALUES (:a,:s,:r,:c,:h)"
        ),
        {"a": actor, "s": current.scope_id, "r": request_id, "c": candidate, "h": digest},
    )
    audit(connection, actor, current.scope_id, candidate, "stage")
    return {
        "memory_id": str(current.memory_id),
        "candidate_id": str(candidate),
        "status": "pending",
        "edited": False,
        "review_required": True,
        "review_reason": reason,
    }


def _mutate(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    memory_id: UUID,
    expected_revision: int,
    request_id: UUID,
    *,
    operation: str,
    value: str | None = None,
    title: str | None = None,
    sources: list[dict[str, Any]] | None = None,
    source_text: str | None = None,
    source_title: str | None = None,
    connection: Connection | None = None,
    capture_review: bool = False,
) -> dict[str, Any]:
    if not 1 <= expected_revision <= 2147483647:
        raise ValueError("memory.invalid_input")
    if value is not None and len(value) > MAX_MEMORY_CHARS:
        raise ValueError("memory.too_large")
    with engine.begin() if connection is None else nullcontext(connection) as connection:
        _require(connection, actor, scope, "memory_edit")
        repository = PostgresMemoryRepository(connection)
        current = asyncio.run(repository.get(memory_id))
        if current is None or current.scope_id != scope:
            raise ValueError("memory.not_found")
        if not memory_visible(connection, current.id):
            raise PermissionError("memory.not_visible")
        latest = current
        base = connection.execute(
            text(
                "SELECT id FROM memories WHERE memory_id=:id AND scope_id=:s AND revision=:revision"
            ),
            {"id": memory_id, "s": scope, "revision": expected_revision},
        ).scalar_one_or_none()
        if base is None:
            raise ValueError("memory.revision_conflict")
        stored = asyncio.run(repository.revision(base))
        assert stored is not None
        current = stored
        old = details(connection, current)
        safe_text, _ = prepare_content(current.text if value is None else value)
        if len(safe_text) > MAX_MEMORY_CHARS:
            raise ValueError("memory.too_large")
        safe_title, _ = prepare_content(old["title"] if title is None else title)
        if len(safe_title) > 250:
            raise ValueError("memory.invalid_title")
        # Keep the user-facing convention while normalizing its individual fields.
        if "|" in safe_title:
            parts = [part.strip() for part in safe_title.split("|")]
            if title is not None and (len(parts) != 3 or not all(parts)):
                raise ValueError("memory.invalid_title")
            if len(parts) == 3 and all(parts):
                safe_title = "｜".join(parts)
        selected = old["source_records"] if sources is None else sources
        supplied = [SourceRecord.model_validate(record) for record in selected]
        if len(supplied) > 30:
            raise ValueError("memory.too_many_sources")
        safe_sources = []
        for record in supplied:
            data = record.model_dump(mode="json")
            for key in ("title", "text", "locator"):
                if data[key]:
                    data[key], _ = prepare_content(data[key])
            safe_sources.append(data)
        if source_text is not None:
            snippet, _ = prepare_content(source_text)
            record_title, _ = prepare_content(source_title or "Source")
            # Exact original span avoids guessing which source paragraph should move.
            if source_text not in current.text or current.text.count(source_text) != 1:
                raise ValueError("memory.source_span_not_unique")
            safe_text, _ = prepare_content(current.text.replace(source_text, "", 1))
            safe_sources.append(
                SourceRecord(
                    kind="note",
                    title=record_title,
                    text=snippet,
                ).model_dump(mode="json")
            )
            if len(safe_sources) > 30:
                raise ValueError("memory.too_many_sources")
        if len(json.dumps(safe_sources, ensure_ascii=False).encode("utf-8")) > 65536:
            raise ValueError("memory.too_large")
        # Fingerprint before generating IDs so retries of newly-created references are stable.
        digest = content_hash(
            json.dumps(
                [operation, str(memory_id), expected_revision, safe_text, safe_title, safe_sources],
                ensure_ascii=True,
                sort_keys=True,
            )
        )
        receipt = (
            connection.execute(
                text(
                    "SELECT input_hash, result_id FROM memory_receipts "
                    "WHERE scope_id=:scope AND actor_id=:actor AND idempotency_key=:key"
                ),
                {"scope": scope, "actor": actor, "key": request_id},
            )
            .mappings()
            .first()
        )
        if receipt:
            if receipt["input_hash"] != digest:
                raise ValueError("memory.idempotency_conflict")
            result = asyncio.run(repository.revision(receipt["result_id"]))
            if result is None or not memory_visible(connection, result.id):
                raise PermissionError("memory.not_visible")
            return _result(result)
        pending = (
            connection.execute(
                text(
                    "SELECT c.id,c.target_memory_id,p.payload_hash,s.status,s.memory_revision_id "
                    "FROM proposal_receipts p JOIN memory_candidates c ON c.id=p.candidate_id "
                    "JOIN LATERAL (SELECT status,memory_revision_id FROM candidate_states "
                    "WHERE candidate_id=c.id ORDER BY revision DESC LIMIT 1) s ON true "
                    "WHERE p.actor_id=:a AND p.scope_id=:s AND p.request_id=:r"
                ),
                {"a": actor, "s": scope, "r": request_id},
            )
            .mappings()
            .first()
        )
        if pending:
            if pending["payload_hash"] != digest or pending["target_memory_id"] != memory_id:
                raise ValueError("memory.idempotency_conflict")
            return {
                "memory_id": str(memory_id),
                "candidate_id": str(pending["id"]),
                "status": pending["status"],
                "edited": pending["status"] == "approved",
                "review_required": pending["status"] in ("pending", "edited"),
            }
        if latest.revision != expected_revision:
            raise ValueError("memory.revision_conflict")
        existing_ids = {record["id"] for record in old["source_records"]}
        identifiers = [record["id"] for record in safe_sources if record["id"]]
        if len(set(identifiers)) != len(identifiers) or any(
            identifier not in existing_ids for identifier in identifiers
        ):
            raise ValueError("memory.invalid_source_id")
        for record in safe_sources:
            if record["id"] is None:
                record["id"] = str(uuid4())
        selected_mode = mode(connection, scope, "memory")
        reasons = _review_fields(safe_text, safe_title, safe_sources, current, old)
        verdict = {
            "reviewer": "deterministic",
            "policy": POLICY_VERSION,
            "verdict": "needs_human" if reasons else "approve",
            "reasons": reasons,
        }
        if selected_mode == "off":
            verdict["verdict"] = "approve"
        elif selected_mode == "local_ai":
            verdict = local_review(
                connection,
                {"body": current.text, "title": old["title"], "sources": old["source_records"]},
                {"body": safe_text, "title": safe_title, "sources": safe_sources},
            )
        if verdict["verdict"] != "approve":
            reason = ";".join(f"{r['field']}:{r['rule']}" for r in reasons) or verdict.get(
                "reason_code", "needs_human"
            )
            staged = _stage_edit(
                connection,
                actor,
                current,
                safe_text,
                safe_title,
                safe_sources,
                request_id,
                digest,
                reason=reason,
            )
            subject = UUID(staged["candidate_id"])
        else:
            subject = current.memory_id
        connection.execute(
            text(
                "INSERT INTO content_review_decisions(id,scope_id,subject_id,library,decision) "
                "VALUES (:id,:s,:subject,'memory',CAST(:decision AS jsonb))"
            ),
            {"id": uuid4(), "s": scope, "subject": subject, "decision": json.dumps(verdict)},
        )
        if verdict["verdict"] != "approve":
            return staged
        revision = apply_revision(
            engine,
            connection,
            actor,
            current,
            safe_text,
            safe_title,
            safe_sources,
            request_id,
            digest,
            actor,
        )
        return _result(revision)


def edit_memory(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    memory_id: UUID,
    expected_revision: int,
    value: str,
    request_id: UUID,
    *,
    title: str | None = None,
    connection: Connection | None = None,
    capture_review: bool = False,
) -> dict[str, Any]:
    return _mutate(
        engine,
        actor,
        scope,
        memory_id,
        expected_revision,
        request_id,
        operation="edit",
        value=value,
        title=title,
        connection=connection,
        capture_review=capture_review,
    )


def set_evidence_level(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    memory_id: UUID,
    expected_revision: int,
    target: str,
    *,
    stability: str | None = None,
    reason: str = "",
    confirm: bool = False,
    connection: Connection | None = None,
) -> dict[str, Any]:
    """Delegated, audited re-grade of one existing memory; content is unchanged."""
    if not 1 <= expected_revision <= 2147483647:
        raise ValueError("memory.invalid_input")
    code = target.strip().upper()
    if code not in {f"E{rank}" for rank in range(6)}:
        raise ValueError("evidence.invalid_target")
    if stability is not None and stability not in {
        "permanent",
        "long",
        "phase",
        "transient",
    }:
        raise ValueError("evidence.invalid_stability")
    if len(reason) > 1000:
        raise ValueError("evidence.invalid_reason")
    rank = int(code[1])
    if rank == LOCAL_HUMAN_CEILING and not confirm:
        raise ValueError("evidence.confirmation_required")
    level = LEVEL_FOR_RANK[rank]
    verified = rank == LOCAL_HUMAN_CEILING
    confidence = NOMINAL[level]
    with engine.begin() if connection is None else nullcontext(connection) as connection:
        _require(connection, actor, scope, "memory_edit")
        row = (
            connection.execute(
                text(
                    "SELECT m.id,m.revision,m.text,m.observed_at,"
                    "coalesce(es.stability,m.stability) AS stability,"
                    "coalesce(es.superseded_by,m.superseded_by) AS superseded_by,"
                    "coalesce(es.disputed,m.disputed) AS disputed,"
                    "coalesce(es.fact_level,m.fact_level) AS fact_level,"
                    "coalesce(es.verified,m.verified) AS verified,"
                    "coalesce(md.source_records,'[]'::jsonb) AS source_records "
                    "FROM memories m "
                    "LEFT JOIN memory_revision_metadata md "
                    "ON md.revision_id=m.id AND md.scope_id=m.scope_id "
                    "LEFT JOIN memory_evidence_state es "
                    "ON es.scope_id=m.scope_id AND es.memory_id=m.memory_id "
                    "WHERE m.scope_id=:s AND m.memory_id=:id "
                    "ORDER BY m.revision DESC LIMIT 1"
                ),
                {"s": scope, "id": memory_id},
            )
            .mappings()
            .first()
        )
        if row is None:
            raise ValueError("memory.not_found")
        if not memory_visible(connection, row["id"]):
            raise PermissionError("memory.not_visible")
        if int(row["revision"]) != expected_revision:
            raise ValueError("memory.revision_conflict")
        from shiros.operational_logs import (
            extract_verified_object_refs,
            record_evidence_state,
        )

        refs = extract_verified_object_refs(
            connection,
            scope,
            row["text"],
            list(row["source_records"] or []),
            exclude_memory_id=memory_id,
        )
        kept_stability = cast(Stability, stability or row["stability"])
        previous_level = f"E{rank_of(row['fact_level'], bool(row['verified']))}"
        record_evidence_state(
            connection,
            scope,
            memory_id,
            actor,
            level=level,
            verified=verified,
            confidence=confidence,
            stability=kept_stability,
            superseded_by=row["superseded_by"],
            disputed=bool(row["disputed"]),
            evidence_refs=refs,
            reason=reason.strip() or "mcp_evidence_update",
        )
        audit(connection, actor, scope, memory_id, "edit")
        return {
            "memory_id": str(memory_id),
            "revision": expected_revision,
            "status": "applied",
            "previous_level": previous_level,
            "granted_level": code,
            "verified": verified,
            "stability": kept_stability,
            "evidence": label(
                level,
                verified,
                row["observed_at"],
                kept_stability,
                row["superseded_by"],
            ),
        }


def rename_memory(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    memory_id: UUID,
    expected_revision: int,
    title: str,
    request_id: UUID,
) -> dict[str, Any]:
    return _mutate(
        engine,
        actor,
        scope,
        memory_id,
        expected_revision,
        request_id,
        operation="rename",
        title=title,
    )


def set_memory_sources(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    memory_id: UUID,
    expected_revision: int,
    sources: list[dict[str, Any]],
    request_id: UUID,
) -> dict[str, Any]:
    return _mutate(
        engine,
        actor,
        scope,
        memory_id,
        expected_revision,
        request_id,
        operation="sources",
        sources=sources,
    )


def migrate_memory_sources(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    memory_id: UUID,
    expected_revision: int,
    source_text: str,
    source_title: str,
    request_id: UUID,
) -> dict[str, Any]:
    return _mutate(
        engine,
        actor,
        scope,
        memory_id,
        expected_revision,
        request_id,
        operation="migrate_sources",
        source_text=source_text,
        source_title=source_title,
    )


def delete_memory(
    engine: Engine, actor: UUID, scope: UUID, memory_id: UUID, expected_revision: int
) -> dict[str, Any]:
    """Soft-delete one visible memory by revocation; retained history stays auditable."""
    if not 1 <= expected_revision <= 2147483647:
        raise ValueError("memory.invalid_input")
    with engine.begin() as connection:
        _require(connection, actor, scope, "memory_delete")
        row = (
            connection.execute(
                text(
                    "SELECT id, revision FROM memories WHERE scope_id=:s AND memory_id=:id "
                    "ORDER BY revision DESC LIMIT 1"
                ),
                {"s": scope, "id": memory_id},
            )
            .mappings()
            .first()
        )
        if row is None:
            raise ValueError("memory.not_found")
        if int(row["revision"]) != expected_revision:
            raise ValueError("memory.revision_conflict")
        revoked = connection.scalar(
            text("SELECT 1 FROM revocations WHERE kind='memory' AND target_id=:id"),
            {"id": memory_id},
        )
        if revoked:
            return {
                "memory_id": str(memory_id),
                "deleted": True,
                "already_deleted": True,
                "permanent": False,
            }
        if not memory_visible(connection, row["id"]):
            raise PermissionError("memory.not_visible")
        connection.execute(
            text(
                "INSERT INTO revocations(id,scope_id,target_id,kind,actor_id) "
                "VALUES (:id,:s,:t,'memory',:a) ON CONFLICT(kind,target_id) DO NOTHING"
            ),
            {"id": uuid4(), "s": scope, "t": memory_id, "a": actor},
        )
        audit(connection, actor, scope, memory_id, "revoke")
        return {
            "memory_id": str(memory_id),
            "deleted": True,
            "already_deleted": False,
            "permanent": False,
        }
