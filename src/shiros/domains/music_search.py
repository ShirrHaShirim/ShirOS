"""Name-first association search over a versioned, bounded adjacency index.

Only direct edges are cached, never names, ratings or a transitive closure.
Statement triggers bump a scoped epoch for graph edits. The caller uses a
repeatable-read snapshot, so an epoch and all its edges describe one committed
state, even when another transaction edits or imports music concurrently.
"""

from collections import OrderedDict, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from threading import Event, RLock
from typing import cast
from uuid import UUID
from weakref import WeakKeyDictionary

from sqlalchemy import Connection, Engine, text

PEOPLE = frozenset(("person", "group", "organization"))
PATH_ROLES = frozenset(("work", "recording", "parent_work"))
AUTHORS = frozenset(("composer", "arranger", "publisher"))


def _stop(cancelled: Event | None) -> None:
    """Stop a disconnected search between arms instead of finishing the CPU work."""
    if cancelled is not None and cancelled.is_set():
        raise InterruptedError("music.search_cancelled")


@dataclass
class Graph:
    """Direct edges keyed by dense integer ids.

    UUID keys made every set operation hash 128-bit values; the expansion arms
    spend most of their time hashing and comparing them. Nodes are numbered in
    UUID order, so a sorted integer result maps straight back to the previous
    UUID order.
    """

    version: int
    ids: list[UUID]
    index: dict[UUID, int]
    kinds: dict[int, str]
    outgoing: dict[int, list[tuple[int, str]]]
    incoming: dict[int, list[tuple[int, str]]]
    tracks: dict[int, list[int]]
    releases: dict[int, int]
    forward: dict[int, list[int]]
    backward: dict[int, list[int]]

    def contains(self, identifier: UUID) -> bool:
        return identifier in self.index


_cache: WeakKeyDictionary[Engine, OrderedDict[UUID, Graph]] = WeakKeyDictionary()
_lock = RLock()


def _graph(c: Connection, scope: UUID) -> Graph:
    version = (
        c.scalar(text("SELECT sum(version) FROM music_search_epochs WHERE scope_id=:s"), {"s": scope})
        or 0
    )
    # One build per engine; at most two scope graphs, with no retained connections.
    with _lock:
        entries = _cache.setdefault(c.engine, OrderedDict())
        graph = entries.get(scope)
        if graph is not None and graph.version == version:
            entries.move_to_end(scope)
            return graph
        rows = list(
            c.execute(
                text("SELECT id,kind FROM music_objects WHERE scope_id=:s ORDER BY id"),
                {"s": scope},
            )
        )
        ids = [row[0] for row in rows]
        index = {identifier: position for position, identifier in enumerate(ids)}
        kinds = {index[identifier]: kind for identifier, kind in rows}
        outgoing: dict[int, list[tuple[int, str]]] = defaultdict(list)
        incoming: dict[int, list[tuple[int, str]]] = defaultdict(list)
        forward: dict[int, list[int]] = defaultdict(list)
        backward: dict[int, list[int]] = defaultdict(list)
        for source, target, role in cast(
            Iterable[tuple[UUID, UUID, str]],
            c.execute(
                text("SELECT subject_id,object_id,role FROM music_relations WHERE scope_id=:s"),
                {"s": scope},
            ),
        ):
            a, b = index.get(source), index.get(target)
            if a is None or b is None:
                continue
            outgoing[a].append((b, role))
            incoming[b].append((a, role))
            if role in PATH_ROLES or role == "parent_recording":
                x, y = (b, a) if role == "parent_recording" else (a, b)
                forward[x].append(y)
                backward[y].append(x)
        tracks: dict[int, list[int]] = defaultdict(list)
        releases: dict[int, int] = {}
        for track, release in cast(
            Iterable[tuple[UUID, UUID]],
            c.execute(
                text("SELECT id,release_id FROM music_tracks WHERE scope_id=:s"), {"s": scope}
            ),
        ):
            position = index.get(track)
            release_position = index.get(release)
            if position is None:
                continue
            if release_position is not None:
                tracks[release_position].append(position)
                releases[position] = release_position
                forward[release_position].append(position)
                backward[position].append(release_position)
        graph = Graph(
            version,
            ids,
            index,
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


def _walk(
    seeds: Iterable[int], edges: dict[int, list[int]], cancelled: Event | None = None
) -> set[int]:
    seen = set(seeds)
    stack = list(seen)
    visited = 0
    while stack:
        visited += 1
        if visited % 4096 == 0:
            _stop(cancelled)
        for target in edges.get(stack.pop(), ()):
            if target not in seen:
                seen.add(target)
                stack.append(target)
    return seen


def _origins(g: Graph, names: set[int], cancelled: Event | None = None) -> set[int]:
    """Reverse exactly the legacy thirteen origin->target association arms."""
    _stop(cancelled)
    result = set(names)
    incoming = [(source, role) for target in names for source, role in g.incoming.get(target, ())]
    credits = {
        source
        for target in names
        if g.kinds[target] in PEOPLE
        for source, _ in g.incoming.get(target, ())
    }

    def contents(targets: Iterable[int]) -> None:
        for target in targets:
            for source, role in g.incoming.get(target, ()):
                if role != "parent_recording":
                    result.add(source)
                release = g.releases.get(source)
                if release is not None:
                    result.add(release)

    contents(names)
    _stop(cancelled)
    contents(source for source in credits if g.kinds[source] in {"work", "recording"})
    named_ancestors = _walk(
        (i for i in names if g.kinds[i] == "work"), g.backward, cancelled
    )
    result.update(named_ancestors)
    _stop(cancelled)
    result.update(
        _walk(
            (s for s, role in incoming if role in AUTHORS and g.kinds[s] == "work"),
            g.backward,
            cancelled,
        )
    )
    result.update(target for source in names for target, _ in g.outgoing.get(source, ()))
    for source, role in incoming:
        if role != "parent_recording":
            result.update(
                target
                for target, relation in g.outgoing.get(source, ())
                if relation == "parent_recording"
            )
    _stop(cancelled)
    for source in names:
        for parent, role in g.outgoing.get(source, ()):
            if role in PATH_ROLES:
                result.update(target for target, _ in g.outgoing.get(parent, ()))
        for track in g.tracks.get(source, ()):
            result.update(target for target, _ in g.outgoing.get(track, ()))
    works = {i for i in _walk(names, g.forward, cancelled) if g.kinds[i] == "work"}
    result.update(works)
    result.update(target for work in works for target, _ in g.outgoing.get(work, ()))
    _stop(cancelled)
    result.update(i for i in _walk(credits, g.forward, cancelled) if g.kinds[i] == "work")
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
    cancelled: Event | None = None,
) -> list[UUID]:
    # A repeated word matches the same associations twice; one lookup is enough.
    patterns = list(dict.fromkeys(patterns))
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
    # Intersect from the most selective term first: a miss ends the request before
    # the broad words (and their hierarchy walks) are expanded at all.
    terms = sorted(
        (
            ({graph.index[i] for i in names}, {graph.index[i] for i in genre})
            for names, genre in zip(matches, genres, strict=True)
        ),
        key=lambda pair: len(pair[0]) + len(pair[1]),
    )
    combined: set[int] | None = None
    for names, genre in terms:
        _stop(cancelled)
        if genre:
            names.update(_walk(genre, graph.backward, cancelled))
        found = _origins(graph, names, cancelled)
        if root_works:
            found.update(
                i
                for i in _walk(
                    (i for i in found if graph.kinds.get(i) == "work"),
                    graph.forward,
                    cancelled,
                )
                if graph.kinds[i] == "work"
            )
        if kinds is not None:
            found = {i for i in found if graph.kinds.get(i) in kinds}
        combined = found if combined is None else combined & found
        if not combined:
            return []
    return sorted(graph.ids[i] for i in combined or ())
