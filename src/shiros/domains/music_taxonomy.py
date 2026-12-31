"""Scoped music-only genre and private-tag trees; never infer from memory labels."""

import json
from typing import Any
from uuid import UUID, uuid4, uuid5

from sqlalchemy import Connection, text

from shiros.identity import audit
from shiros.tags import _name

PRESETS = {
    "古典": [
        "早期音乐",
        "巴洛克",
        "古典主义",
        "浪漫主义",
        "印象主义",
        "现代主义",
        "当代古典",
        "极简主义",
        "电声音乐",
    ],
    "摇滚": [
        "朋克",
        "后朋克",
        "前卫摇滚",
        "艺术摇滚",
        "实验摇滚",
        "迷幻摇滚",
        "硬摇滚",
        "布鲁斯摇滚",
        "民谣摇滚",
        "爵士摇滚",
        "另类摇滚",
        "独立摇滚",
        "后摇滚",
        "车库摇滚",
        "噪音摇滚",
        "Shoegaze",
        "金属",
    ],
    "爵士": [
        "比博普",
        "自由爵士",
        "摇摆乐",
        "冷爵士",
        "硬博普",
        "后博普",
        "模态爵士",
        "融合爵士",
        "拉丁爵士",
        "灵魂爵士",
    ],
    "电子": [
        "Ambient",
        "Techno",
        "House",
        "IDM",
        "Downtempo",
        "Trip-Hop",
        "Drum and Bass",
        "Electro",
        "Industrial",
        "Drone",
    ],
    "流行": [
        "艺术流行",
        "合成器流行",
        "独立流行",
        "梦幻流行",
        "巴洛克流行",
        "流行摇滚",
        "Disco",
        "Soul",
        "R&B",
        "Funk",
    ],
    "Hip-Hop": [
        "East Coast Hip-Hop",
        "West Coast Hip-Hop",
        "Alternative Hip-Hop",
        "Jazz Rap",
        "Conscious Hip-Hop",
        "Experimental Hip-Hop",
        "Trap",
    ],
    "世界音乐": [
        "传统民谣",
        "Flamenco",
        "Tango",
        "Bossa Nova",
        "Afrobeat",
        "Reggae",
        "Dub",
        "印度古典音乐",
    ],
}


def nodes(c: Connection, scope: UUID) -> list[dict[str, Any]]:
    return [
        dict(r)
        for r in c.execute(
            text(
                "SELECT * FROM music_taxonomy WHERE scope_id=:s AND NOT deleted "
                "ORDER BY namespace,lower(name),id"
            ),
            {"s": scope},
        ).mappings()
    ]


def get_node(c: Connection, scope: UUID, identifier: UUID) -> dict[str, Any]:
    row = (
        c.execute(
            text("SELECT * FROM music_taxonomy WHERE scope_id=:s AND id=:id AND NOT deleted"),
            {"s": scope, "id": identifier},
        )
        .mappings()
        .first()
    )
    if not row:
        raise ValueError("music.taxonomy_not_found")
    return dict(row)


def save_node(
    c: Connection,
    actor: UUID,
    scope: UUID,
    namespace: str,
    name: str,
    parent: UUID | None,
    identifier: UUID | None = None,
    revision: int | None = None,
    derived_only: bool = False,
    music_class: str = "",
    concept: dict[str, Any] | None = None,
) -> dict[str, Any]:
    name = _name(name)
    from shiros.domains.music_classes import CLASSES
    from shiros.domains.music_profiles import DERIVED_NAMES, MANUAL_NAMES

    if namespace == "genre" and parent is None and not music_class:
        music_class = next((key for key, label in CLASSES.items() if label == name), "")

    if (
        namespace == "identity"
        and name in DERIVED_NAMES
        and name not in MANUAL_NAMES
        and not derived_only
    ):
        raise ValueError("music.identity_from_relations")
    identifier = identifier or uuid4()
    old = (
        c.execute(
            text("SELECT * FROM music_taxonomy WHERE id=:id AND scope_id=:s"),
            {"s": scope, "id": identifier},
        )
        .mappings()
        .first()
    )
    if old is None and c.scalar(
        text("SELECT 1 FROM music_taxonomy WHERE id=:id"), {"id": identifier}
    ):
        raise ValueError("music.taxonomy_not_found")
    if old and (old["revision"] != revision or old["namespace"] != namespace):
        raise ValueError("music.revision_conflict")
    if old and old["deleted"]:
        raise ValueError("music.taxonomy_not_found")
    if concept is not None and namespace != "genre":
        raise ValueError("music.taxonomy_concept_genre_only")
    for target in (concept or {}).get("browse_genre_ids", []):
        if str(target) == str(identifier):
            raise ValueError("music.taxonomy_browse_self")
        if get_node(c, scope, UUID(str(target)))["namespace"] != "genre":
            raise ValueError("music.taxonomy_namespace")
    if concept and concept.get("kind") == "group" and c.scalar(
        text("SELECT 1 FROM music_taxonomy_links WHERE node_id=:id AND scope_id=:s LIMIT 1"),
        {"id": identifier, "s": scope},
    ):
        raise ValueError("music.taxonomy_group_has_assignments")
    # A manual class name may be unlocked, which is how 合唱团 turns from a derived
    # 团体编制 part into the group class the owner assigns. Every other name stays
    # credit-derived.
    if old and old["derived_only"] and not derived_only and name not in MANUAL_NAMES:
        raise ValueError("music.identity_from_relations")
    if namespace == "genre" and parent:
        from shiros.domains.music_classes import genre_class

        required = genre_class(c, scope, parent)
        own_class = old["music_class"] if old else music_class
        if required and own_class and required != own_class:
            raise ValueError("music.class_genre_mismatch")
    visited = {identifier}
    current = parent
    while current:
        if current in visited or len(visited) > 64:
            raise ValueError("music.taxonomy_cycle")
        visited.add(current)
        node = get_node(c, scope, current)
        if node["namespace"] != namespace:
            raise ValueError("music.taxonomy_namespace")
        current = node["parent_id"]
    duplicate = c.scalar(
        text(
            "SELECT 1 FROM music_taxonomy WHERE scope_id=:s AND namespace=:ns AND NOT deleted "
            "AND lower(name)=lower(:n) "
            "AND parent_id IS NOT DISTINCT FROM CAST(:p AS uuid) AND id<>:id"
        ),
        {"s": scope, "ns": namespace, "n": name, "p": parent, "id": identifier},
    )
    if duplicate:
        raise ValueError("music.taxonomy_duplicate")
    c.execute(
        text(
            "INSERT INTO music_taxonomy(id,scope_id,namespace,name,parent_id,created_by,"
            "derived_only,music_class,concept) VALUES "
            "(:id,:s,:ns,:n,:p,:a,:derived,:class,COALESCE(CAST(:concept AS jsonb),'{}'::jsonb)) "
            "ON CONFLICT(id) DO UPDATE SET "
            "name=:n,parent_id=:p,derived_only=:derived,"
            "concept=COALESCE(CAST(:concept AS jsonb),music_taxonomy.concept),"
            "revision=music_taxonomy.revision+1"
        ),
        {
            "id": identifier,
            "s": scope,
            "ns": namespace,
            "n": name,
            "p": parent,
            "a": actor,
            "derived": derived_only,
            "class": music_class,
            "concept": json.dumps(concept, ensure_ascii=False) if concept is not None else None,
        },
    )
    node = get_node(c, scope, identifier)
    c.execute(
        text(
            "INSERT INTO music_taxonomy_history(id,node_id,scope_id,revision,snapshot,created_by) "
            "VALUES (:id,:node,:s,:r,CAST(:snapshot AS jsonb),:a)"
        ),
        {
            "id": uuid4(),
            "node": identifier,
            "s": scope,
            "r": node["revision"],
            "snapshot": json.dumps(node, default=str),
            "a": actor,
        },
    )
    audit(c, actor, scope, identifier, "edit")
    return node


def delete_node(
    c: Connection, actor: UUID, scope: UUID, identifier: UUID, revision: int | None
) -> dict[str, Any]:
    node = get_node(c, scope, identifier)
    if node["derived_only"]:
        raise ValueError("music.identity_from_relations")
    if node["revision"] != revision:
        raise ValueError("music.revision_conflict")
    if c.scalar(
        text(
            "SELECT 1 FROM music_taxonomy WHERE parent_id=:id "
            "AND scope_id=:s AND NOT deleted LIMIT 1"
        ),
        {"id": identifier, "s": scope},
    ):
        raise ValueError("music.taxonomy_has_children")
    c.execute(
        text(
            "UPDATE music_taxonomy SET deleted=true,revision=revision+1 "
            "WHERE id=:id AND scope_id=:s"
        ),
        {"id": identifier, "s": scope},
    )
    node.update(deleted=True, revision=node["revision"] + 1)
    c.execute(
        text(
            "INSERT INTO music_taxonomy_history "
            "(id,node_id,scope_id,revision,snapshot,created_by) "
            "VALUES (:id,:node,:s,:rev,CAST(:data AS jsonb),:actor)"
        ),
        {
            "id": uuid4(),
            "node": identifier,
            "s": scope,
            "rev": node["revision"],
            "data": json.dumps(node, default=str),
            "actor": actor,
        },
    )
    audit(c, actor, scope, identifier, "edit")
    return {"id": identifier, "deleted": True, "permanent": False}


def seed(c: Connection, actor: UUID, scope: UUID) -> None:
    from shiros.domains.music_classes import CLASSES
    from shiros.domains.music_identity_catalogue import ENSEMBLE_PARENTS, GROUPS, VOCAL_PARENTS
    from shiros.domains.music_profiles import (
        DERIVED_NAMES,
        IDENTITIES,
        MANUAL_NAMES,
        PERFORMANCE_ROLES,
        identity_id,
    )

    hierarchy: list[tuple[str, str | None]] = [(name, None) for name in IDENTITIES]
    hierarchy.append(("声乐演唱", "音乐家"))
    hierarchy += [(child, name) for name, children in IDENTITIES.items() for child in children]
    hierarchy += [
        (group, "团体" if group == "团体编制" else "音乐家" if group == "声部分工" else "演奏家")
        for group in GROUPS
    ]
    # A manual class name lives under 团体, so its part entry would move the same
    # name-only node back under 团体编制 on every seed.
    hierarchy.append(("室内乐组合", "团体编制"))
    hierarchy += [
        (part, ENSEMBLE_PARENTS.get(part, group))
        for group, parts in GROUPS.items()
        for part in parts
        if part not in MANUAL_NAMES and part != "室内乐组合"
    ]
    for label, above in hierarchy:
        above = VOCAL_PARENTS.get(label, above)
        identifier = identity_id(scope, label)
        parent = identity_id(scope, above) if above else None
        existing = c.execute(
            text(
                "SELECT parent_id,deleted,revision,derived_only,name FROM music_taxonomy "
                "WHERE id=:id"
            ),
            {"id": identifier},
        ).first()
        if not existing:
            save_node(
                c,
                actor,
                scope,
                "identity",
                label,
                parent,
                identifier,
                derived_only=label in DERIVED_NAMES and label not in MANUAL_NAMES,
            )
        elif (
            label in VOCAL_PARENTS
            and existing.name == label
            and not existing.deleted
            and existing.parent_id
            in {
                identity_id(scope, "音乐家"),
                identity_id(scope, "声部分工"),
            }
            and existing.parent_id != parent
            and c.scalar(
                text("SELECT 1 FROM music_taxonomy WHERE id=:p AND scope_id=:s AND NOT deleted"),
                {"p": parent, "s": scope},
            )
        ):
            # Upgrade known legacy placements in place, retaining IDs and history.
            save_node(
                c,
                actor,
                scope,
                "identity",
                label,
                parent,
                identifier,
                revision=existing.revision,
                derived_only=True,
            )
        elif (
            label in MANUAL_NAMES
            and not existing.deleted
            and existing.derived_only
            and existing.parent_id == identity_id(scope, "团体编制")
        ):
            # Only the factory default moves: 合唱团 used to be one 团体编制 part, and
            # the owner now assigns it as a group class as well. An edited tree stays.
            save_node(
                c,
                actor,
                scope,
                "identity",
                label,
                parent,
                identifier,
                revision=existing.revision,
                derived_only=False,
            )
        elif (
            label in ENSEMBLE_PARENTS
            and label not in MANUAL_NAMES
            and not existing.deleted
            and existing.name == label
            and existing.parent_id == identity_id(scope, "团体编制")
            and parent != existing.parent_id
            and c.scalar(
                text("SELECT 1 FROM music_taxonomy WHERE id=:p AND scope_id=:s AND NOT deleted"),
                {"p": parent, "s": scope},
            )
        ):
            # Upgrade only the old flat factory branch. Stable IDs, credit
            # details and owner-customized placements/names remain untouched.
            save_node(
                c,
                actor,
                scope,
                "identity",
                label,
                parent,
                identifier,
                revision=existing.revision,
                derived_only=True,
            )
        elif (
            label in PERFORMANCE_ROLES
            and not existing.deleted
            and existing.parent_id == identity_id(scope, "音乐家")
        ):
            # Move only the previous factory default; preserve owner-customized hierarchies.
            save_node(
                c,
                actor,
                scope,
                "identity",
                label,
                parent,
                identifier,
                revision=existing.revision,
                derived_only=True,
            )
    bootstrapped = c.scalar(
        text("SELECT 1 FROM music_taxonomy_bootstrap WHERE scope_id=:s"), {"s": scope}
    )
    if bootstrapped:
        for key, name in CLASSES.items():
            c.execute(
                text(
                    "UPDATE music_taxonomy SET music_class=:class WHERE scope_id=:s "
                    "AND namespace='genre' AND parent_id IS NULL AND name=:name "
                    "AND music_class=''"
                ),
                {"class": key, "s": scope, "name": name},
            )
        # Supplement missing presets in established scopes without renaming,
        # moving or resurrecting classifications the owner has edited/deleted.
    for name, children in PRESETS.items():
        parent = c.scalar(
            text(
                "SELECT id FROM music_taxonomy WHERE scope_id=:s "
                "AND namespace='genre' AND parent_id IS NULL AND name=:n"
            ),
            {"s": scope, "n": name},
        )
        seeded_parent = (
            c.execute(
                text("SELECT id,deleted FROM music_taxonomy WHERE id=:id AND scope_id=:s"),
                {"id": uuid5(scope, "music-genre:" + name), "s": scope},
            )
            .mappings()
            .first()
        )
        if seeded_parent:
            if seeded_parent["deleted"]:
                continue
            parent = seeded_parent["id"]
        if not parent:
            if bootstrapped:
                continue
            parent = uuid5(scope, "music-genre:" + name)
            category = next((key for key, label in CLASSES.items() if label == name), "")
            save_node(c, actor, scope, "genre", name, None, parent, music_class=category)
        if c.scalar(text("SELECT deleted FROM music_taxonomy WHERE id=:id"), {"id": parent}):
            continue
        for child in children:
            exists = c.scalar(
                text(
                    "SELECT 1 FROM music_taxonomy WHERE scope_id=:s "
                    "AND namespace='genre' AND parent_id=:p AND name=:n"
                ),
                {"s": scope, "p": parent, "n": child},
            )
            if not exists:
                identifier = uuid5(scope, "music-genre:" + name + "/" + child)
                if c.scalar(text("SELECT 1 FROM music_taxonomy WHERE id=:id"), {"id": identifier}):
                    continue
                save_node(c, actor, scope, "genre", child, parent, identifier)
    c.execute(
        text("INSERT INTO music_taxonomy_bootstrap VALUES (:s) ON CONFLICT DO NOTHING"),
        {"s": scope},
    )


def assign(c: Connection, scope: UUID, identifier: UUID, namespace: str, ids: list[UUID]) -> None:
    if namespace == "identity" and ids:
        require_max_class_kind(c, scope, identifier, ids)
    for node_id in set(ids):
        node = get_node(c, scope, node_id)
        if node["namespace"] != namespace:
            raise ValueError("music.taxonomy_namespace")
        if node["derived_only"]:
            raise ValueError("music.identity_from_relations")
        if node.get("concept", {}).get("kind") == "group":
            raise ValueError("music.taxonomy_group_not_assignable")
    c.execute(
        text("DELETE FROM music_taxonomy_links WHERE object_id=:id AND namespace=:ns"),
        {"id": identifier, "ns": namespace},
    )
    for node_id in set(ids):
        c.execute(
            text("INSERT INTO music_taxonomy_links VALUES (:id,:s,:ns,:node)"),
            {"id": identifier, "s": scope, "ns": namespace, "node": node_id},
        )


def max_class_kind(c: Connection, scope: UUID, node_id: UUID) -> str:
    """The object kind a hand-assigned identity class belongs to, or '' for any.

    The identity tree is rooted at the three kind classes (音乐家 / 团体 / 机构), so an
    assignable node inherits its root's kind. That makes 乐团, 乐队 and owner-created
    classes such as 室内乐团 under 团体 group-only without enumerating names here.
    """
    from shiros.domains.music_profiles import KIND_MAX_CLASSES

    root = c.scalar(
        text(
            "WITH RECURSIVE walk AS ("
            "SELECT id,parent_id,name FROM music_taxonomy "
            "WHERE id=:id AND scope_id=:s AND NOT deleted "
            "UNION SELECT n.id,n.parent_id,n.name FROM music_taxonomy n JOIN walk w "
            "ON n.id=w.parent_id WHERE n.scope_id=:s AND NOT n.deleted) "
            "SELECT name FROM walk WHERE parent_id IS NULL LIMIT 1"
        ),
        {"id": node_id, "s": scope},
    )
    return next((kind for kind, name in KIND_MAX_CLASSES.items() if name == root), "")


def require_max_class_kind(c: Connection, scope: UUID, identifier: UUID, ids: list[UUID]) -> None:
    """Reject a group class on a person, an institution class on a group, and so on."""
    kind = c.scalar(
        text("SELECT kind FROM music_objects WHERE id=:id AND scope_id=:s"),
        {"id": identifier, "s": scope},
    )
    if kind is None:
        raise ValueError("music.identity_people_only")
    for node_id in set(ids):
        required = max_class_kind(c, scope, node_id)
        if required and required != kind:
            raise ValueError("music.identity_kind_mismatch")


def assigned(c: Connection, scope: UUID, identifier: UUID, namespace: str) -> list[dict[str, Any]]:
    return [
        dict(r)
        for r in c.execute(
            text(
                "SELECT n.* FROM music_taxonomy n JOIN music_taxonomy_links l ON l.node_id=n.id "
                "WHERE l.object_id=:id AND l.scope_id=:s AND l.namespace=:ns "
                "AND NOT n.deleted ORDER BY n.name"
            ),
            {"id": identifier, "s": scope, "ns": namespace},
        ).mappings()
    ]
