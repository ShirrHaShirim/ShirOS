"""Server-owned ordinary-content policy; not a semantic privacy guarantee."""

import asyncio
import json
import unicodedata
from uuid import UUID, uuid4

from sqlalchemy import Connection, Engine, text

from shiros.content_review import local_review, mode
from shiros.content_reviewer import (
    POLICY_VERSION,
    approved_content,
    inspect_fields,
)
from shiros.core.ingestion import MemoryWrite
from shiros.core.permissions import ExplicitGrantPermissions
from shiros.identity import DatabasePermissions, audit
from shiros.operational_logs import finalize_new_memory
from shiros.shared_memory import build_shared_memory
from shiros.text_processing import CPU_TEXT_CHARS, cpu_task, normalized, remember, text_processing

POLICY_PRINCIPAL = "system:auto-review:owner-privacy-v2"


@text_processing
def review_reason(*values: str) -> str:
    for value in dict.fromkeys(values):
        reason = _cached_review(value)
        if reason != "auto_approve_ordinary_v1":
            return reason
    return "auto_approve_ordinary_v1"


def _cached_review(value: str) -> str:
    reason: str = remember(
        ("review_reason", value),
        lambda: (
            cpu_task(_review_value, value) if len(value) >= CPU_TEXT_CHARS else _review_value(value)
        ),
    )
    return reason


@text_processing
def _review_value(value: str) -> str:
    """Classify originals before redaction; callers cannot supply this decision."""
    for content in dict.fromkeys((value, normalized(value))):
        try:
            reasons = inspect_fields(content)
        except PermissionError:
            return "blocked_privacy"
        if reasons:
            return "requires_sensitive_review"
        if not content.isascii() and any(
            unicodedata.category(char) in {"Cf", "Co", "Cs"} for char in content
        ):
            return "requires_uncertain_review"

    return "auto_approve_ordinary_v1"


@text_processing
def approve_new_candidate(
    engine: Engine,
    connection: Connection,
    actor: UUID,
    scope: UUID,
    candidate: UUID,
    *,
    originals: tuple[str, ...],
) -> None:
    """Only called in the transaction that just created a pending candidate."""
    permissions = DatabasePermissions(connection)
    if not (
        permissions.has(actor, scope, "propose")
        or (permissions.has(actor, scope, "write") and permissions.has(actor, scope, "review"))
    ):
        raise PermissionError("permission.denied")
    row = (
        connection.execute(
            text(
                "SELECT c.*,r.title,r.text AS source_text,r.observed_at,s.revision,s.status "
                "FROM memory_candidates c JOIN review_sources r ON r.id=c.source_id "
                "JOIN LATERAL (SELECT revision,status FROM candidate_states "
                "WHERE candidate_id=c.id "
                "ORDER BY revision DESC LIMIT 1) s ON true WHERE c.id=:c AND c.scope_id=:s"
            ),
            {"c": candidate, "s": scope},
        )
        .mappings()
        .one()
    )
    reason = review_reason(*originals, row["title"], row["source_text"], row["original_text"])
    selected = mode(connection, scope, "memory")
    decision = {
        "reviewer": "deterministic",
        "policy": POLICY_VERSION,
        "verdict": "approve" if reason == "auto_approve_ordinary_v1" else "needs_human",
        "reason_code": reason,
        "reasons": inspect_fields({"title": row["title"], "body": row["original_text"]}),
    }
    if selected == "off":
        decision.update(verdict="approve", reason_code="library_review_off")
    elif selected == "local_ai":
        decision = local_review(
            connection, {}, {"title": row["title"], "body": row["original_text"]}
        )
    connection.execute(
        text(
            "INSERT INTO content_review_decisions(id,scope_id,subject_id,library,decision) "
            "VALUES (:id,:s,:c,'memory',CAST(:decision AS jsonb))"
        ),
        {"id": uuid4(), "s": scope, "c": candidate, "decision": json.dumps(decision)},
    )
    if decision["verdict"] != "approve":
        return
    reason = (
        "library_review_off"
        if selected == "off"
        else ("local_ai_ordinary_v2" if selected == "local_ai" else reason)
    )
    if row["status"] != "pending" or row["revision"] != 1 or row["created_by"] != actor:
        raise ValueError("candidate.auto_review_invalid")
    reviewer: UUID = connection.execute(
        text(
            "INSERT INTO local_identities(id,principal) VALUES (:id,:p) "
            "ON CONFLICT(principal) DO UPDATE SET principal=EXCLUDED.principal RETURNING id"
        ),
        {"id": uuid4(), "p": POLICY_PRINCIPAL},
    ).scalar_one()
    # These two ephemeral grants are scoped to this service instance, never persisted.
    services = build_shared_memory(
        engine,
        ExplicitGrantPermissions(
            frozenset(
                {
                    (actor, "persist", scope),
                    (reviewer, "review", scope),
                }
            )
        ),
    )
    request = MemoryWrite(
        scope_id=scope,
        idempotency_key=candidate,
        source_kind="note",
        source_title=row["title"],
        source_text=row["source_text"],
        text=row["original_text"],
        entity_title=row["title"],
        observed_at=row["observed_at"],
        confidence=row["confidence"],
        level=row["fact_level"],
        stability=row["stability"],
    )
    with approved_content():
        approval = services.reviews.approve(reviewer, actor, request)
        memory = asyncio.run(services.memory._ingest(actor, request, approval, connection))
    memory = finalize_new_memory(connection, scope, actor, memory, dict(row), row["title"])
    connection.execute(
        text("INSERT INTO review_source_links VALUES (:intake,:source) ON CONFLICT DO NOTHING"),
        {"intake": row["source_id"], "source": memory.provenance.source_id},
    )
    connection.execute(
        text(
            "INSERT INTO candidate_states(id,candidate_id,revision,status,text,actor_id,"
            "reason_code,memory_revision_id) VALUES (:id,:c,2,'approved',:t,:a,:reason,:m)"
        ),
        {
            "id": uuid4(),
            "c": candidate,
            "t": row["original_text"],
            "a": reviewer,
            "reason": reason,
            "m": memory.id,
        },
    )
    audit(connection, reviewer, scope, candidate, "approve")
