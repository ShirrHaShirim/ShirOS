"""Seeded scoped traversals for the music ``list`` branch.

``music_work_paths`` is a recursive view that enumerates every reachable path
between every pair of live objects in the scope, and ``music_effective_genres``
is a second view over it. A recursive CTE cannot have an outer predicate pushed
into it, so a list predicate such as ``EXISTS(SELECT 1 FROM music_work_paths p
WHERE p.entity_id=o.id AND p.work_id=:work)`` pays for the whole closure before
the outer row is even considered, once per candidate row.

The list branch only ever asks for the closure *from* or *to* a handful of
seeds: the profile being opened, the parent work, the catalogue constraints, or
the objects carrying a selected tag/genre. ``forward`` and ``backward`` walk the
same edge set as the view (work/recording/parent_work forward,
``parent_recording`` reversed, release->track forward, both endpoints live) but
start the recursion at those seeds, so only the reachable subgraph is visited.

The view's ``work_id`` column is always a live ``work`` object, so callers that
only ever compare against works pass ``kinds=("work",)`` to keep the seed array
small; callers that need every reachable entity leave ``kinds`` unset.
"""

from collections.abc import Iterable
from uuid import UUID

from sqlalchemy import Connection, text

from shiros.domains import music_graph


def _statement(reverse: bool, kinds: Iterable[str] | None) -> str:
    # Probe the indexed neighbours of each reached node. An `edges` CTE here
    # would materialize every relation in the scope before the recursion could
    # start: a single parent-work page paid ~2 s for the whole library's edges.
    probe = music_graph._prev_nodes("reach.node_id", ":s") if reverse else music_graph._next_nodes(
        "reach.node_id", ":s"
    )
    step = "SELECT e.a FROM reach " if reverse else "SELECT e.b FROM reach "
    kind_filter = " AND o.kind=ANY(:kinds)" if kinds else ""
    # Seeds are restricted to live objects because the view's recursion also
    # starts from live objects only; archived objects keep no paths at all.
    return (
        "WITH RECURSIVE reach(node_id) AS ("
        "SELECT o.id FROM unnest(CAST(:seeds AS uuid[])) AS seed(id) "
        "JOIN music_objects o ON o.id=seed.id AND o.scope_id=:s UNION "
        + step
        + probe
        + ") SELECT DISTINCT reach.node_id FROM reach JOIN music_objects o "
        "ON o.id=reach.node_id AND o.scope_id=:s" + kind_filter + " ORDER BY 1"
    )


def _ids(
    c: Connection,
    scope: UUID,
    seeds: Iterable[UUID],
    kinds: Iterable[str] | None,
    reverse: bool,
) -> list[UUID]:
    identifiers = list(dict.fromkeys(seeds))
    if not identifiers:
        return []
    selected = tuple(kinds) if kinds else None
    params: dict[str, object] = {"s": scope, "seeds": identifiers}
    if selected:
        params["kinds"] = list(selected)
    return [row[0] for row in c.execute(text(_statement(reverse, selected)), params)]


def forward(
    c: Connection, scope: UUID, seeds: Iterable[UUID], kinds: Iterable[str] | None = None
) -> list[UUID]:
    """Objects reachable from ``seeds``: the view's ``work_id`` column, plural seeds."""

    return _ids(c, scope, seeds, kinds, reverse=False)


def backward(
    c: Connection, scope: UUID, seeds: Iterable[UUID], kinds: Iterable[str] | None = None
) -> list[UUID]:
    """Objects that reach ``seeds``: the view's ``entity_id`` column, plural seeds."""

    return _ids(c, scope, seeds, kinds, reverse=True)


# The ``authored`` half of music_profiles.PROFILE_CTE, kept in step with it: live
# works credited to one identity as composer, arranger or publisher. The list
# branch only used that CTE to reach the profile's works, so the seeds can be
# read directly instead of materialising every profile column.
AUTHORED_WORKS = (
    "SELECT DISTINCT subject.id FROM music_relations r JOIN music_objects subject "
    "ON subject.id=r.subject_id AND subject.scope_id=r.scope_id "
    "WHERE r.scope_id=:s AND r.object_id=:profile "
    "AND r.role IN ('composer','arranger','publisher') AND subject.kind='work'"
)


def authored_works(c: Connection, scope: UUID, profile: UUID) -> list[UUID]:
    """Works the identity is credited with authoring, the profile's ``work`` column."""

    return [row[0] for row in c.execute(text(AUTHORED_WORKS), {"s": scope, "profile": profile})]


def authored_roots(c: Connection, scope: UUID, profile: UUID) -> list[UUID]:
    """Group only under ancestors that carry this profile's own authorship credit.

    An uncredited collection is navigation context, not an authored work. Keep a
    credited child visible unless another explicitly credited work contains it.
    """
    statement = (
        "WITH RECURSIVE authored AS (" + AUTHORED_WORKS + "), "
        "parents(seed,id) AS (SELECT id,id FROM authored UNION "
        "SELECT p.seed,r.object_id FROM parents p JOIN music_relations r "
        "ON r.subject_id=p.id AND r.scope_id=:s AND r.role='parent_work' "
        "JOIN music_objects w ON w.id=r.object_id AND w.scope_id=:s AND w.kind='work') "
        "SELECT a.id FROM authored a WHERE NOT EXISTS(SELECT 1 FROM parents p "
        "JOIN authored ancestor ON ancestor.id=p.id WHERE p.seed=a.id AND p.id<>a.id) "
        "ORDER BY a.id"
    )
    return [row[0] for row in c.execute(text(statement), {"s": scope, "profile": profile})]


TAG_TREE = (
    "WITH RECURSIVE tree AS (SELECT id FROM music_taxonomy WHERE id=:node "
    "AND scope_id=:s AND NOT deleted UNION SELECT n.id FROM music_taxonomy n "
    "JOIN tree t ON n.parent_id=t.id WHERE n.scope_id=:s AND NOT n.deleted) "
    "SELECT id FROM tree"
)

# Genre links only matter on works: music_effective_genres joins the view's
# work_id, so a genre attached to any other kind never reaches an object.
GENRE_WORKS = (
    "SELECT DISTINCT l.object_id FROM music_taxonomy_links l JOIN music_objects w "
    "ON w.id=l.object_id AND w.scope_id=l.scope_id WHERE l.scope_id=:s "
    "AND l.namespace='genre' AND w.kind='work' AND l.node_id=ANY(:nodes)"
)
TAGGED_WORKS = (
    "SELECT DISTINCT l.object_id FROM music_taxonomy_links l JOIN music_objects w "
    "ON w.id=l.object_id AND w.scope_id=l.scope_id WHERE l.scope_id=:s "
    "AND l.namespace='tag' AND w.kind='work' AND l.node_id=ANY(:nodes)"
)


def genre_intersection_predicate(
    c: Connection,
    scope: UUID,
    nodes: Iterable[UUID],
    params: dict[str, object],
    *,
    root_works: bool,
    kinds: Iterable[str] | None,
) -> str:
    """Intersect effective classifications on Works before following recordings/releases.

    A release with an orchestral work and a different suite must not match the
    orchestral-suite lens. Parent-Work inheritance is resolved per predicate first.
    """
    common: set[UUID] | None = None
    for node in dict.fromkeys(nodes):
        descendants = list(c.scalars(text(TAG_TREE), {"s": scope, "node": node}))
        linked = list(c.scalars(text(GENRE_WORKS), {"s": scope, "nodes": descendants}))
        works = set(backward(c, scope, linked, kinds=("work",)))
        common = works if common is None else common & works
        if not common:
            break
    seeds = sorted(common or ())
    params["genre_all_scope"] = (
        forward(c, scope, seeds, kinds=("work",)) if root_works
        else backward(c, scope, seeds, kinds=kinds)
    )
    return "o.id=ANY(:genre_all_scope)"


def taxonomy_predicate(
    c: Connection,
    scope: UUID,
    namespace: str,
    node: UUID,
    params: dict[str, object],
    *,
    root_works: bool,
    kinds: Iterable[str] | None,
) -> str:
    """Where fragment for one tag/genre node, adding the params it binds.

    Genres are inherited through the graph (``music_effective_genres``), tags are
    attached directly, and under ``root_works`` a tag or genre on a work that can
    reach this row also counts. Each arm becomes a seeded walk or a direct array
    instead of a per-row evaluation of the two views.
    """

    # Namespace-qualified names: a request may filter by tag and genre at once.
    key = f"{namespace}_scope" if namespace == "genre" else f"{namespace}_ids"
    params[f"{namespace}_nodes"] = [
        row[0] for row in c.execute(text(TAG_TREE), {"s": scope, "node": node})
    ]
    if namespace != "genre" and not root_works:
        # Tags are never inherited, so the direct test is already exact and cheap.
        return (
            "EXISTS(SELECT 1 FROM music_taxonomy_links l WHERE l.object_id=o.id "
            f"AND l.scope_id=:s AND l.node_id=ANY(:{namespace}_nodes))"
        )
    statement = GENRE_WORKS if namespace == "genre" else TAGGED_WORKS
    linked = [
        row[0]
        for row in c.execute(text(statement), {"s": scope, "nodes": params[f"{namespace}_nodes"]})
    ]
    if namespace == "genre" and not root_works:
        params[key] = backward(c, scope, linked, kinds=kinds)
    elif namespace == "genre":
        # `l.object_id=o.id OR l.object_id IN (...)` collapses into one walk: o is a
        # work here, so the walk that reaches o covers the direct arm as well.
        params[key] = forward(
            c, scope, backward(c, scope, linked, kinds=("work",)), kinds=("work",)
        )
    else:
        params[key] = sorted(set(linked) | set(forward(c, scope, linked, kinds=("work",))))
    return f"o.id=ANY(:{key})"
