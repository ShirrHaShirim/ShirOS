"""Batch resolve-and-apply pipeline for release tracklists.

Stage 1 (resolve): pull tracklists for releases that have no tracks yet, using at
most two MusicBrainz requests per release and falling back to Apple Music.
Writes manifest.jsonl plus a summary; resumable.

Stage 2 (apply): map each track to an existing local Work of the same composer,
create one Recording per Work section, then save the release's tracks through
MusicService. Dry run by default. Only `auto` tier (high confidence, mostly
mapped) is eligible; anything else stays in review.

    python scripts/batch_pipeline.py resolve --composer Chopin --limit 40 --workers 4
    python scripts/batch_pipeline.py apply --manifest .local/batch/chopin --dry-run
    python scripts/batch_pipeline.py apply --manifest .local/batch/chopin --apply --limit 10

Behind the gateway set:
    PYTHONPATH=<repo>\\.local\\mb-gateway\\pyhook;<repo>\\src
    MB_LOCAL_DELAY=0
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import threading
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from uuid import UUID

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT / "scripts"))

from sqlalchemy import text  # noqa: E402

from shiros.adapters.database.connection import make_engine  # noqa: E402
from shiros.config import Settings  # noqa: E402
from shiros.domains.music import MusicRequest, MusicService  # noqa: E402

SCOPE = UUID("9574b77d-a444-48b9-b09f-495ee4e0bcf3")
ACTOR = UUID("e39f68f5-562d-45e1-a3a3-0efeaad9f387")
STOPWORDS = {
    "the", "a", "an", "and", "of", "for", "in", "to", "with", "complete", "collection",
    "edition", "works", "work", "album", "music", "vol", "volume", "disc", "cd", "box",
    "set", "no", "nos", "op", "opus", "number", "numbers", "nr", "nummer",
}
# Longest first: "klavierkonzert" must fold before "konzert".
LANGUAGE_FOLDS = (
    ("klavierkonzert", "piano concerto"),
    ("violinkonzert", "violin concerto"),
    ("cellokonzert", "cello concerto"),
    ("klaviersonate", "piano sonata"),
    ("klaviertrio", "piano trio"),
    ("sinfonie", "symphony"),
    ("symphonie", "symphony"),
    ("konzert", "concerto"),
    ("sonate", "sonata"),
    ("quartett", "quartet"),
    ("quintett", "quintet"),
    ("kantate", "cantata"),
    ("motette", "motet"),
    ("quatuor", "quartet"),
    ("orchester", "orchestra"),
    ("orchestre", "orchestra"),
    ("variationen", "variations"),
    ("klavier", "piano"),
    ("messe", "mass"),
    ("walzer", "waltz"),
    ("moll", "minor"),
    ("dur", "major"),
)


ROMAN = {"i": "1", "ii": "2", "iii": "3", "iv": "4", "v": "5", "vi": "6",
         "vii": "7", "viii": "8", "ix": "9", "x": "10", "xi": "11", "xii": "12"}


def norm_title(text: str) -> str:
    text = unicodedata.normalize("NFKD", text or "")
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = text.lower()
    # Keep the content of brackets - a year or variant inside them is part of the
    # work's identity ("Piano Piece (1956 A)" must not collapse to "Piano Piece").
    text = re.sub(r"[\[\{](.*?)[\]\}]", r" \1 ", text)
    text = re.sub(r"[“”‘’].*?[“”‘’]", " ", text)
    # MusicBrainz returns German/Italian titles for many releases; the local
    # library is mostly English. Fold the recurring genre words so
    # "Sinfonie Nr. 1 c-Moll" can meet "Symphony No. 1 in C minor".
    for foreign, english in LANGUAGE_FOLDS:
        text = re.sub(rf"\b{foreign}\b", english, text)
    text = re.sub(r"[^0-9a-z\u00c0-\u024f]+", " ", text)
    tokens = [t for t in text.split() if t not in STOPWORDS]
    # a roman numeral and its arabic form name the same work ("Intermission V" = "Intermission 5")
    tokens = [ROMAN.get(t, t) for t in tokens]
    return " ".join(tokens)


def similarity(a: str, b: str) -> float:
    from difflib import SequenceMatcher

    return SequenceMatcher(None, norm_title(a), norm_title(b)).ratio()


# --------------------------------------------------------------------------- resolve


def resolve_stage(args: argparse.Namespace) -> int:
    import resolve_release as rr

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = out_dir / "manifest.jsonl"
    unresolved_path = out_dir / "unresolved.jsonl"
    done_ids: set[str] = set()
    if args.resume and manifest_path.exists():
        for line in manifest_path.read_text(encoding="utf-8").splitlines():
            try:
                done_ids.add(json.loads(line)["release_id"])
            except Exception:
                continue

    engine = make_engine(Settings().database_url())
    with engine.connect() as conn:
        rows = conn.execute(text("""
            select o.id::text, o.title from music_objects o
            where o.kind='release' and o.archived=false
              and not exists (select 1 from music_tracks t where t.release_id=o.id)
              and (:pat = '' or o.title ilike :pat)
            order by o.title
            limit :lim offset :off
        """), {
            "pat": f"%{args.composer}%" if args.composer else "",
            "lim": args.limit,
            "off": args.offset,
        }).all()
    targets = [{"id": r[0], "title": r[1]} for r in rows if r[0] not in done_ids]
    print(f"targets: {len(targets)} (skipped {len(done_ids)} already resolved)", flush=True)

    lock = threading.Lock()
    counters = {"matched": 0, "unresolved": 0, "tracks": 0, "mb": 0, "itunes": 0, "done": 0}
    started = time.time()

    def work(item: dict) -> dict:
        budget = rr.Budget()
        result = rr.resolve_one(item, args.composer or "", budget, args.source)
        result["_mb"] = budget.mb
        result["_itunes"] = budget.itunes
        return result

    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool, open(
        manifest_path, "a", encoding="utf-8"
    ) as mf, open(unresolved_path, "a", encoding="utf-8") as uf:
        futures = {pool.submit(work, t): t for t in targets}
        for future in as_completed(futures):
            item = futures[future]
            try:
                result = future.result()
            except Exception as exc:  # noqa: BLE001
                result = {"release_id": item["id"], "title": item["title"], "source": "error",
                          "error": str(exc)[:200], "tracks": [], "_mb": 0, "_itunes": 0}
            tier = "unresolved"
            tracks = result.get("tracks") or []
            if tracks:
                conf = float(result.get("confidence") or 0)
                # Apple Music rows have no work relations, so they cannot be mapped
                # to local Works automatically; they stay in review.
                if result.get("source") == "musicbrainz" and conf >= 0.82 and len(tracks) >= 3:
                    tier = "auto"
                else:
                    tier = "review"
            result["tier"] = tier
            line = json.dumps({k: v for k, v in result.items() if not k.startswith("_")},
                              ensure_ascii=False)
            with lock:
                counters["done"] += 1
                counters["mb"] += result.get("_mb", 0)
                counters["itunes"] += result.get("_itunes", 0)
                if tracks:
                    counters["matched"] += 1
                    counters["tracks"] += len(tracks)
                    mf.write(line + "\n")
                    mf.flush()
                else:
                    counters["unresolved"] += 1
                    uf.write(line + "\n")
                    uf.flush()
                if counters["done"] % 10 == 0 or counters["done"] == len(targets):
                    elapsed = time.time() - started
                    rate = counters["done"] / max(elapsed, 1)
                    print(f"  {counters['done']}/{len(targets)}  auto/review={counters['matched']} "
                          f"unresolved={counters['unresolved']} tracks={counters['tracks']} "
                          f"mb={counters['mb']} it={counters['itunes']} "
                          f"({rate:.2f}/s, {rate*60:.1f}/min)", flush=True)

    summary = {
        "composer": args.composer,
        "targets": len(targets),
        "matched": counters["matched"],
        "unresolved": counters["unresolved"],
        "tracks": counters["tracks"],
        "mb_requests": counters["mb"],
        "itunes_requests": counters["itunes"],
        "seconds": round(time.time() - started, 1),
    }
    (out_dir / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=1))
    return 0


# --------------------------------------------------------------------------- apply


def load_manifest(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def local_works(engine, composer: str) -> list[dict]:
    """Works credited to the composer, together with their aliases.

    Aliases matter because MusicBrainz and the local library use different naming
    conventions ("Concerto for Violin and Orchestra in D major, op. 35" against a
    local "Violin Concerto in D major, Op. 35"), and a title-only comparison would
    miss those matches. Collection/folder works are left out of the pool: a track
    never points at a navigation folder.

    The composer is credited through a person record, and a harvested release
    spells that person in the source's own form ("Bartok" against a local
    "Béla Bartók"). The person title and its aliases are therefore both
    compared, with diacritics folded, so an accented composer is not silently
    left without a work pool.
    """
    with engine.connect() as conn:
        rows = conn.execute(text("""
            select w.id::text, w.title, pr.data->'aliases' as aliases,
                   pr.data->>'work_form' as work_form,
                   p.title as person, ppr.data->'aliases' as person_aliases
            from music_objects w
            join music_relations cr on cr.subject_id=w.id and cr.role='composer'
            join music_objects p on p.id=cr.object_id and p.kind='person'
            left join music_profiles pr on pr.id=w.id
            left join music_profiles ppr on ppr.id=p.id
            where w.kind='work' and w.archived=false
        """)).all()
    needle = "".join(norm_title(composer).split())
    out = []
    for r in rows:
        if (r[3] or "") in ("folder", "collection", "album"):
            continue
        person_aliases = r[5] or []
        if isinstance(person_aliases, str):
            try:
                person_aliases = json.loads(person_aliases)
            except ValueError:
                person_aliases = []
        credited = [r[4] or "", *[str(a) for a in person_aliases]]
        if not any(
            needle and needle in "".join(norm_title(name).split())
            for name in credited
            if name
        ):
            continue
        aliases = r[2] or []
        if isinstance(aliases, str):
            try:
                aliases = json.loads(aliases)
            except ValueError:
                aliases = []
        out.append({"id": r[0], "title": r[1], "aliases": [str(a) for a in aliases]})
    return out


def token_score(a: str, b: str) -> float:
    ta = set(norm_title(a).split())
    tb = set(norm_title(b).split())
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / max(len(ta), len(tb))


CATALOGUE_PATTERNS = [
    (re.compile(r"\b(?:op|opus)\.?\s*(\d+[a-z]?)", re.IGNORECASE), "op{}"),
    (re.compile(r"\brv\s*(\d+[a-z]?)", re.IGNORECASE), "rv{}"),
    (re.compile(r"\btwv\s*(\d+)\s*:\s*([a-z]\d+)", re.IGNORECASE), "twv{}:{}"),
    (re.compile(r"\bd\.?\s*(\d+[a-z]?)", re.IGNORECASE), "d{}"),
    (re.compile(r"\bkv?\.?\s*(\d+[a-z]?)", re.IGNORECASE), "k{}"),
    (re.compile(r"\b(sz|bb|hwv|bwv|hob|wq|lxx)\.?\s*(\d+[a-z]?)", re.IGNORECASE), None),
]

KEY_RE = re.compile(r"\bin\s+([a-g])([#♯b♭]|sharp|flat)?\s*(major|minor|maj|min)", re.IGNORECASE)


def work_key(title: str) -> tuple[str, str] | None:
    """Tonality a title states: "in C minor" -> ("c", "minor")."""
    match = KEY_RE.search(title or "")
    if not match:
        return None
    accidental = (match.group(2) or "").lower()
    accidental = accidental.replace("♯", "#").replace("♭", "b")
    accidental = accidental.replace("sharp", "#").replace("flat", "b")
    mode = "major" if match.group(3).lower().startswith("maj") else "minor"
    return match.group(1).lower() + accidental, mode


def key_conflict(source: str, candidate: str) -> bool:
    """True when both titles state a tonality and they disagree."""
    a, b = work_key(source), work_key(candidate)
    return bool(a and b and a != b)


def catalogue_numbers(title: str) -> set[str]:
    """Catalogue numbers a title carries, e.g. Sz. 116, Op. 55, RV 169, TWV 51:D6.

    These are an exact identity marker, so they decide a match where a fuzzy
    title comparison cannot. Opus numbers are included because "Symphony No. 3,
    Op. 55" and "Symphony No. 3, D. 200" share the ordinal but not the work.
    A slash continuation ("HWV 349/350", "K. 100/62a") names both numbers.
    """
    out: set[str] = set()
    text = title or ""
    for pattern, fmt in CATALOGUE_PATTERNS:
        for match in pattern.finditer(text):
            if fmt is None:
                prefix = match.group(1).lower()
                out.add(f"{prefix}{match.group(2).lower()}")
            elif "{}:{}" in fmt:
                prefix = "twv"
                out.add(fmt.format(match.group(1).lower(), match.group(2).lower()))
            else:
                prefix = fmt.split("{}")[0]
                out.add(fmt.format(match.group(1).lower()))
            tail = re.match(r"\s*/\s*(\d+[a-z]?)", text[match.end():], re.IGNORECASE)
            if tail:
                out.add(f"{prefix}{tail.group(1).lower()}")
    return out


KIND_WORDS = (
    r"(symphony|sonata|concerto|quartet|quintet|trio|partita|suite|serenade|"
    r"nocturne|ballade|etude|étude|prelude|fugue|variation|mass|passion|"
    r"oratorio|cantata|sinfonietta|divertimento|rhapsody|overture)"
)
NUMBERED_RE = re.compile(KIND_WORDS + r"\s*(?:no\.?|nº|nr\.?)?\s*(\d+)", re.IGNORECASE)

# Solo instruments that can precede a genre and change the work's identity
# ("Violin Sonata no. 2" is not "Piano Sonata no. 2").
INSTRUMENTS = {
    "piano", "violin", "viola", "cello", "flute", "oboe", "clarinet", "bassoon",
    "horn", "trumpet", "trombone", "tuba", "organ", "harpsichord", "guitar",
    "harp", "percussion", "saxophone", "recorder", "lute", "mandolin",
}


def work_numbers(title: str) -> dict[str, set[str]]:
    """The work's own ordinal, per genre: "Symphony no. 4" -> {"symphony": {"4"}}."""
    out: dict[str, set[str]] = {}
    for match in NUMBERED_RE.finditer(title or ""):
        out.setdefault(match.group(1).lower(), set()).add(match.group(2))
    return out


def number_conflict(source: str, candidate: str) -> bool:
    """True when both titles name the same genre with different ordinals.

    A one-digit difference is invisible to a string comparison: "Symphony no. 4
    in F minor, op. 36" scores higher against the shorter "Symphony No. 5 in E
    minor, Op. 64" than against its own title, which carries a subtitle. The
    ordinal is an identity marker, so a different one disqualifies the
    candidate before any fuzzy score is considered.
    """
    a, b = work_numbers(source), work_numbers(candidate)
    return any(not (a[k] & b[k]) for k in a.keys() & b.keys())


def catalogue_candidates(title: str, works: list[dict]) -> list[dict]:
    """Local works identified by a catalogue number shared with the source title.

    A number that points at more than one local work is ambiguous and decides
    nothing; the fuzzy comparison still runs in that case.
    """
    wanted = catalogue_numbers(title)
    if not wanted:
        return []
    index: dict[str, list[dict]] = {}
    for work in works:
        numbers: set[str] = set()
        for candidate in [work["title"], *(work.get("aliases") or [])]:
            numbers |= catalogue_numbers(candidate)
        for number in numbers:
            index.setdefault(number, []).append(work)
    scores: dict[str, int] = {}
    picked: dict[str, dict] = {}
    for number in wanted:
        candidates = index.get(number) or []
        if len(candidates) != 1:
            continue
        work = candidates[0]
        key = work["id"]
        scores[key] = scores.get(key, 0) + 1
        picked[key] = work
    if not picked:
        return []
    best = max(scores, key=lambda key: scores[key])
    return [picked[best]]


def ordinal_candidates(title: str, works: list[dict]) -> list[dict]:
    """Local works that carry the same genre ordinal as the source title.

    A source title often omits the key the local work carries ("Piano Sonata
    no. 7, op. 83" against "Piano Sonata no. 7 in B-flat major, op. 83"), which
    drags the string similarity under the threshold even though the ordinal
    names the work exactly. The genre word is part of the key, so a bare
    "Sonata no. 7" does not decide between a piano and a violin sonata. Only an
    unambiguous match is returned; anything else falls back to fuzzy scoring.

    The ordinal alone is not enough: "Violin Sonata no. 2" and "Piano Sonata
    no. 2" share it. A candidate must therefore name the same solo instrument
    when both sides name one, and cover at least half of the source's words.
    """
    wanted = work_numbers(title)
    if not wanted:
        return []
    source_tokens = set(norm_title(title).split())
    source_instruments = source_tokens & INSTRUMENTS
    picked: dict[str, dict] = {}
    for work in works:
        for candidate in [work["title"], *(work.get("aliases") or [])]:
            found = work_numbers(candidate)
            if not all(found.get(k, set()) & wanted[k] for k in wanted):
                continue
            if key_conflict(title, candidate):
                continue
            candidate_tokens = set(norm_title(candidate).split())
            instruments = candidate_tokens & INSTRUMENTS
            if source_instruments and instruments and not (source_instruments & instruments):
                continue
            if source_tokens:
                overlap = len(source_tokens & candidate_tokens) / len(source_tokens)
                if overlap < 0.5:
                    continue
            picked[work["id"]] = work
            break
    if len(picked) != 1:
        return []
    return list(picked.values())


def match_work(
    title: str, works: list[dict], threshold: float = 0.82, catalogue_only: bool = False
) -> dict | None:
    """Match an MB work title to a local work.

    MB returns movement-level works ("Sonata ... op. 109: I. Vivace"), while the
    library models the whole sonata as one Work, so also compare the part before
    the first colon. Word order differs between sources ("Sonata for Piano" vs
    "Piano Sonata"), so token overlap is combined with sequence similarity.
    Local aliases are compared as well, so a work filed under one title still
    matches a source that spells the same work differently.
    """
    if not title:
        return None
    candidates = catalogue_candidates(title, works)
    if candidates:
        return {**candidates[0], "score": 1.0, "method": "catalogue"}
    ordinals = ordinal_candidates(title.split(":", 1)[0], works)
    if ordinals:
        return {**ordinals[0], "score": 1.0, "method": "ordinal"}
    if catalogue_only:
        return None
    variants = [title]
    head = title.split(":", 1)[0].strip()
    if head and head != title:
        variants.append(head)
    best, best_score = None, 0.0
    for work in works:
        candidates = [work["title"], *(work.get("aliases") or [])]
        for variant in variants:
            for candidate in candidates:
                if number_conflict(variant, candidate) or key_conflict(variant, candidate):
                    continue
                score = max(similarity(variant, candidate), token_score(variant, candidate))
                if score > best_score:
                    best, best_score = work, score
    if best and best_score >= threshold:
        return {**best, "score": round(best_score, 3)}
    return None


def ensure_recording(service: MusicService, engine, title: str, work_id: str, apply: bool) -> str | None:
    with engine.connect() as conn:
        row = conn.execute(text("""
            select o.id::text from music_objects o
            where o.kind='recording' and o.archived=false and lower(o.title)=lower(:t)
              and exists (select 1 from music_relations r where r.subject_id=o.id
                          and r.role='work' and r.object_id=:w)
            limit 1
        """), {"t": title, "w": work_id}).first()
    if row:
        return row[0]
    if not apply:
        return None
    res = service.run("save", MusicRequest(object={
        "kind": "recording",
        "title": title[:240],
        "relations": [{"object_id": work_id, "role": "work"}],
    }))
    return str(res["item"]["id"])


def apply_stage(args: argparse.Namespace) -> int:
    base = Path(args.manifest)
    manifest = base / "manifest.jsonl" if base.is_dir() else base
    rows = load_manifest(manifest)
    if args.tier != "all":
        rows = [r for r in rows if r.get("tier") == args.tier]
    print(f"manifest rows: {len(rows)} (tier={args.tier})", flush=True)

    engine = make_engine(Settings().database_url())
    service = MusicService(engine, ACTOR, SCOPE)
    works_cache: dict[str, list[dict]] = {}
    stats = {"releases": 0, "planned_tracks": 0, "planned_recordings": 0,
             "applied": 0, "skipped": 0, "mapped_tracks": 0, "unmapped_tracks": 0}

    for row in rows[: args.limit] if args.limit else rows:
        rid = row["release_id"]
        composer = row.get("composer") or ""
        with engine.connect() as conn:
            meta = conn.execute(text("""
                select o.revision, (select count(*) from music_tracks t where t.release_id=o.id) trk
                from music_objects o where o.id=:i
            """), {"i": rid}).first()
        if not meta:
            continue
        if meta[1]:
            stats["skipped"] += 1
            continue

        if composer not in works_cache:
            works_cache[composer] = local_works(engine, composer)
        works = works_cache[composer]
        if not works:
            stats["skipped"] += 1
            continue

        tracks = row.get("tracks") or []
        plan_tracks, sections = [], {}
        mapped = 0
        for track in tracks:
            work_title = (track.get("works") or [None])[0]
            work = match_work(work_title, works) if work_title else None
            if work is None and not track.get("works"):
                # A harvested release can carry its programme without the source's
                # work names. The catalogue number in the track title still
                # identifies the work exactly, so it is used on its own.
                work = match_work(track.get("title") or "", works, catalogue_only=True)
            if work:
                mapped += 1
                sections.setdefault(work["id"], {"work": work, "artist": track.get("artist_credit") or ""})
            plan_tracks.append((track, work))
        if not tracks:
            continue
        # A release that pairs several composers gives this composer only part
        # of its tracks, so a ratio over all tracks would reject correct data.
        # The number of mapped tracks is the meaningful floor.
        if mapped < 3:
            stats["skipped"] += 1
            continue

        stats["releases"] += 1
        stats["planned_tracks"] += len(plan_tracks)
        stats["mapped_tracks"] += mapped
        stats["unmapped_tracks"] += len(plan_tracks) - mapped
        stats["planned_recordings"] += len(sections)
        if not args.apply:
            continue

        rec_ids: dict[str, str | None] = {}
        for work_id, section in sections.items():
            artist = section["artist"].split(",")[0].strip()
            title = section["work"]["title"] + (f" — {artist}" if artist else "")
            rec_ids[work_id] = ensure_recording(service, engine, title, work_id, apply=True)

        track_objs = []
        for track, work in plan_tracks:
            rels = []
            if work:
                rels.append({"object_id": work["id"], "role": "work"})
                rec_id = rec_ids.get(work["id"])
                if rec_id:
                    rels.append({"object_id": rec_id, "role": "recording"})
            track_objs.append({
                "title": track["title"][:240],
                "disc": track.get("disc") or 1,
                "position": track.get("position"),
                "duration_seconds": track.get("duration_seconds"),
                "relations": rels,
            })

        # Release-level relations: keep what exists and add this batch's works/recordings.
        with engine.connect() as conn:
            existing = conn.execute(text(
                "select role, object_id from music_relations where subject_id=:i"
            ), {"i": rid}).mappings().all()
        rels = [{"object_id": str(r["object_id"]), "role": r["role"]} for r in existing]
        seen = {(r["role"], str(r["object_id"])) for r in existing}
        for work_id, rec_id in rec_ids.items():
            for role, oid in (("work", work_id), ("recording", rec_id)):
                if oid and (role, oid) not in seen:
                    rels.append({"object_id": oid, "role": role})
                    seen.add((role, oid))
        payload = {"tracks": track_objs}
        if len(rels) <= 100:
            payload["relations"] = rels

        ok = False
        for attempt in range(3):
            try:
                with engine.connect() as conn:
                    rev = conn.scalar(text("select revision from music_objects where id=:i"), {"i": rid})
                service.run("save", MusicRequest(id=rid, revision=rev, object=payload))
                ok = True
                break
            except Exception as exc:  # noqa: BLE001
                print(f"  save failed {rid[:8]} attempt {attempt + 1}: {str(exc)[:140]}", flush=True)
                time.sleep(1.5)
        if ok:
            stats["applied"] += 1
        print(f"  {rid[:8]} {row['title'][:50]:52} tracks={len(track_objs):3} works={len(sections):2} "
              f"{'APPLIED' if ok else 'FAILED'}", flush=True)

    print(json.dumps(stats, ensure_ascii=False, indent=1))
    if not args.apply:
        print("dry run: pass --apply to write")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest="command", required=True)

    r = sub.add_parser("resolve")
    r.add_argument("--composer")
    r.add_argument("--limit", type=int, default=40)
    r.add_argument("--offset", type=int, default=0)
    r.add_argument("--workers", type=int, default=4)
    r.add_argument("--source", choices=["auto", "mb", "itunes"], default="auto")
    r.add_argument("--out", default=str(ROOT / ".local/batch/default"))
    r.add_argument("--resume", action="store_true")

    a = sub.add_parser("apply")
    a.add_argument("--manifest", required=True)
    a.add_argument("--tier", choices=["auto", "review", "all"], default="auto")
    a.add_argument("--limit", type=int, default=0)
    a.add_argument("--apply", action="store_true", help="write to the database")

    args = ap.parse_args()
    from music_import_gate import imports_paused, pause_message

    if imports_paused() and (args.command == "resolve" or args.apply):
        print(pause_message(), file=sys.stderr)
        return 75
    if args.command == "resolve":
        return resolve_stage(args)
    return apply_stage(args)


if __name__ == "__main__":
    sys.exit(main())

