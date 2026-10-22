"""Read-only complete-coverage projections and transient browsing ranges.

Explicit Recording -> Work credits assert complete performances. Track credits
locate audio; they never establish a complete performance by counting tracks.

Every projection here is read on first use. A browse request asks one question, and
building the whole scope up front cost 154 ms per projection: the list action built
it twice, and the coverage it needs is one work's reachable recordings.
"""

from functools import cached_property
from typing import Any
from uuid import UUID

from sqlalchemy import Connection, text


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
        self._forms: dict[UUID, str] | None = None
        self._recordings: list[UUID] | None = None
        self._kinds: dict[UUID, str] = {}
        self._unknown: set[UUID] = set()
        self._families: dict[UUID, set[UUID]] = {}
        self._leaves: dict[UUID, set[UUID]] = {}
        self._coverage: dict[UUID, set[UUID]] = {}

    def _load_relations(self) -> None:
        """Index the scoped relations once, requiring both endpoints to be active.

        The endpoint requirement is the one the recursive views state, so an archived
        object or an archived parent leaves no trace in any coverage answer.
        """
        if self._relations_loaded:
            return
        self._relations_loaded = True
        for r in self.c.execute(
            text(
                "SELECT r.subject_id,r.object_id,r.role FROM music_relations r "
                "JOIN music_objects a ON a.id=r.subject_id AND a.scope_id=:s "
                "JOIN music_objects b ON b.id=r.object_id AND b.scope_id=:s "
                "WHERE r.scope_id=:s AND r.role IN "
                "('parent_work','parent_recording','work','recording')"
            ),
            {"s": self.scope},
        ).mappings():
            a, b, role = r["subject_id"], r["object_id"], r["role"]
            if role == "parent_work":
                self.children.setdefault(b, set()).add(a)
                self.parents.setdefault(a, set()).add(b)
            elif role == "parent_recording":
                self.recording_children.setdefault(b, set()).add(a)
            elif role == "work":
                self.credits.setdefault(a, set()).add(b)
            elif role == "recording":
                self.audio.setdefault(a, set()).add(b)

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
            explicit = set().union(*(self.credits.get(r, set()) for r in self.family(recording)))
            self._coverage[recording] = set().union(*(self.leaves(w) for w in explicit))
        return self._coverage[recording]

    @cached_property
    def work_leaves(self) -> dict[UUID, set[UUID]]:
        return {identifier: self.leaves(identifier) for identifier in self.forms}

    def complete_works(self, recording: UUID) -> set[UUID]:
        leaves = self.recorded_leaves(recording)
        direct = set().union(*(self.credits.get(r, set()) for r in self.family(recording)))
        return direct | {
            w for w, members in self.work_leaves.items() if members and members <= leaves
        }

    def complete_recordings(self, work: UUID) -> list[UUID]:
        self.require(work, "work")
        members = self.leaves(work)
        return [
            r
            for r in self.recordings
            if (
                work in self.credits.get(r, set())
                or (members and members <= self.recorded_leaves(r))
            )
        ]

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
        allowed = set().union(*self.work_leaves.values())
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
