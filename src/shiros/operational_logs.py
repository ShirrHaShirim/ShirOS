"""Operational work-report log table, DB-backed evidence resolution and backfill queue.

Batch, import, continuation and maintenance work reports are stored in ``operational_logs``
so they do not pollute ``list_memories``, ``search``, ``context`` or L1/L0 synthesis
fingerprints, while keeping their original immutable ``memories`` revisions and UUIDs
reachable via ``fetch`` and ``add_memory_tags``.
"""

from __future__ import annotations

import json
import re
from typing import Any, Literal
from uuid import UUID, uuid4

from sqlalchemy import Connection, Engine, text

from shiros.adapters.database.records import lock_writes
from shiros.core.memory import Memory
from shiros.core.schemas import EvidenceLevel
from shiros.evidence_policy import (
    LOCAL_HUMAN_CEILING,
    NOMINAL,
    EvidenceInput,
    ResolvedEvidence,
    Stability,
    label,
    parse_ref,
    rank_of,
)
from shiros.identity import DatabasePermissions, audit

LogCategory = Literal[
    "batch_report",
    "import_report",
    "continuation_report",
    "maintenance_report",
    "technical_report",
]

CONTINUATION_TYPES = frozenset({"续作报告", "阶段报告", "阶段记录", "结束检查点", "检查点"})
IMPORT_TYPES = frozenset({"导入报告"})
BATCH_TYPES = frozenset(
    {
        "资料整理与补录",
        "资料补齐记录",
        "整理报告",
        "工作报告索引",
        "工作摘要",
        "交接报告",
        "交接摘要",
    }
)
MAINTENANCE_TYPES = frozenset(
    {
        "接入验收记录",
        "运行事件记录",
        "实测复盘",
        "诊断记录",
        "运维记录",
        "修复与验收记录",
        "配置变更",
        "交付记录",
    }
)
TECHNICAL_TYPES = frozenset({"技术变更"})
TECHNICAL_DOMAINS = frozenset({"ShirOS", "AI与工具"})

E4_NORM_TYPES = frozenset(
    {
        "长期规范",
        "现行规范",
        "现行架构规范",
        "现行界面规范",
        "长期规则",
        "长期原则",
        "原则",
        "工作原则",
        "长期评价原则",
        "格式模板",
        "工作流偏好",
        "设计决议",
        "设计决议补充",
        "长期偏好",
        "个人记录",
        "长期画像",
        "约束与计划",
        "长期规划",
        "版本规划",
        "产品定位",
        "设计意向",
    }
)
PHASE_TYPES = frozenset({"个人记录", "升学状态", "工程进度", "待修复问题及设计提案"})
PERMANENT_NON_REPORT_TYPES = frozenset(
    {
        "对话档案索引",
        "来源记录",
        "历史综述稿",
        "历史记录",
        "历史设置",
        "历史阶段索引",
        "版本比较",
        "版本索引",
        "发展历史",
        "工程经历",
        "创作记录",
        "收藏记录",
        "聆听记录",
    }
)

_UUID_RE = re.compile(
    r"(?<![0-9a-fA-F-])"
    r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
    r"(?![0-9a-fA-F-])"
)


def split_canonical_title(title: str) -> tuple[str, str, str] | None:
    parts = [part.strip() for part in title.replace("｜", "|").split("|")]
    if len(parts) == 3 and all(parts):
        return parts[0], parts[1], parts[2]
    return None


def classify_operational_report(title: str) -> LogCategory | None:
    """Return the operational log category when a title's 3rd segment is a work report."""
    parsed = split_canonical_title(title)
    if parsed is None:
        return None
    domain, theme, kind = parsed
    if kind in CONTINUATION_TYPES:
        return "continuation_report"
    if kind in IMPORT_TYPES:
        return "import_report"
    if kind in BATCH_TYPES:
        return "batch_report"
    if kind in MAINTENANCE_TYPES:
        return "maintenance_report"
    if kind in TECHNICAL_TYPES:
        return "technical_report"
    if kind == "工作报告":
        if domain in TECHNICAL_DOMAINS or theme.lower().startswith("v0."):
            return "technical_report"
        return "batch_report"
    return None


def resolve_evidence(
    connection: Connection,
    scope: UUID,
    claim: EvidenceInput | None,
) -> tuple[ResolvedEvidence, ...]:
    """Resolve evidence references in ``claim`` within ``scope``."""
    if claim is None or not claim.evidence_ids:
        return ()
    results: list[ResolvedEvidence] = []
    for raw in claim.evidence_ids:
        ref = parse_ref(raw)
        if ref.owner == "file":
            row = (
                connection.execute(
                    text(
                        "SELECT f.revision,f.sha256,f.updated_at,coalesce(v.evidence_rank,"
                        "CASE WHEN g.role IN ('owner','reviewer') THEN 3 ELSE 0 END) AS rank "
                        "FROM library_files f LEFT JOIN library_file_versions v ON v.file_id=f.id "
                        "AND v.scope_id=f.scope_id AND v.revision=f.revision "
                        'LEFT JOIN local_grants g ON g.actor_id=f.created_by AND '
                        'g.scope_id=f.scope_id '
                        "WHERE f.id=:id AND f.scope_id=:s"
                    ),
                    {"id": ref.id, "s": scope},
                )
                .mappings()
                .first()
            )
            if row is not None and ref.revision is not None and ref.revision != row["revision"]:
                row = (
                    connection.execute(
                        text(
                            'SELECT v.revision,v.sha256,v.created_at AS '
                            'updated_at,v.evidence_rank AS rank '
                            "FROM library_file_versions v JOIN library_files f ON f.id=v.file_id "
                            'AND f.scope_id=v.scope_id WHERE v.file_id=:id AND '
                            'v.scope_id=:s AND v.revision=:r'
                        ),
                        {"id": ref.id, "s": scope, "r": ref.revision},
                    )
                    .mappings()
                    .first()
                )
            results.append(
                ResolvedEvidence(
                    raw,
                    None if row is None else row["rank"],
                    None if row is None else row["updated_at"].date(),
                    None if row is None else row["revision"],
                    None if row is None else row["sha256"],
                )
            )
        elif ref.owner == "memory":
            row = (
                connection.execute(
                    text(
                        "SELECT coalesce(es.fact_level,m.fact_level) AS fact_level,"
                        "coalesce(es.verified,m.verified) AS verified,m.observed_at "
                        "FROM memories m "
                        "LEFT JOIN memory_evidence_state es "
                        "ON es.scope_id=m.scope_id AND es.memory_id=m.memory_id "
                        "WHERE m.scope_id=:s AND m.memory_id=:id "
                        "AND m.persistence_allowed AND m.confidentiality='standard' "
                        "AND NOT EXISTS (SELECT 1 FROM revocations rv WHERE rv.scope_id=m.scope_id "
                        "AND ((rv.kind='source' AND rv.target_id=m.source_id) "
                        "OR (rv.kind='memory' AND rv.target_id=m.memory_id))) "
                        "AND NOT coalesce((SELECT hidden FROM memory_visibility mv "
                        "WHERE mv.memory_id=m.memory_id AND mv.scope_id=m.scope_id "
                        "ORDER BY mv.id DESC LIMIT 1),false) "
                        "ORDER BY m.revision DESC LIMIT 1"
                    ),
                    {"s": scope, "id": ref.id},
                )
                .mappings()
                .first()
            )
            if row is None:
                results.append(ResolvedEvidence(raw, None))
            else:
                results.append(
                    ResolvedEvidence(
                        raw,
                        rank_of(row["fact_level"], bool(row["verified"])),
                        row["observed_at"].date(),
                    )
                )
        elif ref.owner == "music":
            row = (
                connection.execute(
                    text(
                        "SELECT s.fact_level,s.verified,s.observed_at "
                        "FROM music_objects o "
                        "JOIN music_history h ON h.object_id=o.id AND h.scope_id=o.scope_id "
                        "AND h.revision=o.revision "
                        "JOIN sources s ON s.id=h.source_id AND s.scope_id=h.scope_id "
                        "WHERE o.scope_id=:s AND o.id=:id LIMIT 1"
                    ),
                    {"s": scope, "id": ref.id},
                )
                .mappings()
                .first()
            )
            if row is None:
                results.append(ResolvedEvidence(raw, None))
            else:
                results.append(
                    ResolvedEvidence(
                        raw,
                        max(3, rank_of(row["fact_level"], bool(row["verified"]))),
                        row["observed_at"].date(),
                    )
                )
        else:
            row = (
                connection.execute(
                    text(
                        "SELECT s.fact_level,s.verified,s.observed_at "
                        "FROM art_works w "
                        "JOIN entities e ON e.id=w.id AND e.scope_id=w.scope_id "
                        "JOIN sources s ON s.id=e.source_id AND s.scope_id=e.scope_id "
                        "WHERE w.scope_id=:s AND w.id=:id LIMIT 1"
                    ),
                    {"s": scope, "id": ref.id},
                )
                .mappings()
                .first()
            )
            if row is None:
                results.append(ResolvedEvidence(raw, None))
            else:
                results.append(
                    ResolvedEvidence(
                        raw,
                        max(3, rank_of(row["fact_level"], bool(row["verified"]))),
                        row["observed_at"].date(),
                    )
                )
    return tuple(results)


def extract_verified_object_refs(
    connection: Connection,
    scope: UUID,
    text_value: str,
    source_records: list[dict[str, Any]] | None = None,
    *,
    exclude_memory_id: UUID | None = None,
) -> list[str]:
    """Find UUIDs in text/source_records that resolve to real music, art or memory objects."""
    blobs = [text_value]
    for rec in source_records or []:
        if isinstance(rec, dict):
            blobs.append(str(rec.get("text") or ""))
            blobs.append(str(rec.get("locator") or ""))
    candidates: list[UUID] = []
    seen: set[UUID] = set()
    for match in _UUID_RE.findall("\n".join(blobs)):
        try:
            uid = UUID(match)
        except ValueError:
            continue
        if uid == exclude_memory_id or uid in seen:
            continue
        seen.add(uid)
        candidates.append(uid)
        if len(candidates) >= 60:
            break
    if not candidates:
        return []
    music_ids: set[UUID] = set(
        connection.execute(
            text("SELECT id FROM music_objects WHERE scope_id=:s AND id=ANY(CAST(:ids AS uuid[]))"),
            {"s": scope, "ids": candidates},
        )
        .scalars()
        .all()
    )
    art_rows = {
        row["id"]: row["domain"]
        for row in connection.execute(
            text(
                "SELECT id,domain FROM art_works WHERE scope_id=:s AND id=ANY(CAST(:ids AS uuid[]))"
            ),
            {"s": scope, "ids": candidates},
        ).mappings()
    }
    memory_ids: set[UUID] = set(
        connection.execute(
            text(
                "SELECT DISTINCT memory_id FROM memories "
                "WHERE scope_id=:s AND memory_id=ANY(CAST(:ids AS uuid[]))"
            ),
            {"s": scope, "ids": candidates},
        )
        .scalars()
        .all()
    )
    refs: list[str] = []
    for uid in candidates:
        if uid in music_ids:
            refs.append(f"shiros://music/{uid}")
        elif uid in art_rows:
            refs.append(f"shiros://art/{art_rows[uid]}/{uid}")
        elif uid in memory_ids:
            refs.append(f"shiros://memory/{uid}")
        if len(refs) >= 20:
            break
    return refs


def record_evidence_state(
    connection: Connection,
    scope: UUID,
    memory_id: UUID,
    actor: UUID,
    *,
    level: EvidenceLevel,
    verified: bool,
    confidence: float,
    stability: Stability = "long",
    superseded_by: UUID | None = None,
    disputed: bool = False,
    evidence_refs: list[str] | None = None,
    reason: str = "",
) -> None:
    """Upsert effective evidence state and append an immutable audit event."""
    refs_json = json.dumps(list(evidence_refs or []), ensure_ascii=True)
    params = {
        "s": scope,
        "m": memory_id,
        "level": level.value,
        "verified": verified,
        "confidence": confidence,
        "stability": stability,
        "sup": superseded_by,
        "disputed": disputed,
        "refs": refs_json,
        "a": actor,
        "reason": reason,
    }
    connection.execute(
        text(
            "INSERT INTO memory_evidence_state("
            "scope_id,memory_id,fact_level,verified,confidence,stability,"
            "superseded_by,disputed,evidence_refs,updated_by,updated_at) "
            "VALUES (:s,:m,:level,:verified,:confidence,:stability,:sup,:disputed,"
            "CAST(:refs AS jsonb),:a,now()) "
            "ON CONFLICT(scope_id,memory_id) DO UPDATE SET "
            "fact_level=EXCLUDED.fact_level,verified=EXCLUDED.verified,"
            "confidence=EXCLUDED.confidence,stability=EXCLUDED.stability,"
            "superseded_by=EXCLUDED.superseded_by,disputed=EXCLUDED.disputed,"
            "evidence_refs=EXCLUDED.evidence_refs,updated_by=EXCLUDED.updated_by,"
            "updated_at=now()"
        ),
        params,
    )
    connection.execute(
        text(
            "INSERT INTO memory_evidence_events("
            "scope_id,memory_id,fact_level,verified,confidence,stability,"
            "superseded_by,disputed,evidence_refs,reason,actor_id) "
            "VALUES (:s,:m,:level,:verified,:confidence,:stability,:sup,:disputed,"
            "CAST(:refs AS jsonb),:reason,:a)"
        ),
        params,
    )


def mark_superseded(
    connection: Connection,
    scope: UUID,
    target_memory_id: UUID,
    by_memory_id: UUID,
    actor: UUID,
) -> None:
    if target_memory_id == by_memory_id:
        raise ValueError("evidence.self_supersede")
    row = (
        connection.execute(
            text(
                "SELECT coalesce(es.fact_level,m.fact_level) AS fact_level,"
                "coalesce(es.verified,m.verified) AS verified,"
                "coalesce(es.confidence,m.confidence) AS confidence,"
                "coalesce(es.stability,m.stability) AS stability,"
                "coalesce(es.disputed,m.disputed) AS disputed,"
                "coalesce(es.evidence_refs,'[]'::jsonb) AS evidence_refs "
                "FROM memories m "
                "LEFT JOIN memory_evidence_state es "
                "ON es.scope_id=m.scope_id AND es.memory_id=m.memory_id "
                "WHERE m.scope_id=:s AND m.memory_id=:id "
                "ORDER BY m.revision DESC LIMIT 1"
            ),
            {"s": scope, "id": target_memory_id},
        )
        .mappings()
        .first()
    )
    if row is None:
        raise ValueError("evidence.supersede_target_not_found")
    record_evidence_state(
        connection,
        scope,
        target_memory_id,
        actor,
        level=EvidenceLevel(row["fact_level"]),
        verified=bool(row["verified"]),
        confidence=float(row["confidence"]),
        stability=row["stability"],
        superseded_by=by_memory_id,
        disputed=bool(row["disputed"]),
        evidence_refs=list(row["evidence_refs"] or []),
        reason=f"superseded_by:{by_memory_id}",
    )


def register_operational_log(
    connection: Connection,
    scope: UUID,
    memory: Memory,
    title: str,
    source_records: list[dict[str, Any]] | None,
    actor: UUID,
    *,
    category: LogCategory | None = None,
) -> dict[str, Any] | None:
    """Route an operational work report into ``operational_logs``."""
    resolved_category = category or classify_operational_report(title)
    if resolved_category is None:
        return None
    refs = extract_verified_object_refs(
        connection,
        scope,
        memory.text,
        source_records,
        exclude_memory_id=memory.memory_id,
    )
    level = memory.provenance.level
    verified = memory.provenance.verified
    if level == EvidenceLevel.MODEL_GUESS:
        level = EvidenceLevel.DERIVED_FACT if refs else EvidenceLevel.INFERENCE
    confidence = NOMINAL[level]
    record_evidence_state(
        connection,
        scope,
        memory.memory_id,
        actor,
        level=level,
        verified=verified,
        confidence=confidence,
        stability="permanent",
        evidence_refs=refs,
        reason=f"operational_log:{resolved_category}",
    )
    log_id = uuid4()
    records_json = json.dumps(list(source_records or []), ensure_ascii=False)
    refs_json = json.dumps(refs, ensure_ascii=True)
    row = (
        connection.execute(
            text(
                "INSERT INTO operational_logs("
                "id,scope_id,memory_id,revision_id,source_id,domain,category,title,text,"
                "source_records,evidence_refs,fact_level,verified,confidence,stability,"
                "observed_at,created_by) "
                "VALUES (:id,:s,:m,:rev,:src,:domain,:cat,:title,:text,"
                "CAST(:records AS jsonb),CAST(:refs AS jsonb),:level,:verified,:conf,"
                "'permanent',:obs,:a) "
                "ON CONFLICT(scope_id,memory_id) DO UPDATE SET "
                "revision_id=EXCLUDED.revision_id,category=EXCLUDED.category,"
                "title=EXCLUDED.title,text=EXCLUDED.text,"
                "source_records=EXCLUDED.source_records,evidence_refs=EXCLUDED.evidence_refs,"
                "fact_level=EXCLUDED.fact_level,verified=EXCLUDED.verified,"
                "confidence=EXCLUDED.confidence "
                "RETURNING id"
            ),
            {
                "id": log_id,
                "s": scope,
                "m": memory.memory_id,
                "rev": memory.id,
                "src": memory.provenance.source_id,
                "domain": memory.domain,
                "cat": resolved_category,
                "title": title,
                "text": memory.text,
                "records": records_json,
                "refs": refs_json,
                "level": level.value,
                "verified": verified,
                "conf": confidence,
                "obs": memory.provenance.observed_at,
                "a": actor,
            },
        )
        .mappings()
        .one()
    )
    connection.execute(
        text(
            "INSERT INTO operational_log_events(log_id,scope_id,action,restored,actor_id) "
            "VALUES (:id,:s,'archive_from_memory',false,:a)"
        ),
        {"id": row["id"], "s": scope, "a": actor},
    )
    return {
        "log_id": str(row["id"]),
        "memory_id": str(memory.memory_id),
        "category": resolved_category,
        "granted_level": f"E{rank_of(level, verified)}",
        "evidence_refs": refs,
    }


def finalize_new_memory(
    connection: Connection,
    scope: UUID,
    actor: UUID,
    memory: Memory,
    candidate_row: dict[str, Any],
    title: str,
) -> Memory:
    """Attach E4 quote records, supersession links and operational-log routing on approval."""
    from shiros.adapters.database.records import memory_row_data
    from shiros.memory_metadata import store_initial_canonical_title

    meta = dict(candidate_row.get("evidence_meta") or {})
    quote = meta.get("quote_record")
    records = [quote] if isinstance(quote, dict) else []
    store_initial_canonical_title(connection, memory, title, source_records=records)
    refs = list(meta.get("evidence_ids") or [])
    if refs:
        record_evidence_state(
            connection,
            scope,
            memory.memory_id,
            actor,
            level=memory.provenance.level,
            verified=memory.provenance.verified,
            confidence=memory.provenance.confidence,
            stability=memory.stability,
            evidence_refs=refs,
            reason="proposal_evidence",
        )
    superseded_target = candidate_row.get("supersedes_memory_id")
    if superseded_target is not None:
        mark_superseded(connection, scope, superseded_target, memory.memory_id, actor)
    logged = register_operational_log(connection, scope, memory, title, records, actor)
    if logged is not None or refs:
        row = (
            connection.execute(
                text("SELECT * FROM memories WHERE id=:id"),
                {"id": memory.id},
            )
            .mappings()
            .first()
        )
        if row:
            return Memory.model_validate(memory_row_data(connection, dict(row)))
    return memory


def suggest_backfill(
    title: str,
    text_value: str,
    verified_refs: list[str],
    has_conversation_source: bool = False,
) -> dict[str, Any]:
    """Generate a non-binding backfill suggestion for an existing E0 memory."""
    parsed = split_canonical_title(title)
    domain, _, kind = parsed if parsed else ("", "", "")
    stability: Stability = "long"
    if kind in PHASE_TYPES:
        stability = "phase"
    elif kind in PERMANENT_NON_REPORT_TYPES:
        stability = "permanent"

    if kind in E4_NORM_TYPES or (
        domain == "个人画像"
        and any(token in text_value for token in ("明确说明", "明确提供", "要求记住", "本人"))
    ):
        return {
            "suggested_code": "E4",
            "suggested_level": EvidenceLevel.EXPLICIT_STATEMENT.value,
            "suggested_stability": stability,
            "reason": "owner_norm_or_statement",
        }
    if kind in ("对话档案索引", "来源记录") or has_conversation_source:
        return {
            "suggested_code": "E3",
            "suggested_level": EvidenceLevel.DERIVED_FACT.value,
            "suggested_stability": "permanent",
            "reason": "archived_source_index",
        }
    if verified_refs:
        return {
            "suggested_code": "E3",
            "suggested_level": EvidenceLevel.DERIVED_FACT.value,
            "suggested_stability": stability,
            "reason": "verified_object_references",
        }
    return {
        "suggested_code": "E1",
        "suggested_level": EvidenceLevel.INFERENCE.value,
        "suggested_stability": stability,
        "reason": "synthesized_memory",
    }


def list_operational_logs(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    *,
    category: str | None = None,
    query: str | None = None,
    offset: int = 0,
    limit: int = 50,
    mode: Literal["light", "medium", "deep"] | None = None,
) -> dict[str, Any]:
    if offset < 0 or not 1 <= limit <= 100:
        raise ValueError("request.invalid")
    with engine.connect() as connection:
        DatabasePermissions(connection).require(actor, scope, "read")
        where = [
            "ol.scope_id=:s",
            "NOT coalesce((SELECT restored FROM operational_log_events ole "
            "WHERE ole.log_id=ol.id ORDER BY ole.id DESC LIMIT 1),false)",
        ]
        params: dict[str, Any] = {"s": scope, "offset": offset, "limit": limit}
        if category:
            where.append("ol.category=:cat")
            params["cat"] = category
        search_info = None
        total = None
        order = "ol.observed_at DESC,ol.id"
        if mode is not None and query and query.strip():
            from shiros.archive_search import ranked_page
            from shiros.visibility import visible_memory

            where.append(
                "EXISTS (SELECT 1 FROM memories m JOIN sources s ON s.id=m.source_id "
                "AND s.scope_id=m.scope_id WHERE m.scope_id=ol.scope_id "
                "AND m.id=ol.revision_id AND m.memory_id=ol.memory_id AND m.persistence_allowed "
                "AND m.confidentiality='standard' AND s.persistence_allowed "
                "AND s.confidentiality='standard' AND " + visible_memory(include_operational=True)
                + " AND NOT EXISTS (SELECT 1 FROM memories n WHERE n.supersedes_id=m.id))"
            )
            projection = (
                "SELECT ol.id,ol.revision_id AS edition,ol.title,ol.text AS body,ol.observed_at "
                "FROM operational_logs ol WHERE " + " AND ".join(where)
            )
            ids, total, search_info = ranked_page(
                connection, actor, scope, query.strip(), mode, projection, "observed_at DESC,id",
                params, offset, limit,
            )
            params.update(ranked_ids=ids, offset=0)
            where.append("ol.id=ANY(CAST(:ranked_ids AS uuid[]))")
            order = "array_position(CAST(:ranked_ids AS uuid[]),ol.id)"
        elif query and query.strip():
            where.append("position(lower(:q) in lower(ol.title || ' ' || ol.text)) > 0")
            params["q"] = query.strip()
        condition = " AND ".join(where)
        if total is None:
            total = int(
                connection.scalar(
                    text(f"SELECT count(*) FROM operational_logs ol WHERE {condition}"),
                    params,
                )
                or 0
            )
        rows = (
            connection.execute(
                text(
                    "SELECT ol.* FROM operational_logs ol "
                    f"WHERE {condition} ORDER BY {order} "
                    "LIMIT :limit OFFSET :offset"
                ),
                params,
            )
            .mappings()
            .all()
        )
        items = [
            {
                "id": str(r["id"]),
                "memory_id": str(r["memory_id"]) if r["memory_id"] else None,
                "category": r["category"],
                "title": r["title"],
                "text": r["text"][:400],
                "truncated": len(r["text"]) > 400,
                "observed_at": r["observed_at"].isoformat(),
                "evidence_refs": list(r["evidence_refs"] or []),
                "evidence": label(
                    r["fact_level"],
                    bool(r["verified"]),
                    r["observed_at"],
                    r["stability"],
                ),
            }
            for r in rows
        ]
        return {"items": items, "total": total, "offset": offset, "limit": limit,
                **({"search": search_info} if search_info is not None else {})}


def backfill_queue(engine: Engine, actor: UUID, scope: UUID) -> dict[str, Any]:
    """List active non-report memories still at E0 (model_guess) with grouped suggestions."""
    from shiros.visibility import visible_memory

    with engine.connect() as connection:
        DatabasePermissions(connection).require(actor, scope, "read")
        rows = (
            connection.execute(
                text(
                    "SELECT m.id,m.memory_id,m.text,m.observed_at,"
                    "coalesce(es.fact_level,m.fact_level) AS fact_level,"
                    "coalesce(es.verified,m.verified) AS verified,"
                    "coalesce(es.stability,m.stability) AS stability,"
                    "coalesce(md.title,s.title,'') AS title,"
                    "coalesce(md.source_records,'[]'::jsonb) AS source_records "
                    "FROM memories m "
                    "JOIN sources s ON s.id=m.source_id AND s.scope_id=m.scope_id "
                    "LEFT JOIN memory_revision_metadata md ON md.revision_id=m.id "
                    "AND md.scope_id=m.scope_id "
                    "LEFT JOIN memory_evidence_state es ON es.scope_id=m.scope_id "
                    "AND es.memory_id=m.memory_id "
                    "WHERE m.scope_id=:s AND m.persistence_allowed "
                    "AND m.confidentiality='standard' "
                    "AND NOT EXISTS (SELECT 1 FROM memories n WHERE n.supersedes_id=m.id) "
                    "AND " + visible_memory() + " "
                    "ORDER BY m.observed_at DESC, m.memory_id"
                ),
                {"s": scope},
            )
            .mappings()
            .all()
        )
        items: list[dict[str, Any]] = []
        for r in rows:
            if r["fact_level"] != EvidenceLevel.MODEL_GUESS.value:
                continue
            records = list(r["source_records"] or [])
            refs = extract_verified_object_refs(
                connection,
                scope,
                r["text"],
                records,
                exclude_memory_id=r["memory_id"],
            )
            has_conv = any(isinstance(x, dict) and x.get("kind") == "conversation" for x in records)
            suggestion = suggest_backfill(r["title"], r["text"], refs, has_conv)
            items.append(
                {
                    "memory_id": str(r["memory_id"]),
                    "title": r["title"],
                    "text_preview": r["text"][:240],
                    "observed_at": r["observed_at"].isoformat(),
                    "verified_refs": refs,
                    **suggestion,
                }
            )
        return {"items": items, "total": len(items)}


def apply_local_evidence_decision(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    memory_ids: list[UUID],
    *,
    target_code: Literal["E1", "E2", "E3", "E4", "E5"],
    stability: Stability | None = None,
    reason: str = "workbench_confirmation",
) -> dict[str, Any]:
    """Local owner/reviewer confirmation of evidence levels (including E5 verified fact)."""
    if not memory_ids or len(memory_ids) > 200:
        raise ValueError("evidence.invalid_batch")
    rank = int(target_code[1])
    verified = rank == LOCAL_HUMAN_CEILING
    level = {
        5: EvidenceLevel.FACT,
        4: EvidenceLevel.EXPLICIT_STATEMENT,
        3: EvidenceLevel.DERIVED_FACT,
        2: EvidenceLevel.PATTERN,
        1: EvidenceLevel.INFERENCE,
    }[rank]
    confidence = NOMINAL[level]
    with engine.begin() as connection:
        lock_writes(connection, scope)
        permissions = DatabasePermissions(connection)
        if not (permissions.has(actor, scope, "review") or permissions.has(actor, scope, "admin")):
            raise PermissionError("permission.denied")
        updated: list[str] = []
        for mid in dict.fromkeys(memory_ids):
            row = (
                connection.execute(
                    text(
                        "SELECT m.text,coalesce(es.stability,m.stability) AS stability,"
                        "coalesce(es.superseded_by,m.superseded_by) AS superseded_by,"
                        "coalesce(es.disputed,m.disputed) AS disputed,"
                        "coalesce(md.source_records,'[]'::jsonb) AS source_records "
                        "FROM memories m "
                        "LEFT JOIN memory_revision_metadata md ON md.revision_id=m.id "
                        "AND md.scope_id=m.scope_id "
                        "LEFT JOIN memory_evidence_state es ON es.scope_id=m.scope_id "
                        "AND es.memory_id=m.memory_id "
                        "WHERE m.scope_id=:s AND m.memory_id=:id "
                        "ORDER BY m.revision DESC LIMIT 1"
                    ),
                    {"s": scope, "id": mid},
                )
                .mappings()
                .first()
            )
            if row is None:
                raise ValueError("memory.not_found")
            refs = extract_verified_object_refs(
                connection,
                scope,
                row["text"],
                list(row["source_records"] or []),
                exclude_memory_id=mid,
            )
            record_evidence_state(
                connection,
                scope,
                mid,
                actor,
                level=level,
                verified=verified,
                confidence=confidence,
                stability=stability or row["stability"],
                superseded_by=row["superseded_by"],
                disputed=bool(row["disputed"]),
                evidence_refs=refs,
                reason=reason,
            )
            audit(connection, actor, scope, mid, "approve")
            updated.append(str(mid))
        return {
            "updated": updated,
            "count": len(updated),
            "granted_level": target_code,
            "verified": verified,
        }


def migrate_existing_operational_reports(connection: Connection) -> dict[str, int]:
    """Idempotently archive existing operational work reports into operational_logs."""
    from shiros.adapters.database.records import row_data

    rows = (
        connection.execute(
            text(
                "SELECT m.*, coalesce(md.title,s.title,'') AS title,"
                "coalesce(md.source_records,'[]'::jsonb) AS source_records "
                "FROM memories m "
                "JOIN sources s ON s.id=m.source_id AND s.scope_id=m.scope_id "
                "LEFT JOIN memory_revision_metadata md ON md.revision_id=m.id "
                "AND md.scope_id=m.scope_id "
                "WHERE m.persistence_allowed AND m.confidentiality='standard' "
                "AND NOT EXISTS (SELECT 1 FROM memories n WHERE n.supersedes_id=m.id) "
                "AND NOT EXISTS (SELECT 1 FROM revocations rv WHERE rv.scope_id=m.scope_id "
                "AND ((rv.kind='source' AND rv.target_id=m.source_id) "
                "OR (rv.kind='memory' AND rv.target_id=m.memory_id))) "
                "AND NOT coalesce((SELECT hidden FROM memory_visibility mv "
                "WHERE mv.memory_id=m.memory_id AND mv.scope_id=m.scope_id "
                "ORDER BY mv.id DESC LIMIT 1),false) "
                "AND NOT EXISTS (SELECT 1 FROM operational_logs ol "
                "WHERE ol.scope_id=m.scope_id AND ol.memory_id=m.memory_id) "
                "ORDER BY m.observed_at ASC, m.memory_id"
            )
        )
        .mappings()
        .all()
    )
    counts: dict[str, int] = {"total": 0, "E3": 0, "E1": 0}
    for row in rows:
        data = dict(row)
        title = str(data.pop("title") or "")
        records = list(data.pop("source_records") or [])
        category = classify_operational_report(title)
        if category is None:
            continue
        memory = Memory.model_validate(row_data(data))
        result = register_operational_log(
            connection,
            row["scope_id"],
            memory,
            title,
            records,
            row["created_by"],
            category=category,
        )
        if result is not None:
            counts["total"] += 1
            code = str(result["granted_level"])
            counts[code] = counts.get(code, 0) + 1
            counts[category] = counts.get(category, 0) + 1
    return counts
