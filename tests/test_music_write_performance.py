"""Import history, shared image attribution and reads during an active write."""

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from sqlalchemy import Engine, text
from test_music import run, service
from test_music_image_framing import image_data

from shiros.adapters.database.records import lock_writes
from shiros.domains import music


@pytest.mark.integration
def test_preview_does_not_wait_for_an_unrelated_writer(db_engine: Engine, tmp_path: Path) -> None:
    s = service(db_engine, tmp_path)
    connection = db_engine.connect()
    transaction = connection.begin()
    pool = ThreadPoolExecutor(max_workers=1)
    try:
        lock_writes(connection)
        result = pool.submit(
            run, s, "import-preview", content='[{"id":"123","title":"Synthetic","status":"想听"}]'
        ).result(timeout=3)
        assert result["count"] == 1
    finally:
        transaction.rollback()
        connection.close()
        pool.shutdown()


@pytest.mark.integration
def test_duplicate_images_share_bytes_with_independent_attribution(
    db_engine: Engine, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = service(db_engine, tmp_path)
    normalize = music.normalize

    def unlocked_normalize(value: str) -> tuple[bytes, int, int]:
        with db_engine.begin() as c:
            assert c.scalar(text("SELECT pg_try_advisory_xact_lock(73194021)"))
        return normalize(value)

    monkeypatch.setattr(music, "normalize", unlocked_normalize)
    items = []
    for credit in ("Synthetic A", "Synthetic B"):
        person = run(s, "save", object={"kind": "person", "title": credit})["item"]
        image = run(
            s,
            "image-upload",
            id=person["id"],
            revision=person["revision"],
            filename="same.png",
            image_data=image_data("green"),
            image_credit=credit,
        )["item"]
        assert image == run(s, "detail", id=person["id"])["item"]
        items.append(image)
    assert items[0]["image_id"] == items[1]["image_id"]
    assert run(s, "detail", id=items[0]["id"])["item"]["image_info"]["credit"] == "Synthetic A"
    assert items[1]["image_info"]["credit"] == "Synthetic B"
    with db_engine.connect() as c:
        assert (
            c.scalar(text("SELECT count(*) FROM music_images WHERE scope_id=:s"), {"s": s.scope})
            == 1
        )
    other = service(db_engine, tmp_path / "other")
    person = run(other, "save", object={"kind": "person", "title": "Other scope"})["item"]
    image = run(
        other,
        "image-upload",
        id=person["id"],
        revision=person["revision"],
        image_data=image_data("green"),
    )["item"]
    assert image["image_id"] != items[0]["image_id"]


@pytest.mark.integration
def test_import_history_matches_fresh_detail_and_remains_idempotent(
    db_engine: Engine, tmp_path: Path
) -> None:
    s = service(db_engine, tmp_path)
    content = json.dumps(
        [
            {
                "id": "123",
                "title": "Synthetic First",
                "status": "听过",
                "rating": 4,
                "comment": "Synthetic review",
                "marked_at": "2025-02-03",
            },
            {"id": "456", "title": "Synthetic Second", "status": "想听"},
        ]
    )
    assert run(s, "import", content=content) == {"created": 2, "updated": 0, "unchanged": 0}
    for item in run(s, "list")["items"]:
        detail = run(s, "detail", id=item["id"])["item"]
        for key in ("history", "listening", "reviews"):
            detail.pop(key)
        # Snapshots retain edition history; current presentation projects Recording scores.
        detail["rating"] = detail.pop("legacy_rating")
        for key in ("legacy_rating_scale", "recording_ratings", "reviewable"):
            detail.pop(key)
        with db_engine.connect() as c:
            history = c.execute(
                text(
                    "SELECT action,snapshot FROM music_history "
                    "WHERE object_id=:id ORDER BY revision"
                ),
                {"id": item["id"]},
            ).all()
        assert [row[0] for row in history] == ["created", "douban.imported"]
        assert history[-1][1] == json.loads(json.dumps(detail, default=str))
        assert history[0][1]["rating"] is None
        assert history[0][1]["douban_id"] is None
    assert run(s, "import", content=content) == {"created": 0, "updated": 0, "unchanged": 2}
