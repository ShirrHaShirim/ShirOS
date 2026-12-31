"""Print the auto rows of a batch manifest for manual review."""
import json
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

base = Path(sys.argv[1] if len(sys.argv) > 1 else r"D:\Shir OS\.local\batch\schnittke-pool")
manifest = base / "manifest.jsonl" if base.is_dir() else base
rows = [json.loads(l) for l in manifest.read_text(encoding="utf-8").splitlines() if l.strip()]
auto = [r for r in rows if r.get("tier") == "auto"]
print(f"rows={len(rows)} auto={len(auto)}")
for r in auto:
    e = r.get("evidence", {})
    print(f"- {r['title'][:54]}")
    print(f"    -> {r.get('release_title','')[:66]} ({r.get('mb_date')}) "
          f"tr={e.get('tracks')} wk={e.get('works')} mapped={e.get('mapped_tracks')} "
          f"fwd={e.get('forward_cov')} rev={e.get('reverse_cov')} ydiff={e.get('year_diff')} "
          f"num={e.get('number_match')}")
    for h in (e.get("cand_headings") or [])[:6]:
        print(f"        · {h[:60]}")
