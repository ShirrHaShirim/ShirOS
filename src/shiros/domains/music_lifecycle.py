"""Music entity lifecycle: atomic merge, protected archive and logical delete.

Identity comes first. A merge never reclassifies anything: only objects of the same
scope and kind may be merged, the surviving record keeps its own id, kind, work form
and classification, and titles are never identity evidence. An album or collection
Work can never absorb an independent song Work.

History is append-only in this domain, so a merge never rewrites and never duplicates an
existing review, membership, listening event or history row. Reviews, favourite
memberships and listening sessions are read through an ordered lineage projection that
keeps each row's own date and sequence, so a scope-wide total never double counts, a
replayed external event still matches its single original row, and a superseded state
can never impersonate a newer one. Mutable structural rows (relations, taxonomy links,
tracks, playback sources) are rerouted, and every superseded id keeps an immutable
redirect so old links and exports stay resolvable. The whole commit runs inside the
caller's single transaction, so any failure leaves no half-rerouted graph behind.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Sequence
from itertools import combinations
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Connection, text

from shiros.domains import music_catalog
from shiros.domains.music import (
    MusicRequest,
    _detail,
    _object,
    _provenance,
    _rows,
    _safe,
    _snapshot,
)
from shiros.identity import audit

# Every kind this domain can merge. A track is structural: it belongs to exactly one
# Release position, so it is only merged with a track of the same Release.
MERGE_KINDS = ("release", "work", "recording", "person", "group", "organization", "track")
PROFILE_TEXT = (
    "description",
    "personal_notes",
    "source_notes",
    "lyrics",
    "critical_reception",
    "recording_history",
)
PROFILE_LIST = ("aliases", "music_classes", "roles")
PROFILE_DICT = ("image_attributions", "image_frames")
# Bounded exactly like the editable model, so a merge can never persist a profile that a
# later save would refuse to read back.
PROFILE_LIMITS = {"aliases": 50, "music_classes": 8, "roles": 30}
PROFILE_SCALAR = (
    "music_class",
    "work_form",
    "composed_on",
    "released_on",
    "medium",
    "edition",
    "country",
    "official_url",
    "founded_on",
    "dissolved_on",
    "born_on",
    "died_on",
)
# Real-world identity evidence. Unequal values mean these are two different entities.
IDENTITY_BLOCKING = ("born_on", "died_on", "founded_on", "dissolved_on", "country")
# Kind-specific evidence that two records of the same kind are still different physical
# recordings, releases or Works. A field both records declare has to agree; a value only
# one side carries stays adoptable, exactly like the merge itself. Titles are never
# identity evidence, so they are never consulted here.
TABLE_IDENTITY_FIELDS: dict[str, tuple[str, ...]] = {
    "recording": ("recorded_on", "location"),
    "release": ("catalogue", "barcode"),
}
TABLE_FOR_KIND = {"recording": "music_recordings", "release": "music_releases"}
PROFILE_IDENTITY_FIELDS: dict[str, tuple[str, ...]] = {
    "release": ("medium", "edition", "released_on"),
}
# A superseded id can itself be superseded later, so an old link resolves through the
# whole chain. The cap only exists so corrupt or hand-written mappings cannot spin.
REDIRECT_HOPS = 32


def _declared_classes(profile: dict[str, Any]) -> set[str]:
    """The classes one record declares itself, the list and the legacy scalar unified."""
    values = {str(value) for value in profile.get("music_classes") or []}
    scalar = _text(profile.get("music_class")).strip()
    if scalar:
        values.add(scalar)
    return {value for value in values if value}


def _identity_conflicts(
    c: Connection,
    scope: UUID,
    kind: str,
    target: dict[str, Any],
    source: dict[str, Any],
    target_profile: dict[str, Any],
    source_profile: dict[str, Any],
    *,
    table_rows: dict[UUID, dict[str, Any]] | None = None,
    composer_ids: dict[UUID, set[UUID]] | None = None,
) -> list[dict[str, Any]]:
    """Identity evidence for one proposed source, by kind.

    The survivor keeps its own values, so a disagreement the merge would hide has to
    block it: a different session date or venue is a different recording, and a
    different barcode, catalogue number, medium or edition is a different release. Two
    Works are the same Work only when their declared classes agree and their composer
    credits are not disjoint, because rerouting the edges would otherwise put two
    composers on one Work.
    """
    conflicts: list[dict[str, Any]] = []

    def compare(code: str, field: str, target_value: Any, source_value: Any) -> None:
        if _has_value(target_value) and _has_value(source_value) and target_value != source_value:
            conflicts.append(_conflict(code, field, str(target_value), str(source_value)))

    table = TABLE_FOR_KIND.get(kind)
    if table:
        fields = TABLE_IDENTITY_FIELDS[kind]
        # The kind tables only carry the kind's own facts; the scope lives on the object
        # record, so it is filtered through the join instead of assuming a scope column.
        rows = (
            table_rows
            if table_rows is not None
            else {
                row["id"]: row
                for row in _rows(
                    c,
                    f"SELECT o.id,{','.join(f'k.{field}' for field in fields)} "
                    f"FROM {table} k JOIN music_object_records o ON o.id=k.id "
                    "WHERE o.scope_id=:s AND o.id=ANY(:ids)",
                    s=scope,
                    ids=[target["id"], source["id"]],
                )
            }
        )
        code = f"music.merge_{kind}_identity_conflict"
        for field in fields:
            compare(
                code,
                field,
                rows.get(target["id"], {}).get(field),
                rows.get(source["id"], {}).get(field),
            )
    for field in PROFILE_IDENTITY_FIELDS.get(kind, ()):
        compare(
            "music.merge_release_identity_conflict",
            field,
            target_profile.get(field),
            source_profile.get(field),
        )
    if kind == "work":
        composers = composer_ids
        if composers is None:
            composers = {}
            for row in _rows(
                c,
                "SELECT subject_id,object_id FROM music_relations WHERE scope_id=:s "
                "AND role='composer' AND subject_id=ANY(:ids)",
                s=scope,
                ids=[target["id"], source["id"]],
            ):
                composers.setdefault(row["subject_id"], set()).add(row["object_id"])
        target_composers = composers.get(target["id"], set())
        source_composers = composers.get(source["id"], set())
        if target_composers and source_composers and not target_composers & source_composers:
            conflicts.append(
                _conflict(
                    "music.merge_work_composer_conflict",
                    "composer",
                    ",".join(sorted(str(value) for value in target_composers)),
                    ",".join(sorted(str(value) for value in source_composers)),
                )
            )
        # The scalar `music_class` check above only sees the legacy single value; the
        # effective declaration is the `music_classes` list plus that scalar. Compare
        # those, and never report the scalar-only disagreement twice.
        scalar_disagrees = bool(
            _text(target_profile.get("music_class")).strip()
            and _text(source_profile.get("music_class")).strip()
            and target_profile.get("music_class") != source_profile.get("music_class")
        )
        target_classes = _declared_classes(target_profile)
        source_classes = _declared_classes(source_profile)
        if (
            not scalar_disagrees
            and target_classes
            and source_classes
            and target_classes != source_classes
        ):
            conflicts.append(
                _conflict(
                    "music.merge_class_mismatch",
                    "music_class",
                    ",".join(sorted(target_classes)),
                    ",".join(sorted(source_classes)),
                )
            )
    return conflicts


def _source_identity_conflicts(
    c: Connection, scope: UUID, kind: str, sources: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Missing survivor facts must not conceal disagreement between two sources."""
    sources = [source for source in sources if source["kind"] == kind]
    if len(sources) < 2:
        return []
    identifiers = [source["id"] for source in sources]
    profiles = {
        row["id"]: row["data"]
        for row in _rows(
            c,
            "SELECT id,data FROM music_profiles WHERE scope_id=:s AND id=ANY(:ids)",
            s=scope,
            ids=identifiers,
        )
    }
    # Cache facts once: pairwise validation must not issue O(source_count**2) queries.
    table_rows: dict[UUID, dict[str, Any]] = {}
    table = TABLE_FOR_KIND.get(kind)
    if table:
        table_rows = {
            row["id"]: row
            for row in _rows(
                c,
                f"SELECT k.* FROM {table} k JOIN music_object_records o ON o.id=k.id "
                "WHERE o.scope_id=:s AND o.id=ANY(:ids)",
                s=scope,
                ids=identifiers,
            )
        }
    composers: dict[UUID, set[UUID]] = {}
    if kind == "work":
        for row in _rows(
            c,
            "SELECT subject_id,object_id FROM music_relations WHERE scope_id=:s "
            "AND role='composer' AND subject_id=ANY(:ids)",
            s=scope,
            ids=identifiers,
        ):
            composers.setdefault(row["subject_id"], set()).add(row["object_id"])
    conflicts: list[dict[str, Any]] = []
    for left, right in combinations(sources, 2):
        left_profile = profiles.get(left["id"], {})
        right_profile = profiles.get(right["id"], {})
        fields = [("music_class", "music.merge_class_mismatch")]
        if kind in ("person", "group", "organization"):
            fields.extend((field, "music.merge_identity_conflict") for field in IDENTITY_BLOCKING)
        for field, code in fields:
            left_fact, right_fact = left_profile.get(field), right_profile.get(field)
            if _has_value(left_fact) and _has_value(right_fact) and left_fact != right_fact:
                conflicts.append(_conflict(code, field, str(left_fact), str(right_fact)))
        conflicts.extend(
            _identity_conflicts(
                c,
                scope,
                kind,
                left,
                right,
                left_profile,
                right_profile,
                table_rows=table_rows,
                composer_ids=composers,
            )
        )
    return conflicts


def _conflict(
    code: str, field: str, target: Any, source: Any, *, blocking: bool = True
) -> dict[str, Any]:
    return {
        "code": code,
        "field": field,
        "target": target,
        "source": source,
        "blocking": bool(blocking),
    }


def _summary(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": item["id"],
        "kind": item["kind"],
        "title": item["title"],
        "revision": item["revision"],
        "work_form": item.get("work_form", ""),
        "music_class": item.get("music_class", ""),
        "image_id": item.get("image_id"),
        "catalogue": item.get("catalogue"),
        "release_year": item.get("release_year"),
        "location": item.get("location", ""),
        "recorded_on": item.get("recorded_on"),
    }


def _text(value: Any) -> str:
    return value if isinstance(value, str) else ("" if value is None else str(value))


def _has_value(value: Any) -> bool:
    if value is None:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, (list, dict, set, tuple)):
        return bool(value)
    return True


def _profile(c: Connection, scope: UUID, identifier: UUID) -> dict[str, Any]:
    return (
        c.scalar(
            text("SELECT data FROM music_profiles WHERE id=:id AND scope_id=:s"),
            {"id": identifier, "s": scope},
        )
        or {}
    )


def _write_profile(c: Connection, scope: UUID, identifier: UUID, data: dict[str, Any]) -> None:
    c.execute(
        text(
            "INSERT INTO music_profiles VALUES (:id,:s,CAST(:d AS jsonb)) "
            "ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data"
        ),
        {"id": identifier, "s": scope, "d": json.dumps(data, default=str)},
    )


def _count(c: Connection, sql: str, **params: Any) -> int:
    return int(c.scalar(text(sql), params) or 0)


def _digest(rows: Sequence[Any]) -> str:
    return hashlib.sha256(
        "|".join(",".join(str(value) for value in row) for row in rows).encode("utf-8")
    ).hexdigest()


def _graph_digest(c: Connection, scope: UUID, identifiers: list[UUID]) -> dict[str, str]:
    """Exact edges, positions and classifications a merge would reroute.

    This is the relationship half of the preview authorization: every credit and every
    track position that touches the surviving record or a superseded one is hashed, so a
    relation added or removed after the preview makes the token stale.
    """
    parameters = {"s": scope, "ids": identifiers}
    return {
        "edges": _digest(
            c.execute(
                text(
                    "SELECT subject_id,object_id,role FROM music_relations "
                    "WHERE scope_id=:s AND (subject_id=ANY(:ids) OR object_id=ANY(:ids)) "
                    "ORDER BY subject_id,object_id,role"
                ),
                parameters,
            ).all()
        ),
        "tracks": _digest(
            c.execute(
                text(
                    "SELECT id,release_id,disc,position FROM music_tracks "
                    "WHERE scope_id=:s AND (id=ANY(:ids) OR release_id=ANY(:ids)) "
                    "ORDER BY release_id,disc,position,id"
                ),
                parameters,
            ).all()
        ),
        "links": _digest(
            c.execute(
                text(
                    "SELECT object_id,namespace,node_id FROM music_taxonomy_links "
                    "WHERE scope_id=:s AND object_id=ANY(:ids) "
                    "ORDER BY object_id,namespace,node_id"
                ),
                parameters,
            ).all()
        ),
    }


def _review_dates(c: Connection, scope: UUID, identifier: UUID) -> list[Any]:
    """The effective date of every review, which is what orders the rating surface."""
    return [
        row["at"]
        for row in _rows(
            c,
            "SELECT coalesce(original_at,created_at) AS at FROM music_reviews "
            "WHERE scope_id=:s AND object_id=:id",
            s=scope,
            id=identifier,
        )
    ]


def _membership_libraries(c: Connection, scope: UUID, identifier: UUID) -> list[tuple[str, int]]:
    """Library timelines in their own event order, so the newest state can be compared."""
    return [
        (str(row["library"]), int(row["sequence"]))
        for row in _rows(
            c,
            "SELECT library,sequence FROM music_memberships "
            "WHERE scope_id=:s AND object_id=:id ORDER BY library,sequence",
            s=scope,
            id=identifier,
        )
    ]


def _personal_history(c: Connection, scope: UUID, identifier: UUID) -> dict[str, int]:
    """Owner material that must never be lost or double counted by accident."""
    return {
        "reviews": _count(
            c,
            "SELECT count(*) FROM music_reviews WHERE scope_id=:s AND object_id=:id",
            s=scope,
            id=identifier,
        ),
        "memberships": _count(
            c,
            "SELECT count(*) FROM music_memberships WHERE scope_id=:s AND object_id=:id",
            s=scope,
            id=identifier,
        ),
        "listening": _count(
            c,
            "SELECT count(*) FROM music_listening_events WHERE scope_id=:s AND object_id=:id",
            s=scope,
            id=identifier,
        ),
        "playback_sources": _count(
            c,
            "SELECT count(*) FROM music_playback_sources WHERE scope_id=:s AND object_id=:id",
            s=scope,
            id=identifier,
        ),
    }


def _group_of(c: Connection, scope: UUID, identifier: UUID) -> UUID | None:
    """The explicit recording group this recording belongs to, if any."""
    value = c.scalar(
        text(
            "SELECT object_id FROM music_relations WHERE scope_id=:s "
            "AND subject_id=:id AND role='parent_recording' LIMIT 1"
        ),
        {"s": scope, "id": identifier},
    )
    return UUID(str(value)) if value is not None else None


def _has_parent_work(c: Connection, scope: UUID, identifier: UUID) -> bool:
    return bool(
        c.scalar(
            text(
                "SELECT 1 FROM music_relations WHERE scope_id=:s "
                "AND subject_id=:id AND role='parent_work' LIMIT 1"
            ),
            {"s": scope, "id": identifier},
        )
    )


def _positions(c: Connection, scope: UUID, release: UUID) -> set[tuple[int, int]]:
    return {
        (int(row["disc"]), int(row["position"]))
        for row in _rows(
            c,
            "SELECT disc,position FROM music_tracks "
            "WHERE scope_id=:s AND release_id=:id AND active",
            s=scope,
            id=release,
        )
    }


def _tracks(c: Connection, scope: UUID, release: UUID) -> list[dict[str, Any]]:
    return _rows(
        c,
        "SELECT id,disc,position FROM music_tracks WHERE scope_id=:s AND release_id=:id AND active "
        "ORDER BY disc,position",
        s=scope,
        id=release,
    )


def _relation_evidence(c: Connection, scope: UUID, identifiers: list[UUID]) -> list[dict[str, Any]]:
    """Every credit touching these records, named and with its detail payload.

    The detail columns travel with the edge because two duplicates can carry different
    performance roles, dates or source text; without them a collapse would look like a
    loss instead of a visible merge of the two payloads.
    """
    return [
        dict(row)
        for row in _rows(
            c,
            "SELECT r.subject_id,r.object_id,r.role,"
            "COALESCE(d.performance_role,'') AS performance_role,"
            "d.started_on,d.ended_on,COALESCE(d.source_text,'') AS source_text,"
            "subject.kind AS subject_kind,subject.title AS subject_title,"
            "object.kind AS object_kind,object.title AS object_title "
            "FROM music_relations r "
            "JOIN music_objects subject ON subject.id=r.subject_id "
            "AND subject.scope_id=r.scope_id "
            "JOIN music_objects object ON object.id=r.object_id "
            "AND object.scope_id=r.scope_id "
            "LEFT JOIN music_relation_details d ON d.subject_id=r.subject_id "
            "AND d.object_id=r.object_id AND d.role=r.role "
            "WHERE r.scope_id=:s AND (r.subject_id=ANY(:ids) OR r.object_id=ANY(:ids)) "
            "ORDER BY r.subject_id,r.role,r.object_id",
            s=scope,
            ids=identifiers,
        )
    ]


def _group_edges(c: Connection, scope: UUID) -> list[tuple[UUID, UUID]]:
    """Every explicit recording-group edge in the scope, as (child, parent)."""
    return [
        (row["subject_id"], row["object_id"])
        for row in _rows(
            c,
            "SELECT subject_id,object_id FROM music_relations "
            "WHERE scope_id=:s AND role='parent_recording'",
            s=scope,
        )
    ]


def _nested_groups(
    edges: list[tuple[UUID, UUID]], target_id: UUID, source_ids: set[UUID]
) -> list[tuple[UUID, UUID]]:
    """Group edges the reroute would leave nested more than one level deep.

    A recording is either a group or a member of one, never both, and a group is never
    reusable as its own descendant. The whole parent_recording graph is simulated after
    the reroute so a chain built out of several merges is caught before it is written.
    """
    rerouted: set[tuple[UUID, UUID]] = set()
    for child, parent in edges:
        new_child = target_id if child in source_ids else child
        new_parent = target_id if parent in source_ids else parent
        if new_child != new_parent:  # a self-reference is dropped, never persisted
            rerouted.add((new_child, new_parent))
    as_child = {child for child, _ in rerouted}
    as_parent = {parent for _, parent in rerouted}
    involved = {target_id, *source_ids}
    return sorted(
        (child, parent)
        for child, parent in rerouted
        if (child in involved or parent in involved) and (child in as_parent or parent in as_child)
    )


def _merged_work_cycle(
    c: Connection, scope: UUID, target_id: UUID, source_ids: set[UUID]
) -> tuple[UUID, UUID] | None:
    """Detect a cycle through the survivor after collapsing every source at once."""
    parents: dict[UUID, set[UUID]] = {}
    for row in _rows(
        c,
        "SELECT r.subject_id,r.object_id FROM music_relations r "
        "WHERE r.scope_id=:s AND r.role='parent_work'",
        s=scope,
    ):
        child, parent = row["subject_id"], row["object_id"]
        child = target_id if child in source_ids else child
        parent = target_id if parent in source_ids else parent
        if child != parent:  # _move_relations drops collapsed self-edges.
            parents.setdefault(child, set()).add(parent)
    # Any cycle introduced by this mapping includes target_id. Ignore unrelated
    # legacy cycles, and use an iterative walk so deep Work trees cannot recurse out.
    pending = [target_id]
    visited: set[UUID] = set()
    while pending:
        child = pending.pop()
        if child in visited:
            continue
        visited.add(child)
        for parent in sorted(parents.get(child, set())):
            if parent == target_id:
                return child, parent
            if parent not in visited:
                pending.append(parent)
    return None


def fingerprint(
    scope: UUID,
    target: dict[str, Any],
    sources: list[dict[str, Any]],
    renumber: bool,
    evidence: dict[str, Any] | None = None,
) -> str:
    """Authorize one merge of exactly one entity state.

    Covers the scope, the surviving revision, every source revision, and the exact
    relation, track, link and personal-history evidence the preview reported. A commit
    can therefore only apply what the caller saw: a credit added or removed on any
    involved record, or a changed conflict, invalidates the token.
    """
    payload = {
        "scope": str(scope),
        "renumber_tracks": bool(renumber),
        "target": [str(target["id"]), target["kind"], int(target["revision"])],
        "sources": sorted(
            [str(item["id"]), item["kind"], int(item["revision"])] for item in sources
        ),
        "evidence": evidence or {},
    }
    return hashlib.sha256(
        # Evidence carries ids and timestamps, so it is encoded with a stable string
        # fallback rather than assuming everything is already JSON-native.
        json.dumps(payload, sort_keys=True, ensure_ascii=False, default=str).encode("utf-8")
    ).hexdigest()


def analyse(
    c: Connection,
    scope: UUID,
    target_id: UUID,
    source_ids: set[UUID],
    *,
    renumber_tracks: bool = False,
) -> dict[str, Any]:
    """Read-only compatibility and collision analysis for one proposed merge."""
    if not source_ids:
        raise ValueError("music.merge_required")
    if target_id in source_ids:
        raise ValueError("music.merge_target_in_sources")
    target = _object(c, scope, target_id)
    if target["kind"] not in MERGE_KINDS:
        raise ValueError("music.merge_kind_mismatch")
    sources = [_object(c, scope, identifier) for identifier in sorted(source_ids)]
    conflicts: list[dict[str, Any]] = []
    dropped: list[dict[str, Any]] = []
    transfer: dict[str, Any] = {
        "relations_out": 0,
        "relations_in": 0,
        "relation_duplicates": 0,
        "tracks": 0,
        "tracks_renumbered": 0,
        "reviews": 0,
        "memberships": 0,
        "listening": 0,
        "playback_sources": 0,
        "tags": 0,
        "genres": 0,
        "identities": 0,
        "child_recordings": 0,
        "images": [],
    }
    target_profile = _profile(c, scope, target_id)
    target_group = _group_of(c, scope, target_id)
    occupied = _positions(c, scope, target_id) if target["kind"] == "release" else set()
    target_out = {
        (row["object_id"], row["role"])
        for row in _rows(
            c,
            "SELECT object_id,role FROM music_relations WHERE scope_id=:s AND subject_id=:id",
            s=scope,
            id=target_id,
        )
    }
    target_in = {
        (row["subject_id"], row["role"])
        for row in _rows(
            c,
            "SELECT subject_id,role FROM music_relations WHERE scope_id=:s AND object_id=:id",
            s=scope,
            id=target_id,
        )
    }
    for source in sources:
        if source["kind"] != target["kind"]:
            conflicts.append(
                _conflict("music.merge_kind_mismatch", "kind", target["kind"], source["kind"])
            )
            continue
        profile = _profile(c, scope, source["id"])
        # Work form decides which entity the record is, so it must agree exactly: an
        # album or collection Work never absorbs an independent song Work, and a song
        # never absorbs an album, even when only one side declares a form.
        target_form = _text(target_profile.get("work_form"))
        source_form = _text(profile.get("work_form"))
        if target_form != source_form:
            conflicts.append(
                _conflict("music.merge_work_form_mismatch", "work_form", target_form, source_form)
            )
        # An undeclared musical class is simply unclassified and can be adopted; two
        # different declared classes are not the same entity.
        target_class = _text(target_profile.get("music_class"))
        source_class = _text(profile.get("music_class"))
        if target_class.strip() and source_class.strip() and target_class != source_class:
            conflicts.append(
                _conflict("music.merge_class_mismatch", "music_class", target_class, source_class)
            )
        if target["kind"] in ("person", "group", "organization"):
            for field in IDENTITY_BLOCKING:
                target_fact, source_fact = target_profile.get(field), profile.get(field)
                if (
                    _has_value(target_fact)
                    and _has_value(source_fact)
                    and target_fact != source_fact
                ):
                    conflicts.append(
                        _conflict(
                            "music.merge_identity_conflict",
                            field,
                            str(target_fact),
                            str(source_fact),
                        )
                    )
        # Kind-specific identity evidence: a second recording, release or Work whose own
        # declared facts disagree with the survivor.
        conflicts.extend(
            _identity_conflicts(
                c,
                scope,
                str(target["kind"]),
                target,
                source,
                target_profile,
                profile,
            )
        )
        if target["kind"] == "track":
            target_release = c.scalar(
                text("SELECT release_id FROM music_tracks WHERE id=:id"), {"id": target_id}
            )
            source_release = c.scalar(
                text("SELECT release_id FROM music_tracks WHERE id=:id"), {"id": source["id"]}
            )
            if target_release != source_release:
                conflicts.append(
                    _conflict(
                        "music.merge_release_mismatch",
                        "release_id",
                        str(target_release),
                        str(source_release),
                    )
                )
        if target["kind"] == "release":
            for track in _tracks(c, scope, source["id"]):
                transfer["tracks"] += 1
                if (int(track["disc"]), int(track["position"])) not in occupied:
                    continue
                if renumber_tracks:
                    transfer["tracks_renumbered"] += 1
                else:
                    conflicts.append(
                        _conflict(
                            "music.merge_track_position_conflict",
                            "position",
                            str(target_id),
                            f"{track['disc']}.{track['position']}",
                        )
                    )
        # Enumerate the credits themselves, not just their number: the caller has to be
        # able to see which edge is kept, which is rerouted and which collapses.
        for relation in _relation_evidence(c, scope, [source["id"]]):
            outgoing = relation["subject_id"] == source["id"]
            if outgoing:
                transfer["relations_out"] += 1
                kept_key = (relation["object_id"], relation["role"])
                other_end = relation["object_id"]
                duplicate = kept_key in target_out
            else:
                transfer["relations_in"] += 1
                kept_key = (relation["subject_id"], relation["role"])
                other_end = relation["subject_id"]
                duplicate = kept_key in target_in
            if other_end != target_id and not duplicate:
                continue
            transfer["relation_duplicates"] += 1
            dropped.append(
                {
                    "subject_id": str(relation["subject_id"]),
                    "object_id": str(relation["object_id"]),
                    "role": relation["role"],
                    "performance_role": relation["performance_role"],
                    "started_on": relation["started_on"],
                    "ended_on": relation["ended_on"],
                    "source_text": relation["source_text"],
                    "subject_title": relation["subject_title"],
                    "object_title": relation["object_title"],
                    "reason": "self" if other_end == target_id else "duplicate",
                }
            )
        shared_dates = set(_review_dates(c, scope, target_id)) & set(
            _review_dates(c, scope, source["id"])
        )
        if shared_dates:
            # Same instant on both sides: the copied review keeps its own date and the
            # original order inside each side, so the tie is reported rather than hidden.
            conflicts.append(
                _conflict(
                    "music.merge_review_date_tie",
                    "original_at",
                    str(target_id),
                    str(source["id"]),
                    blocking=False,
                )
            )
        shared_libraries = sorted(
            {library for library, _ in _membership_libraries(c, scope, target_id)}
            & {library for library, _ in _membership_libraries(c, scope, source["id"])}
        )
        if shared_libraries:
            # Both sides carry a favourite timeline for the same library: only the more
            # recent one is carried forward, so an old favourite cannot override it.
            conflicts.append(
                _conflict(
                    "music.merge_membership_library",
                    "library",
                    ",".join(shared_libraries),
                    str(source["id"]),
                    blocking=False,
                )
            )
        history = _personal_history(c, scope, source["id"])
        for key, value in history.items():
            transfer[key] += value
        if target_group and (history["reviews"] or history["memberships"] or history["listening"]):
            conflicts.append(
                _conflict(
                    "music.merge_grouped_recording_history",
                    "parent_recording",
                    str(target_group),
                    str(source["id"]),
                    blocking=False,
                )
            )
        for namespace, key in (("tag", "tags"), ("genre", "genres"), ("identity", "identities")):
            transfer[key] += _count(
                c,
                "SELECT count(*) FROM music_taxonomy_links l JOIN music_taxonomy n "
                "ON n.id=l.node_id AND n.scope_id=l.scope_id WHERE l.scope_id=:s "
                "AND l.object_id=:id AND l.namespace=:ns AND NOT n.deleted",
                s=scope,
                id=source["id"],
                ns=namespace,
            )
        transfer["child_recordings"] += _count(
            c,
            "SELECT count(*) FROM music_relations WHERE scope_id=:s AND object_id=:id "
            "AND role='parent_recording'",
            s=scope,
            id=source["id"],
        )
        if source.get("image_id"):
            transfer["images"].append(str(source["image_id"]))
            if target.get("image_id"):
                conflicts.append(
                    _conflict(
                        "music.merge_image_conflict",
                        "image_id",
                        str(target["image_id"]),
                        str(source["image_id"]),
                        blocking=False,
                    )
                )
        if target["kind"] == "work" and _has_parent_work(c, scope, source["id"]):
            # The superseded Work keeps its own parent_work edges in the redirect
            # snapshot; the survivor never silently changes its place in a collection.
            conflicts.append(
                _conflict(
                    "music.merge_collection_membership",
                    "parent_work",
                    str(target_id),
                    str(source["id"]),
                    blocking=False,
                )
            )
    conflicts.extend(_source_identity_conflicts(c, scope, str(target["kind"]), sources))
    if target["kind"] == "work":
        cycle = _merged_work_cycle(c, scope, target_id, source_ids)
        if cycle is not None:
            child, parent = cycle
            conflicts.append(_conflict("music.work_cycle", "parent_work", str(child), str(parent)))
    # A merge must not build a two-level recording group or make a group its own
    # descendant. The whole parent_recording graph is simulated after the reroute, so a
    # chain assembled through earlier merges is caught here too.
    for child, parent in _nested_groups(_group_edges(c, scope), target_id, set(source_ids)):
        conflicts.append(
            _conflict("music.recording_nesting", "parent_recording", str(child), str(parent))
        )
    involved = [target_id, *sorted(source_ids)]
    evidence = {
        # The relationship half of the authorization: any credit or track position that
        # changes on an involved record without bumping its revision still invalidates
        # the token, because the digest covers the edges themselves.
        "graph": _graph_digest(c, scope, involved),
        "history": {
            str(identifier): _personal_history(c, scope, identifier) for identifier in involved
        },
        "conflicts": conflicts,
        "dropped": dropped,
    }
    return {
        "kind": target["kind"],
        "target": _summary(_detail(c, scope, target_id)),
        "sources": [_summary(_detail(c, scope, item["id"])) for item in sources],
        "conflicts": conflicts,
        "blocking": any(item["blocking"] for item in conflicts),
        "transfer": transfer,
        "relations": {
            "target": _relation_evidence(c, scope, [target_id]),
            "sources": {
                str(item["id"]): _relation_evidence(c, scope, [item["id"]]) for item in sources
            },
            "dropped": dropped,
        },
        "token": fingerprint(scope, target, sources, renumber_tracks, evidence),
        "renumber_tracks": bool(renumber_tracks),
    }


def preview(c: Connection, scope: UUID, r: MusicRequest) -> dict[str, Any]:
    if r.id is None:
        raise ValueError("music.id_required")
    plan = analyse(c, scope, r.id, set(r.object_ids), renumber_tracks=bool(r.renumber_tracks))
    return {"preview": plan, "token": plan["token"], "blocking": plan["blocking"]}


def redirect(c: Connection, scope: UUID, identifier: UUID) -> dict[str, Any] | None:
    """Old-id mapping of a superseded record, resolved to the surviving record.

    The first row is the caller's own mapping, which is what an old link reports:
    `old_id`, `kind`, `action`, `reason` and the immediate `target_id`. Because a
    survivor can itself be merged later, the walk continues until it reaches a live
    object, so an id superseded twice resolves to the final record instead of a
    dead end. `final_id` is null when nothing live remains (a tombstone, an archived
    leaf, a corrupt mapping or a loop); `depth`, `chain` and `cycle` keep the
    resolution transparent, alongside the original information.
    """
    first = (
        c.execute(
            text(
                "SELECT r.old_id,r.kind,r.action,r.target_id,r.reason,r.created_at,"
                "o.title AS target_title FROM music_lifecycle_redirects r "
                "LEFT JOIN music_object_records o ON o.id=r.target_id AND o.scope_id=r.scope_id "
                "WHERE r.old_id=:id AND r.scope_id=:s"
            ),
            {"id": identifier, "s": scope},
        )
        .mappings()
        .first()
    )
    if first is None:
        return None
    result = dict(first)
    current = first["target_id"]
    seen = {identifier}
    chain: list[UUID] = []
    depth = 0
    cycle = False
    while current is not None and depth < REDIRECT_HOPS:
        if current in seen:
            cycle = True
            break
        seen.add(current)
        following = c.scalar(
            text(
                "SELECT target_id FROM music_lifecycle_redirects WHERE old_id=:id AND scope_id=:s"
            ),
            {"id": current, "s": scope},
        )
        if following is None:
            break
        chain.append(current)
        current = following
        depth += 1
    resolved = bool(
        current is not None
        and not cycle
        and c.scalar(
            text("SELECT 1 FROM music_objects WHERE id=:id AND scope_id=:s"),
            {"id": current, "s": scope},
        )
    )
    result["final_id"] = current if resolved else None
    result["final"] = resolved
    result["depth"] = depth
    result["chain"] = chain
    result["cycle"] = cycle
    return result


def superseded_ids(c: Connection, scope: UUID, identifier: UUID) -> list[UUID]:
    """Every id that was merged into this record, transitively.

    Chained merges (A into B, then B into C) resolve to the whole lineage, so a
    projection never has to guess how many hops to follow.
    """
    return [
        row["old_id"]
        for row in _rows(
            c,
            "WITH RECURSIVE lineage(old_id) AS ("
            "  SELECT old_id FROM music_lifecycle_redirects WHERE scope_id=:s "
            "  AND target_id=CAST(:id AS uuid) AND action='merged'"
            "  UNION"
            "  SELECT r.old_id FROM music_lifecycle_redirects r JOIN lineage l "
            "  ON r.target_id=l.old_id AND r.scope_id=:s AND r.action='merged'"
            ") SELECT old_id FROM lineage",
            s=scope,
            id=identifier,
        )
    ]


def effective_listening(
    c: Connection,
    scope: UUID,
    identifier: UUID,
    limit: int = 100,
    *,
    identifiers: list[UUID] | None = None,
) -> list[dict[str, Any]]:
    """This record's sessions, including those that belong to merged-away ids.

    The immutable originals are never copied, so a scope-wide total keeps counting each
    session exactly once; the projection only re-attributes them for the survivor, and a
    replayed source_event_id keeps matching its single original row.
    """
    return _rows(
        c,
        "SELECT * FROM music_listening_events WHERE scope_id=:s "
        "AND object_id=ANY(:ids) ORDER BY started_at DESC LIMIT :limit",
        s=scope,
        ids=identifiers if identifiers is not None else canonical_ids(c, scope, identifier),
        limit=limit,
    )


def canonical_ids(c: Connection, scope: UUID, identifier: UUID) -> list[UUID]:
    """The record itself plus every id that was merged into it, in any number of hops."""
    return [identifier, *superseded_ids(c, scope, identifier)]


def effective_memberships(
    c: Connection,
    scope: UUID,
    identifier: UUID,
    *,
    identifiers: list[UUID] | None = None,
) -> list[dict[str, Any]]:
    """The newest library intent across the whole lineage, one row per library.

    Ordering uses each row's own event sequence, so an earlier merge can never make a
    superseded favourite look newer than a genuinely later one. Nothing is copied, so a
    chained merge still compares the real timelines instead of the merge order.
    """
    return _rows(
        c,
        "SELECT DISTINCT ON (library) * FROM music_memberships WHERE scope_id=:s "
        "AND object_id=ANY(:ids) ORDER BY library,sequence DESC",
        s=scope,
        ids=identifiers if identifiers is not None else canonical_ids(c, scope, identifier),
    )


def effective_reviews(
    c: Connection,
    scope: UUID,
    identifier: UUID,
    *,
    identifiers: list[UUID] | None = None,
    limit: int | None = None,
) -> list[dict[str, Any]]:
    """Active reviews across the whole lineage, in their real order.

    Each row keeps its own original date and sequence, so a merge cannot promote a
    superseded review over a genuinely newer one when two timestamps are equal.
    """
    return _rows(
        c,
        "SELECT r.* FROM music_reviews r WHERE r.scope_id=:s AND r.object_id=ANY(:ids) "
        "AND NOT EXISTS(SELECT 1 FROM music_review_deletions d WHERE d.review_id=r.id) "
        "ORDER BY coalesce(r.original_at,r.created_at) DESC,r.sequence DESC"
        + (" LIMIT :limit" if limit is not None else ""),
        limit=limit,
        s=scope,
        ids=identifiers if identifiers is not None else canonical_ids(c, scope, identifier),
    )


def lineage_history(c: Connection, scope: UUID, identifier: UUID) -> dict[str, int]:
    """Owner material carried by this record and everything merged into it."""
    totals = {"reviews": 0, "memberships": 0, "listening": 0, "playback_sources": 0}
    for current in canonical_ids(c, scope, identifier):
        for key, value in _personal_history(c, scope, current).items():
            totals[key] += value
    return totals


# Resolves one listening session to the record it now belongs to. Superseded objects are
# hidden from the active view, so a read path that joins music_objects directly would lose
# the session entirely; walking the redirect chain keeps each session visible exactly once.
# Callers prefix it with WITH RECURSIVE and query the resolved CTE.
CANONICAL_WALK = """
walk(event_id, current_id) AS (
  SELECT e.id, e.object_id FROM music_listening_events e WHERE e.scope_id=:s
  UNION ALL
  SELECT w.event_id, l.target_id FROM walk w
  JOIN music_lifecycle_redirects l ON l.old_id=w.current_id AND l.scope_id=:s
  WHERE l.action='merged' AND l.target_id IS NOT NULL
), resolved AS (
  SELECT w.event_id, w.current_id FROM walk w
  WHERE NOT EXISTS (
    SELECT 1 FROM music_lifecycle_redirects l
    WHERE l.old_id=w.current_id AND l.scope_id=:s
  )
)
"""

CANONICAL_EVENTS = "WITH RECURSIVE " + CANONICAL_WALK + " SELECT event_id,current_id FROM resolved"


def _merge_profile(
    target: dict[str, Any],
    source: dict[str, Any],
    extra_aliases: list[str] | None = None,
) -> tuple[dict[str, Any], list[str]]:
    """Adopt what the survivor is missing, union the additive keys, keep the rest."""
    merged = dict(target)
    touched: set[str] = set()
    extra_aliases = extra_aliases or []
    for key, value in source.items():
        current = merged.get(key)
        if key in PROFILE_DICT:
            if isinstance(current, dict) and isinstance(value, dict):
                # The survivor's own framing and credit win; the superseded image keeps
                # its attribution and stays retrievable by image id.
                merged[key] = {**value, **current}
            elif _has_value(value) and not _has_value(current):
                merged[key] = value
            touched.add(key)
        elif key in PROFILE_LIST:
            values: list[Any] = []
            if isinstance(current, list):
                values.extend(current)
            if isinstance(value, list):
                values.extend(value)
            # The survivor's own entries come first, so the bound only ever trims the
            # additions instead of dropping what the record already declared.
            joined = [item for item in dict.fromkeys(values) if _has_value(item)]
            if joined:
                merged[key] = joined[: PROFILE_LIMITS[key]]
            touched.add(key)
        elif not _has_value(current) and _has_value(value):
            merged[key] = value
            touched.add(key)
        elif _has_value(current) and _has_value(value) and current != value:
            # The survivor keeps its value and the superseded one stays in the redirect
            # snapshot, so a divergence is never silently reinterpreted.
            touched.add(key)
    if extra_aliases:
        # The superseded title stays searchable as an alias, which is why a merge never
        # loses the words a record used to be filed under.
        existing = merged.get("aliases")
        values = list(existing) if isinstance(existing, list) else []
        values.extend(extra_aliases)
        joined = [item for item in dict.fromkeys(values) if _has_value(item)]
        if joined:
            merged["aliases"] = joined[: PROFILE_LIMITS["aliases"]]
            touched.add("aliases")
    return merged, sorted(touched)


def _merge_release(c: Connection, scope: UUID, target_id: UUID, source_id: UUID) -> list[str]:
    target = _rows(c, "SELECT * FROM music_releases WHERE id=:id", id=target_id)[0]
    source = _rows(c, "SELECT * FROM music_releases WHERE id=:id", id=source_id)[0]
    adopted: list[str] = []
    fields: dict[str, Any] = {}
    for key in ("description", "release_year", "catalogue", "barcode", "status"):
        if not _has_value(target.get(key)) and _has_value(source.get(key)):
            fields[key] = source[key]
            adopted.append(key)
    # douban_id is a scoped unique key; the superseded row keeps it, so it is never
    # copied onto the survivor. The remaining import columns are ordinary metadata.
    if not _has_value(target.get("douban_status")) and _has_value(source.get("douban_status")):
        for key in ("douban_status", "douban_rating", "douban_comment", "marked_at"):
            fields[key] = source.get(key)
        adopted.append("douban")
    if fields:
        assignments = ",".join(f"{key}=:{key}" for key in fields)
        c.execute(
            text(f"UPDATE music_releases SET {assignments} WHERE id=:id"),
            {**fields, "id": target_id},
        )
    return adopted


def _merge_work(
    c: Connection, actor: UUID, scope: UUID, target_id: UUID, source_id: UUID
) -> list[str]:
    target = _rows(c, "SELECT * FROM music_works WHERE id=:id", id=target_id)[0]
    source = _rows(c, "SELECT * FROM music_works WHERE id=:id", id=source_id)[0]
    adopted: list[str] = []
    if not _has_value(target.get("catalogue")) and _has_value(source.get("catalogue")):
        c.execute(
            text("UPDATE music_works SET catalogue=:v WHERE id=:id"),
            {"v": source["catalogue"], "id": target_id},
        )
        adopted.append("catalogue")
    if not music_catalog.assignment(c, scope, target_id):
        moved = c.execute(
            text(
                "UPDATE music_catalog_assignments SET work_id=:tgt,updated_by=:actor,"
                "updated_at=now() WHERE scope_id=:s AND work_id=:src"
            ),
            {"tgt": target_id, "src": source_id, "s": scope, "actor": actor},
        ).rowcount
        if moved:
            revision = 1 + int(
                c.scalar(
                    text(
                        "SELECT coalesce(max(revision),0) FROM music_catalog_history "
                        "WHERE work_id=:id AND scope_id=:s"
                    ),
                    {"id": target_id, "s": scope},
                )
            )
            c.execute(
                text(
                    "INSERT INTO music_catalog_history"
                    "(id,scope_id,work_id,revision,snapshot,source_id,created_by) "
                    "VALUES (:id,:s,:work,:rev,CAST(:snapshot AS jsonb),:source,:actor)"
                ),
                {
                    "id": uuid4(),
                    "s": scope,
                    "work": target_id,
                    "rev": revision,
                    "snapshot": json.dumps(
                        {
                            "moved_from": str(source_id),
                            "after": music_catalog.assignment(c, scope, target_id),
                        },
                        default=str,
                    ),
                    "source": source_id,
                    "actor": actor,
                },
            )
            adopted.append("catalog_assignments")
    return adopted


def _merge_recording(c: Connection, scope: UUID, target_id: UUID, source_id: UUID) -> list[str]:
    target = _rows(c, "SELECT * FROM music_recordings WHERE id=:id", id=target_id)[0]
    source = _rows(c, "SELECT * FROM music_recordings WHERE id=:id", id=source_id)[0]
    fields = {
        key: source[key]
        for key in ("recorded_on", "location")
        if not _has_value(target.get(key)) and _has_value(source.get(key))
    }
    if fields:
        assignments = ",".join(f"{key}=:{key}" for key in fields)
        c.execute(
            text(f"UPDATE music_recordings SET {assignments} WHERE id=:id"),
            {**fields, "id": target_id},
        )
    return sorted(fields)


def _move_relations(c: Connection, scope: UUID, target_id: UUID, source_id: UUID) -> dict[str, int]:
    """Reroute every edge that touched the superseded id onto the survivor.

    Rows that would collapse into a duplicate, a self-relation or the survivor's own
    incoming edge are dropped instead of guessed: a merge may not invent a credit.
    """
    parameters = {"s": scope, "src": source_id, "tgt": target_id}
    outgoing = _count(
        c,
        "SELECT count(*) FROM music_relations WHERE scope_id=:s AND subject_id=:id",
        s=scope,
        id=source_id,
    )
    incoming = _count(
        c,
        "SELECT count(*) FROM music_relations WHERE scope_id=:s AND object_id=:id",
        s=scope,
        id=source_id,
    )
    # A colliding edge is about to be dropped, so its detail payload is folded onto the
    # surviving key first: a performance role, a date or a source text that only the
    # superseded side carried would otherwise disappear with the row. Only blanks are
    # filled, so the survivor's own credit is never rewritten.
    for side, other in (("object_id", "subject_id"), ("subject_id", "object_id")):
        c.execute(
            text(
                "UPDATE music_relation_details t SET "
                "performance_role=CASE WHEN t.performance_role='' "
                "THEN s.performance_role ELSE t.performance_role END,"
                "started_on=COALESCE(t.started_on,s.started_on),"
                "ended_on=COALESCE(t.ended_on,s.ended_on),"
                "source_text=CASE WHEN t.source_text='' THEN s.source_text "
                "ELSE t.source_text END "
                "FROM music_relation_details s WHERE t.scope_id=:s AND s.scope_id=:s "
                f"AND s.{side}=:src AND t.{side}=:tgt "
                f"AND s.{other}=t.{other} AND s.role=t.role"
            ),
            parameters,
        )
    # Credited object: source -> survivor.
    c.execute(
        text(
            "DELETE FROM music_relations a WHERE a.scope_id=:s AND a.object_id=:src "
            "AND EXISTS(SELECT 1 FROM music_relations b WHERE b.scope_id=:s "
            "AND b.subject_id=a.subject_id AND b.object_id=:tgt AND b.role=a.role)"
        ),
        parameters,
    )
    c.execute(
        text(
            "DELETE FROM music_relations WHERE scope_id=:s AND object_id=:src "
            "AND subject_id IN (:src,:tgt)"
        ),
        parameters,
    )
    c.execute(
        text(
            "INSERT INTO music_relations(scope_id,subject_id,object_id,role) "
            "SELECT scope_id,subject_id,:tgt,role FROM music_relations "
            "WHERE scope_id=:s AND object_id=:src ON CONFLICT DO NOTHING"
        ),
        parameters,
    )
    c.execute(
        text(
            "DELETE FROM music_relation_details d WHERE d.scope_id=:s AND d.object_id=:src "
            "AND EXISTS(SELECT 1 FROM music_relation_details e WHERE e.scope_id=:s "
            "AND e.subject_id=d.subject_id AND e.object_id=:tgt AND e.role=d.role)"
        ),
        parameters,
    )
    c.execute(
        text(
            "UPDATE music_relation_details SET object_id=:tgt WHERE scope_id=:s AND object_id=:src"
        ),
        parameters,
    )
    c.execute(text("DELETE FROM music_relations WHERE scope_id=:s AND object_id=:src"), parameters)
    # Credited subject: source -> survivor.
    c.execute(
        text(
            "DELETE FROM music_relations a WHERE a.scope_id=:s AND a.subject_id=:src "
            "AND EXISTS(SELECT 1 FROM music_relations b WHERE b.scope_id=:s "
            "AND b.subject_id=:tgt AND b.object_id=a.object_id AND b.role=a.role)"
        ),
        parameters,
    )
    c.execute(
        text(
            "DELETE FROM music_relations WHERE scope_id=:s AND subject_id=:src AND object_id=:tgt"
        ),
        parameters,
    )
    c.execute(
        text(
            "INSERT INTO music_relations(scope_id,subject_id,object_id,role) "
            "SELECT scope_id,:tgt,object_id,role FROM music_relations "
            "WHERE scope_id=:s AND subject_id=:src ON CONFLICT DO NOTHING"
        ),
        parameters,
    )
    c.execute(
        text(
            "DELETE FROM music_relation_details d WHERE d.scope_id=:s AND d.subject_id=:src "
            "AND EXISTS(SELECT 1 FROM music_relation_details e WHERE e.scope_id=:s "
            "AND e.subject_id=:tgt AND e.object_id=d.object_id AND e.role=d.role)"
        ),
        parameters,
    )
    c.execute(
        text(
            "UPDATE music_relation_details SET subject_id=:tgt "
            "WHERE scope_id=:s AND subject_id=:src"
        ),
        parameters,
    )
    c.execute(text("DELETE FROM music_relations WHERE scope_id=:s AND subject_id=:src"), parameters)
    return {
        "outgoing": outgoing,
        "incoming": incoming,
        "target_outgoing": _count(
            c,
            "SELECT count(*) FROM music_relations WHERE scope_id=:s AND subject_id=:id",
            s=scope,
            id=target_id,
        ),
    }


def _move_taxonomy(c: Connection, scope: UUID, target_id: UUID, source_id: UUID) -> int:
    moved = c.execute(
        text(
            "INSERT INTO music_taxonomy_links(object_id,scope_id,namespace,node_id) "
            "SELECT :tgt,scope_id,namespace,node_id FROM music_taxonomy_links "
            "WHERE scope_id=:s AND object_id=:src ON CONFLICT DO NOTHING"
        ),
        {"tgt": target_id, "src": source_id, "s": scope},
    ).rowcount
    c.execute(
        text("DELETE FROM music_taxonomy_links WHERE scope_id=:s AND object_id=:src"),
        {"s": scope, "src": source_id},
    )
    return int(moved or 0)


def _move_tracks(
    c: Connection, scope: UUID, target_id: UUID, source_id: UUID, renumber: bool
) -> dict[str, int]:
    occupied = _positions(c, scope, target_id)
    moved = renumbered = 0
    for track in _tracks(c, scope, source_id):
        disc, position = int(track["disc"]), int(track["position"])
        if (disc, position) in occupied:
            if not renumber:
                raise ValueError("music.merge_track_position_conflict")
            position = max((value for number, value in occupied if number == disc), default=0) + 1
            renumbered += 1
        occupied.add((disc, position))
        c.execute(
            text(
                "UPDATE music_tracks SET release_id=:tgt,disc=:disc,position=:position WHERE id=:id"
            ),
            {"tgt": target_id, "disc": disc, "position": position, "id": track["id"]},
        )
        moved += 1
    return {"moved": moved, "renumbered": renumbered}


def _copy_history(
    c: Connection,
    actor: UUID,
    scope: UUID,
    target_id: UUID,
    source_id: UUID,
    p: Any,
    privacy: Any,
) -> dict[str, int]:
    """Carry the owner's remaining own material onto the survivor.

    Reviews, favourite memberships and listening sessions are never copied: they are
    immutable, scope-wide totals count every row, and a fresh row would both double a
    statistic and let a superseded state impersonate the newest one. The survivor reads
    them through effective_reviews, effective_memberships and effective_listening, which
    resolve the whole lineage and keep each row's real time order. Only saved playback
    links, which are unordered keys with no totals attached, are re-inserted.
    """
    copied = {"reviews": 0, "memberships": 0, "listening": 0, "playback_sources": 0}
    for source in _rows(
        c,
        "SELECT * FROM music_playback_sources WHERE scope_id=:s AND object_id=:id",
        s=scope,
        id=source_id,
    ):
        result = c.execute(
            text(
                "INSERT INTO music_playback_sources(id,scope_id,object_id,url,platform) "
                "VALUES (:id,:s,:object,:url,:platform) ON CONFLICT(object_id,url) DO NOTHING"
            ),
            {
                "id": uuid4(),
                "s": scope,
                "object": target_id,
                "url": source["url"],
                "platform": source["platform"],
            },
        )
        copied["playback_sources"] += int(result.rowcount or 0)
    return copied


def _adopt_image(c: Connection, scope: UUID, target_id: UUID, source_id: UUID) -> UUID | None:
    image = c.scalar(
        text(
            "SELECT s.image_id FROM music_objects s JOIN music_objects t ON t.id=:tgt "
            "WHERE s.id=:src AND s.scope_id=:s AND t.image_id IS NULL AND s.image_id IS NOT NULL"
        ),
        {"tgt": target_id, "src": source_id, "s": scope},
    )
    if image is None:
        return None
    c.execute(
        text("UPDATE music_object_records SET image_id=:image WHERE id=:id"),
        {"image": image, "id": target_id},
    )
    return UUID(str(image))


def _move(
    c: Connection,
    actor: UUID,
    scope: UUID,
    target_id: UUID,
    source_id: UUID,
    renumber: bool,
    p: Any,
    privacy: Any,
) -> dict[str, Any]:
    source = _object(c, scope, source_id)
    kind = str(source["kind"])
    target_title = _text(_object(c, scope, target_id)["title"]).strip()
    source_title = _text(source["title"]).strip()
    # A different former title becomes an alias, so the words the superseded record was
    # filed under still find the survivor in search.
    former_titles = [source_title] if source_title and source_title != target_title else []
    profile_keys = _merge_profile(
        _profile(c, scope, target_id), _profile(c, scope, source_id), former_titles
    )
    result: dict[str, Any] = {
        "kind": kind,
        "aliases_added": former_titles,
        "relations": _move_relations(c, scope, target_id, source_id),
        "taxonomy_links": _move_taxonomy(c, scope, target_id, source_id),
        "history": _copy_history(c, actor, scope, target_id, source_id, p, privacy),
        "profile_keys": profile_keys[1],
        "kind_fields": [],
        "tracks": {"moved": 0, "renumbered": 0},
        "image": None,
    }
    if kind == "release":
        result["tracks"] = _move_tracks(c, scope, target_id, source_id, renumber)
        result["kind_fields"] = _merge_release(c, scope, target_id, source_id)
    elif kind == "work":
        result["kind_fields"] = _merge_work(c, actor, scope, target_id, source_id)
    elif kind == "recording":
        result["kind_fields"] = _merge_recording(c, scope, target_id, source_id)
    result["image"] = _adopt_image(c, scope, target_id, source_id)
    _write_profile(c, scope, target_id, profile_keys[0])
    return result


def _apply(
    c: Connection,
    actor: UUID,
    scope: UUID,
    plan: dict[str, Any],
    reason: str,
    p: Any,
    privacy: Any,
) -> dict[str, Any]:
    target_id = UUID(str(plan["target"]["id"]))
    sources = [UUID(str(item["id"])) for item in plan["sources"]]
    # Captured while every source is still live: this is the durable evidence attached
    # to the old id once the record itself is no longer a browseable object.
    before = {identifier: _detail(c, scope, identifier) for identifier in sources}
    moved = {
        str(identifier): _move(
            c, actor, scope, target_id, identifier, plan["renumber_tracks"], p, privacy
        )
        for identifier in sources
    }
    for identifier in sources:
        _snapshot(c, actor, scope, identifier, "music.merged", p, privacy)
    _snapshot(c, actor, scope, target_id, "music.merged", p, privacy)
    c.execute(
        text("UPDATE music_object_records SET archived=true WHERE scope_id=:s AND id=ANY(:ids)"),
        {"s": scope, "ids": sources},
    )
    for identifier in sources:
        c.execute(
            text(
                "INSERT INTO music_lifecycle_redirects(old_id,scope_id,kind,action,target_id,"
                "source_id,reason,snapshot) "
                "VALUES (:old,:s,:kind,'merged',:target,:source,:reason,CAST(:snapshot AS jsonb))"
            ),
            {
                "old": identifier,
                "s": scope,
                "kind": plan["kind"],
                "target": target_id,
                "source": p.source_id,
                "reason": _safe(reason),
                "snapshot": json.dumps(before[identifier], default=str, ensure_ascii=False),
            },
        )
        audit(c, actor, scope, identifier, "merge")
    result = {
        "item": _detail(c, scope, target_id),
        "kind": plan["kind"],
        "target_id": str(target_id),
        "merged": [str(identifier) for identifier in sources],
        "moved": moved,
        "transfer": plan["transfer"],
        "conflicts": plan["conflicts"],
        "review_required": [item for item in plan["conflicts"] if not item["blocking"]],
        "token": plan["token"],
        "reason": reason,
    }
    c.execute(
        text(
            "INSERT INTO music_merge_operations(id,scope_id,token,kind,target_id,source_ids,"
            "result,source_id,created_by) "
            "VALUES (:id,:s,:token,:kind,:target,:sources,CAST(:result AS jsonb),:source,:actor)"
        ),
        {
            "id": uuid4(),
            "s": scope,
            "token": plan["token"],
            "kind": plan["kind"],
            "target": target_id,
            "sources": sources,
            # The recorded outcome is replayed verbatim, so an idempotent retry returns
            # the same answer as the run that actually merged.
            "result": json.dumps(result, default=str, ensure_ascii=False),
            "source": p.source_id,
            "actor": actor,
        },
    )
    return result


def commit(c: Connection, actor: UUID, scope: UUID, r: MusicRequest) -> dict[str, Any]:
    """Apply one previewed merge idempotently, inside the caller's transaction."""
    if r.id is None:
        raise ValueError("music.id_required")
    if not r.object_ids:
        raise ValueError("music.merge_required")
    if not r.reason.strip():
        raise ValueError("music.merge_reason_required")
    if "confirm" not in r.model_fields_set or r.confirm is not True:
        raise ValueError("music.confirmation_required")
    if not r.token.strip():
        raise ValueError("music.merge_token_required")
    stored = (
        c.execute(
            text(
                "SELECT target_id,source_ids,result FROM music_merge_operations "
                "WHERE scope_id=:s AND token=:t"
            ),
            {"s": scope, "t": r.token},
        )
        .mappings()
        .first()
    )
    if stored is not None:
        if stored["target_id"] != r.id or set(stored["source_ids"]) != set(r.object_ids):
            raise ValueError("music.merge_token_conflict")
        return {**stored["result"], "duplicate": True}
    plan = analyse(c, scope, r.id, set(r.object_ids), renumber_tracks=bool(r.renumber_tracks))
    if plan["token"] != r.token:
        raise ValueError("music.merge_stale_preview")
    # The token already binds every revision, but a caller that pins them explicitly is
    # taken at its word: a fresh token paired with a stale expectation is a contract
    # violation, not a silent success. Both pins are optional, and an idempotent replay
    # returns the recorded result above before any pin is compared.
    if r.revision is not None and int(plan["target"]["revision"]) != int(r.revision):
        raise ValueError("music.revision_conflict")
    for item in plan["sources"]:
        expected = r.source_revisions.get(UUID(str(item["id"])))
        if expected is not None and int(item["revision"]) != int(expected):
            raise ValueError("music.revision_conflict")
    if plan["blocking"]:
        blocked = next(item for item in plan["conflicts"] if item["blocking"])
        raise ValueError(blocked["code"])
    p, privacy = _provenance(
        c,
        actor,
        scope,
        "Music merge",
        "\n".join([plan["target"]["title"], r.reason]),
    )
    return {**_apply(c, actor, scope, plan, r.reason, p, privacy), "duplicate": False}


def _expand(c: Connection, scope: UUID, identifiers: set[UUID]) -> set[UUID]:
    """A Release is archived with its own tracks, exactly like the archive action."""
    expanded = set(identifiers)
    for identifier in list(identifiers):
        expanded.update(
            row["id"]
            for row in _rows(
                c,
                "SELECT t.id FROM music_tracks t JOIN music_objects o ON o.id=t.id "
                "WHERE t.release_id=:id AND o.scope_id=:s",
                id=identifier,
                s=scope,
            )
        )
    return expanded


def protect_archive(c: Connection, scope: UUID, identifiers: set[UUID]) -> dict[str, Any]:
    """Evidence for the archive action: what stays reachable after it runs."""
    protected = {
        "reviews": 0,
        "memberships": 0,
        "listening": 0,
        "playback_sources": 0,
        "history": 0,
    }
    for identifier in identifiers:
        for key, value in _personal_history(c, scope, identifier).items():
            protected[key] += value
        protected["history"] += _count(
            c,
            "SELECT count(*) FROM music_history WHERE scope_id=:s AND object_id=:id",
            s=scope,
            id=identifier,
        )
    return protected


def delete_objects(c: Connection, actor: UUID, scope: UUID, r: MusicRequest) -> dict[str, Any]:
    """Logical removal: a tombstone, never a destroyed row.

    Refuses any record that carries the owner's own material, so a delete can never be
    the reason a rating, a library entry or a listening session becomes unreachable.
    """
    if not r.object_ids or not r.reason.strip():
        raise ValueError("music.delete_required")
    if "confirm" not in r.model_fields_set or r.confirm is not True:
        raise ValueError("music.confirmation_required")
    requested = set(r.object_ids)
    for identifier in requested:
        _object(c, scope, identifier)
    identifiers = _expand(c, scope, requested)
    for identifier in identifiers:
        # The lineage counts too: material inherited from a merged-away record would
        # become unreachable if this record were tombstoned.
        history = lineage_history(c, scope, identifier)
        if (
            any(history.values())
            or _text(_profile(c, scope, identifier).get("personal_notes")).strip()
        ):
            raise ValueError("music.delete_personal_history")
        # A tombstone must not leave a relation row pointing at, or out of, a hidden
        # record: unlink it first, or merge the duplicate instead.
        if c.scalar(
            text(
                "SELECT 1 FROM music_relations r WHERE r.scope_id=:s AND r.object_id=:id "
                "AND NOT r.subject_id=ANY(:ids) LIMIT 1"
            ),
            {"s": scope, "id": identifier, "ids": list(identifiers)},
        ) or c.scalar(
            text(
                "SELECT 1 FROM music_relations r WHERE r.scope_id=:s AND r.subject_id=:id "
                "AND NOT r.object_id=ANY(:ids) LIMIT 1"
            ),
            {"s": scope, "id": identifier, "ids": list(identifiers)},
        ):
            raise ValueError("music.delete_in_use")
    p, privacy = _provenance(c, actor, scope, "Music delete", r.reason)
    before = {identifier: _detail(c, scope, identifier) for identifier in identifiers}
    for identifier in identifiers:
        _snapshot(c, actor, scope, identifier, "music.deleted", p, privacy)
    c.execute(
        text("UPDATE music_object_records SET archived=true WHERE scope_id=:s AND id=ANY(:ids)"),
        {"s": scope, "ids": list(identifiers)},
    )
    for identifier in identifiers:
        c.execute(
            text(
                "INSERT INTO music_lifecycle_redirects(old_id,scope_id,kind,action,target_id,"
                "source_id,reason,snapshot) "
                "VALUES (:old,:s,:kind,'deleted',NULL,:source,:reason,CAST(:snapshot AS jsonb))"
            ),
            {
                "old": identifier,
                "s": scope,
                "kind": before[identifier]["kind"],
                "source": p.source_id,
                "reason": _safe(r.reason),
                "snapshot": json.dumps(before[identifier], default=str, ensure_ascii=False),
            },
        )
        audit(c, actor, scope, identifier, "delete")
    return {
        "deleted": len(identifiers),
        "requested": len(requested),
        "mapping": [str(identifier) for identifier in sorted(identifiers)],
        "reason": r.reason,
        "history_retained": True,
    }
