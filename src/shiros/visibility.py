"""SQL policy shared by every normal memory retrieval and derivation path."""

from uuid import UUID

from sqlalchemy import Connection, text

_ARCHIVE_SUFFIXES = {
    "diary": "日记",
    "ai_diary": "AI日记",
    "person_note": "人物档案",
    "conversation": "对话档案索引|对话归档|完整对话|对话记录",
}


def effective_title(alias: str = "m") -> str:
    if alias not in ("m", "memories"):
        raise ValueError("visibility.invalid_alias")
    return (
        f"COALESCE((SELECT md.title FROM memory_revision_metadata md "
        f"WHERE md.revision_id={alias}.id AND md.scope_id={alias}.scope_id),"
        f"(SELECT s.title FROM sources s WHERE s.id={alias}.source_id "
        f"AND s.scope_id={alias}.scope_id),'')"
    )


def archive_kind(alias: str = "m") -> str:
    title = effective_title(alias)
    branches = " ".join(
        f"WHEN {title} ~ '[|｜]({suffixes})$' THEN '{kind}'"
        for kind, suffixes in _ARCHIVE_SUFFIXES.items()
    )
    return f"CASE {branches} ELSE '' END"


def visible_memory(
    alias: str = "m",
    *,
    include_operational: bool = False,
    include_superseded: bool = False,
    include_archives: bool = False,
) -> str:
    if alias not in ("m", "memories"):
        raise ValueError("visibility.invalid_alias")
    clause = (
        f"NOT EXISTS (SELECT 1 FROM revocations rv WHERE rv.scope_id={alias}.scope_id "
        f"AND ((rv.kind='source' AND rv.target_id={alias}.source_id) "
        f"OR (rv.kind='memory' AND rv.target_id={alias}.memory_id))) "
        f"AND NOT coalesce((SELECT hidden FROM memory_visibility mv "
        f"WHERE mv.memory_id={alias}.memory_id AND mv.scope_id={alias}.scope_id "
        "ORDER BY mv.id DESC LIMIT 1),false) "
        f"AND NOT EXISTS (SELECT 1 FROM capture_merged_memories cm "
        "JOIN capture_entries ce ON ce.id=cm.entry_id "
        f"WHERE cm.memory_id={alias}.memory_id AND (ce.memory_id IS NOT NULL "
        "OR EXISTS (SELECT 1 FROM candidate_states cs WHERE cs.candidate_id=ce.candidate_id "
        "AND cs.status='approved')))"
    )
    if not include_operational:
        # Keep this an indexed lookup for the current memory. Pulling it into
        # an anti-join can rescan all logs and their event histories per row.
        clause += (
            f" AND NOT EXISTS (SELECT 1 FROM operational_logs ol "
            f"WHERE ol.scope_id={alias}.scope_id AND ol.memory_id={alias}.memory_id "
            "AND NOT coalesce((SELECT restored FROM operational_log_events ole "
            "WHERE ole.log_id=ol.id ORDER BY ole.id DESC LIMIT 1),false) OFFSET 0)"
        )
    if not include_archives and not include_operational:
        suffixes = "|".join(_ARCHIVE_SUFFIXES.values())
        clause += f" AND {effective_title(alias)} !~ '[|｜]({suffixes})$'"
    if not include_superseded:
        clause += (
            f" AND coalesce((SELECT es.superseded_by FROM memory_evidence_state es "
            f"WHERE es.scope_id={alias}.scope_id AND es.memory_id={alias}.memory_id),"
            f"{alias}.superseded_by) IS NULL"
        )
    return clause


def memory_visible(connection: Connection, revision_id: UUID) -> bool:
    return bool(
        connection.execute(
            text(
                "SELECT 1 FROM memories m WHERE m.id=:id AND "
                + visible_memory(include_operational=True, include_superseded=True)
            ),
            {"id": revision_id},
        ).first()
    )
