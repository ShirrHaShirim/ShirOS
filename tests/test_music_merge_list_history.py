"""Merged history is identical in list/detail without copying immutable rows."""

from pathlib import Path
from statistics import median
from time import perf_counter
from typing import Any

import pytest
from sqlalchemy import Engine, event, text
from test_music import run, service
from test_music_lifecycle import album, commit, preview, recording

from shiros.domains.music_history_projection import for_list

pytestmark = pytest.mark.integration


def merge(s: Any, target: Any, source: Any) -> Any:
    return commit(s, target, [source], preview(s, target, [source])["token"])["item"]


def review(s: Any, item: Any, rating: int, date: str, scale: int = 7) -> Any:
    return run(
        s,
        "review-history-add",
        id=item["id"],
        revision=item["revision"],
        historical_date=date,
        rating=rating,
        rating_scale=scale,
    )["item"]


def membership(s: Any, item: Any, library: str, active: bool) -> Any:
    current = run(s, "detail", id=item["id"])["item"]
    return run(
        s,
        "membership",
        id=current["id"],
        revision=current["revision"],
        library=library,
        active=active,
        reason="Synthetic list intent",
    )["item"]


def totals(engine: Engine, scope: Any) -> dict[str, int]:
    with engine.connect() as c:
        return {
            table: c.scalar(text(f"SELECT count(*) FROM {table} WHERE scope_id=:s"), {"s": scope})
            for table in ("music_reviews", "music_memberships", "music_listening_events")
        }


@pytest.mark.parametrize("target_has_review", [False, True])
def test_merge_without_inherited_history_keeps_index_lookup(
    db_engine: Engine, tmp_path: Path, target_has_review: bool
) -> None:
    s = service(db_engine, tmp_path)
    survivor = recording(s, "History-free merge target")
    if target_has_review:
        survivor = review(s, survivor, 6, "2024-04-01")
    duplicate = recording(s, "History-free merge source")
    survivor = merge(s, survivor, duplicate)
    with db_engine.connect() as c:
        params: dict[str, object] = {}
        projection = for_list(c, s.scope, params)
        assert "h.object_id=o.id" in projection.review_join
        assert "h.object_id=o.id" in projection.membership_predicate
        assert not params
    page = run(s, "list", kind="recording")
    assert page["total"] == 1
    assert page["items"][0]["rating"] == (6 if target_has_review else None)
    assert page["items"][0]["rating"] == survivor["rating"]


@pytest.mark.parametrize("kind", ["recording", "release"])
def test_chain_list_rating_filters_sort_and_totals_match_detail(
    db_engine: Engine, tmp_path: Path, kind: str
) -> None:
    s = service(db_engine, tmp_path)
    audio = recording(s, "List release audio") if kind == "release" else None

    def make(title: str) -> Any:
        return recording(s, title) if audio is None else album(s, title, [audio])

    oldest = review(s, make("List history oldest"), 6, "2024-04-01")
    middle = review(s, make("List history middle"), 3, "2020-04-01")
    survivor = make("List history survivor")
    control = review(s, make("List history control"), 4, "2023-04-01")
    plain = make("List history unrated")
    before = totals(db_engine, s.scope)
    merge(s, middle, oldest)
    survivor = merge(s, survivor, middle)
    assert totals(db_engine, s.scope) == before
    if kind == "release":
        assert survivor["rating"] is None and survivor["legacy_rating"] == 6
        page = run(s, "list", kind=kind)
        assert page["total"] == 3
        listed = next(row for row in page["items"] if row["id"] == survivor["id"])
        assert listed["legacy_rating"] == 6 and listed["rating"] is None
        assert run(s, "list", kind=kind, rating_min=6, rating_max=6)["total"] == 0
        assert run(s, "list", kind=kind, unrated=True)["total"] == 0
        with pytest.raises(ValueError, match="music.rating_recording_only"):
            run(s, "list", kind=kind, sort="rating_desc")
        return
    assert survivor["rating"] == 6
    page = run(s, "list", kind=kind, sort="rating_desc", limit=1)
    assert page["total"] == 3
    assert page["items"][0]["id"] == survivor["id"]
    assert page["items"][0]["rating"] == survivor["rating"]
    second = run(s, "list", kind=kind, sort="rating_desc", limit=1, offset=1)
    assert second["items"][0]["id"] == control["id"]
    filtered = run(s, "list", kind=kind, rating_min=6, rating_max=6)
    assert filtered["total"] == 1
    assert [i["id"] for i in filtered["items"]] == [survivor["id"]]
    unrated = run(s, "list", kind=kind, unrated=True)
    assert unrated["total"] == 1 and unrated["items"][0]["id"] == plain["id"]
    zero = run(s, "list", kind=kind, rating_min=0, rating_max=0)
    assert zero["total"] == 1 and zero["items"][0]["id"] == plain["id"]
    other = service(db_engine, tmp_path / "other")
    assert run(other, "list", kind=kind, rating_min=6)["total"] == 0


def test_review_date_ties_deletions_and_five_star_projection(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    kept = review(s, recording(s, "List tie target"), 4, "2024-05-01")
    old = review(s, recording(s, "List tie source"), 5, "2024-05-01", scale=5)
    kept = merge(s, kept, old)
    assert kept["rating"] == 5 and kept["rating_scale"] == 5
    five = run(s, "list", kind="recording", view="five-star")
    assert five["total"] == 1
    assert five["items"][0]["rating_scale"] == 5
    assert run(s, "list", kind="recording", rating_min=5)["total"] == 0
    assert run(s, "list", kind="recording", unrated=True)["total"] == 1
    # Delete the original row through the survivor: both projections fall back to 4/7.
    kept = run(
        s,
        "review-delete",
        id=kept["id"],
        revision=kept["revision"],
        review_id=kept["reviews"][0]["id"],
    )["item"]
    assert kept["rating"] == 4
    assert run(s, "list", kind="recording", view="five-star")["total"] == 0
    page = run(s, "list", kind="recording", rating_min=4, rating_max=4)
    assert page["total"] == 1 and page["items"][0]["rating"] == 4
    assert run(s, "list", kind="recording", unrated=True)["total"] == 0


def test_membership_latest_intent_across_chain_per_library(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    audio = recording(s, "List membership audio")
    first, middle, last = [
        album(s, name, [audio]) for name in ("List first", "List mid", "List last")
    ]
    first = membership(s, first, "featured", True)
    first = membership(s, first, "frequent", True)
    last = membership(s, last, "featured", False)
    before = totals(db_engine, s.scope)
    middle = merge(s, middle, first)
    inherited = run(s, "list", kind="release", view="featured")
    assert inherited["total"] == 1 and inherited["items"][0]["id"] == middle["id"]
    last = merge(s, last, middle)
    assert totals(db_engine, s.scope) == before
    intents = {m["library"]: m["active"] for m in last["memberships"]}
    assert intents == {"featured": False, "frequent": True}
    assert run(s, "list", kind="release", view="featured")["total"] == 0
    frequent = run(s, "list", kind="release", view="frequent", limit=1)
    assert frequent["total"] == 1 and frequent["items"][0]["id"] == last["id"]
    assert run(s, "list", kind="release", view="frequent", offset=1)["items"] == []
    last = membership(s, last, "frequent", False)
    assert run(s, "list", kind="release", view="frequent")["total"] == 0
    last = membership(s, last, "featured", True)
    assert run(s, "list", kind="release", view="featured")["total"] == 1
    other = service(db_engine, tmp_path / "other")
    assert run(other, "list", kind="release", view="featured")["total"] == 0
    with db_engine.connect() as c:
        params: dict[str, object] = {}
        assert "jsonb" not in for_list(c, other.scope, params).review_join
        assert params == {}  # Redirects in another scope cannot disable the fast path.


def test_no_merge_fast_path_and_one_scoped_lineage_read(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    for number in range(5):
        recording(s, f"List fast {number}")
    with db_engine.connect() as c:
        params: dict[str, object] = {}
        projection = for_list(c, s.scope, params)
        assert params == {}
        assert "h.object_id=o.id" in projection.review_join
        assert "jsonb" not in projection.review_join
        # Reproducible test-database microbenchmark of the no-redirect path, with
        # result equivalence. Timings are reported rather than hardware-bound limits.
        old_join = (
            "LEFT JOIN LATERAL (SELECT rating,rating_max FROM music_reviews "
            "WHERE object_id=o.id AND NOT EXISTS(SELECT 1 FROM music_review_deletions d "
            "WHERE d.review_id=music_reviews.id) ORDER BY coalesce(original_at,created_at) "
            "DESC,sequence DESC LIMIT 1) review ON true "
        )

        def page(join: str) -> Any:
            return c.execute(
                text(
                    "SELECT o.id,review.rating FROM music_objects o "
                    + join
                    + "WHERE o.scope_id=:s ORDER BY o.id LIMIT 100"
                ),
                {"s": s.scope},
            ).all()

        assert page(old_join) == page(projection.review_join)
        elapsed: dict[str, list[float]] = {"before": [], "after": []}
        for _ in range(9):
            for label in elapsed:
                started = perf_counter()
                if label == "after":
                    projected = for_list(c, s.scope, {})
                    page(projected.review_join)
                else:
                    page(old_join)
                elapsed[label].append((perf_counter() - started) * 1000)
        print(
            "no-redirect list SQL ms (median, including new lineage read):",
            {label: round(median(values), 3) for label, values in elapsed.items()},
        )
    seen: list[str] = []

    def capture(conn: Any, cursor: Any, sql: str, params: Any, context: Any, many: bool) -> None:
        seen.append(sql)

    event.listen(db_engine, "before_cursor_execute", capture)
    try:
        assert run(s, "list", kind="recording", limit=5)["total"] == 5
    finally:
        event.remove(db_engine, "before_cursor_execute", capture)
    lineage = [
        sql for sql in seen if "SELECT old_id,target_id FROM music_lifecycle_redirects" in sql
    ]
    assert len(lineage) == 1 and "scope_id=" in lineage[0]
    assert not any("WITH RECURSIVE" in sql for sql in seen)
