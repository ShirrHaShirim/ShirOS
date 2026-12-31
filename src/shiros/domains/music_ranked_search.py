"""Rank MCP catalogue candidates while retaining native music identities and pagination."""

from collections.abc import Callable
from typing import TYPE_CHECKING, Any

from shiros.domain_search import DOMAIN_POOL_LIMIT, DomainCandidate, search_domain

if TYPE_CHECKING:
    from shiros.domains.music import MusicQueryRequest


def _candidate(item: dict[str, Any]) -> DomainCandidate:
    labels = [
        item.get(key)
        for key in ("kind", "work_form", "recording_form", "release_form", "release_year")
    ]
    labels.extend(item.get("aliases") or ())
    labels.extend(item.get("music_classes") or ())
    labels.extend(person["title"] for person in item.get("catalog_composers") or ())
    for assignment in item.get("catalog_assignments") or ():
        labels.extend([assignment.get("name_zh"), assignment.get("name_en")])
    return DomainCandidate(
        identity=str(item["id"]),
        title=item["title"],
        text=" ".join(str(x) for x in labels if x),
        item=item,
    )


def ranked_catalog(
    native: Callable[["MusicQueryRequest"], dict[str, Any]],
    request: "MusicQueryRequest",
) -> dict[str, Any]:
    query = request.query.strip()
    head = native(
        request.model_copy(update={"query": query, "offset": 0, "limit": DOMAIN_POOL_LIMIT})
    )
    native_items = head["items"]
    head_ids = {str(item["id"]) for item in native_items}
    has_tail = head["total"] > len(native_items)

    def recall(phrase: str, limit: int) -> list[DomainCandidate]:
        if phrase == query:
            return [_candidate(item) for item in native_items[:limit]]
        response = native(request.model_copy(update={"query": phrase, "limit": limit, "offset": 0}))
        # A large native result has a pageable tail. Rerank inside its head so
        # records do not disappear or recur on subsequent native pages.
        return [
            _candidate(item)
            for item in response["items"]
            if not has_tail or str(item["id"]) in head_ids
        ]

    ranked, search = search_domain(query, request.mode, recall, limit=DOMAIN_POOL_LIMIT)
    selected = {str(item["id"]) for item in ranked}
    ranked.extend(item for item in native_items if str(item["id"]) not in selected)

    # Preserve direct catalogue names, including homonymous works/editions.
    exact = " ".join(query.casefold().split())

    def direct_name(item: dict[str, Any]) -> bool:
        return any(
            " ".join(name.casefold().split()) == exact
            for name in [item["title"], *(item.get("aliases") or [])]
        )

    ranked.sort(key=lambda item: not direct_name(item))
    stop = request.offset + request.limit
    page = ranked[request.offset : stop]
    if has_tail and stop > len(ranked):
        page_size = request.limit - len(page)
        tail = native(
            request.model_copy(
                update={"offset": max(request.offset, len(ranked)), "limit": page_size}
            )
        )
        page.extend(tail["items"])
    result = {
        **head,
        "items": page,
        "total": head["total"] if has_tail else len(ranked),
        "offset": request.offset,
        "search": search,
    }
    if "limit" in result:
        result["limit"] = request.limit
    return result
