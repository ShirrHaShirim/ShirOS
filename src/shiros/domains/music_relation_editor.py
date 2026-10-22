"""Explicit, revision-checked removal of evidenced incorrect music relations."""

from typing import TYPE_CHECKING, Any
from uuid import UUID

from sqlalchemy import Connection, text

if TYPE_CHECKING:
    from shiros.domains.music import MusicRequest


def initialize_recording(
    c: Connection, actor: UUID, scope: UUID, r: "MusicRequest"
) -> dict[str, Any]:
    """Repair a legacy bare recording identity without asserting session facts."""
    from shiros.domains.music import _detail, _object, _provenance, _snapshot

    if r.id is None or not r.confirm or not r.reason.strip():
        raise ValueError("music.confirmation_required")
    item = _object(c, scope, r.id)
    if item["kind"] != "recording":
        raise ValueError("music.recording_required")
    if item["revision"] != r.revision:
        raise ValueError("music.revision_conflict")
    if c.scalar(text("SELECT 1 FROM music_recordings WHERE id=:id"), {"id": r.id}):
        return {"item": _detail(c, scope, r.id), "initialized": False}
    provenance, privacy = _provenance(c, actor, scope, "Initialize legacy recording", r.reason)
    c.execute(
        text("INSERT INTO music_recordings(id,recorded_on,location) VALUES (:id,NULL,'')"),
        {"id": r.id},
    )
    state = _snapshot(c, actor, scope, r.id, "recording.initialized", provenance, privacy)
    return {"item": _detail(c, scope, r.id, snapshot=state), "initialized": True}


def remove(c: Connection, actor: UUID, scope: UUID, r: "MusicRequest") -> dict[str, Any]:
    from shiros.domains.music import _detail, _object, _provenance, _snapshot

    if r.id is None or not r.relations:
        raise ValueError("music.relations_required")
    if not r.confirm or not r.reason.strip():
        raise ValueError("music.confirmation_required")
    item = _object(c, scope, r.id)
    if item["revision"] != r.revision:
        raise ValueError("music.revision_conflict")
    if item["kind"] not in {"release", "recording", "track"}:
        raise ValueError("music.relation_correction_kind")
    allowed = {
        "work",
        "recording",
        "composer",
        "arranger",
        "performer",
        "singer",
        "conductor",
        "ensemble",
        "label",
        "publisher",
    }
    requested = {(edge.object_id, edge.role) for edge in r.relations}
    for edge in r.relations:
        if edge.role not in allowed or edge.model_fields_set - {"object_id", "role"}:
            raise ValueError("music.invalid_relation_correction")
    existing = set(
        c.execute(
            text("SELECT object_id,role FROM music_relations WHERE scope_id=:s AND subject_id=:id"),
            {"s": scope, "id": r.id},
        ).all()
    )
    if not requested <= existing:
        raise ValueError("music.relation_not_found")
    provenance, privacy = _provenance(c, actor, scope, "Music relation correction", r.reason)
    # Removing a known false recording link may leave a release incomplete. The
    # ordinary save/create invariant remains unchanged; this explicit correction
    # records the gap instead of requiring a fabricated replacement recording.
    for object_id, role in requested:
        params = {"s": scope, "id": r.id, "o": object_id, "role": role}
        for table in ("music_relation_details", "music_relations"):
            c.execute(
                text(
                    f"DELETE FROM {table} WHERE scope_id=:s AND subject_id=:id "
                    "AND object_id=:o AND role=:role"
                ),
                params,
            )
    state = _snapshot(c, actor, scope, r.id, "relations.corrected", provenance, privacy)
    return {
        "item": _detail(c, scope, r.id, snapshot=state),
        "removed": [
            {"object_id": str(oid), "role": role}
            for oid, role in sorted(requested, key=lambda edge: (str(edge[0]), edge[1]))
        ],
    }
