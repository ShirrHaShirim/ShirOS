"""Summarise a batch_pipeline manifest directory."""
import json
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

base = Path(sys.argv[1] if len(sys.argv) > 1
            else r"D:\Shir OS\.local\batch\schnittke")
man = base / "manifest.jsonl"
unr = base / "unresolved.jsonl"

rows = []
if man.exists():
    rows = [json.loads(l) for l in man.read_text(encoding="utf-8").splitlines() if l.strip()]
print(f"manifest rows: {len(rows)}")
from collections import Counter
print(Counter(r.get("tier") for r in rows))
print(Counter(r.get("source") for r in rows))
print()
for r in rows:
    print(f"  {str(r.get('tier')):7} {r.get('source'):12} conf={r.get('confidence')} "
          f"tracks={len(r.get('tracks') or []):3} | {r.get('title')[:60]}")
    print(f"          -> {str(r.get('release_title'))[:70]}")
print()
if unr.exists():
    urows = [json.loads(l) for l in unr.read_text(encoding="utf-8").splitlines() if l.strip()]
    print(f"unresolved: {len(urows)}")
    for r in urows:
        print(f"  {r.get('title')[:64]:64} | {r.get('mb_note') or r.get('source') or ''}")
