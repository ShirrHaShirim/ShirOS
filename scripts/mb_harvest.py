"""Sequential harvester: fill per-composer manifests ahead of the agents.

Runs batch_pipeline.resolve one composer at a time with a single worker, resuming
from existing manifests. Designed to run as one background process while the
gateway and the MiniMax conversations stay up (hot-plug): no restart needed.

    python scripts/mb_harvest.py --limit 60
    python scripts/mb_harvest.py --only bach,chopin --limit 20
"""

from __future__ import annotations

import argparse
import subprocess
import sys
import time
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(r"D:\Shir OS")
PY = str(ROOT / ".venv" / "Scripts" / "python.exe")

COMPOSERS = [
    ("vivaldi", "Vivaldi"), ("bach", "Bach"), ("schubert", "Schubert"), ("weber", "Weber"),
    ("handel", "Handel"), ("puccini-verdi", "Puccini"), ("feldman-nono", "Feldman"),
    ("tchaikovsky", "Tchaikovsky"), ("stravinsky", "Stravinsky"), ("zender", "Zender"),
    ("lachenmann", "Lachenmann"), ("bartok", "Bartok"), ("dvorak", "Dvorak"),
    ("sibelius", "Sibelius"), ("brahms", "Brahms"), ("beethoven", "Beethoven"),
    ("schumann", "Schumann"), ("rachmaninoff", "Rachmaninoff"), ("chopin", "Chopin"),
    ("haydn", "Haydn"), ("mozart", "Mozart"), ("mahler", "Mahler"),
    ("mendelssohn", "Mendelssohn"), ("schnittke", "Schnittke"),
]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=60, help="releases per composer per pass")
    ap.add_argument("--only", default="", help="comma separated slugs")
    ap.add_argument("--composers", default="", help="comma separated composer names, overrides built-in list")
    ap.add_argument("--pause", type=float, default=3.0, help="seconds between composers")
    args = ap.parse_args()
    from music_import_gate import imports_paused, pause_message

    if imports_paused():
        print(pause_message(), file=sys.stderr)
        return 75

    composers = COMPOSERS
    if args.composers:
        names = [x.strip() for x in args.composers.split(",") if x.strip()]
        composers = [("".join(ch.lower() if ch.isalnum() else "-" for ch in name).strip("-"), name)
                     for name in names]

    only = {x.strip() for x in args.only.split(",") if x.strip()}
    log = ROOT / ".local" / "mb-harvest" / "harvest.log"
    log.parent.mkdir(parents=True, exist_ok=True)

    def write(msg: str) -> None:
        line = f"{time.strftime('%H:%M:%S')} {msg}"
        print(line, flush=True)
        with open(log, "a", encoding="utf-8") as fh:
            fh.write(line + "\n")

    for slug, composer in composers:
        if only and slug not in only:
            continue
        out = ROOT / ".local" / "batch" / slug
        cmd = [PY, str(ROOT / "scripts" / "batch_pipeline.py"), "resolve",
               "--composer", composer, "--limit", str(args.limit), "--workers", "1",
               "--out", str(out), "--resume"]
        write(f"start {slug} ({composer})")
        started = time.time()
        proc = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True,
                              encoding="utf-8", errors="replace", timeout=3 * 3600)
        tail = (proc.stdout or "").strip().splitlines()[-6:]
        for line in tail:
            write("  " + line[:160])
        if proc.returncode != 0:
            write(f"  exit={proc.returncode} err={(proc.stderr or '')[-200:]}")
        write(f"done {slug} in {int(time.time() - started)}s")
        time.sleep(args.pause)
    write("harvest finished")
    return 0


if __name__ == "__main__":
    sys.exit(main())
