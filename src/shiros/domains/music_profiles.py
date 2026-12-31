"""Actual profile credits drive libraries and automatically derived identity labels."""

from typing import Any
from uuid import UUID, uuid5

from sqlalchemy import Connection, text

from shiros.domains import music_graph, music_list
from shiros.domains.music_identity_catalogue import (
    ENSEMBLE_PARTS,
    GROUPS,
    PART_ROLES,
    PARTS,
    VOCAL_PARENTS,
)

IDENTITIES = {
    "音乐家": ["作曲家", "改编者", "指挥家", "演奏家", "歌唱家", "歌手"],
    "团体": ["乐团", "乐队", "合唱团"],
    "机构": ["厂牌", "出版商"],
}
IDENTITY_ROLES = {
    "作曲家": ("composer", "work"),
    "改编者": ("arranger", None),
    "指挥家": ("conductor", "recording"),
    "演奏家": ("performer", "recording"),
    "歌唱家": ("singer", "recording"),
    "歌手": ("singer", "recording"),
    "厂牌": ("label", "release"),
    "出版商": ("publisher", None),
}
PERFORMANCE_ROLES = PARTS
DERIVED_NAMES = {
    "作曲家",
    "改编者",
    "指挥家",
    "演奏家",
    "歌唱家",
    "歌手",
    *PERFORMANCE_ROLES,
    *GROUPS,
    *VOCAL_PARENTS,
}
# Exactly one kind-level class per person, group and organization. The group classes are
# handed out by the owner, never guessed from a title, a genre or a credit: one group can
# be credited as several ensemble types at once, and none of them decides its class.
KIND_MAX_CLASSES = {"person": "音乐家", "group": "团体", "organization": "机构"}
# 合唱团 names both a group class and a 团体编制 performance part, and it is one node:
# the part keeps coming from actual ensemble credits while the owner may also assign the
# class by hand. That is why it counts as a manual name although it is derived too.
GROUP_CLASSES = ("乐团", "乐队", "合唱团")
MANUAL_NAMES = frozenset({*KIND_MAX_CLASSES.values(), *GROUP_CLASSES})


def max_class_options(kind: str) -> tuple[str, ...]:
    """The classes a hand-classified object of `kind` may carry.

    Classification tooling reads this to know that a group takes 团体 plus one group
    class. The taxonomy tree stays the authority for validation, so an owner-added
    class under 团体 behaves exactly like 乐团 and 乐队.
    """
    if kind == "group":
        return (KIND_MAX_CLASSES[kind], *GROUP_CLASSES)
    return (KIND_MAX_CLASSES[kind],)


# The shipped library-wide read of a credit's work categories.
VIEW_CATEGORIES = (
    "SELECT category FROM music_work_paths path JOIN music_profiles profile "
    "ON profile.id=path.work_id AND profile.scope_id=path.scope_id "
    "CROSS JOIN LATERAL jsonb_array_elements_text("
    "COALESCE(profile.data->'music_classes','[]'::jsonb) "
    "||CASE WHEN COALESCE(profile.data->>'music_class','')<>'' THEN "
    "jsonb_build_array(profile.data->>'music_class') ELSE '[]'::jsonb END) category "
    "WHERE path.entity_id=credit.subject_id AND path.scope_id=credit.scope_id"
)


def vocal_class_condition(classical: bool, seeded: bool = False) -> str:
    """Classify only actual vocal credits, using linked Works in the same scope.

    `seeded` walks from the credit's own recording instead of reading the
    library-wide `music_work_paths` view. Seeding wins when a caller asks about one
    object (36 ms instead of 86 ms per profile) and loses when a caller filters the
    whole library, where one materialized view pass costs 136 ms against 611 ms of
    per-credit walks. The list filter therefore keeps the view.
    """
    if seeded:
        categories = (
            "SELECT category FROM (WITH RECURSIVE "
            + music_graph.edges()
            + ", "
            + music_graph.one_reach("credit.subject_id", scope="credit.scope_id")
            + " SELECT class.name AS category FROM reach "
            + music_graph.reachable_works("reach", scope="credit.scope_id")
            + " JOIN music_profiles profile ON profile.id=w.id AND profile.scope_id=w.scope_id "
            + music_graph.classes_lateral("profile", "class")
            + ") categories WHERE "
        )
    else:
        categories = VIEW_CATEGORIES + " AND "
    known_classical = f"EXISTS({categories}category='classical')"
    if classical:
        return known_classical
    return f"(NOT {known_classical} OR EXISTS({categories}category<>'classical' AND category<>''))"


def identity_id(scope: UUID, name: str) -> UUID:
    return uuid5(scope, "music-identity:" + name)


def identity_condition(scope: UUID, node_ids: list[UUID], alias: str = "o") -> str:
    """Only fixed preset IDs have inferred meaning; arbitrary tag names do not."""
    selected = set(node_ids)
    conditions = []
    for kind, name in KIND_MAX_CLASSES.items():
        if identity_id(scope, name) in selected:
            conditions.append(f"{alias}.kind='{kind}'")
    for name, (role, subject_kind) in IDENTITY_ROLES.items():
        if identity_id(scope, name) in selected:
            type_clause = f" AND subject.kind='{subject_kind}'" if subject_kind else ""
            if role == "singer":
                type_clause = " AND subject.kind IN ('recording','track')"
                type_clause += " AND " + vocal_class_condition(name == "歌唱家")
            conditions.append(
                "EXISTS(SELECT 1 FROM music_relations credit JOIN music_objects subject "
                "ON subject.id=credit.subject_id AND subject.scope_id=credit.scope_id "
                f"WHERE credit.object_id={alias}.id AND credit.scope_id={alias}.scope_id "
                f"AND credit.role='{role}'{type_clause})"
            )
    for name in PERFORMANCE_ROLES:
        if identity_id(scope, name) in selected:
            # An ensemble credit only ever targets a group or an organization, so a
            # 团体编制 part must not select a person that shares the value.
            kind_clause = (
                f" AND {alias}.kind IN ('group','organization')" if name in ENSEMBLE_PARTS else ""
            )
            conditions.append(
                "EXISTS(SELECT 1 FROM music_relations credit JOIN music_relation_details d "
                "USING(subject_id,object_id,role) JOIN music_objects subject "
                "ON subject.id=credit.subject_id AND subject.scope_id=credit.scope_id "
                f"WHERE credit.object_id={alias}.id AND credit.scope_id={alias}.scope_id "
                f"AND credit.role='{PART_ROLES[name]}' AND subject.kind IN ('recording','track') "
                f"AND d.performance_role='{name}'{kind_clause})"
            )
    return " OR ".join(conditions) or "false"


def identities(c: Connection, scope: UUID, item: dict[str, Any]) -> list[dict[str, Any]]:
    if item["kind"] not in ("person", "group", "organization"):
        return []
    from shiros.domains.music_taxonomy import assigned

    labels = assigned(c, scope, item["id"], "identity")
    for row in labels:
        row["derived"] = False
    inferred = {KIND_MAX_CLASSES[item["kind"]]}
    credits = c.execute(
        text(
            "SELECT credit.role,subject.kind,COALESCE(d.performance_role,'') AS part, "
            "CASE WHEN credit.role='singer' THEN "
            + vocal_class_condition(True, seeded=True)
            + " ELSE false END AS classical_voice, CASE WHEN credit.role='singer' THEN "
            + vocal_class_condition(False, seeded=True)
            + " ELSE false END AS other_voice "
            "FROM music_relations credit JOIN music_objects subject "
            "ON subject.id=credit.subject_id AND subject.scope_id=credit.scope_id "
            "LEFT JOIN music_relation_details d ON d.subject_id=credit.subject_id "
            "AND d.object_id=credit.object_id AND d.role=credit.role "
            "AND d.scope_id=credit.scope_id "
            "WHERE credit.object_id=:id AND credit.scope_id=:s"
        ),
        {"id": item["id"], "s": scope},
    ).mappings()
    for credit in credits:
        for name, (role, kind) in IDENTITY_ROLES.items():
            if credit["role"] != role:
                continue
            if role == "singer":
                if (
                    credit["kind"] in ("recording", "track")
                    and credit["classical_voice" if name == "歌唱家" else "other_voice"]
                ):
                    inferred.add(name)
            elif kind is None or credit["kind"] == kind:
                inferred.add(name)
        part = credit["part"]
        if (
            part in PART_ROLES
            and credit["role"] == PART_ROLES[part]
            and credit["kind"] in ("recording", "track")
        ):
            inferred.add(part)
    nodes = c.execute(
        text("SELECT * FROM music_taxonomy WHERE scope_id=:s AND NOT deleted AND id=ANY(:ids)"),
        {"s": scope, "ids": [identity_id(scope, name) for name in inferred]},
    ).mappings()
    existing = {row["id"] for row in labels}
    for node in sorted(nodes, key=lambda row: row["name"]):
        if node["id"] not in existing:
            labels.append({**node, "derived": True})
    return labels


# Each column follows its own credits. Authorship or publication of a Work
# never implies participation in any recording or release of it.
PROFILE_CTE = """
WITH credits AS MATERIALIZED (
 SELECT subject.id,subject.kind,r.role FROM music_relations r JOIN music_objects subject
 ON subject.id=r.subject_id AND subject.scope_id=r.scope_id
 WHERE r.scope_id=:s AND r.object_id=:profile
 AND r.role IN ('composer','arranger','conductor','performer','singer','ensemble',
                'label','publisher')
), authored AS (
 SELECT DISTINCT id FROM credits WHERE kind='work' AND role IN ('composer','arranger','publisher')
), performed AS (
 SELECT id FROM credits WHERE kind='recording'
 AND role IN ('composer','arranger','conductor','performer','singer','ensemble')
 UNION SELECT contents.object_id FROM credits credit JOIN music_relations contents
 ON contents.subject_id=credit.id AND contents.scope_id=:s
 WHERE credit.kind='track' AND contents.role='recording'
 AND credit.role IN ('composer','arranger','conductor','performer','singer','ensemble')
), issued AS (
 SELECT id FROM credits WHERE kind='release'
 UNION SELECT track.release_id FROM credits credit JOIN music_tracks track
 ON track.id=credit.id AND track.scope_id=:s WHERE credit.kind='track'
 UNION SELECT subject.id FROM performed p JOIN music_relations contents
 ON contents.object_id=p.id AND contents.scope_id=:s AND contents.role='recording'
 JOIN music_objects subject ON subject.id=contents.subject_id AND subject.scope_id=:s
 WHERE subject.kind='release'
 UNION SELECT track.release_id FROM performed p JOIN music_relations contents
 ON contents.object_id=p.id AND contents.scope_id=:s AND contents.role='recording'
 JOIN music_tracks track ON track.id=contents.subject_id AND track.scope_id=:s AND track.active
), profile_items AS (
 SELECT id,'work' AS section FROM authored
 UNION SELECT id,'recording' FROM performed
 UNION SELECT id,'release' FROM issued
 UNION SELECT r.object_id,'members' FROM music_relations r WHERE r.subject_id=:profile
 AND r.scope_id=:s AND r.role IN ('member','former_member','chief_conductor','suborganization')
)
"""


def sections(
    c: Connection, scope: UUID, identifier: UUID, root_works: bool = False,
    root_recordings: bool = False,
) -> list[dict[str, Any]]:
    result = [
        dict(row)
        for row in c.execute(
            text(
                PROFILE_CTE + "SELECT section,count(*) AS total FROM profile_items item "
                "WHERE NOT (:root_recordings AND item.section='recording' AND EXISTS "
                "(SELECT 1 FROM music_relations parent JOIN music_objects active "
                "ON active.id=parent.object_id WHERE parent.scope_id=:s "
                "AND parent.subject_id=item.id AND parent.role='parent_recording')) "
                "GROUP BY section"
            ),
            {"s": scope, "profile": identifier, "root_recordings": root_recordings},
        ).mappings()
    ]
    if root_works:
        for row in result:
            if row["section"] == "work":
                row["total"] = len(music_list.authored_roots(c, scope, identifier))
    return result
