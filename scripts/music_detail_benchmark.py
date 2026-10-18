"""Read-only, frozen-fixture detail timings and response fingerprints."""

import argparse
import hashlib
import json
import time
from pathlib import Path

from sqlalchemy import create_engine, event, text

from shiros.config import Settings
from shiros.domains.music import _detail


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--fixtures", type=Path)
    args = parser.parse_args()
    engine = create_engine(
        Settings().database_url(),
        connect_args={"options": "-c default_transaction_read_only=on -c statement_timeout=20000"},
    )
    timings = []

    @event.listens_for(engine, "before_cursor_execute")
    def before(conn, cursor, statement, parameters, context, executemany):
        context.started_at = time.perf_counter()

    @event.listens_for(engine, "after_cursor_execute")
    def after(conn, cursor, statement, parameters, context, executemany):
        timings.append(
            {"ms": round((time.perf_counter() - context.started_at) * 1000, 2), "sql": statement}
        )

    with engine.connect() as c:
        if args.fixtures:
            fixtures = json.loads(args.fixtures.read_text(encoding="utf-8"))["fixtures"]
        else:
            fixtures = []
            for kind in ("recording", "release", "person", "work", "group"):
                rows = c.execute(
                    text(
                        "WITH degrees AS (SELECT id,sum(n) n FROM ("
                        "SELECT subject_id id,count(*) n FROM music_relations GROUP BY subject_id "
                        "UNION ALL SELECT object_id,count(*) FROM music_relations "
                        "GROUP BY object_id"
                        ") d GROUP BY id) SELECT o.id,o.scope_id,o.kind FROM music_objects o "
                        "LEFT JOIN degrees d ON d.id=o.id WHERE o.kind=:kind "
                        "ORDER BY coalesce(d.n,0) DESC,o.id LIMIT 2"
                    ),
                    {"kind": kind},
                ).mappings()
                fixtures.extend(dict(row) for row in rows)
        results = []
        for row in fixtures:
            from uuid import UUID

            timings.clear()
            start = time.perf_counter()
            item = _detail(c, UUID(str(row["scope_id"])), UUID(str(row["id"])))
            body = json.dumps(item, default=str, sort_keys=True, ensure_ascii=False)
            result = {
                "id": str(row["id"]),
                "kind": row["kind"],
                "ms": round((time.perf_counter() - start) * 1000, 2),
                "sha256": hashlib.sha256(body.encode()).hexdigest(),
                "queries": len(timings),
                "slowest": sorted(timings, key=lambda q: -q["ms"])[:6],
            }
            results.append(result)
            print(json.dumps({k: v for k, v in result.items() if k != "slowest"}), flush=True)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(
            {"fixtures": fixtures, "results": results}, default=str, ensure_ascii=False, indent=2
        ),
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
