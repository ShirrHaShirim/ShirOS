"""Fuzzy duplicate scan for person/group/organization (read-only).

Catches variants exact normalization misses:
  initials      "J. S. Bach" vs "Johann Sebastian Bach"
  edit distance small spelling differences
  transliteration  Cyrillic vs Latin for the same person
  cross-kind    person duplicated as group/organization
"""

from __future__ import annotations

import csv
import re
import sys
import unicodedata
from collections import defaultdict
from difflib import SequenceMatcher

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, r"D:\Shir OS\src")

from sqlalchemy import text  # noqa: E402

from shiros.adapters.database.connection import make_engine  # noqa: E402
from shiros.config import Settings  # noqa: E402

HONORIFIC = re.compile(r"\b(sir|dame|dr|prof|herr|frau|monsieur|madame)\b\.?", re.I)
CYR = str.maketrans({
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e", "ж": "zh",
    "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o",
    "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f", "х": "kh", "ц": "ts",
    "ч": "ch", "ш": "sh", "щ": "shch", "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu",
    "я": "ya",
})


def strict(s: str) -> str:
    s = unicodedata.normalize("NFKC", s or "")
    s = "".join(ch for ch in unicodedata.normalize("NFKD", s) if not unicodedata.combining(ch)).lower()
    s = HONORIFIC.sub(" ", s)
    s = re.sub(r"[^\w]+", " ", s, flags=re.UNICODE)
    return " ".join(s.split())


def translit(s: str) -> str:
    return strict(s.translate(CYR))


def initials_match(a: str, b: str) -> bool:
    ta, tb = a.split(), b.split()
    if len(ta) < 2 or len(tb) < 2 or len(ta) != len(tb):
        return False
    short, long_ = (ta, tb) if sum(len(t) for t in ta) < sum(len(t) for t in tb) else (tb, ta)
    if not all(len(t) == 1 for t in short):
        return False
    return all(s[0] == l[0] for s, l in zip(short, long_))


def main() -> int:
    engine = make_engine(Settings().database_url())
    with engine.connect() as c:
        rows = c.execute(text("""
            select o.id::text, o.title, o.kind, coalesce(rc.n,0)
            from music_objects o
            left join (select object_id, count(*) n from music_relations group by 1) rc on rc.object_id=o.id
            where o.kind in ('person','group','organization') and o.archived=false
        """)).fetchall()

    by_kind: dict[str, list] = defaultdict(list)
    for rid, title, kind, rels in rows:
        by_kind[kind].append((rid, title, rels))

    candidates: list[dict] = []
    for kind, items in by_kind.items():
        # block by last token (surname / head noun)
        blocks: dict[str, list] = defaultdict(list)
        for rid, title, rels in items:
            st = strict(title)
            if st:
                blocks[st.split()[-1]].append((rid, title, st, rels))
        for key, group in blocks.items():
            for i in range(len(group)):
                for j in range(i + 1, len(group)):
                    a, b = group[i], group[j]
                    if a[2] == b[2]:
                        continue
                    reason, score = None, 0.0
                    if initials_match(a[2], b[2]):
                        reason, score = "initials", 0.95
                    else:
                        ratio = SequenceMatcher(None, a[2], b[2]).ratio()
                        if ratio >= 0.92 and min(len(a[2]), len(b[2])) >= 12:
                            reason, score = "near-spelling", ratio
                    if reason:
                        keep, drop = (a, b) if a[3] >= b[3] else (b, a)
                        candidates.append({"kind": kind, "reason": reason, "score": round(score, 3),
                                           "keep_id": keep[0], "keep": keep[1], "drop_id": drop[0],
                                           "drop": drop[1]})

    # transliteration: Cyrillic name vs Latin name
    latin_by_kind: dict[str, list] = defaultdict(list)
    cyr_items = []
    for kind, items in by_kind.items():
        for rid, title, rels in items:
            st = strict(title)
            if re.search(r"[\u0400-\u04ff]", title or ""):
                cyr_items.append((kind, rid, title, translit(title), rels))
            else:
                latin_by_kind[kind].append((rid, title, st, rels))
    for kind, rid, title, tl, rels in cyr_items:
        for lrid, ltitle, lst, lrels in latin_by_kind.get(kind, []):
            if not tl or not lst:
                continue
            ratio = SequenceMatcher(None, tl, lst).ratio()
            if ratio >= 0.88:
                keep, drop = ((rid, title, rels), (lrid, ltitle, lrels)) if rels >= lrels else ((lrid, ltitle, lrels), (rid, title, rels))
                candidates.append({"kind": kind, "reason": "transliteration", "score": round(ratio, 3),
                                   "keep_id": keep[0], "keep": keep[1], "drop_id": drop[0], "drop": drop[1]})

    # cross-kind exact duplicates
    active = {(kind, strict(title)): (rid, title, rels)
              for kind, items in by_kind.items() for rid, title, rels in items}
    for kind, items in by_kind.items():
        for rid, title, rels in items:
            st = strict(title)
            if not st:
                continue
            for other in ("group", "organization", "person"):
                if other == kind:
                    continue
                twin = active.get((other, st))
                if twin:
                    candidates.append({"kind": kind, "reason": f"cross-kind:{other}", "score": 1.0,
                                       "keep_id": twin[0], "keep": twin[1], "drop_id": rid, "drop": title})

    # de-dup pairs
    seen = set()
    uniq = []
    for c in candidates:
        k = tuple(sorted([c["keep_id"], c["drop_id"]]))
        if k in seen:
            continue
        seen.add(k)
        uniq.append(c)

    print("entities:", len(rows), "candidates:", len(uniq))
    by_reason = defaultdict(int)
    for c in uniq:
        by_reason[c["reason"]] += 1
    print("by reason:", dict(by_reason))
    out = r"D:\Shir OS\.local\entity-fuzzy.csv"
    with open(out, "w", encoding="utf-8-sig", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["kind", "reason", "score", "keep_id", "keep", "drop_id", "drop"])
        for c in sorted(uniq, key=lambda x: -x["score"]):
            w.writerow([c["kind"], c["reason"], c["score"], c["keep_id"], c["keep"], c["drop_id"], c["drop"]])
    print("csv:", out)
    for c in sorted(uniq, key=lambda x: -x["score"])[:20]:
        print(f"  {c['kind']:12} {c['reason']:18} {c['score']:.2f} {c['keep'][:32]:34} <- {c['drop'][:40]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
