"""Explicit work categories constrain genre trees and performance credits."""

from typing import Literal
from uuid import UUID

from sqlalchemy import Connection, text

from shiros.domains import music_graph
from shiros.domains.music_identity_catalogue import PART_CLASSES as PART_CLASSES

MusicClass = Literal[
    "", "classical", "rock", "pop", "jazz", "electronic", "hiphop", "world", "other"
]
CLASSES = {
    "classical": "古典",
    "rock": "摇滚",
    "pop": "流行",
    "jazz": "爵士",
    "electronic": "电子",
    "hiphop": "Hip-Hop",
    "world": "世界音乐",
    "other": "其他",
}


def effective(c: Connection, scope: UUID, identifiers: list[UUID]) -> set[str]:
    """Classes declared by the works reachable from `identifiers`.

    The walk is seeded at the requested ids instead of reading the library-wide
    `music_work_paths` view, which a recursive view cannot push a predicate into.
    Edge set and end-point requirements are unchanged. This runs up to three times
    per write, so the saved scan is what keeps a save responsive.
    """
    if not identifiers:
        return set()
    return {
        row[0]
        for row in c.execute(
            text(
                "WITH RECURSIVE "
                + music_graph.edges()
                + ", "
                + music_graph.one_reach("id FROM unnest(CAST(:ids AS uuid[])) AS id")
                + " SELECT DISTINCT category FROM reach "
                + music_graph.reachable_works("reach")
                + " JOIN music_profiles p ON p.id=w.id AND p.scope_id=w.scope_id "
                + music_graph.classes_lateral("p", "category")
                + " WHERE category<>''"
            ),
            {"s": scope, "ids": identifiers},
        )
    }


def genre_class(c: Connection, scope: UUID, identifier: UUID) -> str:
    rows = c.execute(
        text(
            "WITH RECURSIVE parents AS (SELECT * FROM music_taxonomy WHERE id=:id AND scope_id=:s "
            "UNION SELECT n.* FROM music_taxonomy n JOIN parents p ON n.id=p.parent_id "
            "WHERE n.scope_id=:s) SELECT music_class FROM parents WHERE music_class<>'' LIMIT 1"
        ),
        {"s": scope, "id": identifier},
    ).all()
    return rows[0][0] if rows else ""
