"""Fuzzy Wikipedia search sweep for entities still missing images."""

from __future__ import annotations

import base64
import io
import json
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
LOG = ROOT / ".local" / "entity-images-search.jsonl"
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
    "композитор", "певец", "乐团", "指挥", "作曲家", "歌唱家", "演奏家", "钢琴家",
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
            if exc.code == 429:
                time.sleep(60)
                continue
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


def to_jpeg(data: bytes | None) -> bytes | None:
    if not data:
        return None
    try:
        image = Image.open(io.BytesIO(data))
        if image.mode not in ("RGB", "L"):
            image = image.convert("RGB")
        buffer = io.BytesIO()
        image.save(buffer, format="JPEG", quality=90)
        return buffer.getvalue()
    except Exception:
        return None


def search(name: str) -> tuple[bytes, str] | None:
    lang = "zh" if any("\u4e00" <= ch <= "\u9fff" for ch in name) else (
        "ru" if any("\u0400" <= ch <= "\u04ff" for ch in name) else "en")
    url = (f"https://{lang}.wikipedia.org/w/api.php?action=query&format=json&generator=search"
           f"&gsrsearch={urllib.parse.quote(name)}&gsrlimit=3&prop=pageimages|description"
           "&piprop=thumbnail&pithumbsize=600")
    data = http_json(url)
    pages = ((data or {}).get("query") or {}).get("pages") or {}
    best = None
    for page in pages.values():
        title = page.get("title") or ""
        if fold(title) != fold(name) and fold(name) not in fold(title):
            continue
        desc = (page.get("description") or "").lower()
        if not any(word in desc for word in MUSIC_WORDS):
            continue
        thumb = (page.get("thumbnail") or {}).get("source")
        if not thumb:
            continue
        best = (thumb, f"https://{lang}.wikipedia.org/wiki/{urllib.parse.quote(title.replace(' ', '_'))}")
        break
    if not best:
        return None
    payload = to_jpeg(http_bytes(best[0]))
    if not payload:
        return None
    return payload, best[1]


def main() -> int:
    apply = "--apply" in sys.argv
    delay = float(next((a.split("=")[1] for a in sys.argv if a.startswith("--delay=")), "0.8"))
    limit = int(next((a.split("=")[1] for a in sys.argv if a.startswith("--limit=")), "0"))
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
        result = search(title)
        if result:
            payload, source = result
            if apply:
                try:
                    with engine.connect() as c:
                        rev = int(c.scalar(text("select revision from music_objects where id=:i"), {"i": rid}))
                    service.run("image-upload", MusicRequest(
                        id=UUID(rid), revision=rev,
                        image_data=base64.b64encode(payload).decode("ascii"),
                        filename=f"search-{rid[:8]}.jpg", image_source_url=source,
                        image_credit="Wikipedia / Wikimedia Commons", image_license="CC BY-SA"))
                    added += 1
                    log.write(json.dumps({"id": rid, "title": title, "kind": kind, "source": source},
                                         ensure_ascii=False) + "\n")
                    log.flush()
                except Exception as exc:  # noqa: BLE001
                    print("upload failed:", str(exc)[:70], flush=True)
            else:
                added += 1
                print(f"OK {kind:10} {title[:44]} <- {source[:60]}", flush=True)
        if added and added % 25 == 0:
            print(f"added={added}", flush=True)
        time.sleep(delay)
    print(f"added={added} apply={apply}", flush=True)
    log.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
