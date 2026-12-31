"""Merge same-kind entity clusters from a CSV produced by entity_scan.py."""

from __future__ import annotations

import csv
import sys
from uuid import UUID

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, r"D:\Shir OS\src")

from shiros.adapters.database.connection import make_engine  # noqa: E402
from shiros.config import Settings  # noqa: E402
from shiros.domains.music import MusicRequest, MusicService  # noqa: E402

SCOPE = UUID("9574b77d-a444-48b9-b09f-495ee4e0bcf3")
ACTOR = UUID("e39f68f5-562d-45e1-a3a3-0efeaad9f387")


def main() -> int:
    apply = "--apply" in sys.argv
    path = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else r"D:\Shir OS\.local\entity-duplicates.csv"
    rows = list(csv.DictReader(open(path, encoding="utf-8-sig")))
    engine = make_engine(Settings().database_url())
    service = MusicService(engine, ACTOR, SCOPE)
    merged = failed = 0
    for r in rows:
        survivor = r["survivor_id"]
        members = [m for m in r["member_ids"].split(";") if m]
        print(f"{r['kind']:12} {r['rule']:8} keep={r['survivor_title'][:40]:42} +{len(members)}")
        if not apply:
            continue
        try:
            preview = service.run("merge-preview", MusicRequest(id=UUID(survivor),
                                                                object_ids=[UUID(m) for m in members]))
            if preview.get("blocking"):
                print("   blocked:", [c.get("code") for c in preview["preview"].get("conflicts", [])])
                failed += 1
                continue
            service.run("merge-commit", MusicRequest(
                id=UUID(survivor), object_ids=[UUID(m) for m in members], token=preview["token"],
                reason=f"{r['rule']} duplicate merge 2026-10-21", confirm=True))
            merged += 1
        except Exception as exc:  # noqa: BLE001
            print("   failed:", str(exc)[:120])
            failed += 1
    print(f"apply={apply} merged={merged} failed={failed}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
