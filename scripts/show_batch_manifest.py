"""Summarise a batch_pipeline manifest directory."""
import json
import pathlib
import sys

BASE = pathlib.Path(r"D:\Shir OS\.local\batch\haydn")
manifest = BASE / "manifest.jsonl"
unresolved = BASE / "unresolved.jsonl"

rows = []
if manifest.exists():
    rows = [json.loads(line) for line in manifest.read_text(encoding="utf-8").splitlines() if line.strip()]
unres = []
if unresolved.exists():
    unres = [json.loads(line) for line in unresolved.read_text(encoding="utf-8").splitlines() if line.strip()]

tiers = {}
for r in rows:
    tiers[r.get("tier")] = tiers.get(r.get("tier"), 0) + 1
print(f"manifest rows: {len(rows)}  tiers: {tiers}")
print(f"unresolved: {len(unres)}")
print(f"total tracks in manifest: {sum(len(r.get('tracks') or []) for r in rows)}")
print()
for r in rows:
    tracks = r.get("tracks") or []
    print(
        f"[{r.get('tier'):9s}] {r.get('source'):11s} conf={r.get('confidence')} "
        f"tracks={len(tracks):3d} | local: {r.get('title', '')[:60]} | mb: {r.get('mb_title') or r.get('matched_title') or ''[:60]}"
    )
print()
print("== unresolved ==")
for r in unres:
    print(f"  {r.get('title', '')[:80]} | source={r.get('source')} | err={str(r.get('error'))[:80]}")
