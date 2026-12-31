"""Read-only audit of person / group / organization entities in the music library.

Checks duplicates, type collisions, implausible roles, dangling relations,
profile contradictions and title hygiene. Writes nothing.
"""

from __future__ import annotations

import json
import pathlib
import re
import sys
import unicodedata
from collections import Counter, defaultdict

sys.stdout.reconfigure(encoding="utf-8")
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from sqlalchemy import text  # noqa: E402

from shiros.adapters.database.connection import make_engine  # noqa: E402
from shiros.config import Settings  # noqa: E402

HONORIFIC = re.compile(r"\b(sir|dame|dr|prof|st|saint|herr|frau|monsieur|madame)\b\.?", re.I)
CJK = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]")
CYRILLIC = re.compile(r"[\u0400-\u04ff]")
LATIN = re.compile(r"[a-z]")

ENSEMBLE_WORDS = re.compile(
    r"\b(orchestra|orchester|philharmonic|philharmoniker|philharmonia|sinfonietta|sinfonia|"
    r"symphony|symphoniker|symphonieorchester|quartet|quartett|quatuor|quarteto|trio|trio|"
    r"ensemble|chorus|choir|chor|choeur|coro|kapelle|band|big band|combo|consort|collegium|"
    r"akademie|academy|staatskapelle|rundfunk|radio-|kammerorchester|concerto\s+köln|"
    r"players|soloists|orchestra|orchestre|orquesta|orchestr|sinfonieorchester|"
    r"bach-collegium|concentus|les\s+arts|musica\s+antiqua|il\s+giardino|"
    r"ltd|inc|gmbh|records|recordings|verlag|publisher|label|university|universität)\b",
    re.I,
)
PERSON_HINT = re.compile(r"\b(von|van|de|du|di|da|del|della|der|den|dos|das|jr|sr|ii|iii)\b", re.I)
PLACEHOLDER = re.compile(
    r"^(various artists?|unknown( artist)?|anonymous|trad\.?|traditional|n\.?\s?n\.?|tba|"
    r"unnamed|none|not applicable|unbekannt|inconnu|anon\.?)$",
    re.I,
)
BAD_PAREN = re.compile(r"[(\[]|[\])]")

HTML_TAG = re.compile(r"[<>]")
DATE_IN_TITLE = re.compile(r"\((?:c\.\s*)?\d{3,4}\s*[-–—]\s*(?:\d{3,4})?\)|\[\d{4}\]")
ROLE_IN_TITLE = re.compile(
    r"\((?:conductor|composer|pianist|violinist|singer|soprano|tenor|bass|baritone|organist|"
    r"orchestra|ensemble|director|arranger|cellist|violist|harpsichordist)\)",
    re.I,
)


LETTER_MAP = str.maketrans({
    "ł": "l", "Ł": "L", "ø": "o", "Ø": "O", "đ": "d", "Đ": "D", "ð": "d", "Ð": "D",
    "þ": "th", "Þ": "Th", "ß": "ss", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE",
    "ı": "i", "ŧ": "t", "ħ": "h", "ŋ": "n", "ĸ": "k",
})


def strip_accents(s: str) -> str:
    s = s.translate(LETTER_MAP)
    return "".join(ch for ch in unicodedata.normalize("NFKD", s) if not unicodedata.combining(ch))


def strict(s: str) -> str:
    s = strip_accents(unicodedata.normalize("NFKC", s or "")).lower()
    s = HONORIFIC.sub(" ", s)
    s = re.sub(r"[^\w]+", " ", s, flags=re.UNICODE)
    return " ".join(s.split())


def latin_part(s: str) -> str:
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
    return {k: v for k, v in out.items() if len(v) >= 3}


def main() -> int:
    engine = make_engine(Settings().database_url())
    with engine.connect() as c:
        objs = c.execute(text("""
            select o.id::text, o.kind, o.title, o.revision, o.archived, o.image_id::text,
                   o.created_at::text, p.data
            from music_objects o
            left join music_profiles p on p.id = o.id
            where o.kind in ('person','group','organization')
            order by o.kind, o.title
        """)).fetchall()

        rels = c.execute(text("""
            select r.subject_id::text, s.kind, s.title, s.archived,
                   r.object_id::text, ob.kind, ob.title, ob.archived, r.role,
                   d.started_on::text, d.ended_on::text
            from music_relations r
            join music_objects s on s.id = r.subject_id
            join music_objects ob on ob.id = r.object_id
            left join music_relation_details d
                   on d.subject_id = r.subject_id and d.object_id = r.object_id and d.role = r.role
            where s.kind in ('person','group','organization')
               or ob.kind in ('person','group','organization')
        """)).fetchall()

        redirects = c.execute(text("""
            select old_id::text, new_id::text, kind from music_lifecycle_redirects
        """)).fetchall() if _has_columns(c, "music_lifecycle_redirects", ("old_id", "new_id", "kind")) else []

        tax_links = c.execute(text("""
            select l.object_id::text, t.id::text, t.name, t.namespace, t.parent_id::text, t.derived_only
            from music_taxonomy_links l join music_taxonomy t on t.id = l.node_id
        """)).fetchall()

    active = [o for o in objs if not o[4]]
    by_id = {o[0]: o for o in objs}

    report: dict = {}
    report["counts"] = dict(Counter(o[1] for o in active))
    report["counts_archived"] = dict(Counter(o[1] for o in objs if o[4]))

    rel_count = Counter()
    subj_roles = defaultdict(Counter)
    obj_roles = defaultdict(Counter)
    for s_id, s_kind, s_title, s_arch, o_id, o_kind, o_title, o_arch, role, _sd, _ed in rels:
        rel_count[o_id] += 1
        if s_kind in ("person", "group", "organization"):
            subj_roles[s_id][role] += 1
        if o_kind in ("person", "group", "organization"):
            obj_roles[o_id][role] += 1
    report["orphans"] = {
        k: sorted([o[2] for o in active if o[1] == k and rel_count[o[0]] == 0 and subj_roles[o[0]].total() == 0])
        for k in ("person", "group", "organization")
    }

    # ---- duplicates -------------------------------------------------------
    clusters: dict[tuple, dict] = {}
    for o in active:
        for key, val in keys_for(o[2]).items():
            clusters.setdefault((o[1], key, val), {})[o[0]] = o

    dups = []
    seen = set()
    for (kind, key, val), items in clusters.items():
        if len(items) < 2:
            continue
        ids = tuple(sorted(items))
        if (kind, ids) in seen:
            continue
        seen.add((kind, ids))
        dups.append({"kind": kind, "key": key, "value": val,
                     "items": [{"id": i, "title": items[i][2], "revision": items[i][3],
                                "relations": rel_count[i]} for i in ids]})
    dups.sort(key=lambda d: (-len(d["items"]), d["kind"]))
    report["duplicates"] = dups

    # cross-kind same normalized name
    name_kinds = defaultdict(list)
    for o in active:
        for key, val in keys_for(o[2]).items():
            if key in ("strict", "nospace"):
                name_kinds[(key, val)].append(o)
    cross = []
    for (key, val), items in name_kinds.items():
        kinds = {i[1] for i in items}
        if len(kinds) > 1:
            cross.append({"key": key, "value": val,
                          "items": [{"id": i[0], "kind": i[1], "title": i[2], "relations": rel_count[i[0]]} for i in items]})
    report["cross_kind"] = cross

    # alias <-> other canonical name
    alias_hits = []
    canon = defaultdict(list)
    for o in active:
        canon[strict(o[2])].append(o)
    for o in active:
        data = o[7] or {}
        for al in (data.get("aliases") or []):
            if not isinstance(al, str):
                continue
            k = strict(al)
            if len(k) < 3:
                continue
            others = [x for x in canon.get(k, []) if x[0] != o[0]]
            if others:
                alias_hits.append({"source": {"id": o[0], "kind": o[1], "title": o[2]},
                                   "alias": al,
                                   "matches": [{"id": x[0], "kind": x[1], "title": x[2]} for x in others]})
    report["alias_matches_canonical"] = alias_hits

    # ---- type plausibility ------------------------------------------------
    person_as_ensemble = [{"id": o[0], "title": o[2], "relations": rel_count[o[0]],
                           "roles": dict(obj_roles[o[0]])}
                          for o in active if o[1] == "person" and ENSEMBLE_WORDS.search(o[2])]
    group_person_like = []
    for o in active:
        if o[1] != "group":
            continue
        t = o[2]
        if ENSEMBLE_WORDS.search(t):
            continue
        if len(strict(t).split()) <= 4:
            roles = obj_roles[o[0]]
            group_person_like.append({"id": o[0], "title": t, "relations": rel_count[o[0]],
                                      "roles": dict(roles)})
    report["person_named_like_ensemble"] = person_as_ensemble
    report["group_without_ensemble_word"] = group_person_like

    # ---- role sanity ------------------------------------------------------
    bad_roles = defaultdict(list)
    self_rel = []
    dup_rel = Counter()
    for s_id, s_kind, s_title, s_arch, o_id, o_kind, o_title, o_arch, role, _sd, _ed in rels:
        dup_rel[(s_id, o_id, role)] += 1
        if s_id == o_id:
            self_rel.append({"id": s_id, "kind": s_kind, "title": s_title, "role": role})
        if o_kind == "person" and role in ("ensemble", "label", "publisher", "parent_work"):
            bad_roles[f"person_as_{role}"].append({"subject": s_title, "subject_kind": s_kind, "object": o_title})
        if o_kind == "group" and role in ("conductor", "composer", "label", "publisher", "arranger", "singer"):
            bad_roles[f"group_as_{role}"].append({"subject": s_title, "subject_kind": s_kind, "object": o_title})
        if o_kind == "organization" and role in ("ensemble", "performer", "conductor", "composer", "singer"):
            bad_roles[f"organization_as_{role}"].append({"subject": s_title, "subject_kind": s_kind, "object": o_title})
        if role in ("member", "former_member", "chief_conductor", "collaborator") and o_kind != "person":
            bad_roles[f"{role}_object_{o_kind}"].append({"subject": s_title, "object": o_title, "subject_kind": s_kind})
        if role in ("member", "former_member", "chief_conductor", "collaborator") and s_arch:
            bad_roles[f"{role}_from_archived"].append({"subject": s_title, "object": o_title})
    report["role_mismatch"] = {k: v[:200] for k, v in bad_roles.items()}
    report["role_mismatch_counts"] = {k: len(v) for k, v in bad_roles.items()}
    report["self_relations"] = self_rel
    report["duplicate_relation_rows"] = [
        {"subject": by_id[s][2], "object": by_id[o][2] if o in by_id else o, "role": r, "n": n}
        for (s, o, r), n in dup_rel.items() if n > 1
    ]

    # ---- dangling / archived endpoints ------------------------------------
    dangling = []
    for s_id, s_kind, s_title, s_arch, o_id, o_kind, o_title, o_arch, role, _sd, _ed in rels:
        if s_arch or o_arch:
            dangling.append({"subject": s_title, "subject_kind": s_kind, "subject_archived": s_arch,
                             "role": role, "object": o_title, "object_kind": o_kind,
                             "object_archived": o_arch})
    report["relations_with_archived_endpoint"] = dangling
    report["relations_with_archived_endpoint_count"] = len(dangling)

    active_ids = {o[0] for o in active}
    report["redirects"] = {
        "total": len(redirects),
        "old_still_active": [r for r in redirects if r[0] in active_ids],
        "new_missing_or_archived": [r for r in redirects if r[1] not in active_ids],
    }

    # ---- profile sanity ---------------------------------------------------
    bad_dates = []
    for o in active:
        d = o[7] or {}
        b, dd = d.get("born_on"), d.get("died_on")
        f, dis = d.get("founded_on"), d.get("dissolved_on")
        if b and dd and str(b) > str(dd):
            bad_dates.append({"id": o[0], "title": o[2], "kind": o[1], "issue": f"born {b} > died {dd}"})
        if f and dis and str(f) > str(dis):
            bad_dates.append({"id": o[0], "title": o[2], "kind": o[1], "issue": f"founded {f} > dissolved {dis}"})
        if o[1] == "group" and (b or dd):
            bad_dates.append({"id": o[0], "title": o[2], "kind": o[1], "issue": "group stores person life dates"})
        if o[1] == "person" and (f or dis):
            bad_dates.append({"id": o[0], "title": o[2], "kind": o[1], "issue": "person stores org dates"})
    report["profile_date_issues"] = bad_dates

    # ---- title hygiene ----------------------------------------------------
    hygiene = defaultdict(list)
    for o in active:
        t = o[2] or ""
        st = o[1]
        if st not in ("person", "group", "organization"):
            continue
        if t != t.strip():
            hygiene["leading_or_trailing_space"].append(t)
        if "  " in t:
            hygiene["double_space"].append(t)
        if "\n" in t or "\t" in t:
            hygiene["control_whitespace"].append(t)
        if len(t.strip()) < 2:
            hygiene["too_short"].append(t)
        if PLACEHOLDER.match(t.strip()):
            hygiene["placeholder"].append(t)
        if DATE_IN_TITLE.search(t):
            hygiene["date_in_title"].append(t)
        if ROLE_IN_TITLE.search(t):
            hygiene["role_in_title"].append(t)
        if HTML_TAG.search(t):
            hygiene["html_bracket"].append(t)
        if "..." in t or "…" in t:
            hygiene["ellipsis"].append(t)
        if BAD_PAREN.findall(t).count("(") != BAD_PAREN.findall(t).count(")"):
            hygiene["unbalanced_paren"].append(t)
        if re.search(r"[,\-–—/]\s*$", t):
            hygiene["trailing_punctuation"].append(t)
        if len(t) > 90:
            hygiene["too_long"].append(t)
        if re.search(r"\s+\(", t):
            hygiene["space_before_paren"].append(t)
    report["title_hygiene"] = {k: sorted(v)[:60] for k, v in hygiene.items()}
    report["title_hygiene_counts"] = {k: len(v) for k, v in hygiene.items()}

    # ---- language ---------------------------------------------------------
    cjk_only = [o[2] for o in active if o[1] in ("person",) and CJK.search(o[2]) and not LATIN.search(o[2].lower())]
    report["person_cjk_only_count"] = len(cjk_only)
    report["person_cjk_only_sample"] = sorted(cjk_only)[:60]

    # ---- identity links ---------------------------------------------------
    kinds = {o[0]: o[1] for o in active}
    no_identity_ids = {l[0] for l in tax_links}
    report["without_identity_taxonomy"] = dict(Counter(
        o[1] for o in active if o[1] in ("person", "group") and o[0] not in no_identity_ids))

    # roles empty but has relations
    empty_roles = []
    for o in active:
        if o[1] != "person":
            continue
        roles = (o[7] or {}).get("roles") or []
        if not roles and rel_count[o[0]]:
            empty_roles.append({"id": o[0], "title": o[2], "relations": rel_count[o[0]],
                                "observed": dict(obj_roles[o[0]])})
    report["person_empty_profile_roles_but_related"] = {
        "count": len(empty_roles), "sample": empty_roles[:40],
    }

    # ---- alias graph (translation / transliteration duplicates) ----------
    parent: dict[str, str] = {}

    def find(x: str) -> str:
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: str, b: str) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    title_index = {strict(o[2]): o for o in active}
    for o in active:
        find(o[0])
    for o in active:
        data = o[7] or {}
        for al in (data.get("aliases") or []):
            if not isinstance(al, str):
                continue
            k = strict(al)
            other = title_index.get(k)
            if other is not None and other[0] != o[0]:
                union(o[0], other[0])
        # normalized title also links (e.g. diacritic variants)
        k = strict(o[2])
        other = title_index.get(k)
        if other is not None:
            union(o[0], other[0])

    comps: dict[str, list] = defaultdict(list)
    for o in active:
        comps[find(o[0])].append(o)
    alias_components = []
    for root, items in comps.items():
        if len(items) < 2:
            continue
        alias_components.append({
            "items": [{"id": i[0], "kind": i[1], "title": i[2], "relations": rel_count[i[0]]} for i in
                      sorted(items, key=lambda x: (x[1], x[2]))],
        })
    alias_components.sort(key=lambda c: -len(c["items"]))
    report["alias_components"] = alias_components

    # ---- near-spelling pairs ---------------------------------------------
    import difflib

    def fuzzy_block(s: str) -> str:
        toks = strict(s).split()
        return toks[-1] if toks else ""

    fuzzy = []
    for kind in ("person", "group", "organization"):
        items = [o for o in active if o[1] == kind and len(strict(o[2])) >= 10]
        buckets: dict[str, list] = defaultdict(list)
        for o in items:
            buckets[fuzzy_block(o[2])[:2]].append(o)
        for bucket in buckets.values():
            for i in range(len(bucket)):
                for j in range(i + 1, len(bucket)):
                    a, b = strict(bucket[i][2]), strict(bucket[j][2])
                    if abs(len(a) - len(b)) > 12:
                        continue
                    ratio = difflib.SequenceMatcher(None, a, b).ratio()
                    if ratio >= 0.9 and a != b:
                        fuzzy.append({"kind": kind, "ratio": round(ratio, 3),
                                      "a": bucket[i][2], "b": bucket[j][2],
                                      "rel_a": rel_count[bucket[i][0]], "rel_b": rel_count[bucket[j][0]]})
    fuzzy.sort(key=lambda x: -x["ratio"])
    report["fuzzy_pairs"] = fuzzy[:120]

    # ---- group / organization plausibility by role -----------------------
    person_roles = {"composer", "conductor", "arranger", "singer", "performer"}
    group_like_person = []
    for o in active:
        if o[1] == "group":
            hit = {r: n for r, n in obj_roles[o[0]].items() if r in person_roles}
            if hit:
                group_like_person.append({"id": o[0], "title": o[2], "roles": hit,
                                          "description": (o[7] or {}).get("description", "")[:80]})
    report["group_with_person_roles"] = group_like_person

    desc_ensemble = [{"id": o[0], "kind": o[1], "title": o[2], "description": (o[7] or {}).get("description", "")}
                     for o in active if o[1] == "person"
                     and ENSEMBLE_WORDS.search((o[7] or {}).get("description", "") or "")]
    report["person_description_mentions_ensemble"] = len(desc_ensemble)
    report["person_description_mentions_ensemble_sample"] = desc_ensemble[:30]

    # ---- compound / concatenated names ------------------------------------
    compound = []
    for o in active:
        t = o[2]
        if " & " in t or re.search(r"\b(and|und|et|y)\b.*\b(and|und)\b", t, re.I):
            compound.append({"kind": o[1], "title": t, "relations": rel_count[o[0]]})
        elif len(strict(t).split()) >= 5 and o[1] == "person":
            compound.append({"kind": o[1], "title": t, "relations": rel_count[o[0]], "note": "5+ tokens"})
    report["compound_names"] = compound

    # ---- output -----------------------------------------------------------
    out_dir = ROOT / ".local" / "people-audit"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / sys.argv[1] if len(sys.argv) > 1 else out_dir / "audit.json"
    out.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")

    print(json.dumps({
        "counts": report["counts"],
        "archived": report["counts_archived"],
        "duplicate_clusters": len(report["duplicates"]),
        "duplicate_objects": sum(len(d["items"]) for d in report["duplicates"]),
        "cross_kind": len(report["cross_kind"]),
        "alias_canonical_hits": len(report["alias_matches_canonical"]),
        "alias_components": len(report["alias_components"]),
        "alias_component_objects": sum(len(c["items"]) for c in report["alias_components"]),
        "fuzzy_pairs": len(report["fuzzy_pairs"]),
        "group_with_person_roles": len(report["group_with_person_roles"]),
        "compound_names": len(report["compound_names"]),
        "person_named_like_ensemble": len(report["person_named_like_ensemble"]),
        "group_without_ensemble_word": len(report["group_without_ensemble_word"]),
        "role_mismatch_counts": report["role_mismatch_counts"],
        "self_relations": len(report["self_relations"]),
        "dup_relation_rows": len(report["duplicate_relation_rows"]),
        "archived_endpoint_relations": report["relations_with_archived_endpoint_count"],
        "redirects": {k: (len(v) if isinstance(v, list) else v) for k, v in report["redirects"].items()},
        "profile_date_issues": len(report["profile_date_issues"]),
        "title_hygiene": report["title_hygiene_counts"],
        "person_cjk_only": report["person_cjk_only_count"],
        "without_identity_taxonomy": report["without_identity_taxonomy"],
        "orphans": {k: len(v) for k, v in report["orphans"].items()},
        "empty_profile_roles_but_related": report["person_empty_profile_roles_but_related"]["count"],
        "output": str(out),
    }, ensure_ascii=False, indent=1))
    return 0


def _has_columns(conn, table: str, columns: tuple[str, ...]) -> bool:
    rows = conn.execute(text(
        "select column_name from information_schema.columns where table_name = :t"
    ), {"t": table}).fetchall()
    return {r[0] for r in rows} >= set(columns)


if __name__ == "__main__":
    raise SystemExit(main())
