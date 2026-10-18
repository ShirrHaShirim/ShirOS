"""Read-only, evidence-bearing music identity/hierarchy audit (never auto-merges titles)."""

import argparse
import json
import unicodedata
from collections import defaultdict
from pathlib import Path
from typing import Any

from sqlalchemy import text

from shiros.adapters.database.connection import make_engine
from shiros.config import Settings


def normalized(value: str) -> str:
    value = unicodedata.normalize("NFKD", value).casefold()
    return "".join(ch for ch in value if ch.isalnum() and not unicodedata.combining(ch))


def audit() -> dict[str, Any]:
    engine = make_engine(Settings().database_url())
    with engine.connect() as c:
        c.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
        scope = c.scalar(text("SELECT scope_id FROM local_grants WHERE role='owner' LIMIT 1"))
        records = [
            dict(r)
            for r in c.execute(
                text(
                    "SELECT o.*,p.data AS profile,to_jsonb(w) work,to_jsonb(r) recording,"
                    "to_jsonb(l) release FROM music_objects o "
                    "LEFT JOIN music_profiles p ON p.id=o.id LEFT JOIN music_works w ON w.id=o.id "
                    "LEFT JOIN music_recordings r ON r.id=o.id "
                    "LEFT JOIN music_releases l ON l.id=o.id WHERE o.scope_id=:s"
                ),
                {"s": scope},
            ).mappings()
        ]
        relations = [
            dict(r)
            for r in c.execute(
                text(
                    "SELECT r.*,to_jsonb(d) details FROM music_relations r "
                    "LEFT JOIN music_relation_details d USING(subject_id,object_id,role) "
                    "WHERE r.scope_id=:s"
                ),
                {"s": scope},
            ).mappings()
        ]
        protected = {}
        for table in [
            "music_reviews",
            "music_review_deletions",
            "music_memberships",
            "music_listening_events",
            "music_playback_sources",
            "music_history",
            "music_tracks",
            "music_catalog_assignments",
            "music_taxonomy_links",
        ]:
            protected[table] = [
                dict(r)
                for r in c.execute(
                    text(f"SELECT * FROM {table} WHERE scope_id=:s"), {"s": scope}
                ).mappings()
            ]
        image_count = c.scalar(
            text("SELECT count(*) FROM music_images WHERE scope_id=:s"), {"s": scope}
        )
    by_id = {str(r["id"]): r for r in records}
    keys = defaultdict(set)
    for item in records:
        if item["kind"] == "track":
            continue
        profile = item["profile"] or {}
        for name in [item["title"], *profile.get("aliases", [])]:
            key = normalized(name)
            if key:
                keys[(item["kind"], key)].add(str(item["id"]))
        catalogue = (item.get("work") or {}).get("catalogue")
        if catalogue:
            keys[(item["kind"], "catalogue:" + normalized(catalogue))].add(str(item["id"]))
    candidates = [
        {
            "kind": kind,
            "key": key,
            "ids": sorted(ids),
            "titles": [by_id[i]["title"] for i in sorted(ids)],
        }
        for (kind, key), ids in keys.items()
        if len(ids) > 1
    ]
    release_keys: dict[tuple[str, str], list[str]] = defaultdict(list)
    outgoing: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for relation in relations:
        outgoing[str(relation["subject_id"])].append(relation)
    recordings: dict[str, list[str]] = defaultdict(list)
    for item in records:
        identifier = str(item["id"])
        if item["kind"] == "release":
            for field in ("douban_id", "barcode", "catalogue"):
                value = (item.get("release") or {}).get(field)
                if value:
                    release_keys[(field, normalized(value))].append(identifier)
        elif item["kind"] == "recording":
            edges = outgoing[identifier]
            works = sorted(str(r["object_id"]) for r in edges if r["role"] == "work")
            credits = sorted(
                (r["role"], str(r["object_id"]), (r.get("details") or {}).get("performance_role"))
                for r in edges
                if r["role"] in {"performer", "singer", "ensemble", "conductor"}
            )
            if works and credits:
                recordings[json.dumps([works, credits], sort_keys=True)].append(identifier)
    # These are evidence pointers, never automatic identities. The same players can
    # record different versions of a work; CD and digital editions can share a barcode.
    release_identity_candidates = [
        {"field": field, "key": key, "ids": ids}
        for (field, key), ids in release_keys.items()
        if len(ids) > 1
    ]
    recording_identity_candidates = [
        {"ids": ids, "titles": [by_id[i]["title"] for i in ids]}
        for ids in recordings.values()
        if len(ids) > 1
    ]
    parents = defaultdict(list)
    for r in relations:
        if r["role"] == "parent_work":
            parents[str(r["subject_id"])].append(str(r["object_id"]))
    cycles = []

    def walk(node: str, path: list[str]) -> None:
        if node in path:
            cycles.append(path + [node])
            return
        for parent in parents[node]:
            walk(parent, path + [node])

    for node in list(parents):
        walk(node, [])
    missing = [
        r
        for r in relations
        if str(r["subject_id"]) not in by_id or str(r["object_id"]) not in by_id
    ]
    return {
        "scope": str(scope),
        "records": records,
        "relations": relations,
        "protected": protected,
        "image_count": image_count,
        "candidates": candidates,
        "release_identity_candidates": release_identity_candidates,
        "recording_identity_candidates": recording_identity_candidates,
        "parent_cycles": cycles,
        "inactive_endpoint_relations": missing,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    data = audit()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(data, default=str, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        json.dumps(
            {
                "records": len(data["records"]),
                "candidate_groups": len(data["candidates"]),
                "cycles": len(data["parent_cycles"]),
                "inactive_endpoint_relations": len(data["inactive_endpoint_relations"]),
                "output": str(args.output),
            },
            ensure_ascii=False,
        )
    )
