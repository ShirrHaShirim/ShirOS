"""Wikidata P18 fallback for entity images still missing after the Wikipedia batch."""

from __future__ import annotations

import base64
import io
import json
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, r"D:\Shir OS\src")

from uuid import UUID  # noqa: E402

from PIL import Image  # noqa: E402
from sqlalchemy import text  # noqa: E402

from shiros.adapters.database.connection import make_engine  # noqa: E402
from shiros.config import Settings  # noqa: E402
from shiros.domains.music import MusicRequest, MusicService  # noqa: E402

ROOT = Path(r"D:\Shir OS")
SCOPE = UUID("9574b77d-a444-48b9-b09f-495ee4e0bcf3")
ACTOR = UUID("e39f68f5-562d-45e1-a3a3-0efeaad9f387")
LOG = ROOT / ".local" / "entity-images-wikidata.jsonl"
UA = "ShirOS-entity-image/1.0 (local personal library)"
MUSIC_WORDS = {
    "composer", "conductor", "pianist", "violinist", "cellist", "violist", "organist",
    "harpsichordist", "singer", "soprano", "mezzo", "tenor", "baritone", "bass", "countertenor",
    "musician", "guitarist", "flautist", "flutist", "oboist", "clarinetist", "bassoonist",
    "hornist", "trumpeter", "trombonist", "percussionist", "lutenist", "opera",
    "orchestra", "choir", "chorus", "ensemble", "quartet", "trio", "band", "philharmonic",
    "sinfonia", "philharmonia", "camerata", "vocalist", "komponist", "dirigent", "sänger",
    "orchester", "chor", "compositeur", "chef d'orchestre", "compositore", "direttore",
    "cantante", "orchestra", "coro", "compositor", "director", "оркестр", "дирижёр",
    "композитор", "певец", "乐团", "指挥", "作曲家", "歌唱家",
}


def fold(s: str) -> str:
    s = unicodedata.normalize("NFKD", str(s or ""))
    return "".join(c for c in s if not unicodedata.combining(c)).casefold().strip()


def http_json(url: str, tries: int = 3):
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=25) as resp:
                return json.loads(resp.read())
        except Exception:
            time.sleep(2 * (attempt + 1))
    return None


def http_bytes(url: str) -> bytes | None:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = resp.read()
            return data if len(data) > 3000 else None
    except Exception:
        return None


def usable(data: bytes | None) -> bool:
    if not data:
        return False
    try:
        image = Image.open(io.BytesIO(data))
        return image.width >= 200 and image.height >= 200
    except Exception:
        return False


def find(name: str):
    search = http_json("https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&limit=5&search="
                       + urllib.parse.quote(name))
    for hit in (search or {}).get("search", []):
        label = hit.get("label") or ""
        if fold(label) != fold(name):
            continue
        if not any(word in (hit.get("description") or "").lower() for word in MUSIC_WORDS):
            continue
        entity = http_json(f"https://www.wikidata.org/wiki/Special:EntityData/{hit['id']}.json")
        claims = ((entity or {}).get("entities", {}).get(hit["id"], {}).get("claims") or {})
        for claim in claims.get("P18") or []:
            try:
                filename = claim["mainsnak"]["datavalue"]["value"]
            except Exception:
                continue
            url = ("https://commons.wikimedia.org/wiki/Special:FilePath/"
                   + urllib.parse.quote(filename.replace(" ", "_")) + "?width=600")
            payload = http_bytes(url)
            if usable(payload):
                return payload, f"https://www.wikidata.org/wiki/{hit['id']}"
    return None


def main() -> int:
    apply = "--apply" in sys.argv
    limit = int(next((a.split("=")[1] for a in sys.argv if a.startswith("--limit=")), "0"))
    delay = float(next((a.split("=")[1] for a in sys.argv if a.startswith("--delay=")), "0.25"))
    engine = make_engine(Settings().database_url())
    with engine.connect() as c:
        rows = c.execute(text("""
            select id::text, title, kind from music_objects
            where kind in ('person','group','organization') and archived=false and image_id is null
            order by kind, title
        """)).fetchall()
    if limit:
        rows = rows[:limit]
    print(f"missing={len(rows)} apply={apply}", flush=True)
    service = MusicService(engine, ACTOR, SCOPE)
    log = LOG.open("a", encoding="utf-8")
    added = 0
    for rid, title, kind in rows:
        result = find(title)
        time.sleep(delay)
        if not result:
            continue
        payload, source = result
        if apply:
            try:
                encoded = base64.b64encode(payload).decode("ascii")
                with engine.connect() as c:
                    rev = int(c.scalar(text("select revision from music_objects where id=:i"), {"i": rid}))
                service.run("image-upload", MusicRequest(
                    id=UUID(rid), revision=rev, image_data=encoded,
                    filename=f"wd-{rid[:8]}.jpg", image_source_url=source,
                    image_credit="Wikimedia Commons", image_license="CC BY-SA"))
            except Exception as exc:  # noqa: BLE001
                print("upload failed:", str(exc)[:80], flush=True)
                continue
        added += 1
        log.write(json.dumps({"id": rid, "title": title, "kind": kind, "source": source},
                             ensure_ascii=False) + "\n")
        log.flush()
        if added % 25 == 0:
            print(f"added={added}", flush=True)
    print(f"added={added} apply={apply}", flush=True)
    log.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
