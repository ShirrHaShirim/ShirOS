"""Explicit programme removal: retain a Track's identity, credits and personal history."""

from typing import TYPE_CHECKING, Any
from uuid import UUID

from sqlalchemy import Connection, text

if TYPE_CHECKING:
    from shiros.domains.music import MusicRequest


def remove(c: Connection, actor: UUID, scope: UUID, r: "MusicRequest") -> dict[str, Any]:
    from shiros.domains.music import _detail, _object, _provenance, _snapshot

    if r.id is None or not r.object_ids:
        raise ValueError("music.track_required")
    release = _object(c, scope, r.id)
    if release["kind"] != "release":
        raise ValueError("music.release_required")
    if "confirm" not in r.model_fields_set or not r.confirm or not r.reason.strip():
        raise ValueError("music.confirmation_required")
    if release["revision"] != r.revision:
        raise ValueError("music.revision_conflict")
    ids = list(dict.fromkeys(r.object_ids))
    for identifier in ids:
        track = _object(c, scope, identifier)
        owner = c.scalar(
            text("SELECT release_id FROM music_tracks WHERE id=:id AND scope_id=:s"),
            {"id": identifier, "s": scope},
        )
        if track["kind"] != "track" or owner != r.id:
            raise ValueError("music.track_release_mismatch")
        if r.source_revisions.get(identifier) != track["revision"]:
            raise ValueError("music.revision_conflict")
        if c.scalar(
            text(
                "SELECT 1 FROM music_relations rel JOIN music_objects active "
                "ON active.id=rel.subject_id AND active.scope_id=rel.scope_id "
                "WHERE rel.scope_id=:s AND rel.object_id=:id LIMIT 1"
            ),
            {"s": scope, "id": identifier},
        ):
            raise ValueError("music.archive_in_use")
    p, privacy = _provenance(c, actor, scope, "Release track removal", r.reason)
    for identifier in ids:
        _snapshot(c, actor, scope, identifier, "track.removed", p, privacy)
    c.execute(
        text("UPDATE music_object_records SET archived=true WHERE scope_id=:s AND id=ANY(:ids)"),
        {"s": scope, "ids": ids},
    )
    _snapshot(c, actor, scope, r.id, "tracks.removed", p, privacy)
    return {"item": _detail(c, scope, r.id), "removed": [str(i) for i in ids]}


def check_restore(c: Connection, scope: UUID, identifiers: list[UUID]) -> None:
    if c.scalar(
        text(
            "SELECT 1 FROM music_tracks WHERE scope_id=:s "
            "AND id=ANY(CAST(:ids AS uuid[])) GROUP BY release_id,disc,position "
            "HAVING count(*)>1 LIMIT 1"
        ),
        {"s": scope, "ids": identifiers},
    ):
        raise ValueError("music.duplicate_track_position")
    if c.scalar(
        text(
            "SELECT 1 FROM music_tracks old JOIN music_tracks live "
            "ON live.release_id=old.release_id AND live.disc=old.disc "
            "AND live.position=old.position AND live.id<>old.id AND live.active "
            "WHERE old.scope_id=:s AND old.id=ANY(CAST(:ids AS uuid[])) LIMIT 1"
        ),
        {"s": scope, "ids": identifiers},
    ):
        raise ValueError("music.duplicate_track_position")
