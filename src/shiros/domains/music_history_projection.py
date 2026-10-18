"""List history projections without copying rows or traversing per candidate.

Read scoped merge edges and source history owners once per request. Only targets
inheriting actual history get lineage arrays, separately for reviews/memberships.
Merges without source history retain the direct object-id/index lookup SQL.
"""

import json
from dataclasses import dataclass
from typing import cast
from uuid import UUID

from sqlalchemy import Connection, text


@dataclass(frozen=True)
class ListHistory:
    review_join: str
    membership_predicate: str


def for_list(
    c: Connection,
    scope: UUID,
    params: dict[str, object],
    *,
    membership_library: str | None = None,
) -> ListHistory:
    children: dict[UUID, set[UUID]] = {}
    for row in c.execute(
        text(
            "SELECT old_id,target_id FROM music_lifecycle_redirects "
            "WHERE scope_id=:s AND action='merged'"
        ),
        {"s": scope},
    ):
        old, target = cast(UUID, row[0]), cast(UUID, row[1])
        children.setdefault(target, set()).add(old)

    review_test = membership_test = "h.object_id=o.id"
    if children:
        old_ids = list({old for ids in children.values() for old in ids})
        owners: dict[str, set[UUID]] = {"review": set(), "membership": set()}
        for row in c.execute(
            text(
                "SELECT 'review' AS kind,object_id FROM music_reviews "
                "WHERE scope_id=:s AND object_id=ANY(CAST(:old_ids AS uuid[])) "
                "UNION SELECT 'membership',object_id FROM music_memberships "
                "WHERE scope_id=:s AND object_id=ANY(CAST(:old_ids AS uuid[]))"
            ),
            {"s": scope, "old_ids": old_ids},
        ):
            owners[cast(str, row[0])].add(cast(UUID, row[1]))
        lineages: dict[str, dict[str, list[str]]] = {"review": {}, "membership": {}}
        for target in children:
            seen: set[UUID] = set()
            pending = list(children[target])
            while pending:
                node = pending.pop()
                if node in seen:
                    continue
                seen.add(node)
                pending.extend(children.get(node, ()))
            for kind, history_owners in owners.items():
                inherited = (seen - {target}) & history_owners
                if inherited:
                    lineages[kind][str(target)] = [
                        str(node) for node in sorted(inherited | {target})
                    ]

        def object_test(kind: str) -> str:
            if not lineages[kind]:
                return "h.object_id=o.id"
            parameter = f"history_{kind}_lineages"
            params[parameter] = json.dumps(lineages[kind])
            return (
                f"h.object_id=ANY(CASE WHEN CAST(:{parameter} AS jsonb) ? o.id::text "
                "THEN ARRAY(SELECT value::uuid FROM jsonb_array_elements_text("
                f"CAST(:{parameter} AS jsonb)->o.id::text)) ELSE ARRAY[o.id] END)"
            )

        review_test = object_test("review")
        if membership_library is None:
            membership_test = object_test("membership")

    membership_predicate = (
        "COALESCE((SELECT h.active FROM music_memberships h "
        "WHERE h.scope_id=o.scope_id AND " + membership_test + " "
        "AND h.library=:lib ORDER BY h.sequence DESC LIMIT 1),false)"
    )
    if membership_library is not None:
        parents = {old: target for target, sources in children.items() for old in sources}
        latest: dict[UUID, tuple[int, bool]] = {}
        for row in c.execute(
            text(
                "SELECT DISTINCT ON(object_id) object_id,active,sequence FROM music_memberships "
                "WHERE scope_id=:s AND library=:library ORDER BY object_id,sequence DESC"
            ),
            {"s": scope, "library": membership_library},
        ):
            owner, active, sequence = cast(UUID, row[0]), cast(bool, row[1]), cast(int, row[2])
            membership_seen: set[UUID] = set()
            while owner in parents and owner not in membership_seen:
                membership_seen.add(owner)
                owner = parents[owner]
            if owner not in latest or sequence > latest[owner][0]:
                latest[owner] = (sequence, active)
        params["membership_ids"] = [owner for owner, (_, active) in latest.items() if active]
        membership_predicate = "o.id=ANY(CAST(:membership_ids AS uuid[]))"

    return ListHistory(
        review_join=(
            "LEFT JOIN LATERAL (SELECT h.rating,h.rating_max FROM music_reviews h "
            "WHERE h.scope_id=o.scope_id AND " + review_test + " "
            "AND NOT EXISTS(SELECT 1 FROM music_review_deletions d WHERE d.review_id=h.id) "
            "ORDER BY coalesce(h.original_at,h.created_at) DESC,h.sequence DESC LIMIT 1) "
            "review ON true "
        ),
        membership_predicate=membership_predicate,
    )
