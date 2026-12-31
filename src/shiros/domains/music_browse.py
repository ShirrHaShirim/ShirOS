"""Read-only complete-coverage projections and transient browsing ranges.

Explicit Recording -> Work credits assert complete performances. Track credits
locate audio; they never establish a complete performance by counting tracks.

Every projection here is read on first use. A browse request asks one question, and
building the whole scope up front cost 154 ms per projection: the list action built
it twice, and the coverage it needs is one work's reachable recordings.
"""

from collections import OrderedDict
from collections.abc import Callable, Iterable
from threading import RLock
from typing import Any, cast
from uuid import UUID
from weakref import WeakKeyDictionary

from sqlalchemy import Connection, Engine, text

# Complete-recording and display-work projections answer one work / recording at a
# time. The work page asks twice (list and tab count), and switching tabs repeats
# the same question. Cache by scope version + object revision; app writes clear it.
_projection_cache: WeakKeyDictionary[
    Engine, OrderedDict[tuple[UUID, str, UUID], tuple[tuple[int, int], tuple[UUID, ...]]]
] = WeakKeyDictionary()
_projection_locks: WeakKeyDictionary[Engine, dict[tuple[UUID, str, UUID], RLock]] = (
    WeakKeyDictionary()
)
_projection_guard = RLock()
_PROJECTION_LIMIT = 256


def clear_cache() -> None:
    """Drop projection answers after any music write, including profile-only edits."""
    with _projection_guard:
        _projection_cache.clear()


def _state(c: Connection, scope: UUID, identifier: UUID) -> tuple[int, int] | None:
    row = c.execute(
        text(
            "SELECT o.revision,COALESCE((SELECT sum(e.version) FROM music_search_epochs e "
            "WHERE e.scope_id=o.scope_id),0) FROM music_objects o "
            "WHERE o.id=:id AND o.scope_id=:s"
        ),
        {"id": identifier, "s": scope},
    ).first()
    return (int(row[1]), int(row[0])) if row is not None else None


def _cached(
    engine: Engine, key: tuple[UUID, str, UUID], state: tuple[int, int]
) -> list[UUID] | None:
    with _projection_guard:
        entries = _projection_cache.get(engine)
        if entries is None:
            return None
        item = entries.get(key)
        if item is None or item[0] != state:
            return None
        entries.move_to_end(key)
        return list(item[1])


def _remember(
    engine: Engine, key: tuple[UUID, str, UUID], state: tuple[int, int], result: list[UUID]
) -> None:
    with _projection_guard:
        entries = _projection_cache.setdefault(engine, OrderedDict())
        entries[key] = (state, tuple(result))
        entries.move_to_end(key)
        while len(entries) > _PROJECTION_LIMIT:
            old_key, _ = entries.popitem(last=False)
            locks = _projection_locks.get(engine)
            if locks is not None:
                locks.pop(old_key, None)


def _key_lock(engine: Engine, key: tuple[UUID, str, UUID]) -> RLock:
    with _projection_guard:
        locks = _projection_locks.setdefault(engine, {})
        lock = locks.get(key)
        if lock is None:
            lock = locks[key] = RLock()
        return lock


class WorkCoverage:
    """Coverage facts for one scope, loaded only where a method needs them."""

    def __init__(self, c: Connection, scope: UUID):
        self.c, self.scope = c, scope
        self.children: dict[UUID, set[UUID]] = {}
        self.parents: dict[UUID, set[UUID]] = {}
        self.recording_children: dict[UUID, set[UUID]] = {}
        self.credits: dict[UUID, set[UUID]] = {}
        self.audio: dict[UUID, set[UUID]] = {}
        self._relations_loaded = False
        self._audio_loaded = False
        self._credit_subjects: set[UUID] = set()
        self._forms: dict[UUID, str] | None = None
        self._recordings: list[UUID] | None = None
        self._kinds: dict[UUID, str] = {}
        self._unknown: set[UUID] = set()
        self._families: dict[UUID, set[UUID]] = {}
        self._leaves: dict[UUID, set[UUID]] = {}
        self._coverage: dict[UUID, set[UUID]] = {}

    def _load_relations(self) -> None:
        """Index the scoped work hierarchy and recording-family edges once.

        The endpoint requirement is the one the recursive views state, so an archived
        object or an archived parent leaves no trace in any coverage answer. Work
        credits (the largest relation group) and track audio credits are read on
        demand for the recordings a projection actually asks about.
        """
        if self._relations_loaded:
            return
        self._relations_loaded = True
        for a, b, role in cast(
            Iterable[tuple[UUID, UUID, str]],
            self.c.execute(
                text(
                    "SELECT r.subject_id,r.object_id,r.role FROM music_relations r "
                    "JOIN music_objects a ON a.id=r.subject_id AND a.scope_id=:s "
                    "JOIN music_objects b ON b.id=r.object_id AND b.scope_id=:s "
                    "WHERE r.scope_id=:s AND r.role IN ('parent_work','parent_recording')"
                ),
                {"s": self.scope},
            ),
        ):
            if role == "parent_work":
                self.children.setdefault(b, set()).add(a)
                self.parents.setdefault(a, set()).add(b)
            elif role == "parent_recording":
                self.recording_children.setdefault(b, set()).add(a)

    def _load_credits(self, subjects: Iterable[UUID]) -> None:
        """Read ``role='work'`` credits only for the subjects that need them."""
        pending = {subject for subject in subjects if subject not in self._credit_subjects}
        if not pending:
            return
        self._credit_subjects.update(pending)
        for subject, work in cast(
            Iterable[tuple[UUID, UUID]],
            self.c.execute(
                text(
                    "SELECT r.subject_id,r.object_id FROM music_relations r "
                    "JOIN music_objects a ON a.id=r.subject_id AND a.scope_id=:s "
                    "JOIN music_objects b ON b.id=r.object_id AND b.scope_id=:s "
                    "WHERE r.scope_id=:s AND r.role='work' "
                    "AND r.subject_id=ANY(CAST(:subjects AS uuid[]))"
                ),
                {"s": self.scope, "subjects": list(pending)},
            ),
        ):
            self.credits.setdefault(subject, set()).add(work)

    def _load_audio(self) -> None:
        """Track -> recording credits, read only by release range projections."""
        if self._audio_loaded:
            return
        self._audio_loaded = True
        for track, recording in cast(
            Iterable[tuple[UUID, UUID]],
            self.c.execute(
                text(
                    "SELECT r.subject_id,r.object_id FROM music_relations r "
                    "JOIN music_objects a ON a.id=r.subject_id AND a.scope_id=:s "
                    "JOIN music_objects b ON b.id=r.object_id AND b.scope_id=:s "
                    "WHERE r.scope_id=:s AND r.role='recording'"
                ),
                {"s": self.scope},
            ),
        ):
            self.audio.setdefault(track, set()).add(recording)

    @property
    def forms(self) -> dict[UUID, str]:
        """Work form per active work, the only objects a form decides anything for."""
        if self._forms is None:
            self._forms = {
                row[0]: row[1] or ""
                for row in self.c.execute(
                    text(
                        "SELECT o.id,p.data->>'work_form' FROM music_objects o "
                        "LEFT JOIN music_profiles p ON p.id=o.id AND p.scope_id=o.scope_id "
                        "WHERE o.scope_id=:s AND o.kind='work'"
                    ),
                    {"s": self.scope},
                )
            }
        return self._forms

    @property
    def recordings(self) -> list[UUID]:
        """Active recordings of the scope, the only objects that can hold coverage."""
        if self._recordings is None:
            self._recordings = list(
                self.c.execute(
                    text(
                        "SELECT id FROM music_objects WHERE scope_id=:s "
                        "AND kind='recording' ORDER BY id"
                    ),
                    {"s": self.scope},
                ).scalars()
            )
        return self._recordings

    def _kind(self, identifier: UUID) -> str | None:
        """One primary-key lookup per identifier, cached for the projection."""
        if identifier in self._unknown:
            return None
        if identifier not in self._kinds:
            kind = self.c.scalar(
                text("SELECT kind FROM music_objects WHERE id=:id AND scope_id=:s"),
                {"id": identifier, "s": self.scope},
            )
            if kind is None:
                self._unknown.add(identifier)
                return None
            self._kinds[identifier] = kind
        return self._kinds[identifier]

    def _form(self, identifier: UUID) -> str:
        return self.forms.get(identifier, "")

    def require(self, identifier: UUID, kind: str) -> None:
        if self._kind(identifier) != kind:
            raise ValueError("music.invalid_relation")

    def leaves(self, work: UUID, path: frozenset[UUID] = frozenset()) -> set[UUID]:
        self._load_relations()
        if work in path:
            raise ValueError("music.work_cycle")
        if work not in self._leaves:
            children = self.children.get(work, set())
            if children:
                self._leaves[work] = set().union(
                    *(self.leaves(child, path | {work}) for child in children)
                )
            else:
                self._leaves[work] = set() if self._form(work) == "folder" else {work}
        return self._leaves[work]

    def family(self, recording: UUID) -> set[UUID]:
        self._load_relations()
        self.require(recording, "recording")
        if recording not in self._families:
            result, pending = set(), [recording]
            while pending:
                node = pending.pop()
                if node not in result:
                    result.add(node)
                    pending.extend(self.recording_children.get(node, set()))
            self._families[recording] = result
        return self._families[recording]

    def recorded_leaves(self, recording: UUID) -> set[UUID]:
        self._load_relations()
        if recording not in self._coverage:
            family = self.family(recording)
            self._load_credits(family)
            explicit = set().union(*(self.credits.get(r, set()) for r in family))
            self._coverage[recording] = set().union(*(self.leaves(w) for w in explicit))
        return self._coverage[recording]

    def complete_works(self, recording: UUID) -> set[UUID]:
        leaves = self.recorded_leaves(recording)
        family = self.family(recording)
        self._load_credits(family)
        direct = set().union(*(self.credits.get(r, set()) for r in family))
        # A work can only be covered when it is an ancestor of a recorded leaf;
        # walking that closure avoids expanding leaves for the whole library.
        candidates = set(leaves)
        pending = list(leaves)
        while pending:
            for parent in self.parents.get(pending.pop(), ()):
                if parent not in candidates:
                    candidates.add(parent)
                    pending.append(parent)
        return direct | {w for w in candidates if (members := self.leaves(w)) and members <= leaves}

    def _projection(
        self, identifier: UUID, kind: str, compute: Callable[[], list[UUID]]
    ) -> list[UUID]:
        state = _state(self.c, self.scope, identifier)
        key = (self.scope, kind, identifier)
        if state is not None:
            cached = _cached(self.c.engine, key, state)
            if cached is not None:
                return cached
        lock = _key_lock(self.c.engine, key)
        with lock:
            if state is not None:
                cached = _cached(self.c.engine, key, state)
                if cached is not None:
                    return cached
            result = compute()
            if state is not None:
                _remember(self.c.engine, key, state, result)
            return result

    def complete_recordings(self, work: UUID) -> list[UUID]:
        self.require(work, "work")
        return self._projection(
            work, "complete_recordings", lambda: self._complete_recordings(work)
        )

    def _complete_recordings(self, work: UUID) -> list[UUID]:
        """Recordings that assert the whole work, not just one of its movements.

        The Python projection below walked every recording in the scope and, for
        each, expanded its family and credited-work leaves. On a scope with 12k
        recordings and a collection work with hundreds of children that was a
        ten-second, GIL-holding scan on every work page tab.

        This query answers the same question from the seeded neighbourhood only:
        a credited work can cover one of the work's leaves only when it is the
        work itself, one of its descendants, or one of its ancestors. Leaves are
        therefore expanded for that neighbourhood instead of the whole scope.
        A recording qualifies through a direct work credit, or when the set of
        its family's credited leaves contains every leaf of this work.
        """
        self.require(work, "work")
        rows = self.c.execute(
            text(
                """
WITH RECURSIVE
down(work_id) AS (
  SELECT CAST(:work AS uuid)
  UNION
  SELECT r.subject_id FROM music_relations r
  JOIN music_objects a ON a.id=r.subject_id AND a.scope_id=:s
  JOIN music_objects b ON b.id=r.object_id AND b.scope_id=:s
  JOIN down d ON r.object_id=d.work_id
  WHERE r.scope_id=:s AND r.role='parent_work'
),
up(work_id) AS (
  SELECT CAST(:work AS uuid)
  UNION
  SELECT r.object_id FROM music_relations r
  JOIN music_objects a ON a.id=r.subject_id AND a.scope_id=:s
  JOIN music_objects b ON b.id=r.object_id AND b.scope_id=:s
  JOIN up u ON r.subject_id=u.work_id
  WHERE r.scope_id=:s AND r.role='parent_work'
),
related AS (SELECT work_id FROM down UNION SELECT work_id FROM up),
work_leaves(work_id,leaf_id) AS (
  SELECT w.id,w.id FROM music_objects w
  JOIN related rel ON rel.work_id=w.id
  WHERE w.scope_id=:s AND w.kind='work'
    AND NOT EXISTS (SELECT 1 FROM music_relations c
      JOIN music_objects ca ON ca.id=c.subject_id AND ca.scope_id=:s
      WHERE c.object_id=w.id AND c.scope_id=:s AND c.role='parent_work')
    AND COALESCE((SELECT p.data->>'work_form' FROM music_profiles p
      WHERE p.id=w.id AND p.scope_id=:s),'')<>'folder'
  UNION
  SELECT r.object_id,wl.leaf_id FROM music_relations r
  JOIN music_objects a ON a.id=r.subject_id AND a.scope_id=:s
  JOIN music_objects b ON b.id=r.object_id AND b.scope_id=:s
  JOIN work_leaves wl ON wl.work_id=r.subject_id
  JOIN related rel ON rel.work_id=r.object_id
  WHERE r.scope_id=:s AND r.role='parent_work'
),
leaves AS (SELECT leaf_id FROM work_leaves WHERE work_id=CAST(:work AS uuid)),
leaf_count AS (SELECT count(*) AS n FROM leaves),
candidates AS (
  SELECT r.subject_id AS id FROM music_relations r
  JOIN music_objects a ON a.id=r.subject_id AND a.scope_id=:s AND a.kind='recording'
  JOIN music_objects b ON b.id=r.object_id AND b.scope_id=:s
  WHERE r.scope_id=:s AND r.role='work'
    AND r.object_id IN (SELECT work_id FROM related)
),
ancestors(seed_id,recording_id) AS (
  SELECT id,id FROM candidates
  UNION
  SELECT a.seed_id,r.object_id FROM ancestors a
  JOIN music_relations r ON r.subject_id=a.recording_id AND r.scope_id=:s
    AND r.role='parent_recording'
  JOIN music_objects a1 ON a1.id=r.subject_id AND a1.scope_id=:s AND a1.kind='recording'
  JOIN music_objects b1 ON b1.id=r.object_id AND b1.scope_id=:s AND b1.kind='recording'
),
covered AS (
  SELECT a.recording_id,wl.leaf_id FROM ancestors a
  JOIN music_relations c ON c.subject_id=a.seed_id AND c.scope_id=:s AND c.role='work'
  JOIN music_objects a2 ON a2.id=c.subject_id AND a2.scope_id=:s
  JOIN music_objects b2 ON b2.id=c.object_id AND b2.scope_id=:s
  JOIN work_leaves wl ON wl.work_id=c.object_id
  JOIN leaves l ON l.leaf_id=wl.leaf_id
),
counts AS (
  SELECT recording_id,count(DISTINCT leaf_id) AS n FROM covered GROUP BY recording_id
),
direct AS (
  SELECT r.subject_id AS id FROM music_relations r
  JOIN music_objects a ON a.id=r.subject_id AND a.scope_id=:s
  JOIN music_objects b ON b.id=r.object_id AND b.scope_id=:s
  WHERE r.scope_id=:s AND r.role='work' AND r.object_id=CAST(:work AS uuid)
)
SELECT o.id FROM music_objects o
WHERE o.scope_id=:s AND o.kind='recording'
AND (
  o.id IN (SELECT id FROM direct)
  OR (o.id IN (SELECT recording_id FROM counts WHERE n=(SELECT n FROM leaf_count))
      AND (SELECT n FROM leaf_count)>0)
)
ORDER BY o.id
"""
            ),
            {"s": self.scope, "work": work},
        )
        return [row[0] for row in rows]

    def album_parents(self, work: UUID) -> set[UUID]:
        self._load_relations()
        result, seen, pending = set(), set(), list(self.parents.get(work, set()))
        while pending:
            node = pending.pop()
            if node in seen:
                continue
            seen.add(node)
            if self._form(node) == "album":
                result.add(node)
            else:
                pending.extend(self.parents.get(node, set()))
        return result

    def display_works(self, recording: UUID) -> list[UUID]:
        self.require(recording, "recording")
        return self._projection(recording, "display_works", lambda: self._display_works(recording))

    def _display_works(self, recording: UUID) -> list[UUID]:
        covered = self.complete_works(recording)
        albums = set().union(*(self.album_parents(w) for w in covered))
        # A partial album is a navigation destination, not a complete-coverage fact.
        return sorted(albums | {w for w in covered if not self.album_parents(w)}, key=str)

    def child_range(self, work: UUID, recording: UUID) -> list[UUID]:
        self.require(work, "work")
        covered = self.recorded_leaves(recording)
        return [child for child in self.children.get(work, set()) if self.leaves(child) & covered]

    def release_range(
        self, release: UUID, work: UUID | None, recording: UUID | None
    ) -> dict[str, Any]:
        self.require(release, "release")
        if work is None and recording is None:
            raise ValueError("music.invalid_filter")
        self._load_relations()
        self._load_audio()
        # Every path ends in a leaf work, so the union of all works' leaves is
        # exactly the set of childless, non-folder works.
        allowed = {
            identifier
            for identifier in self.forms
            if not self.children.get(identifier) and self._form(identifier) != "folder"
        }
        if work:
            self.require(work, "work")
            allowed &= self.leaves(work)
        family = None
        if recording:
            family = self.family(recording)
            allowed &= self.recorded_leaves(recording)
        tracks: list[UUID] = list(
            self.c.execute(
                text(
                    "SELECT id FROM music_tracks WHERE scope_id=:s "
                    "AND release_id=:id AND active ORDER BY disc,position"
                ),
                {"s": self.scope, "id": release},
            ).scalars()
        )
        self._load_credits(tracks)
        matched, unknown = [], 0
        for track in tracks:
            audio = self.audio.get(track, set())
            if family is not None and not audio:
                release_audio = self.audio.get(release, set())
                if len(release_audio) == 1 and any(self.family(r) & family for r in release_audio):
                    audio = release_audio
                else:
                    unknown += 1
                    continue
            if family is not None and audio and not any(self.family(r) & family for r in audio):
                continue
            direct = self.credits.get(track, set())
            located = set().union(*(self.leaves(w) for w in direct))
            if not direct:
                candidates = set().union(*(self.recorded_leaves(r) for r in audio))
                # Multi-work recordings cannot locate individual tracks without credits.
                if len(candidates) == 1 or candidates and candidates <= allowed:
                    located = candidates
            # A broad group credit is ambiguous for a narrower requested range too.
            if located and located <= allowed:
                matched.append(track)
            elif not located or located & allowed:
                unknown += 1
        return {
            "track_ids": matched,
            "total_tracks": len(tracks),
            "unknown_tracks": unknown,
            "matched_tracks": len(matched),
        }
