"""Batch entity images via Wikipedia pageimages across languages, then upload."""

from __future__ import annotations

import base64
import io
import json
import sys
import time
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
    "hornist", "trumpeter", "trombonist", "percussionist", "lutenist", "opera",
    "orchestra", "choir", "chorus", "ensemble", "quartet", "trio", "band", "philharmonic",
    "sinfonia", "philharmonia", "camerata", "singer", "vocalist", "komponist", "dirigent",
    "pianist", "sänger", "sängerin", "orchester", "chor", "compositeur", "chef d'orchestre",
    "compositore", "direttore", "cantante", "orchestra", "coro", "compositor", "director",
    "cantante", "оркестр", "дирижёр", "композитор", "певец", "乐团", "指挥", "作曲家", "歌唱家",
}


def http_json(url: str, tries: int = 3):
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=30) as resp:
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


def to_jpeg(data: bytes | None) -> bytes | None:
    if not data:
        return None
    try:
        image = Image.open(io.BytesIO(data))
        if image.format == "JPEG" and len(data) < 8 * 1024 * 1024:
            return data
        if image.mode not in ("RGB", "L"):
            image = image.convert("RGB")
        buffer = io.BytesIO()
        image.save(buffer, format="JPEG", quality=90)
        return buffer.getvalue()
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


def is_music(description: str) -> bool:
    desc = (description or "").lower()
    return any(word in desc for word in MUSIC_WORDS)


def batch_images(entities: list[tuple[str, str, str]], delay: float = 1.0) -> dict[str, tuple[str, str]]:
    """Return entity id -> (image_url, source_page)."""
    found: dict[str, tuple[str, str]] = {}
    by_title = {}
    for rid, title, kind in entities:
        by_title.setdefault(title.strip(), (rid, kind))
    titles = list(by_title)
    for wiki in WIKIS:
        pending = [t for t in titles if by_title[t][0] not in found]
        for start in range(0, len(pending), 40):
            chunk = pending[start:start + 40]
            url = (f"https://{wiki}.wikipedia.org/w/api.php?action=query&format=json&redirects=1"
                   "&prop=pageimages|description&piprop=thumbnail&pithumbsize=600&titles="
                   + urllib.parse.quote("|".join(chunk)))
            data = http_json(url)
            pages = ((data or {}).get("query") or {}).get("pages") or {}
            normalized = {n["to"]: n["from"] for n in ((data or {}).get("query") or {}).get("normalized", [])}
            for page in pages.values():
                title = page.get("title") or ""
                original = normalized.get(title, title)
                entry = by_title.get(original) or by_title.get(title)
                if not entry:
                    continue
                rid, kind = entry
                if rid in found:
                    continue
                desc = page.get("description") or ""
                if not is_music(desc):
                    continue
                thumb = (page.get("thumbnail") or {}).get("source")
                if not thumb:
                    continue
                found[rid] = (thumb, f"https://{wiki}.wikipedia.org/wiki/{urllib.parse.quote(title.replace(' ', '_'))}")
            time.sleep(delay)
    return found


def main() -> int:
    apply = "--apply" in sys.argv
    limit = int(next((a.split("=")[1] for a in sys.argv if a.startswith("--limit=")), "0"))
    target = int(next((a.split("=")[1] for a in sys.argv if a.startswith("--target=")), "3000"))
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
    found = batch_images(rows, delay=float(next((a.split("=")[1] for a in sys.argv if a.startswith("--delay=")), "1.0")))
    print(f"wikipedia hits={len(found)}", flush=True)

    service = MusicService(engine, ACTOR, SCOPE)
    log = LOG.open("a", encoding="utf-8")
    added = failed = 0
    for rid, title, kind in rows:
        if added >= target:
            break
        hit = found.get(rid)
        if not hit:
            continue
        url, source = hit
        payload = http_bytes(url)
        if not usable(payload):
            payload = http_bytes(url.replace("/600px-", "/800px-"))
        if not usable(payload):
            failed += 1
            continue
        if not apply:
            added += 1
            continue
        try:
            converted = to_jpeg(payload)
            if not converted:
                failed += 1
                continue
            encoded = base64.b64encode(converted).decode("ascii")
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
        if added % 50 == 0:
            print(f"added={added}", flush=True)
    print(f"added={added} failed={failed} apply={apply}", flush=True)
    log.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
