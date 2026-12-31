"""Object-scoped music writes; a scope barrier covers exceptional graph rewrites."""

from typing import TYPE_CHECKING
from uuid import UUID

from sqlalchemy import Connection, text

from shiros.adapters.database.records import lock_resources

if TYPE_CHECKING:
    from shiros.domains.music import MusicRequest


INDEPENDENT = frozenset(
    {
        "save",
        "track-save",
        "relation-remove",
        "recording-initialize",
        "image-upload",
        "image-frame",
        "image-remove",
        "release-metadata",
        "review",
        "review-history-add",
        "review-delete",
        "review-import",
        "membership",
        "listen",
        "source",
    }
)


def barrier(c: Connection, scope: UUID, *, exclusive: bool = True) -> None:
    # Rolling upgrades can still have an old process using the exclusive legacy
    # gate. Shared mode lets all current music writers overlap, but prevents an
    # old writer from bypassing the new per-object revision protection.
    c.execute(text("SELECT pg_advisory_xact_lock_shared(73194021)"))
    lock_resources(
        c,
        "music-maintenance",
        [scope] if exclusive else [],
        shared_resources=[] if exclusive else [scope],
    )


def lock_request(c: Connection, scope: UUID, action: str, r: "MusicRequest") -> None:
    # Imports, merging, archiving, taxonomy rewrites and future unknown actions
    # retain atomic structural validation without serializing ordinary edits.
    exclusive = action not in INDEPENDENT
    if r.object is not None:
        fields = r.object.model_fields_set
        exclusive |= bool(
            r.id
            and fields
            & {
                "music_class",
                "music_classes",
                "genre_ids",
                "work_form",
                "recording_form",
                "release_form",
            }
        )
        exclusive |= any(
            edge.role in {"parent_work", "parent_recording"} for edge in r.object.relations
        )
    barrier(c, scope, exclusive=exclusive)
    if exclusive:
        return
    graph_edit = action in {"track-save", "relation-remove"} or bool(
        r.object is not None
        and (
            r.object.relations
            or r.object.tracks
            or (r.id and "relations" in r.object.model_fields_set)
        )
    )
    if graph_edit:
        # New, unpublished subjects cannot change another writer's graph, so
        # creates share this guard. Replacing existing edges must stabilize all
        # class/path validation, including removed parents and indirect paths.
        lock_resources(
            c,
            "music-graph",
            [scope] if r.id else [],
            shared_resources=[] if r.id else [scope],
        )
    objects = {r.id} if r.id else set()
    references = {edge.object_id for edge in r.relations}
    if r.object:
        references.update(edge.object_id for edge in r.object.relations)
        for track in r.object.tracks:
            if track.id:
                objects.add(track.id)
            references.update(edge.object_id for edge in track.relations)
    if r.track:
        references.update(edge.object_id for edge in r.track.relations)
    # A Track edit also snapshots its Release and competes for that programme's
    # positions. Ownership cannot change under the shared maintenance barrier.
    if objects:
        objects.update(
            c.scalars(
                text(
                    "SELECT release_id FROM music_tracks WHERE scope_id=:s "
                    "AND id=ANY(CAST(:ids AS uuid[]))"
                ),
                {"s": scope, "ids": list(objects)},
            )
        )
    lock_resources(c, "music-object", objects, shared_resources=references)
