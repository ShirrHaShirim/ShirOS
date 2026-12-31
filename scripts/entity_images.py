"""Fill person/group/organization images from Wikipedia and Wikidata."""

from __future__ import annotations

import base64
import io
import json
import re
import sys
import time
import unicodedata
import urllib.error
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
LOG = ROOT / ".local" / "entity-images.jsonl"
UA = "ShirOS-entity-image/1.0 (local personal library)"
WIKIS = ["en", "de", "fr", "it", "es", "ru", "nl", "zh"]
MUSIC_WORDS = {
    "composer", "conductor", "pianist", "violinist", "cellist", "violist", "organist",
    "harpsichordist", "singer", "soprano", "mezzo", "tenor", "baritone", "bass", "countertenor",
    "musician", "guitarist", "flautist", "flutist", "oboist", "clarinetist", "bassoonist",
    "hornist", "trumpeter", "trombonist", "percussionist", "lutenist", "composer", "opera",
    "orchestra", "choir", "chorus", "ensemble", "quartet", "trio", "band", "philharmonic",
    "sinfonia", "philharmonia", "camerata", "conducts", "conductors", "singer", "vocalist",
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
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return None
            time.sleep(2 * (attempt + 1))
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


def wikipedia_image(name: str, kind: str) -> tuple[bytes, str] | None:
    title = name.strip().replace(" ", "_")
    for wiki in WIKIS:
        data = http_json(f"https://{wiki}.wikipedia.org/api/rest_v1/page/summary/{urllib.parse.quote(title)}")
        if not data:
            continue
        page_title = (data.get("title") or "")
        if fold(page_title) != fold(name) and fold(name) not in fold(page_title):
            continue
        description = (data.get("description") or "").lower()
        extract = (data.get("extract") or "")[:300].lower()
        is_music = any(word in description or word in extract for word in MUSIC_WORDS)
        if kind != "person" and not is_music:
            continue
        if kind == "person" and description and not is_music:
            continue
        thumb = (data.get("thumbnail") or {}).get("source")
        if not thumb:
            continue
        payload = http_bytes(thumb.replace("/thumb/", "/thumb/").replace("/2000px-", "/600px-"))
        if not payload:
            payload = http_bytes(thumb)
        if usable(payload):
            url = (data.get("content_urls") or {}).get("desktop", {}).get("page") or thumb
            return payload, url
    return None


def wikidata_image(name: str, kind: str) -> tuple[bytes, str] | None:
    search = http_json("https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&limit=3&search="
                       + urllib.parse.quote(name))
    for hit in (search or {}).get("search", []):
        label = hit.get("label") or ""
        if fold(label) != fold(name):
            continue
        desc = (hit.get("description") or "").lower()
        if not any(word in desc for word in MUSIC_WORDS):
            continue
        entity = http_json(f"https://www.wikidata.org/wiki/Special:EntityData/{hit['id']}.json")
        claims = ((entity or {}).get("entities", {}).get(hit["id"], {}).get("claims") or {})
        images = claims.get("P18") or []
        if not images:
            continue
        filename = images[0]["mainsnak"]["datavalue"]["value"]
        url = ("https://commons.wikimedia.org/wiki/Special:FilePath/"
               + urllib.parse.quote(filename.replace(" ", "_")) + "?width=600")
        payload = http_bytes(url)
        if usable(payload):
            return payload, f"https://www.wikidata.org/wiki/{hit['id']}"
    return None


def main() -> int:
    apply = "--apply" in sys.argv
    limit = int(next((a.split("=")[1] for a in sys.argv if a.startswith("--limit=")), "0"))
    target = int(next((a.split("=")[1] for a in sys.argv if a.startswith("--target=")), "3000"))
    delay = float(next((a.split("=")[1] for a in sys.argv if a.startswith("--delay=")), "0.35"))
    engine = make_engine(Settings().database_url())
    with engine.connect() as c:
        rows = c.execute(text("""
            select id::text, title, kind from music_objects
            where kind in ('person','group','organization') and archived=false and image_id is null
            order by kind, title
        """)).fetchall()
    if limit:
        rows = rows[:limit]
    print(f"missing={len(rows)} target={target} apply={apply}", flush=True)
    service = MusicService(engine, ACTOR, SCOPE)
    log = LOG.open("a", encoding="utf-8")
    added = failed = 0
    started = time.time()
    for rid, title, kind in rows:
        if added >= target:
            break
        result = wikipedia_image(title, kind) or wikidata_image(title, kind)
        if not result:
            failed += 1
            time.sleep(delay)
            continue
        payload, source = result
        if apply:
            try:
                encoded = base64.b64encode(payload).decode("ascii")
                with engine.connect() as c:
                    rev = int(c.scalar(text("select revision from music_objects where id=:i"), {"i": rid}))
                service.run("image-upload", MusicRequest(
                    id=UUID(rid), revision=rev, image_data=encoded,
                    filename=f"wiki-{rid[:8]}.jpg", image_source_url=source,
                    image_credit="Wikipedia / Wikimedia Commons", image_license="CC BY-SA"))
                added += 1
                log.write(json.dumps({"id": rid, "title": title, "kind": kind, "source": source},
                                     ensure_ascii=False) + "\n")
                log.flush()
            except Exception as exc:  # noqa: BLE001
                failed += 1
                print("upload failed:", str(exc)[:80], flush=True)
        else:
            added += 1
            print(f"OK {kind:10} {title[:50]} <- {source[:60]}", flush=True)
        if added % 50 == 0:
            rate = added / max(1, time.time() - started) * 3600
            print(f"added={added} failed={failed} rate={rate:.0f}/h", flush=True)
        time.sleep(delay)
    print(f"added={added} failed={failed} apply={apply}", flush=True)
    log.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
