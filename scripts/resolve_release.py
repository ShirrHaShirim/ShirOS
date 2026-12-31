"""Resolve a release's tracklist with a hard request budget and a second source.

Each release gets at most two MusicBrainz requests (one search, one lookup) and,
if that fails, at most two Apple Music requests (search + lookup). No 4-strategy
fallback loops, no repeated work queries.

CLI (read-only, writes a JSON report; no database writes):
    python scripts/resolve_release.py --composer Chopin --limit 20 --out report.json
    python scripts/resolve_release.py --release-id <uuid> --source itunes

Behind the gateway this shares one rate limit and cache; without it, the script
still works against musicbrainz.org directly.
"""

from __future__ import annotations

import argparse
import difflib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

MB_BASE = os.environ.get("MB_BASE", "https://musicbrainz.org/ws/2").rstrip("/")
MB_UA = "ShirOS/0.7.20 (personal classical library resolver)"
ITUNES_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"
ITUNES_SLEEP = 0.6

STOPWORDS = {
    "the", "a", "an", "and", "of", "for", "in", "to", "with", "complete", "collection",
    "edition", "works", "work", "album", "music", "vol", "volume", "disc", "cd", "box",
    "set", "no", "nos", "op", "opus", "numbers", "number",
}

# Surnames used to detect a composer substitution between the local release and
# the candidate. A release that names composer X must not silently resolve to a
# candidate credited to a different composer Y.
COMPOSER_HINTS = {
    "bach", "handel", "händel", "haydn", "mozart", "beethoven", "schubert", "brahms",
    "mendelssohn", "schumann", "liszt", "wagner", "smetana", "dvorak", "dvořák", "janacek",
    "janáček", "sibelius", "chopin", "saint-saens", "saint-saëns", "grieg", "delius",
    "verdi", "rossini", "puccini", "mussorgsky", "borodin", "rimsky", "balakirev",
    "glazunov", "glinka", "rachmaninov", "rachmaninoff", "scriabin", "skryabin",
    "prokofiev", "shostakovich", "kabalevsky", "myaskovsky", "shoenberg", "schoenberg",
    "schönberg", "berg", "webern", "bartok", "bartók", "strauss", "mahler", "delibes",
    "fibich", "dargomyzhsky", "kashcheyev", "arensky", "grechaninov", "glazunov",
    "tchaikovsky", "tchaikowsky", "tchaikovski", "tschaikowsky", "smetana", "onáček",
    "wieniawski", "chopin", "mahler", "brant", "fibich", "kowalski", "napier",
}


def norm(text: str) -> str:
    text = (text or "").lower()
    text = re.sub(r"[\[\(\{].*?[\]\)\}]", " ", text)
    text = re.sub(r"[^0-9a-z\u00c0-\u024f]+", " ", text)
    tokens = [t for t in text.split() if t not in STOPWORDS]
    return " ".join(tokens)


def composer_names(text: str) -> set[str]:
    return {t for t in norm(text).split() if t in COMPOSER_HINTS}


def request_json(url: str, headers: dict, timeout: float = 40.0) -> dict:
    req = urllib.request.Request(url, headers=headers)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            if exc.code in (503, 429) and attempt < 3:
                time.sleep(3 * (attempt + 1))
                continue
            if exc.code in (404, 400):
                return {}
            # A refused or throttled upstream (403 from an anonymous-IP block,
            # 503 from a burst) must not abort the release. Returning an empty
            # result lets the caller fall through to the next source instead of
            # losing the release to an exception.
            if exc.code in (403, 503, 429, 500, 502, 504):
                return {}
            raise
        except Exception:
            if attempt < 3:
                time.sleep(2 * (attempt + 1))
                continue
            return {}
    return {}


class Budget:
    def __init__(self) -> None:
        self.mb = 0
        self.itunes = 0

    def spend(self, which: str, n: int = 1) -> None:
        if which == "mb":
            self.mb += n
        else:
            self.itunes += n


def build_query(title: str, hint: str) -> str:
    """One query string from a messy release title.

    Long compilation titles fail as exact phrases, so prefer the work-like part:
    after the first colon, else the longest dash-separated fragment. A core that
    is still too long for a Lucene phrase is split into its work fragments and
    combined with the composer anchor instead.
    """
    text = re.sub(r"[\[\(\{].*?[\]\)\}]", " ", title or "").strip()
    core = text
    if ":" in text:
        right = text.split(":", 1)[1].strip()
        if len(right) >= 4:
            core = right
    elif " - " in text:
        parts = [p.strip() for p in text.split(" - ") if len(p.strip()) >= 4]
        if parts:
            core = max(parts, key=len)
    core = re.sub(r'["“”]', " ", core).strip()
    if len(core) <= 60 and not re.search(r"[;/]", core):
        query = f'release:"{core}"'
    else:
        frags = [f.strip() for f in re.split(r"\s*/\s*|\s*;\s*|\s+-\s+|\s*:\s*", core)
                 if 3 <= len(f.strip()) <= 60]
        # A bare composer name is not a usable release phrase.
        frags = [f for f in frags if len(f.split()) >= 2][:2] or [core[:60]]
        query = "(" + " OR ".join(f'release:"{f}"' for f in frags) + ")"
    if hint and hint.lower() not in core.lower():
        query += f' AND (release:"{hint}" OR artist:"{hint}")'
    return query


def mb_search(title: str, hint: str, limit: int = 5) -> list[dict]:
    q = build_query(title, hint)
    url = f"{MB_BASE}/release/?query={urllib.parse.quote(q)}&fmt=json&limit={limit}"
    data = request_json(url, {"User-Agent": MB_UA, "Accept": "application/json"})
    return data.get("releases", []) or []


def mb_lookup(mbid: str) -> dict:
    url = (
        f"{MB_BASE}/release/{mbid}?inc=recordings+media+artist-credits+labels"
        "+recording-level-rels+work-rels&fmt=json"
    )
    return request_json(url, {"User-Agent": MB_UA, "Accept": "application/json"})


def _work_titles(item: dict) -> list[str]:
    titles = []
    for rel in item.get("relations", []) or []:
        work = rel.get("work") or {}
        if rel.get("type") == "performance" and work.get("title"):
            titles.append(work["title"])
    return titles


def mb_tracks(detail: dict) -> list[dict]:
    tracks = []
    for medium in detail.get("media", []) or []:
        disc = medium.get("position") or 1
        for track in medium.get("tracks", []) or []:
            length = track.get("length") or 0
            recording = track.get("recording") or {}
            artist = recording.get("artist-credit") or track.get("artist-credit") or []
            artist_name = "".join(
                (a.get("name", "") + (a.get("joinphrase") or "")) for a in artist
            ).strip()
            tracks.append({
                "disc": disc,
                "position": track.get("position") or track.get("number"),
                "title": track.get("title", ""),
                "duration_seconds": int(round(length / 1000)) if length else None,
                "recording_mbid": recording.get("id"),
                "artist_credit": artist_name,
                "works": _work_titles(recording),
            })
    return tracks


def score_mb(release: dict, title: str, hint: str) -> float:
    local = norm(title)
    cand_title = release.get("title", "")
    cand = norm(cand_title)
    ratio = difflib.SequenceMatcher(None, local, cand).ratio()
    score = ratio
    if hint and hint.lower() in json.dumps(release, ensure_ascii=False).lower():
        score += 0.15
    # Cross-composer guard. A local release naming composer X resolves to a
    # candidate naming composer Y only when Y replaces X; without this check a
    # "Brahms & Tchaikovsky" release scores near 1.0 against a "Beethoven &
    # Tchaikovsky" candidate and silently captures the wrong recording.
    credited = " ".join(
        (a.get("artist", {}) or {}).get("name", "")
        for a in (release.get("artist-credit") or [])
    )
    hint_names = composer_names(hint)
    local_names = composer_names(title) - hint_names
    cand_names = composer_names(cand_title + " " + credited) - hint_names
    if local_names and cand_names and (local_names - cand_names) and (cand_names - local_names):
        score -= 0.4
    try:
        if int(release.get("track-count") or 0) <= 0:
            score -= 0.2
    except (TypeError, ValueError):
        pass
    return round(score, 3)


def itunes_search(term: str, limit: int = 8) -> list[dict]:
    url = "https://itunes.apple.com/search?" + urllib.parse.urlencode(
        {"term": term, "entity": "album", "limit": limit, "country": "US"}
    )
    data = request_json(url, {"User-Agent": ITUNES_UA})
    time.sleep(ITUNES_SLEEP)
    return data.get("results", []) or []


def itunes_lookup(collection_id: int) -> list[dict]:
    url = "https://itunes.apple.com/lookup?" + urllib.parse.urlencode(
        {"id": collection_id, "entity": "song", "limit": 200, "country": "US"}
    )
    data = request_json(url, {"User-Agent": ITUNES_UA})
    time.sleep(ITUNES_SLEEP)
    return data.get("results", []) or []


def itunes_tracks(rows: list[dict]) -> list[dict]:
    songs = [r for r in rows if r.get("wrapperType") == "track"]
    songs.sort(key=lambda r: (r.get("discNumber") or 1, r.get("trackNumber") or 0))
    out = []
    for r in songs:
        ms = r.get("trackTimeMillis")
        out.append({
            "disc": r.get("discNumber") or 1,
            "position": r.get("trackNumber"),
            "title": r.get("trackName", ""),
            "duration_seconds": int(round(ms / 1000)) if ms else None,
            "recording_mbid": None,
            "artist_credit": r.get("artistName", ""),
            "works": [],
        })
    return out


def resolve_one(release: dict, composer: str, budget: Budget, source: str = "auto") -> dict:
    title = release["title"]
    result = {"release_id": release["id"], "title": title, "composer": composer, "tracks": [], "source": None}

    if source in ("auto", "mb"):
        cands = mb_search(title, composer)
        budget.spend("mb")
        if cands:
            best = max(cands, key=lambda c: score_mb(c, title, composer))
            confidence = score_mb(best, title, composer)
            if confidence >= 0.72:
                detail = mb_lookup(best["id"])
                budget.spend("mb")
                tracks = mb_tracks(detail)
                if tracks:
                    result.update(source="musicbrainz", confidence=confidence, mbid=best["id"],
                                  release_title=detail.get("title"), tracks=tracks)
                    return result
                result["mb_note"] = "lookup returned no tracks"
            else:
                result["mb_note"] = f"low confidence {confidence}"

    if source in ("auto", "itunes"):
        term = f"{title} {composer}".strip()
        albums = itunes_search(term)
        budget.spend("itunes")
        if albums:
            local = norm(title)
            best, best_score = None, 0.0
            for album in albums:
                ratio = difflib.SequenceMatcher(None, local, norm(album.get("collectionName", ""))).ratio()
                if ratio > best_score:
                    best, best_score = album, ratio
            if best and best_score >= 0.62:
                rows = itunes_lookup(best["collectionId"])
                budget.spend("itunes")
                tracks = itunes_tracks(rows)
                if tracks:
                    result.update(source="itunes", confidence=round(best_score, 3),
                                  collection_id=best["collectionId"],
                                  release_title=best.get("collectionName"), tracks=tracks)
                    return result

    result["source"] = "unresolved"
    return result


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--composer", help="filter releases whose title contains this name")
    ap.add_argument("--release-id", action="append", default=[], help="specific release UUID")
    ap.add_argument("--limit", type=int, default=20)
    ap.add_argument("--interval", type=float, default=0.2, help="pause between releases")
    ap.add_argument("--source", choices=["auto", "mb", "itunes"], default="auto")
    ap.add_argument("--out", default=str(Path(".local/mb-gateway/resolve-report.json")))
    args = ap.parse_args()

    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))
    from sqlalchemy import text
    from shiros.adapters.database.connection import make_engine
    from shiros.config import Settings

    engine = make_engine(Settings().database_url())
    with engine.connect() as conn:
        if args.release_id:
            rows = conn.execute(text("""
                select o.id::text, o.title from music_objects o
                where o.kind='release' and o.archived=false and o.id::text = any(:ids)
            """), {"ids": args.release_id}).all()
        else:
            rows = conn.execute(text("""
                select o.id::text, o.title from music_objects o
                where o.kind='release' and o.archived=false
                  and not exists (select 1 from music_tracks t where t.release_id=o.id)
                  and (:pat = '' or o.title ilike :pat)
                order by o.title
                limit :lim
            """), {"pat": f"%{args.composer}%" if args.composer else "", "lim": args.limit}).all()

    targets = [{"id": str(r[0]), "title": r[1]} for r in rows]
    print(f"targets: {len(targets)}", flush=True)

    budget = Budget()
    results = []
    started = time.time()
    for index, release in enumerate(targets, 1):
        out = resolve_one(release, args.composer or "", budget, args.source)
        results.append(out)
        state = out["source"] if out["source"] else "unresolved"
        print(f"  [{index}/{len(targets)}] {release['title'][:58]:60} {state:12} "
              f"{len(out['tracks']):3} tracks  mb={budget.mb} it={budget.itunes}", flush=True)
        time.sleep(args.interval)

    elapsed = time.time() - started
    matched = sum(1 for r in results if r["tracks"])
    summary = {
        "targets": len(targets),
        "matched": matched,
        "tracks": sum(len(r["tracks"]) for r in results),
        "mb_requests": budget.mb,
        "itunes_requests": budget.itunes,
        "seconds": round(elapsed, 1),
        "seconds_per_release": round(elapsed / max(len(targets), 1), 2),
        "mb_requests_per_release": round(budget.mb / max(len(targets), 1), 2),
        "results": results,
    }
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({k: v for k, v in summary.items() if k != "results"}, ensure_ascii=False, indent=1))
    print("report:", out_path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
