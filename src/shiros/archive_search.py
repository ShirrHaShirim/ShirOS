"""Rank a scoped catalog projection, then page its ranked head and literal-match tail."""

from typing import Any
from uuid import UUID

from sqlalchemy import Connection, text

from shiros.domain_search import DOMAIN_POOL_LIMIT, DomainCandidate, search_domain
from shiros.identity import DatabasePermissions
from shiros.rag_index import safe_document


def ranked_page(
    connection: Connection, actor: UUID, scope: UUID, query: str, mode: str,
    projection: str, order: str, params: dict[str, Any], offset: int, limit: int,
) -> tuple[list[UUID], int, dict[str, Any]]:
    """Projection and order are service-defined SQL; all request values are bound."""
    base = f" FROM ({projection}) catalog"
    match = "strpos(lower(title),lower(:needle))>0 OR strpos(lower(body),lower(:needle))>0"

    def recall(needle: str, size: int) -> list[DomainCandidate]:
        rows = connection.execute(
            text(
                "SELECT id,edition,title,body,substring(body FROM greatest(1,"
                "strpos(lower(body),lower(:needle))-200) FOR 1200) AS excerpt"
                + base + f" WHERE ({match}) ORDER BY {order} LIMIT :size"
            ), {**params, "needle": needle, "size": size},
        )
        return [
            DomainCandidate(str(r.id), r.title, r.excerpt, {"id": r.id, "edition": str(r.edition)})
            for r in rows if safe_document("memory", r.title, r.body)
        ]

    head, info = search_domain(query, mode, recall, limit=DOMAIN_POOL_LIMIT)
    DatabasePermissions(connection).require(actor, scope, "read")
    ranked = [UUID(str(item["id"])) for item in head]
    if ranked:
        current = {
            (r.id, str(r.edition)) for r in connection.execute(
                text("SELECT id,edition" + base + " WHERE id=ANY(CAST(:ranked AS uuid[]))"),
                {**params, "ranked": ranked},
            )
        }
        ranked = [ident for ident, item in zip(ranked, head, strict=True)
                  if (ident, item["edition"]) in current]
    tail = base + f" WHERE ({match}) AND NOT (id=ANY(CAST(:ranked AS uuid[])))"
    bound = {**params, "needle": query, "ranked": ranked}
    page = ranked[offset:offset + limit]
    total = len(ranked)
    # Apply the same visibility test before counting and paging the literal tail.
    statement = text("SELECT id,title,body" + tail + f" ORDER BY {order}").execution_options(
        yield_per=128,
    )
    with connection.execute(statement, bound) as rows:
        for row in rows:
            if not safe_document("memory", row.title, row.body):
                continue
            if offset <= total < offset + limit:
                page.append(row.id)
            total += 1
    return page, total, info
