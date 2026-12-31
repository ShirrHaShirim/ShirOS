"""Audit entity images added from Wikidata P18 and remove grave/statue pictures."""

from __future__ import annotations

import csv
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, r"D:\Shir OS\src")

from uuid import UUID  # noqa: E402

from sqlalchemy import text  # noqa: E402

from shiros.adapters.database.connection import make_engine  # noqa: E402
from shiros.config import Settings  # noqa: E402
from shiros.domains.music import MusicRequest, MusicService  # noqa: E402

ROOT = Path(r"D:\Shir OS")
SCOPE = UUID("9574b77d-a444-48b9-b09f-495ee4e0bcf3")
ACTOR = UUID("e39f68f5-562d-45e1-a3a3-0efeaad9f387")
LOGS = [ROOT / ".local" / "entity-images-wikidata.jsonl", ROOT / ".local" / "entity-images.jsonl"]
REVIEW = ROOT / "docs" / "墓碑雕像类人物图-待人工.csv"
UA = "ShirOS-entity-image/1.0 (local personal library)"
SUSPECT = re.compile(
    r"\\b(grab|grave|tomb|friedhof|cemetery|statue|skulptur|sculpture|bust|b\u00fcste|denkmal|"
    r"plaque|gedenktafel|memorial|epitaph|headstone|gravestone|mausoleum|kolumbarium|grabmal)\\b", re.IGNORECASE)


def http_json(url: str, tries: int = 3):
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=25) as resp:
                return json.loads(resp.read())
        except Exception:
            time.sleep(2 * (attempt + 1))
    return None


def main() -> int:
    apply = "--apply" in sys.argv
    rows = []
    seen = set()
    for path in LOGS:
        if not path.exists():
            continue
        for line in path.read_text(encoding="utf-8").splitlines():
            try:
                row = json.loads(line)
            except Exception:
                continue
            if row["id"] in seen:
                continue
            seen.add(row["id"])
            rows.append(row)
    print(f"entities with logged images={len(rows)} apply={apply}", flush=True)

    engine = make_engine(Settings().database_url())
    service = MusicService(engine, ACTOR, SCOPE)
    review = []
    removed = 0
    with engine.connect() as c:
        for row in rows:
            source = row.get("source") or ""
            match = re.search(r"wikidata\.org/wiki/(Q\d+)", source)
            if not match:
                continue
            qid = match.group(1)
            entity = http_json(f"https://www.wikidata.org/wiki/Special:EntityData/{qid}.json")
            claims = ((entity or {}).get("entities", {}).get(qid, {}).get("claims") or {})
            files = []
            for claim in claims.get("P18") or []:
                try:
                    files.append(claim["mainsnak"]["datavalue"]["value"])
                except Exception:
                    pass
            suspicious = [f for f in files if SUSPECT.search(f)]
            clean = [f for f in files if not SUSPECT.search(f)]
            if not suspicious:
                time.sleep(0.4)
                continue
            review.append({
                "title": row.get("title"), "kind": row.get("kind"), "qid": qid,
                "current": suspicious[0], "alternatives": "; ".join(clean[:3]),
                "id": row["id"],
            })
            if not apply:
                continue
            try:
                rev = int(c.scalar(text("select revision from music_objects where id=:i"), {"i": row["id"]}))
                service.run("image-remove", MusicRequest(id=UUID(row["id"]), revision=rev,
                                                         reason=f"suspicious image: {suspicious[0]}"))
                removed += 1
            except Exception as exc:  # noqa: BLE001
                print("remove failed:", str(exc)[:80], flush=True)
            time.sleep(0.4)

    REVIEW.parent.mkdir(parents=True, exist_ok=True)
    with open(REVIEW, "w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["名称", "类别", "Wikidata", "当前图片文件", "可替换文件", "库内ID"])
        for item in review:
            writer.writerow([item["title"], item["kind"], item["qid"], item["current"],
                             item["alternatives"], item["id"]])
    print(f"suspicious={len(review)} removed={removed} review={REVIEW}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
