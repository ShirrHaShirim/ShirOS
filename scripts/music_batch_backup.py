"""Back up before code changes and retain the newest verified database archive.

Ordinary data imports do not invoke this command.
"""

import argparse
import json
import time
from pathlib import Path

from shiros.backup import BackupManager
from shiros.config import Settings


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(".local/backups"))
    parser.add_argument("--max-age-hours", type=float, default=24)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    manager = BackupManager(Settings(), args.output)
    start = time.perf_counter()
    archive = (
        manager.create_backup() if args.force else manager.ensure_recent_backup(args.max_age_hours)
    )
    default_root = Path(".local/backups").resolve()
    retention_root = Path(".local") if args.output.resolve() == default_root else args.output
    manager.prune_backups(retention_root)
    print(
        json.dumps(
            {
                "backup": str(archive),
                "elapsed_seconds": round(time.perf_counter() - start, 3),
                "restored": False,
                "removed_old_backups": manager.removed_backup_count,
            }
        )
    )


if __name__ == "__main__":
    main()
