"""Recording-only current ratings, with edition history kept separate.

Release projections start from the requested page, collapse explicit child recordings
to their active parents, and read merged review lineages in one batch. No averaging,
title matching, or copying a Release's old score onto a Recording.
"""

from typing import Any
from uuid import UUID

from sqlalchemy import Connection, text


def require_recording(c: Connection, scope: UUID, identifier: UUID) -> None:
    row = (
        c.execute(
            text(
                "SELECT o.kind,COALESCE(p.data->>'recording_form','') AS form,EXISTS("
                "SELECT 1 FROM music_relations r JOIN music_objects parent "
                "ON parent.id=r.object_id "
                "AND parent.scope_id=r.scope_id WHERE r.subject_id=o.id AND r.scope_id=:s "
                "AND r.role='parent_recording') AS child FROM music_objects o "
                "LEFT JOIN music_profiles p ON p.id=o.id AND p.scope_id=o.scope_id "
                "WHERE o.id=:id AND o.scope_id=:s"
            ),
            {"s": scope, "id": identifier},
        )
        .mappings()
        .first()
    )
    if row is None:
        raise ValueError("music.not_found")
    if row["kind"] != "recording":
        raise ValueError("music.rating_recording_only")
    if row["child"]:
        raise ValueError("music.child_recording_review_disabled")
    if row["form"] == "compilation":
        raise ValueError("music.compilation_review_disabled")


def release_ratings(
    c: Connection, scope: UUID, releases: list[UUID]
) -> dict[UUID, list[dict[str, Any]]]:
    if not releases:
        return {}
    sql = """
    WITH RECURSIVE seeds(release_id,recording_id) AS (
      SELECT r.subject_id,r.object_id FROM music_relations r
      WHERE r.scope_id=:s AND r.subject_id=ANY(CAST(:ids AS uuid[])) AND r.role='recording'
      UNION
      SELECT t.release_id,r.object_id FROM music_tracks t JOIN music_objects track
      ON track.id=t.id AND track.scope_id=t.scope_id JOIN music_relations r
      ON r.subject_id=t.id AND r.scope_id=t.scope_id AND r.role='recording'
      WHERE t.scope_id=:s AND t.release_id=ANY(CAST(:ids AS uuid[]))
    ), roots AS (
      SELECT seed.release_id,COALESCE(parent.id,rec.id) AS id FROM seeds seed
      JOIN music_objects rec ON rec.id=seed.recording_id AND rec.scope_id=:s
      AND rec.kind='recording'
      LEFT JOIN LATERAL (
        SELECT p.id FROM music_relations r JOIN music_objects p ON p.id=r.object_id
        AND p.scope_id=r.scope_id WHERE r.subject_id=rec.id AND r.scope_id=:s
        AND r.role='parent_recording'
      ) parent ON true
    ), targets AS (
      SELECT DISTINCT roots.release_id,o.id,o.title,o.revision FROM roots
      JOIN music_objects o ON o.id=roots.id AND o.scope_id=:s
      LEFT JOIN music_profiles p ON p.id=o.id AND p.scope_id=o.scope_id
      WHERE COALESCE(p.data->>'recording_form','')<>'compilation'
    ), lineage(owner,id) AS (
      SELECT DISTINCT id,id FROM targets
      UNION
      SELECT l.owner,r.old_id FROM lineage l JOIN music_lifecycle_redirects r
      ON r.target_id=l.id AND r.scope_id=:s AND r.action='merged'
    ), latest AS (
      SELECT DISTINCT ON(l.owner) l.owner,h.rating,h.rating_max,h.comment
      FROM lineage l JOIN music_reviews h ON h.object_id=l.id AND h.scope_id=:s
      WHERE NOT EXISTS(SELECT 1 FROM music_review_deletions d WHERE d.review_id=h.id)
      ORDER BY l.owner,COALESCE(h.original_at,h.created_at) DESC,h.sequence DESC
    ) SELECT t.*,latest.rating,COALESCE(latest.rating_max,7) AS rating_scale,
      COALESCE(latest.comment,'') AS comment FROM targets t
      LEFT JOIN latest ON latest.owner=t.id ORDER BY t.release_id,t.title,t.id
    """
    result: dict[UUID, list[dict[str, Any]]] = {}
    for raw in c.execute(text(sql), {"s": scope, "ids": releases}).mappings():
        row = dict(raw)
        release_id = row.pop("release_id")
        result.setdefault(release_id, []).append(row)
    return result


def enrich(c: Connection, scope: UUID, items: list[dict[str, Any]]) -> None:
    releases = [UUID(str(item["id"])) for item in items if item["kind"] == "release"]
    projected = release_ratings(c, scope, releases)
    for item in items:
        item["reviewable"] = (
            item["kind"] == "recording"
            and not item.get("parent_recording_count")
            and item.get("recording_form") != "compilation"
        )
        if item["kind"] == "release" or (
            item["kind"] == "recording" and item.get("recording_form") == "compilation"
        ):
            item["legacy_rating"] = item.get("rating")
            item["legacy_rating_scale"] = item.get("rating_scale", 7)
            item["rating"] = None
        if item["kind"] == "release":
            item["recording_ratings"] = projected.get(UUID(str(item["id"])), [])
