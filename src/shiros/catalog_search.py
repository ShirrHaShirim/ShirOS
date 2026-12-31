"""Page a relevance-ranked catalog head followed by remaining literal matches."""

from collections.abc import Callable
from typing import Any
from uuid import UUID

from shiros.domain_search import DOMAIN_POOL_LIMIT, DomainCandidate, search_domain

Rows = list[dict[str, Any]]
Fetch = Callable[[str, int, int, list[UUID] | None, list[UUID]], tuple[Rows, int]]


def catalog_page(
    query: str,
    mode: str,
    offset: int,
    limit: int,
    fetch: Fetch,
    describe: Callable[[dict[str, Any]], tuple[str, str]],
    check_access: Callable[[], None],
    *,
    ordered_page: Callable[[list[UUID]], tuple[Rows, int]] | None = None,
) -> dict[str, Any]:
    query = query.strip()

    def recall(term: str, size: int) -> list[DomainCandidate]:
        rows, _ = fetch(term, 0, size, None, [])
        return [DomainCandidate(str(row["id"]), *describe(row), row) for row in rows]

    # The same head is ranked for every page. Literal matches beyond the model's
    # bounded pool remain reachable in their previous deterministic order.
    head, search_info = search_domain(query, mode, recall, limit=DOMAIN_POOL_LIMIT)
    check_access()
    head_ids = [UUID(str(row["id"])) for row in head]
    if head_ids:
        live, _ = fetch("", 0, len(head_ids), head_ids, [])
        current = {(str(row["id"]), row.get("revision")): row for row in live}
        head = [
            current[key] for row in head
            if (key := (str(row["id"]), row.get("revision"))) in current
        ]
        head_ids = [UUID(str(row["id"])) for row in head]
    if ordered_page is not None:
        # Sort the complete set of literal matches and live expanded matches before slicing.
        items, total = ordered_page(head_ids)
        return {
            "items": items,
            "total": total,
            "offset": offset,
            "limit": limit,
            "search_info": search_info,
        }
    page = head[offset:offset + limit]
    tail, tail_count = fetch(query, max(0, offset - len(head)), limit - len(page), None, head_ids)
    return {
        "items": page + tail, "total": len(head) + tail_count, "offset": offset,
        "limit": limit, "search_info": search_info,
    }
