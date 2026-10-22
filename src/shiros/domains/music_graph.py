"""Seeded reachability over the music relation graph.

`music_work_paths` and `music_effective_genres` are recursive views over every
active object in a scope. Even a seeded walk is expensive if its edge CTE first
materializes all relations. The reach helpers probe indexed neighbours of each
reached node, preserving the edge and endpoint rules of migration 0028.

Edge set (identical to the view): work/recording/parent_work forward,
parent_recording reversed, release -> track forward. Both endpoints must be active
objects of the same scope, and only active works can be reached, because
`music_objects` is the not-archived view.
"""

EDGES = (
    "SELECT r.scope_id,r.subject_id AS a,r.object_id AS b FROM music_relations r "
    "JOIN music_objects a ON a.id=r.subject_id JOIN music_objects b ON b.id=r.object_id "
    "WHERE r.role IN ('work','recording','parent_work') "
    "UNION SELECT r.scope_id,r.object_id,r.subject_id FROM music_relations r "
    "JOIN music_objects a ON a.id=r.subject_id JOIN music_objects b ON b.id=r.object_id "
    "WHERE r.role='parent_recording' "
    "UNION SELECT t.scope_id,t.release_id,t.id FROM music_tracks t "
    "JOIN music_objects a ON a.id=t.release_id JOIN music_objects b ON b.id=t.id"
)


def edges(name: str = "edges") -> str:
    """The shared edge set, with both endpoints required to be active objects."""
    return f"{name} AS ({EDGES})"


def one_reach(seed: str, scope: str = ":s", name: str = "reach") -> str:
    """`name(node_id)`: every node reachable from one seed expression.

    `seed` may be a correlated column reference, in which case PostgreSQL walks per
    outer row instead of once per scope. The recursion stays inside one scope.
    Neighbours are looked up by indexed source/destination IDs at each step;
    no library-wide `edges` CTE is required.
    """
    return (
        f"{name}(node_id) AS (SELECT {seed} UNION SELECT e.b FROM {name} "
        + _next_nodes(f"{name}.node_id", scope)
        + ")"
    )


def _next_nodes(node: str, scope: str) -> str:
    """Probe indexed neighbours per reached node instead of materializing all edges.

    UNION in the recursive CTE removes duplicate nodes and terminates cycles.
    The endpoint checks retain the active-object semantics of EDGES.
    """
    return (
        "JOIN LATERAL ("
        f"SELECT r.object_id b FROM music_relations r WHERE r.subject_id={node} "
        f"AND r.scope_id={scope} AND r.role IN ('work','recording','parent_work') "
        "UNION ALL "
        f"SELECT r.subject_id FROM music_relations r WHERE r.object_id={node} "
        f"AND r.scope_id={scope} AND r.role='parent_recording' "
        "UNION ALL "
        f"SELECT t.id FROM music_tracks t WHERE t.release_id={node} AND t.scope_id={scope} "
        "AND t.active"
        ") e ON true "
        f"JOIN music_objects active_from ON active_from.id={node} "
        "JOIN music_objects active_to ON active_to.id=e.b"
    )


def seeded_reach(seed: str, scope: str = ":s", name: str = "reach") -> str:
    """`name(seed,node_id)`: one walk per origin, seeded by (seed,node_id) pairs.

    `seed` must be a row source of `(seed,node_id)` pairs, typically a CTE of
    "entity -> work" credits, so the origin survives the walk.
    """
    return (
        f"{name}(seed,node_id) AS ({seed} UNION SELECT {name}.seed,e.b FROM {name} "
        + _next_nodes(f"{name}.node_id", scope)
        + ")"
    )


def reachable_works(alias: str = "reach", scope: str = ":s") -> str:
    """A join clause keeping only the active works a reach CTE can arrive at."""
    return f"JOIN music_objects w ON w.id={alias}.node_id AND w.scope_id={scope} AND w.kind='work'"


def one_ancestor(seed: str, scope: str = ":s", name: str = "anc") -> str:
    """`name(node_id)`: every object that can reach the seed.

    Mirror image of `one_reach`: it walks the incoming edges of the same edge
    set, so it answers "which objects depend on this one" without computing the
    library-wide closure. A recursive view cannot have a predicate pushed into
    it, so reading `music_work_paths` for a single work costs the whole
    closure - minutes once the library is large.
    """
    return (
        f"{name}(node_id) AS (SELECT {seed} UNION SELECT e.a FROM {name} "
        + _prev_nodes(f"{name}.node_id", scope)
        + ")"
    )


def _prev_nodes(node: str, scope: str) -> str:
    """Probe indexed incoming neighbours per reached node.

    The edge rules mirror `EDGES` and the `music_work_paths` view: work,
    recording and parent_work relations are followed backwards, parent_recording
    forwards, and a track leads back to its release. Both endpoints must be
    active objects of the same scope.
    """
    return (
        "JOIN LATERAL ("
        f"SELECT r.subject_id a FROM music_relations r WHERE r.object_id={node} "
        f"AND r.scope_id={scope} AND r.role IN ('work','recording','parent_work') "
        "UNION ALL "
        f"SELECT r.object_id FROM music_relations r WHERE r.subject_id={node} "
        f"AND r.scope_id={scope} AND r.role='parent_recording' "
        "UNION ALL "
        f"SELECT t.release_id FROM music_tracks t WHERE t.id={node} AND t.scope_id={scope} "
        ") e ON true "
        f"JOIN music_objects active_from ON active_from.id={node} "
        "JOIN music_objects active_to ON active_to.id=e.a"
    )


def classes_lateral(alias: str = "p", column: str = "class") -> str:
    """A work profile's declared classes, one text row per non-empty value.

    Identical to the expression every reader already repeats: the `music_classes`
    list plus the single legacy `music_class` value, with empty strings dropped.
    """
    return (
        f"CROSS JOIN LATERAL jsonb_array_elements_text("
        f"COALESCE({alias}.data->'music_classes','[]'::jsonb)"
        f"||CASE WHEN COALESCE({alias}.data->>'music_class','')<>'' THEN "
        f"jsonb_build_array({alias}.data->>'music_class') ELSE '[]'::jsonb END) {column}"
    )
