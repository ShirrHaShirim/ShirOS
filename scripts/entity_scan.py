"""Scan person/group/organization entities for duplicate candidates (read-only).

Different normalization keys catch different real-world duplicates:
  strict  - case/diacritics/punctuation/honorifics
  sorted  - token order ("Karajan, Herbert von")
  latin   - bilingual titles ("柏林爱乐乐团 Berliner Philharmoniker")
  nospace - spacing variants ("De Young" / "DeYoung")

Outputs a CSV of candidate clusters and a summary.
"""

from __future__ import annotations

import csv
import re
import sys
import unicodedata
from collections import defaultdict

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, r"D:\Shir OS\src")

from sqlalchemy import text  # noqa: E402

from shiros.adapters.database.connection import make_engine  # noqa: E402
from shiros.config import Settings  # noqa: E402

HONORIFIC = re.compile(r"\b(sir|dame|dr|prof|st|saint|herr|frau|monsieur|madame)\b\.?", re.I)
CJK = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]")
CYRILLIC = re.compile(r"[\u0400-\u04ff]")
LATIN = re.compile(r"[a-z]")


def strip_accents(s: str) -> str:
    return "".join(ch for ch in unicodedata.normalize("NFKD", s) if not unicodedata.combining(ch))


def strict(s: str) -> str:
    s = strip_accents(unicodedata.normalize("NFKC", s or "")).lower()
    s = HONORIFIC.sub(" ", s)
    s = re.sub(r"[^\w]+", " ", s, flags=re.UNICODE)
    return " ".join(s.split())


def latin_part(s: str) -> str:
    """For mixed CJK/Latin titles keep the Latin run(s)."""
    if not (CJK.search(s) or CYRILLIC.search(s)) or not LATIN.search(s.lower()):
        return ""
    words = re.findall(r"[A-Za-z\u00c0-\u024f][A-Za-z\u00c0-\u024f'’\-]*", s)
    return strict(" ".join(words))


def keys_for(title: str) -> dict[str, str]:
    st = strict(title)
    out = {"strict": st, "sorted": " ".join(sorted(st.split())), "nospace": st.replace(" ", "")}
    lat = latin_part(title)
    if lat:
        out["latin"] = lat
    return {k: v for k, v in out.items() if v}


def main() -> int:
    engine = make_engine(Settings().database_url())
    with engine.connect() as c:
        rows = c.execute(text("""
            select o.id::text, o.title, o.kind,
                   coalesce(rc.n, 0) rels
            from music_objects o
            left join (select object_id, count(*) n from music_relations group by 1) rc
                   on rc.object_id = o.id
            where o.kind in ('person','group','organization') and o.archived = false
        """)).fetchall()

    by_kind: dict[str, list] = defaultdict(list)
    for rid, title, kind, rels in rows:
        by_kind[kind].append((rid, title, rels))

    clusters: list[dict] = []
    for kind, items in by_kind.items():
        buckets: dict[tuple[str, str], list] = defaultdict(list)
        for rid, title, rels in items:
            for rule, key in keys_for(title).items():
                if key:
                    buckets[(rule, key)].append((rid, title, rels))
        seen_sets = set()
        for (rule, key), members in buckets.items():
            ids = tuple(sorted({m[0] for m in members}))
            if len(ids) < 2 or ids in seen_sets:
                continue
            seen_sets.add(ids)
            members = sorted(members, key=lambda x: -x[2])
            clusters.append({"kind": kind, "rule": rule, "key": key,
                             "survivor": members[0], "members": members[1:]})

    print("entities:", len(rows))
    print({k: len(v) for k, v in by_kind.items()})
    print("candidate clusters:", len(clusters))
    by_rule = defaultdict(int)
    for cl in clusters:
        by_rule[cl["rule"]] += 1
    print("by rule:", dict(by_rule))
    extras = sum(len(cl["members"]) for cl in clusters)
    print("rows that could be folded:", extras)

    out = r"D:\Shir OS\.local\entity-duplicates.csv"
    with open(out, "w", encoding="utf-8-sig", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["kind", "rule", "key", "survivor_id", "survivor_title", "survivor_rels",
                    "member_ids", "member_titles"])
        for cl in clusters:
            w.writerow([cl["kind"], cl["rule"], cl["key"], cl["survivor"][0], cl["survivor"][1],
                        cl["survivor"][2], ";".join(m[0] for m in cl["members"]),
                        " | ".join(m[1] for m in cl["members"])])
    print("csv:", out)
    for cl in clusters[:12]:
        print(f"  {cl['kind']:12} {cl['rule']:8} keep={cl['survivor'][1][:34]:36} +{len(cl['members'])}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
