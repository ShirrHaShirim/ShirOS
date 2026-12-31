"""Apply the reviewed 0.7.19 identity plan atomically, after a verified DB backup.

Default is read-only preview. Rehearse with --database shiros_restore_music0719_test
--apply, then explicitly use --production --apply. No title-based bulk merge exists.
"""

import argparse
import hashlib
import json
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from sqlalchemy import text

from shiros.adapters.database.connection import make_engine
from shiros.adapters.database.records import lock_writes
from shiros.config import Settings
from shiros.domains.music import MusicRequest, MusicService
from shiros.domains.music_profiles import identity_id
from shiros.identity import DatabasePermissions, LocalIdentity

ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = ROOT / ".local/music-repair-0719"
BANDS = {
    "Magma",
    "Radiohead",
    "Manic Street Preachers",
    "Led Zeppelin",
    "King Crimson",
    "John Surman Quartet",
    "The Beatles",
    "The Velvet Underground",
    "Steely Dan",
}
CHOIRS = {
    "Rundfunkchor Berlin",
    "Czech Philharmonic Choir of Brno",
    "Monteverdi Choir",
    "Arnold Schoenberg Chor",
    "Gächinger Kantorei Stuttgart",
    "Scottish Chamber Chorus",
}


def backup_check() -> str:
    archive = Path((ARTIFACTS / "backup-path.txt").read_text(encoding="utf-8"))
    manifest = json.loads(archive.with_suffix(".json").read_text(encoding="utf-8"))
    with archive.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    if digest != manifest["sha256"]:
        raise RuntimeError("Backup checksum mismatch")
    return str(archive)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--production", action="store_true")
    parser.add_argument("--database")
    args = parser.parse_args()
    if args.database and not args.database.endswith("_test"):
        parser.error("Override database must be a dedicated _test database")
    if args.apply and not args.database and not args.production:
        parser.error("Production writes require --production --apply")
    settings = Settings(**({"db_name": args.database} if args.database else {}))
    engine = make_engine(settings.database_url())
    plan = json.loads((ARTIFACTS / "cleanup-plan.json").read_text(encoding="utf-8"))
    audit = json.loads((ARTIFACTS / "audit-before.json").read_text(encoding="utf-8"))
    baseline = {r["id"]: r for r in audit["records"]}
    result = {
        "database": args.database or "production",
        "applied": args.apply,
        "merges": [],
        "classifications": [],
        "backup": backup_check(),
    }
    with engine.begin() as c:
        if args.apply:
            lock_writes(c)
        actor = LocalIdentity(engine).current(c)
        scope = c.scalar(
            text("SELECT scope_id FROM local_grants WHERE actor_id=:a AND role='owner' LIMIT 1"),
            {"a": actor},
        )
        DatabasePermissions(c).require(actor, scope, "music_write")
        service = MusicService(engine, actor, scope)
        for pair in plan["accepted"]:
            old = UUID(pair["remove"])
            target = UUID(pair["keep"])
            mapped = c.scalar(
                text(
                    "SELECT target_id FROM music_lifecycle_redirects "
                    "WHERE old_id=:id AND scope_id=:s"
                ),
                {"id": old, "s": scope},
            )
            if mapped:
                if mapped != target:
                    raise RuntimeError("Old ID maps elsewhere")
                result["merges"].append(
                    {
                        "kind": pair["kind"],
                        "old_id": str(old),
                        "target_id": str(target),
                        "duplicate": True,
                    }
                )
                continue
            current: int = c.execute(
                text("SELECT revision FROM music_objects WHERE scope_id=:s AND id=:id"),
                {"s": scope, "id": old},
            ).scalar_one()
            if current != baseline[str(old)]["revision"]:
                raise RuntimeError("Source changed since audit; re-review required")
            preview = service._run(c, "merge-preview", MusicRequest(id=target, object_ids=[old]))
            if preview["blocking"]:
                raise RuntimeError(json.dumps(preview["preview"]["conflicts"], default=str))
            if args.apply:
                outcome = service._run(
                    c,
                    "merge-commit",
                    MusicRequest(
                        id=target,
                        object_ids=[old],
                        token=preview["token"],
                        confirm=True,
                        reason=pair["evidence"],
                        revision=preview["preview"]["target"]["revision"],
                        source_revisions={old: current},
                    ),
                )
                outcome = {key: value for key, value in outcome.items() if key != "item"}
                replay = service._run(
                    c,
                    "merge-commit",
                    MusicRequest(
                        id=target,
                        object_ids=[old],
                        token=preview["token"],
                        confirm=True,
                        reason=pair["evidence"],
                    ),
                )
                assert replay["duplicate"] is True
            else:
                outcome = preview
            result["merges"].append(
                {
                    "kind": pair["kind"],
                    "old_id": str(old),
                    "target_id": str(target),
                    "outcome": outcome,
                }
            )
        if args.apply:
            service._run(c, "taxonomy-seed", MusicRequest())
        groups = (
            c.execute(
                text(
                    "SELECT id,title,revision FROM music_objects "
                    "WHERE scope_id=:s AND kind='group' ORDER BY title"
                ),
                {"s": scope},
            )
            .mappings()
            .all()
        )
        for group in groups:
            category = (
                "乐队"
                if group["title"] in BANDS
                else "合唱团"
                if group["title"] in CHOIRS
                else "乐团"
            )
            node = identity_id(scope, category)
            existing: Sequence[UUID] = (
                c.execute(
                    text(
                        "SELECT node_id FROM music_taxonomy_links "
                        "WHERE object_id=:id AND scope_id=:s AND namespace='identity'"
                    ),
                    {"s": scope, "id": group["id"]},
                )
                .scalars()
                .all()
            )
            changed = node not in existing
            if args.apply and changed:
                service._run(
                    c,
                    "save",
                    MusicRequest(
                        id=group["id"],
                        revision=group["revision"],
                        object={"identity_ids": [*existing, node]},
                    ),
                )
            result["classifications"].append(
                {
                    "id": str(group["id"]),
                    "title": group["title"],
                    "category": category,
                    "changed": changed,
                }
            )
        # All original owner material must survive byte-for-byte by its stable row ID.
        for table in [
            "music_reviews",
            "music_review_deletions",
            "music_memberships",
            "music_listening_events",
            "music_tracks",
        ]:
            protected_rows = {
                str(r["id"]): dict(r)
                for r in c.execute(
                    text(f"SELECT * FROM {table} WHERE scope_id=:s"), {"s": scope}
                ).mappings()
            }
            for row in audit["protected"][table]:
                now = json.loads(json.dumps(protected_rows[row["id"]], default=str))
                # A corrective migration may add a column, but may not alter any
                # field that existed in the pre-migration backup.
                if any(now.get(key) != value for key, value in row.items()):
                    raise RuntimeError(f"Protected original row changed: {table}/{row['id']}")
        dangling = c.scalar(
            text(
                "SELECT count(*) FROM music_relations r "
                "JOIN music_objects a ON a.id=r.subject_id "
                "LEFT JOIN music_objects b ON b.id=r.object_id "
                "WHERE r.scope_id=:s AND b.id IS NULL"
            ),
            {"s": scope},
        )
        assert dangling == 0
        parent_edges = c.scalar(
            text("SELECT count(*) FROM music_relations WHERE scope_id=:s AND role='parent_work'"),
            {"s": scope},
        )
        result["integrity"] = {
            "original_owner_rows_unchanged": True,
            "live_to_archived_edges": dangling,
            "parent_work_edges": parent_edges,
            "image_count": c.scalar(
                text("SELECT count(*) FROM music_images WHERE scope_id=:s"), {"s": scope}
            ),
        }
        for distinct in plan["protected_distinct"]:
            assert c.scalar(
                text("SELECT count(*) FROM music_objects WHERE id=ANY(:ids) AND scope_id=:s"),
                {"s": scope, "ids": [UUID(i) for i in distinct["ids"]]},
            ) == len(distinct["ids"])
    output_path = ARTIFACTS / (
        "cleanup-"
        + ("production" if not args.database else "rehearsal")
        + ("-applied" if args.apply else "-preview")
        + ".json"
    )
    if output_path.exists():
        output_path = output_path.with_name(
            output_path.stem
            + "-replay-"
            + datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
            + output_path.suffix
        )
    output_path.write_text(
        json.dumps(result, default=str, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        json.dumps(
            {
                "result": str(output_path),
                "applied": args.apply,
                "merges": len(result["merges"]),
                "group_labels_changed": sum(r["changed"] for r in result["classifications"]),
                "integrity": result["integrity"],
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
