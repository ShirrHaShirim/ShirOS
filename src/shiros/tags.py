"""Scoped organization metadata; tags never promote draft text into facts."""

import re
import unicodedata
from typing import Any, Literal
from uuid import UUID, uuid4

from sqlalchemy import Connection, Engine, text

from shiros.adapters.database.records import lock_writes, memory_row_data, row_data
from shiros.core.memory import Memory
from shiros.core.privacy import PrivacyInput, RuleBasedPrivacyPolicy
from shiros.evidence_policy import label
from shiros.identity import DatabasePermissions
from shiros.memory_metadata import details
from shiros.visibility import archive_kind, effective_title, visible_memory


def _name(value: str) -> str:
    value = unicodedata.normalize("NFKC", value).strip()
    if not 1 <= len(value) <= 64 or any(unicodedata.category(c).startswith("C") for c in value):
        raise ValueError("tag.invalid_name")
    decision = RuleBasedPrivacyPolicy().evaluate(PrivacyInput(text=value, reviewed=True))
    if not decision.persistence_allowed or decision.safe_text != value:
        raise PermissionError("privacy.unsafe_tag")
    return value


def _write(connection: Connection, actor: UUID, scope: UUID, additive: bool) -> None:
    lock_writes(connection, scope)
    permissions = DatabasePermissions(connection)
    permissions.require(actor, scope, "read")
    if not permissions.has(actor, scope, "review") and not (
        additive and permissions.has(actor, scope, "propose")
    ):
        raise PermissionError("permission.denied")


def _tag(connection: Connection, scope: UUID, identifier: UUID) -> dict[str, Any]:
    row = (
        connection.execute(
            text("SELECT * FROM memory_tags WHERE scope_id=:s AND id=:id AND NOT deleted"),
            {"s": scope, "id": identifier},
        )
        .mappings()
        .first()
    )
    if row is None:
        raise ValueError("tag.not_found")
    return _tag_data(row)


def _tag_data(row) -> dict[str, Any]:
    return {
        k: str(v) if isinstance(v, UUID) else v.isoformat() if hasattr(v, "isoformat") else v
        for k, v in row.items()
    }


def _audit(connection: Connection, actor: UUID, scope: UUID, subject: UUID, action: str) -> None:
    connection.execute(
        text(
            "INSERT INTO tag_audit(scope_id,actor_id,subject_id,action) VALUES (:s,:a,:id,:action)"
        ),
        {"s": scope, "a": actor, "id": subject, "action": action},
    )


def _visible(connection: Connection, scope: UUID, memory_id: UUID) -> None:
    found = connection.execute(
        text(
            "SELECT 1 FROM memories m WHERE m.scope_id=:s "
            "AND m.memory_id=:id AND NOT EXISTS "
            "(SELECT 1 FROM memories n WHERE n.supersedes_id=m.id) AND "
            + visible_memory(include_operational=True, include_superseded=True)
        ),
        {"s": scope, "id": memory_id},
    ).first()
    if found is None:
        raise ValueError("memory.not_found")


def list_tags(engine: Engine, actor: UUID, scope: UUID) -> list[dict[str, Any]]:
    with engine.connect() as connection:
        DatabasePermissions(connection).require(actor, scope, "read")
        rows = connection.execute(
            text(
                "SELECT * FROM memory_tags WHERE scope_id=:s AND NOT deleted "
                "ORDER BY lower(name),id"
            ),
            {"s": scope},
        ).mappings()
        return [_tag_data(row) for row in rows]


def _validate_parent(
    connection: Connection, scope: UUID, parent: UUID | None, identifier: UUID
) -> None:
    visited = {str(identifier)}
    while parent is not None:
        if str(parent) in visited:
            raise ValueError("tag.cycle")
        visited.add(str(parent))
        if len(visited) > 64:
            raise ValueError("tag.depth_limit")
        row = _tag(connection, scope, parent)
        parent = UUID(row["parent_id"]) if row["parent_id"] else None


def _unique(
    connection: Connection, scope: UUID, name: str, parent: UUID | None, identifier: UUID
) -> None:
    if connection.execute(
        text(
            "SELECT 1 FROM memory_tags WHERE scope_id=:s AND NOT deleted "
            "AND parent_id IS NOT DISTINCT FROM CAST(:p AS uuid) "
            "AND lower(name)=lower(:name) AND id<>:id"
        ),
        {"s": scope, "p": parent, "name": name, "id": identifier},
    ).first():
        raise ValueError("tag.duplicate_name")


def create_tag(
    engine: Engine, actor: UUID, scope: UUID, name: str, parent_id: UUID | None = None
) -> dict[str, Any]:
    name, identifier = _name(name), uuid4()
    with engine.begin() as connection:
        _write(connection, actor, scope, True)
        _validate_parent(connection, scope, parent_id, identifier)
        existing = connection.scalar(
            text(
                "SELECT id FROM memory_tags WHERE scope_id=:s AND NOT deleted "
                "AND parent_id IS NOT DISTINCT FROM CAST(:p AS uuid) AND lower(name)=lower(:name)"
            ),
            {"s": scope, "p": parent_id, "name": name},
        )
        if existing is not None:
            return _tag(connection, scope, existing)
        connection.execute(
            text(
                "INSERT INTO memory_tags(id,scope_id,name,parent_id,created_by) "
                "VALUES (:id,:s,:name,:p,:a)"
            ),
            {"id": identifier, "s": scope, "name": name, "p": parent_id, "a": actor},
        )
        _audit(connection, actor, scope, identifier, "create")
        return _tag(connection, scope, identifier)


def update_tag(
    engine: Engine, actor: UUID, scope: UUID, id: UUID, name: str, parent_id: UUID | None = None
) -> dict[str, Any]:
    name = _name(name)
    with engine.begin() as connection:
        _write(connection, actor, scope, False)
        _tag(connection, scope, id)
        _validate_parent(connection, scope, parent_id, id)
        _unique(connection, scope, name, parent_id, id)
        connection.execute(
            text("UPDATE memory_tags SET name=:name,parent_id=:p WHERE id=:id AND scope_id=:s"),
            {"id": id, "s": scope, "name": name, "p": parent_id},
        )
        _audit(connection, actor, scope, id, "update")
        return _tag(connection, scope, id)


def _memory_tags(connection: Connection, scope: UUID, memory_id: UUID) -> list[dict[str, Any]]:
    ids: list[UUID] = list(
        connection.execute(
            text(
                "SELECT t.id FROM memory_tags t JOIN memory_tag_links l "
                "ON l.tag_id=t.id AND l.scope_id=t.scope_id "
                "WHERE l.scope_id=:s AND l.memory_id=:id AND NOT t.deleted "
                "ORDER BY lower(t.name),t.id"
            ),
            {"s": scope, "id": memory_id},
        )
        .scalars()
        .all()
    )
    return [_tag(connection, scope, identifier) for identifier in ids]


def memory_tags(engine: Engine, actor: UUID, scope: UUID, memory_id: UUID) -> list[dict[str, Any]]:
    with engine.connect() as connection:
        DatabasePermissions(connection).require(actor, scope, "read")
        _visible(connection, scope, memory_id)
        return _memory_tags(connection, scope, memory_id)


def set_memory_tags(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    memory_id: UUID,
    tag_ids: list[UUID],
    add_only: bool = False,
) -> list[dict[str, Any]]:
    ids = set(tag_ids)
    if len(ids) > 30:
        raise ValueError("tag.too_many")
    with engine.begin() as connection:
        _write(connection, actor, scope, add_only)
        _visible(connection, scope, memory_id)
        for identifier in ids:
            _tag(connection, scope, identifier)
        current = {UUID(t["id"]) for t in _memory_tags(connection, scope, memory_id)}
        if len(current | ids) > 30 and add_only:
            raise ValueError("tag.too_many")
        if not add_only:
            connection.execute(
                text("DELETE FROM memory_tag_links WHERE scope_id=:s AND memory_id=:id"),
                {"s": scope, "id": memory_id},
            )
        for identifier in ids:
            connection.execute(
                text(
                    "INSERT INTO memory_tag_links(scope_id,memory_id,tag_id,created_by) "
                    "VALUES (:s,:id,:tag,:a) ON CONFLICT DO NOTHING"
                ),
                {"s": scope, "id": memory_id, "tag": identifier, "a": actor},
            )
        _audit(connection, actor, scope, memory_id, "add" if add_only else "replace")
        return _memory_tags(connection, scope, memory_id)


def _manage(connection: Connection, actor: UUID, scope: UUID) -> None:
    lock_writes(connection, scope)
    permissions = DatabasePermissions(connection)
    permissions.require(actor, scope, "read")
    if not (permissions.has(actor, scope, "tag_manage") or permissions.has(actor, scope, "admin")):
        raise PermissionError("permission.denied")


def delete_tag(engine: Engine, actor: UUID, scope: UUID, tag_id: UUID) -> dict[str, Any]:
    with engine.begin() as connection:
        _manage(connection, actor, scope)
        deleted = connection.scalar(
            text("SELECT deleted FROM memory_tags WHERE id=:id AND scope_id=:s"),
            {"id": tag_id, "s": scope},
        )
        if deleted is None:
            raise ValueError("tag.not_found")
        if not deleted:
            has_children = connection.scalar(
                text(
                    "SELECT 1 FROM memory_tags WHERE parent_id=:id AND scope_id=:s "
                    "AND NOT deleted LIMIT 1"
                ),
                {"id": tag_id, "s": scope},
            )
            if has_children:
                raise ValueError("tag.has_children")
            connection.execute(
                text("UPDATE memory_tags SET deleted=true WHERE id=:id AND scope_id=:s"),
                {"id": tag_id, "s": scope},
            )
            _audit(connection, actor, scope, tag_id, "delete")
        return {"tag_id": str(tag_id), "deleted": True, "permanent": False}


def remove_memory_tags(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    memory_id: UUID,
    tag_ids: list[UUID],
) -> list[dict[str, Any]]:
    ids = set(tag_ids)
    if not 1 <= len(ids) <= 30:
        raise ValueError("tag.invalid_count")
    with engine.begin() as connection:
        _manage(connection, actor, scope)
        _visible(connection, scope, memory_id)
        for identifier in ids:
            # Tombstoned tags can also have their historical association removed explicitly.
            if not connection.scalar(
                text("SELECT 1 FROM memory_tags WHERE id=:id AND scope_id=:s"),
                {"id": identifier, "s": scope},
            ):
                raise ValueError("tag.not_found")
        connection.execute(
            text(
                "DELETE FROM memory_tag_links WHERE scope_id=:s AND memory_id=:id "
                "AND tag_id=ANY(CAST(:tags AS uuid[]))"
            ),
            {"s": scope, "id": memory_id, "tags": list(ids)},
        )
        _audit(connection, actor, scope, memory_id, "remove")
        return _memory_tags(connection, scope, memory_id)


PersonRelation = Literal["家人", "朋友", "同事", "合作者", "其他", "未分类"]
PERSON_PROFILE_MARKER = "【人物档案 v1】"


_DIARY_TITLE = effective_title()
_DIARY_DAY = "substring(" + _DIARY_TITLE + " FROM '[0-9]{4}-[0-9]{2}-[0-9]{2}')"


def diary_calendar(engine: Engine, actor: UUID, scope: UUID, month: str) -> dict[str, Any]:
    """Return counts for each diary collection without reading diary bodies."""
    if not re.fullmatch(r"[0-9]{4}-(?:0[1-9]|1[0-2])", month):
        raise ValueError("request.invalid")
    with engine.connect() as connection:
        DatabasePermissions(connection).require(actor, scope, "read")
        rows = connection.execute(text(
            "SELECT " + _DIARY_DAY + " AS day, "
            + _DIARY_TITLE + " ~ '[|｜]AI日记$' AS ai, count(*) FROM memories m "
            "WHERE m.scope_id=:scope AND " + _DIARY_TITLE + " ~ '[|｜](AI)?日记$' "
            "AND " + _DIARY_DAY + " LIKE :prefix "
            "AND NOT EXISTS (SELECT 1 FROM memories n WHERE n.supersedes_id=m.id OFFSET 0) "
            "AND " + visible_memory(include_archives=True) + " GROUP BY day, ai ORDER BY day"
        ), {"scope": scope, "prefix": month + "-%"})
        days, ai_days = {}, {}
        for day, ai, count in rows:
            (ai_days if ai else days)[day] = count
        return {"days": days, "ai_days": ai_days}


def library(
    engine: Engine,
    actor: UUID,
    scope: UUID,
    tag_id: UUID | None = None,
    offset: int = 0,
    limit: int = 100,
    untagged: bool = False,
    diary: bool = False,
    conversations: bool = False,
    preview_chars: int | None = None,
    query: str = "",
    personal_archive: Literal["ai_diary", "person_note"] | None = None,
    person_relation: PersonRelation | None = None,
    diary_day: str | None = None,
    mode: Literal["light", "medium", "deep"] | None = None,
    passage_mode: Literal["keyword", "light", "medium", "deep"] = "keyword",
) -> dict[str, Any]:
    if offset < 0 or not 1 <= limit <= 100 or sum(
        (diary, conversations, personal_archive is not None)
    ) > 1:
        raise ValueError("request.invalid")
    if preview_chars is not None and not 1 <= preview_chars <= 2000:
        raise ValueError("request.invalid")
    if len(query) > 1000:
        raise ValueError("request.invalid")
    if person_relation is not None and personal_archive != "person_note":
        raise ValueError("request.invalid")
    query = query.strip()
    with engine.connect() as connection:
        DatabasePermissions(connection).require(actor, scope, "read")
        if tag_id is not None:
            _tag(connection, scope, tag_id)
        condition = (
            "m.scope_id=:s AND NOT EXISTS "
            "(SELECT 1 FROM memories n WHERE n.supersedes_id=m.id OFFSET 0) AND "
            + visible_memory(
                include_archives=diary or conversations or personal_archive is not None
            )
        )
        diary_title = _DIARY_TITLE
        if diary:
            condition += " AND " + diary_title + " ~ '[|｜]日记$'"
        if conversations:
            condition += " AND (" + archive_kind() + ")='conversation'"
        if personal_archive is not None:
            condition += " AND (" + archive_kind() + ")=:personal_archive"
        if person_relation is not None:
            condition += (
                " AND CASE WHEN split_part(m.text,chr(10),1)=:profile_marker "
                "THEN split_part(m.text,chr(10),2) "
                "WHEN split_part(m.text,chr(10),3)=:profile_marker "
                "THEN split_part(m.text,chr(10),4) ELSE '【关系】未分类' END=:person_relation"
            )
        if diary_day is not None:
            if not (diary or personal_archive == "ai_diary") or not re.fullmatch(
                r"[0-9]{4}-[0-9]{2}-[0-9]{2}", diary_day
            ):
                raise ValueError("request.invalid")
            condition += " AND " + _DIARY_DAY + "=:diary_day"
        dated = diary or personal_archive == "ai_diary"
        if untagged:
            if tag_id is not None:
                raise ValueError("request.invalid")
            condition += (
                " AND NOT EXISTS (SELECT 1 FROM memory_tag_links l "
                "JOIN memory_tags t ON t.id=l.tag_id WHERE l.scope_id=m.scope_id "
                "AND l.memory_id=m.memory_id AND NOT t.deleted)"
            )
        if tag_id is not None:
            condition += (
                " AND EXISTS (SELECT 1 FROM memory_tag_links l "
                "WHERE l.scope_id=m.scope_id AND l.memory_id=m.memory_id AND l.tag_id IN ("
                "WITH RECURSIVE subtree AS ("
                "SELECT id FROM memory_tags WHERE scope_id=:s AND id=:tag AND NOT deleted "
                "UNION SELECT t.id FROM memory_tags t JOIN subtree p ON t.parent_id=p.id "
                "WHERE t.scope_id=:s AND NOT t.deleted) SELECT id FROM subtree))"
            )
        params = {"s": scope, "tag": tag_id, "offset": offset, "limit": limit}
        if diary_day is not None:
            params["diary_day"] = diary_day
        if personal_archive is not None:
            params["personal_archive"] = personal_archive
        if person_relation is not None:
            params["profile_marker"] = PERSON_PROFILE_MARKER
            params["person_relation"] = f"【关系】{person_relation}"
        search_info = None
        ranked_total = None
        excerpts: dict[UUID, str] = {}
        if query and passage_mode != "keyword":
            from shiros.rag_retrieval import search

            if diary or conversations or personal_archive or mode is not None:
                raise ValueError("request.invalid")
            eligible = None
            if tag_id is not None or untagged:
                eligible = list(connection.scalars(
                    text("SELECT m.memory_id FROM memories m WHERE " + condition), params
                ))
            result = search(
                engine, scope, query, sources=("memory",), mode=passage_mode,
                memory_ids=eligible, limit=20, context_chars=4000,
            )
            DatabasePermissions(connection).require(actor, scope, "read")
            if tag_id is not None:
                _tag(connection, scope, tag_id)
            hits = result["results"]
            excerpts = {UUID(hit["id"]): hit["text"] for hit in hits}
            search_info = {k: result[k] for k in ("mode", "requested_mode", "warning")}
            search_info["expansion"] = result.get("query_expansion", {}).get("status")
            # Hydrate only the same visible editions; keep passage ranking for the cards.
            ranked = list(connection.scalars(text(
                "SELECT m.id FROM memories m JOIN unnest(CAST(:hit_ids AS uuid[]),"
                "CAST(:revs AS integer[])) WITH ORDINALITY AS h(mid,rev,pos) "
                "ON m.memory_id=h.mid AND m.revision=h.rev WHERE " + condition + " ORDER BY h.pos"
            ), {**params, "hit_ids": [UUID(h["id"]) for h in hits],
                "revs": [h["revision"] for h in hits]}))
            ranked_total = len(ranked)
            params["ranked_ids"] = ranked[offset:offset + limit]
            params["offset"] = 0
            condition += " AND m.id=ANY(CAST(:ranked_ids AS uuid[]))"
            query = ""
        elif query and mode is not None:
            from shiros.archive_search import ranked_page

            condition += (
                " AND m.persistence_allowed AND m.confidentiality='standard' "
                "AND EXISTS (SELECT 1 FROM sources sx WHERE sx.id=m.source_id "
                "AND sx.scope_id=m.scope_id AND sx.persistence_allowed "
                "AND sx.confidentiality='standard')"
            )
            sort = _DIARY_DAY if dated else "m.created_at"
            projection = (
                "SELECT m.id,m.id AS edition," + diary_title + " AS title,m.text AS body,"
                + sort + " AS sort_key FROM memories m WHERE " + condition
            )
            ids, ranked_total, search_info = ranked_page(
                connection, actor, scope, query, mode, projection,
                "sort_key DESC NULLS LAST,id", params, offset, limit,
            )
            params["ranked_ids"] = ids
            params["offset"] = 0
            condition += " AND m.id=ANY(CAST(:ranked_ids AS uuid[]))"
            query = ""
        if query:
            # Match complete stored text, independently of preview/lazy-loading limits.
            # Literal substring matching supports Chinese and treats %/_ as normal text.
            params["query"] = query
        columns = "m.*"
        if preview_chars is not None:
            params["preview_chars"] = preview_chars
            columns = (
                "m.id,m.scope_id,m.schema_version,m.created_at,m.source_id,m.observed_at,"
                "m.created_by,m.fact_level,m.verified,m.confidence,m.sensitivity,"
                "m.confidentiality,m.persistence_allowed,m.reviewed_by,m.policy_version,"
                "m.memory_id,m.entity_id,m.revision,m.supersedes_id,m.domain,m.stability,"
                "m.superseded_by,m.disputed,left(m.text,:preview_chars) AS text,"
                "char_length(m.text) AS text_length"
            )
        total = ranked_total
        order = "sort_date DESC NULLS LAST,memory_id" if dated else "added_at DESC,memory_id"
        page_columns = (
            "m.id,m.memory_id,(SELECT min(first.created_at) FROM memories first "
            "WHERE first.scope_id=m.scope_id AND first.memory_id=m.memory_id) AS added_at"
        )
        if dated:
            page_columns += (
                "," + _DIARY_DAY + " AS sort_date"
            )
        page_order = (
            "page.sort_date DESC NULLS LAST,page.memory_id" if dated
            else "page.added_at DESC,page.memory_id"
        )
        if search_info is not None:
            order = "array_position(CAST(:ranked_ids AS uuid[]),m.id)"
            page_order = "array_position(CAST(:ranked_ids AS uuid[]),page.id)"
        if ranked_total is None:
            # Share the visible set between the total and page, including empty pages.
            prefix = "WITH "
            matched = "SELECT " + page_columns + " FROM memories m WHERE " + condition
            if query:
                # Only read long bodies after excluding other partitions.
                prefix += (
                    "eligible AS MATERIALIZED (SELECT m.id FROM memories m WHERE "
                    + condition + "), "
                )
                matched = (
                    "SELECT " + page_columns + " FROM eligible JOIN memories m "
                    "ON m.id=eligible.id WHERE position(lower(:query) in lower("
                    + diary_title + "))>0 OR position(lower(:query) in lower(m.text))>0"
                )
            statement = (
                prefix + "matched AS MATERIALIZED (" + matched + "), "
                + "page AS (SELECT * FROM matched ORDER BY " + order
                + " LIMIT :limit OFFSET :offset), totals AS (SELECT count(*) AS search_total "
                + "FROM matched) SELECT " + columns + ",page.added_at,totals.search_total "
                + "FROM totals LEFT JOIN page ON true LEFT JOIN memories m ON m.id=page.id "
                + "ORDER BY " + page_order
            )
        else:
            statement = (
                "WITH page AS MATERIALIZED (SELECT " + page_columns
                + " FROM memories m WHERE " + condition + " ORDER BY " + order
                + " LIMIT :limit OFFSET :offset) SELECT " + columns + ",page.added_at "
                + "FROM page JOIN memories m ON m.id=page.id ORDER BY " + page_order
            )
        rows = (
            connection.execute(
                text(statement),
                params,
            )
            .mappings()
            .all()
        )
        if ranked_total is None:
            total = rows[0]["search_total"]
            rows = [
                {k: v for k, v in row.items() if k != "search_total"}
                for row in rows if row["id"] is not None
            ]
        # UI cards need labels and tags, not a separate query for every field of every row.
        states, metadata_by_id, tags_by_id = {}, {}, {}
        if preview_chars is not None and rows:
            batch = {
                "s": scope,
                "ids": [row["memory_id"] for row in rows],
                "revisions": [row["id"] for row in rows],
            }
            for state in connection.execute(
                text(
                    "SELECT memory_id,fact_level,verified,confidence,stability,"
                    "superseded_by,disputed "
                    "FROM memory_evidence_state WHERE scope_id=:s "
                    "AND memory_id=ANY(CAST(:ids AS uuid[]))"
                ),
                batch,
            ).mappings():
                state = dict(state)
                states[state.pop("memory_id")] = state
            for md in connection.execute(
                text(
                    "SELECT m.id,CASE WHEN md.revision_id IS NOT NULL THEN md.title "
                    "ELSE coalesce(s.title,'') END AS title FROM memories m "
                    "LEFT JOIN memory_revision_metadata md ON md.revision_id=m.id "
                    "AND md.scope_id=m.scope_id "
                    "LEFT JOIN sources s ON s.id=m.source_id AND s.scope_id=m.scope_id "
                    "WHERE m.scope_id=:s AND m.id=ANY(CAST(:revisions AS uuid[]))"
                ),
                batch,
            ).mappings():
                metadata_by_id[md["id"]] = md["title"]
            for linked in connection.execute(
                text(
                    "SELECT l.memory_id AS linked_memory_id,t.* FROM memory_tag_links l "
                    "JOIN memory_tags t ON t.id=l.tag_id AND t.scope_id=l.scope_id "
                    "WHERE l.scope_id=:s AND l.memory_id=ANY(CAST(:ids AS uuid[])) "
                    "AND NOT t.deleted "
                    "ORDER BY lower(t.name),t.id"
                ),
                batch,
            ).mappings():
                linked = dict(linked)
                tags_by_id.setdefault(linked.pop("linked_memory_id"), []).append(_tag_data(linked))
        items = []
        for row in rows:
            data = dict(row)
            added = data.pop("added_at")
            text_length = data.pop("text_length", None)
            if preview_chars is not None:
                data.update(states.get(row["memory_id"], {}))
                validated = Memory.model_validate(row_data(data))
                metadata = {
                    "title": metadata_by_id[row["id"]],
                    "source_records": [],
                    "evidence": label(
                        validated.provenance.level,
                        validated.provenance.verified,
                        validated.provenance.observed_at,
                        validated.stability,
                        validated.superseded_by,
                    ),
                }
            else:
                validated = Memory.model_validate(memory_row_data(connection, data))
                metadata = details(connection, validated)
            memory = validated.model_dump(mode="json")
            memory.update(
                **metadata,
                added_at=added.isoformat(),
                tags=(
                    tags_by_id.get(row["memory_id"], [])
                    if preview_chars is not None
                    else _memory_tags(connection, scope, row["memory_id"])
                ),
            )
            if dated:
                match = re.search(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", metadata["title"])
                memory["diary_date"] = match.group() if match else None
            if text_length is not None:
                memory.update(text_length=text_length, truncated=text_length > len(memory["text"]))
            if row["memory_id"] in excerpts:
                memory["search_excerpt"] = excerpts[row["memory_id"]]
            items.append(memory)
        return {"items": items, "total": total, "offset": offset, "limit": limit,
                **({"search": search_info} if search_info is not None else {})}
