r"""Read-only benchmark for the music ``list`` action.

The library, inner work profile columns and the paginated scroll all funnel
through ``MusicService.run("list", ...)``. This harness replays the requests the
web client actually sends, so a change to the list branch can be measured
before and after with the same fixtures.

The database is opened with ``default_transaction_read_only=on``: every
scenario runs in its own rolled-back read-only transaction, so it is safe to
point at the production scope for a baseline.

Usage (PowerShell)::

    . .\.local\music-repair-0719\test-env.ps1
    python scripts/music_list_benchmark.py --repeat 3            # timings
    python scripts/music_list_benchmark.py --digest --json out.json  # equivalence

``--digest`` prints a stable hash of every response body; running it before and
after a change and diffing the hashes shows whether the list action still
returns the same items, totals and ordering.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import statistics
import sys
import time
from typing import Any
from uuid import UUID

from sqlalchemy import Connection, create_engine, make_url, text

from shiros.domains import music_profiles
from shiros.domains.music import MusicRequest, MusicService

READ_ONLY_OPTIONS = "-c default_transaction_read_only=on"


def _connect_args() -> dict[str, str]:
    return {"options": READ_ONLY_OPTIONS}


def _resolve_scope(c: Connection) -> UUID:
    scope = c.scalar(text("SELECT scope_id FROM music_objects LIMIT 1"))
    assert scope, "no music scope in this database"
    return UUID(str(scope))


def _resolve_actor(c: Connection, scope: UUID) -> UUID:
    actor = c.scalar(
        text(
            "SELECT actor_id FROM local_grants WHERE scope_id=:s "
            "ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'editor' THEN 1 ELSE 2 END, actor_id "
            "LIMIT 1"
        ),
        {"s": scope},
    )
    assert actor, "no grant for this scope; set up a reader/owner actor first"
    return UUID(str(actor))


def _fixtures(c: Connection, scope: UUID) -> dict[str, Any]:
    """Pick stable seeds once so before/after runs use identical inputs."""

    def one(sql: str, **params: Any) -> Any:
        return c.scalar(text(sql), {"s": scope, **params})

    return {
        "scope": scope,
        "composer": one(
            "SELECT r.object_id FROM music_relations r JOIN music_objects o ON o.id=r.object_id "
            "WHERE r.scope_id=:s AND r.role='composer' AND o.kind='person' "
            "GROUP BY r.object_id ORDER BY count(*) DESC, r.object_id LIMIT 1"
        ),
        "performer": one(
            "SELECT r.object_id FROM music_relations r JOIN music_objects o ON o.id=r.object_id "
            "WHERE r.scope_id=:s AND r.role IN ('conductor','performer','ensemble','singer') "
            "GROUP BY r.object_id ORDER BY count(*) DESC, r.object_id LIMIT 1"
        ),
        "parent_work": one(
            "SELECT r.object_id FROM music_relations r WHERE r.scope_id=:s "
            "AND r.role='parent_work' GROUP BY r.object_id "
            "ORDER BY count(*) DESC, r.object_id LIMIT 1"
        ),
        "root_work": one(
            "SELECT id FROM music_objects o WHERE o.scope_id=:s AND o.kind='work' "
            "AND NOT EXISTS(SELECT 1 FROM music_relations r WHERE r.subject_id=o.id "
            "AND r.scope_id=:s AND r.role='parent_work') ORDER BY id LIMIT 1"
        ),
        "work": one(
            "SELECT id FROM music_objects o WHERE o.scope_id=:s AND o.kind='work' "
            "ORDER BY id LIMIT 1"
        ),
        "recording": one(
            "SELECT id FROM music_objects o WHERE o.scope_id=:s AND o.kind='recording' "
            "ORDER BY id LIMIT 1"
        ),
        "release": one(
            "SELECT id FROM music_objects o WHERE o.scope_id=:s AND o.kind='release' "
            "ORDER BY id LIMIT 1"
        ),
        "genre": one(
            "SELECT node_id FROM music_taxonomy_links WHERE scope_id=:s AND namespace='genre' "
            "GROUP BY node_id ORDER BY count(*) DESC, node_id LIMIT 1"
        ),
        "genre_child": one(
            "SELECT n.id FROM music_taxonomy n WHERE n.scope_id=:s AND n.namespace='genre' "
            "AND n.parent_id IS NOT NULL ORDER BY n.id LIMIT 1"
        ),
        "identity": one(
            "SELECT n.id FROM music_taxonomy n WHERE n.scope_id=:s AND NOT n.deleted "
            "AND n.namespace='identity' ORDER BY n.id LIMIT 1"
        ),
        # The preset identity ids carry inferred meaning, so the toolbar filter hits
        # the identity conditions rather than a plain taxonomy node.
        "identity_vocal": one(
            "SELECT id FROM music_taxonomy WHERE id=:node AND scope_id=:s AND NOT deleted",
            node=music_profiles.identity_id(scope, "歌唱家"),
        ),
        "identity_composer": one(
            "SELECT id FROM music_taxonomy WHERE id=:node AND scope_id=:s AND NOT deleted",
            node=music_profiles.identity_id(scope, "作曲家"),
        ),
        "catalog_category": one(
            "SELECT category_code FROM music_catalog_assignments WHERE scope_id=:s "
            "ORDER BY category_code LIMIT 1"
        ),
        "query": one(
            "SELECT title FROM music_objects WHERE scope_id=:s AND kind='work' "
            "AND length(title)>12 ORDER BY id LIMIT 1"
        ),
    }


def scenarios(f: dict[str, Any]) -> list[tuple[str, dict[str, Any]]]:
    """Every entry mirrors a request the web client issues (music.js)."""

    entries = [
        # Library pages and the continuous-scroll path.
        ("release-first-page", {"kind": "release", "limit": 24}),
        ("release-scroll-deep", {"kind": "release", "limit": 24, "offset": 5000}),
        ("release-page-last", {"kind": "release", "limit": 24, "offset": 18900}),
        ("release-sort-title", {"kind": "release", "limit": 24, "sort": "title_asc"}),
        ("release-sort-date", {"kind": "release", "limit": 24, "sort": "date_desc"}),
        ("release-sort-rating", {"kind": "release", "limit": 24, "sort": "rating_desc"}),
        # Work column of the library (root works).
        ("work-root-page", {"kind": "work", "root_works": True, "limit": 24}),
        (
            "work-root-title-sort",
            {"kind": "work", "root_works": True, "limit": 24, "sort": "title_asc"},
        ),
        (
            "work-root-catalog-order",
            {"kind": "work", "root_works": True, "limit": 24, "sort": "catalog_order"},
        ),
        # Inner page: works credited to a person / group (profile column).
        (
            "profile-work-column",
            {
                "kind": "work",
                "root_works": True,
                "profile_id": f["composer"],
                "profile_section": "work",
                "limit": 24,
            },
        ),
        (
            "profile-work-column-title-sort",
            {
                "kind": "work",
                "root_works": True,
                "profile_id": f["composer"],
                "profile_section": "work",
                "limit": 24,
                "sort": "title_asc",
            },
        ),
        (
            "profile-recording-column",
            {
                "kind": "recording",
                "profile_id": f["performer"],
                "profile_section": "recording",
                "limit": 24,
            },
        ),
        (
            "profile-release-column",
            {
                "kind": "release",
                "profile_id": f["performer"],
                "profile_section": "release",
                "limit": 24,
            },
        ),
        # Inner work page: children list and scoped recording browsing.
        (
            "work-children",
            {
                "kind": "work",
                "parent_work_id": f["parent_work"],
                "sort": "work_order",
                "limit": 24,
            },
        ),
        (
            "work-recordings",
            {"kind": "recording", "work_id": f["work"], "limit": 24},
        ),
        (
            "recording-works",
            {"kind": "work", "recording_works_id": f["recording"], "limit": 24},
        ),
        (
            "recording-children",
            {
                "kind": "recording",
                "parent_recording_id": f["recording"],
                "sort": "recording_order",
                "limit": 24,
            },
        ),
        # Filters used by the toolbar.
        ("filter-person", {"kind": "release", "person_id": f["performer"], "limit": 24}),
        (
            "filter-person-work",
            {
                "kind": "work",
                "root_works": True,
                "person_id": f["composer"],
                "limit": 24,
            },
        ),
        ("filter-genre", {"kind": "release", "genre_id": f["genre"], "limit": 24}),
        (
            "filter-genre-work-root",
            {"kind": "work", "root_works": True, "genre_id": f["genre"], "limit": 24},
        ),
        (
            "filter-genre-child",
            {"kind": "release", "genre_id": f["genre_child"], "limit": 24},
        ),
        (
            "filter-identity",
            {"kind": "release", "identity_id": f["identity"], "limit": 24},
        ),
        (
            "filter-catalog",
            {
                "kind": "work",
                "root_works": True,
                "catalog_category": f["catalog_category"],
                "limit": 24,
            },
        ),
        ("filter-five-star", {"kind": "release", "view": "five-star", "limit": 24}),
        ("filter-unrated", {"kind": "release", "unrated": True, "limit": 24}),
        (
            "filter-rating-range",
            {"kind": "release", "rating_min": 4, "rating_max": 5, "limit": 24},
        ),
        ("filter-status", {"kind": "release", "status": "listened", "limit": 24}),
        # Search runs its own CTE chain over the scope.
        ("search-release", {"kind": "release", "query": str(f["query"]), "limit": 24}),
        (
            "search-work-root",
            {"kind": "work", "root_works": True, "query": str(f["query"]), "limit": 24},
        ),
        (
            "search-profile-work",
            {
                "kind": "work",
                "root_works": True,
                "profile_id": f["composer"],
                "profile_section": "work",
                "query": str(f["query"]),
                "limit": 24,
            },
        ),
        ("filter-multi-kind", {"kind": "release", "kinds": ["release", "work"], "limit": 24}),
        ("filter-cross-library", {"kind": "release", "cross_library": True, "limit": 24}),
        ("untagged", {"kind": "release", "untagged": True, "limit": 24}),
    ]
    if f.get("identity_vocal"):
        # Preset identity ids are compared by role, so these exercise the identity
        # conditions rather than a plain taxonomy link.
        entries.append(
            (
                "filter-identity-vocal",
                {"kind": "release", "identity_id": f["identity_vocal"], "limit": 24},
            )
        )
    if f.get("identity_composer"):
        entries.append(
            (
                "filter-identity-composer",
                {
                    "kind": "work",
                    "root_works": True,
                    "identity_id": f["identity_composer"],
                    "limit": 24,
                },
            )
        )
    return entries


def digest(result: dict[str, Any]) -> str:
    payload = json.dumps(
        {"items": result["items"], "total": result["total"], "offset": result["offset"]},
        sort_keys=True,
        default=str,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


def run(
    url: str,
    names: list[str],
    repeat: int,
    show_digest: bool,
    label: str,
) -> dict[str, Any]:
    engine = create_engine(url, connect_args=_connect_args())
    report: dict[str, Any] = {"label": label, "database": make_url(url).database, "rows": []}
    with engine.connect() as c:
        read_only = c.scalar(text("SHOW default_transaction_read_only"))
        assert read_only == "on", f"expected a read-only session, got {read_only!r}"
        scope = _resolve_scope(c)
        actor = _resolve_actor(c, scope)
        fixtures = _fixtures(c, scope)
    service = MusicService(engine, actor, scope)
    for name, payload in scenarios(fixtures):
        if names and not any(token in name for token in names):
            continue
        samples: list[float] = []
        result: dict[str, Any] | None = None
        for _ in range(max(repeat, 1)):
            started = time.perf_counter()
            result = service.run("list", MusicRequest.model_validate(payload))
            samples.append((time.perf_counter() - started) * 1000)
        assert result is not None
        row = {
            "name": name,
            "median_ms": round(statistics.median(samples), 1),
            "min_ms": round(min(samples), 1),
            "max_ms": round(max(samples), 1),
            "total": result["total"],
            "items": len(result["items"]),
            "digest": digest(result),
        }
        report["rows"].append(row)
        line = (
            f"{row['name']:34s} {row['median_ms']:8.1f} ms  "
            f"total={row['total']:<7d} items={row['items']:<3d}"
        )
        if show_digest:
            line += "  " + row["digest"]
        print(line, flush=True)
    engine.dispose()
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Read-only music list benchmark")
    parser.add_argument("--url", default=os.environ.get("SHIROS_TEST_DATABASE_URL"))
    parser.add_argument("--repeat", type=int, default=3)
    parser.add_argument("--only", action="append", default=[], help="substring filter")
    parser.add_argument("--digest", action="store_true", help="print response fingerprints")
    parser.add_argument("--json", default="", help="write the report to this path")
    parser.add_argument("--label", default="")
    options = parser.parse_args(argv)
    if not options.url:
        parser.error("set SHIROS_TEST_DATABASE_URL or pass --url")
    report = run(options.url, options.only, options.repeat, options.digest, options.label)
    if options.json:
        with open(options.json, "w", encoding="utf-8") as handle:
            json.dump(report, handle, indent=2, sort_keys=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
