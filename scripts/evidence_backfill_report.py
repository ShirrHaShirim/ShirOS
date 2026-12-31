"""Inspect operational log migration results and grouped E0->E4/E5 backfill suggestions."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from uuid import UUID

from sqlalchemy import text

from shiros.adapters.database.connection import make_engine
from shiros.config import Settings
from shiros.operational_logs import apply_local_evidence_decision, backfill_queue


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(
        description="Inspect or confirm ShirOS E0-E5 evidence backfill suggestions."
    )
    parser.add_argument("--json", action="store_true", help="Output raw JSON.")
    parser.add_argument(
        "--confirm-ids",
        nargs="*",
        default=[],
        help="Memory UUIDs to promote locally (owner confirmation).",
    )
    parser.add_argument(
        "--target",
        choices=["E1", "E2", "E3", "E4", "E5"],
        default="E5",
        help="Target evidence code when using --confirm-ids (default: E5).",
    )
    parser.add_argument(
        "--stability",
        choices=["ephemeral", "phase", "stable", "long", "permanent"],
        default=None,
        help="Optional stability override when confirming.",
    )
    parser.add_argument(
        "--apply-suggested",
        action="store_true",
        help="Apply the grouped backfill suggestions (E4/E3/E1 + stability) to pending E0 items.",
    )
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[1]
    settings = Settings(_env_file=root / ".env")
    engine = make_engine(settings.database_url())
    try:
        with engine.connect() as conn:
            scope_row = conn.execute(
                text(
                    "SELECT actor_id, scope_id FROM local_grants "
                    "WHERE role='owner' LIMIT 1"
                )
            ).mappings().first()
            if scope_row is None:
                raise SystemExit("No owner grant found in local_grants.")
            actor = UUID(str(scope_row["actor_id"]))
            scope = UUID(str(scope_row["scope_id"]))

        if args.confirm_ids:
            mids = [UUID(raw) for raw in args.confirm_ids]
            result = apply_local_evidence_decision(
                engine,
                actor,
                scope,
                mids,
                target_code=args.target,
                stability=args.stability,
                reason="cli_owner_confirmation",
            )
            print(json.dumps(result, ensure_ascii=False, indent=2))
            return

        if args.apply_suggested:
            queue = backfill_queue(engine, actor, scope)
            buckets: dict[tuple[str, str], list[UUID]] = {}
            for item in queue["items"]:
                key = (str(item["suggested_code"]), str(item["suggested_stability"]))
                buckets.setdefault(key, []).append(UUID(str(item["memory_id"])))
            applied: dict[str, int] = {}
            for (code, stab), mids in sorted(buckets.items()):
                res = apply_local_evidence_decision(
                    engine,
                    actor,
                    scope,
                    mids,
                    target_code=code,  # type: ignore[arg-type]
                    stability=stab,  # type: ignore[arg-type]
                    reason="owner_approved_backfill_batch",
                )
                applied[f"{code}:{stab}"] = int(res["count"])
            after = backfill_queue(engine, actor, scope)
            print(
                json.dumps(
                    {
                        "applied_batches": applied,
                        "total_updated": sum(applied.values()),
                        "remaining_e0": after["total"],
                    },
                    ensure_ascii=False,
                    indent=2,
                )
            )
            return

        with engine.connect() as conn:
            ops_stats = [
                dict(r)
                for r in conn.execute(
                    text(
                        "SELECT ol.category AS log_category, es.fact_level, count(*) AS count "
                        "FROM operational_logs ol "
                        "LEFT JOIN memory_evidence_state es "
                        "ON es.scope_id=ol.scope_id AND es.memory_id=ol.memory_id "
                        "WHERE ol.scope_id=:s "
                        "GROUP BY ol.category, es.fact_level "
                        "ORDER BY count DESC"
                    ),
                    {"s": scope},
                ).mappings()
            ]
        queue = backfill_queue(engine, actor, scope)
        payload = {
            "operational_logs_summary": ops_stats,
            "backfill_queue": queue,
        }
        if args.json:
            print(json.dumps(payload, ensure_ascii=False, indent=2))
            return

        print("=== 1. Operational Logs Archive Summary ===")
        total_ops = sum(int(r["count"]) for r in ops_stats)
        print(f"Total archived operational reports: {total_ops}")
        for r in ops_stats:
            print(
                f"  - {r['log_category']}: {r['count']} "
                f"(fact_level={r['fact_level']})"
            )

        print("\n=== 2. Remaining E0 Memories Backfill Suggestions ===")
        groups: dict[str, list[dict[str, object]]] = {}
        for item in queue["items"]:
            code = str(item.get("suggested_code", "E1"))
            groups.setdefault(code, []).append(item)
        counts = {k: len(v) for k, v in sorted(groups.items())}
        print(
            f"Total non-operational E0 memories pending review: {queue['total']} "
            f"(grouped: {counts})"
        )
        for group_key in sorted(groups.keys(), reverse=True):
            items = groups[group_key]
            print(f"\n[{group_key}] ({len(items)} items)")
            for item in items:
                refs = item.get("verified_refs")
                ref_count = len(refs) if isinstance(refs, list) else 0
                print(
                    f"  * {item['memory_id']} | {item['title']} "
                    f"-> suggest {item['suggested_code']} "
                    f"(stability={item['suggested_stability']}, "
                    f"reason={item['reason']}, verified_refs={ref_count})"
                )
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
