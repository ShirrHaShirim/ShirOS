"""Name-first association search over a versioned, bounded adjacency index.

Only direct edges are cached, never names, ratings or a transitive closure.
Statement triggers bump a scoped epoch for graph edits. The caller uses a
repeatable-read snapshot, so an epoch and all its edges describe one committed
state, even when another transaction edits or imports music concurrently.
"""

from collections import OrderedDict, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from threading import RLock
from typing import cast
from uuid import UUID
from weakref import WeakKeyDictionary

from sqlalchemy import Connection, Engine, text

PEOPLE = frozenset(("person", "group", "organization"))
PATH_ROLES = frozenset(("work", "recording", "parent_work"))
AUTHORS = frozenset(("composer", "arranger", "publisher"))


@dataclass
class Graph:
    version: int
    kinds: dict[UUID, str]
    outgoing: dict[UUID, list[tuple[UUID, str]]]
    incoming: dict[UUID, list[tuple[UUID, str]]]
    tracks: dict[UUID, list[UUID]]
    releases: dict[UUID, UUID]
    forward: dict[UUID, list[UUID]]
    backward: dict[UUID, list[UUID]]


_cache: WeakKeyDictionary[Engine, OrderedDict[UUID, Graph]] = WeakKeyDictionary()
_lock = RLock()


def _graph(c: Connection, scope: UUID) -> Graph:
    version = (
        c.scalar(text("SELECT version FROM music_search_epochs WHERE scope_id=:s"), {"s": scope})
        or 0
    )
    # One build per engine; at most two scope graphs, with no retained connections.
    with _lock:
        entries = _cache.setdefault(c.engine, OrderedDict())
        graph = entries.get(scope)
        if graph is not None and graph.version == version:
            entries.move_to_end(scope)
            return graph
        kinds = {
            identifier: kind
            for identifier, kind in cast(
                Iterable[tuple[UUID, str]],
                c.execute(
                    text("SELECT id,kind FROM music_objects WHERE scope_id=:s"), {"s": scope}
                ),
            )
        }
        outgoing: dict[UUID, list[tuple[UUID, str]]] = defaultdict(list)
        incoming: dict[UUID, list[tuple[UUID, str]]] = defaultdict(list)
        forward: dict[UUID, list[UUID]] = defaultdict(list)
        backward: dict[UUID, list[UUID]] = defaultdict(list)
        for source, target, role in cast(
            Iterable[tuple[UUID, UUID, str]],
            c.execute(
                text("SELECT subject_id,object_id,role FROM music_relations WHERE scope_id=:s"),
                {"s": scope},
            ),
        ):
            if source not in kinds or target not in kinds:
                continue
            outgoing[source].append((target, role))
            incoming[target].append((source, role))
            if role in PATH_ROLES or role == "parent_recording":
                a, b = (target, source) if role == "parent_recording" else (source, target)
                forward[a].append(b)
                backward[b].append(a)
        tracks: dict[UUID, list[UUID]] = defaultdict(list)
        releases: dict[UUID, UUID] = {}
        for track, release in cast(
            Iterable[tuple[UUID, UUID]],
            c.execute(
                text("SELECT id,release_id FROM music_tracks WHERE scope_id=:s"), {"s": scope}
            ),
        ):
            if track in kinds:
                tracks[release].append(track)
                releases[track] = release
                if release in kinds:
                    forward[release].append(track)
                    backward[track].append(release)
        graph = Graph(
            version,
            kinds,
            dict(outgoing),
            dict(incoming),
            dict(tracks),
            releases,
            dict(forward),
            dict(backward),
        )
        entries[scope] = graph
        entries.move_to_end(scope)
        while len(entries) > 2:
            entries.popitem(last=False)
        return graph


def _walk(seeds: Iterable[UUID], edges: dict[UUID, list[UUID]]) -> set[UUID]:
    seen = set(seeds)
    stack = list(seen)
    while stack:
        for target in edges.get(stack.pop(), ()):
            if target not in seen:
                seen.add(target)
                stack.append(target)
    return seen


def _origins(g: Graph, names: set[UUID]) -> set[UUID]:
    """Reverse exactly the legacy thirteen origin->target association arms."""
    result = set(names)
    incoming = [(source, role) for target in names for source, role in g.incoming.get(target, ())]
    credits = {
        source
        for target in names
        if g.kinds[target] in PEOPLE
        for source, _ in g.incoming.get(target, ())
    }

    def contents(targets: Iterable[UUID]) -> None:
        for target in targets:
            for source, role in g.incoming.get(target, ()):
                if role != "parent_recording":
                    result.add(source)
                release = g.releases.get(source)
                if release is not None:
                    result.add(release)

    contents(names)
    contents(source for source in credits if g.kinds[source] in {"work", "recording"})
    named_ancestors = _walk((i for i in names if g.kinds[i] == "work"), g.backward)
    result.update(named_ancestors)
    result.update(
        _walk((s for s, role in incoming if role in AUTHORS and g.kinds[s] == "work"), g.backward)
    )
    result.update(target for source in names for target, _ in g.outgoing.get(source, ()))
    for source, role in incoming:
        if role != "parent_recording":
            result.update(
                target
                for target, relation in g.outgoing.get(source, ())
                if relation == "parent_recording"
            )
    for source in names:
        for parent, role in g.outgoing.get(source, ()):
            if role in PATH_ROLES:
                result.update(target for target, _ in g.outgoing.get(parent, ()))
        for track in g.tracks.get(source, ()):
            result.update(target for target, _ in g.outgoing.get(track, ()))
    works = {i for i in _walk(names, g.forward) if g.kinds[i] == "work"}
    result.update(works)
    result.update(target for work in works for target, _ in g.outgoing.get(work, ()))
    result.update(i for i in _walk(credits, g.forward) if g.kinds[i] == "work")
    result.update(
        target
        for source in named_ancestors
        for target, _ in g.outgoing.get(source, ())
        if g.kinds[target] in PEOPLE
    )
    return result


def _names_sql(count: int) -> str:
    values = ",".join(f"({i},CAST(:search_{i} AS text))" for i in range(count))
    return f"""WITH terms(term,pattern) AS (VALUES {values}), direct AS (
 SELECT t.term,o.id FROM terms t JOIN music_objects o ON o.scope_id=:s AND o.title ILIKE t.pattern
 UNION SELECT t.term,o.id FROM terms t JOIN music_profiles p ON p.scope_id=:s
 AND p.data->>'aliases' ILIKE t.pattern JOIN music_objects o ON o.id=p.id AND o.scope_id=:s
 UNION SELECT t.term,o.id FROM terms t JOIN music_works w ON w.catalogue ILIKE t.pattern
 JOIN music_objects o ON o.id=w.id AND o.scope_id=:s
 UNION SELECT t.term,o.id FROM terms t JOIN music_releases r ON r.catalogue ILIKE t.pattern
 JOIN music_objects o ON o.id=r.id AND o.scope_id=:s WHERE NOT EXISTS (
 SELECT 1 FROM music_works w WHERE w.id=r.id AND w.catalogue IS NOT NULL)
 UNION SELECT t.term,o.id FROM terms t JOIN music_releases r ON r.barcode ILIKE t.pattern
 JOIN music_objects o ON o.id=r.id AND o.scope_id=:s
), taxonomy AS (
 SELECT t.term,l.object_id,l.namespace FROM terms t JOIN music_taxonomy n
 ON n.scope_id=:s AND NOT n.deleted AND n.name ILIKE t.pattern
 JOIN music_taxonomy_links l ON l.node_id=n.id AND l.scope_id=:s
 JOIN music_objects o ON o.id=l.object_id AND o.scope_id=:s
 WHERE l.namespace='tag' OR (l.namespace='genre' AND o.kind='work')
) SELECT term,id,'name' AS namespace FROM direct
UNION ALL SELECT term,object_id,namespace FROM taxonomy"""


def identifiers(
    c: Connection,
    scope: UUID,
    patterns: list[str],
    *,
    root_works: bool,
    kinds: tuple[str, ...] | None,
) -> list[UUID]:
    params: dict[str, object] = {"s": scope, **{f"search_{i}": p for i, p in enumerate(patterns)}}
    matches: list[set[UUID]] = [set() for _ in patterns]
    genres: list[set[UUID]] = [set() for _ in patterns]
    for term, identifier, namespace in cast(
        Iterable[tuple[int, UUID, str]], c.execute(text(_names_sql(len(patterns))), params)
    ):
        (genres if namespace == "genre" else matches)[term].add(identifier)
    # Misses do not need to load or build a graph.
    if any(not names and not genre for names, genre in zip(matches, genres, strict=True)):
        return []
    graph = _graph(c, scope)
    combined: set[UUID] | None = None
    for names, genre in zip(matches, genres, strict=True):
        names.update(_walk(genre, graph.backward))
        found = _origins(graph, names)
        if root_works:
            found.update(
                i
                for i in _walk((i for i in found if graph.kinds.get(i) == "work"), graph.forward)
                if graph.kinds[i] == "work"
            )
        if kinds is not None:
            found = {i for i in found if graph.kinds.get(i) in kinds}
        combined = found if combined is None else combined & found
    return sorted(combined or ())
