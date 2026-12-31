"""Durable upload receipt and idempotency integration tests."""

import base64
import io
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from uuid import uuid4

import pytest
from PIL import Image
from test_content_review import change_mode
from test_music import run, service


def image_data():
    out = io.BytesIO()
    Image.new("RGB", (16, 16), "red").save(out, "PNG")
    return base64.b64encode(out.getvalue()).decode()


def payload(item):
    return {
        "id": item["id"],
        "revision": item["revision"],
        "upload_request_id": str(uuid4()),
        "image_data": image_data(),
    }


@pytest.mark.integration
def test_upload_receipt_duplicate_conflict_and_failure(db_engine, tmp_path):
    s = service(db_engine, tmp_path)
    item = run(s, "save", object={"kind": "person", "title": "Receipt person"})["item"]
    p = payload(item)
    first = run(s, "image-upload", **p)
    receipt = run(s, "image-upload-status", upload_request_id=p["upload_request_id"])
    assert receipt["status"] == "succeeded"
    assert receipt["timings"]["normalize_ms"] is not None
    assert receipt["timings"]["execution_ms"] is not None
    assert receipt["timings"]["total_ms"] is not None
    assert receipt["result"]["image_id"] == str(first["item"]["image_id"])
    assert run(s, "image-upload", **p)["status"] == "succeeded"
    with pytest.raises(ValueError, match="upload_request_conflict"):
        run(s, "image-upload", **{**p, "image_data": "different"})
    bad = {**payload(item), "image_data": "broken"}
    with pytest.raises(ValueError):
        run(s, "image-upload", **bad)
    assert (
        run(s, "image-upload-status", upload_request_id=bad["upload_request_id"])["status"]
        == "failed"
    )


@pytest.mark.integration
def test_concurrent_retry_returns_processing_then_success(db_engine, tmp_path, monkeypatch):
    import shiros.domains.music as music

    s = service(db_engine, tmp_path)
    item = run(s, "save", object={"kind": "person", "title": "Concurrent image"})["item"]
    p = payload(item)
    entered, release = Event(), Event()
    normalize = music.normalize

    def slow(data):
        entered.set()
        assert release.wait(20)
        return normalize(data)

    monkeypatch.setattr(music, "normalize", slow)
    with ThreadPoolExecutor(max_workers=2) as pool:
        future = pool.submit(run, s, "image-upload", **p)
        assert entered.wait(10)
        assert run(s, "image-upload", **p)["status"] == "processing"
        with pytest.raises(ValueError, match="upload_request_conflict"):
            run(s, "image-upload", **{**p, "image_data": "different"})
        release.set()
        future.result(timeout=20)
    assert (
        run(s, "image-upload-status", upload_request_id=p["upload_request_id"])["status"]
        == "succeeded"
    )


@pytest.mark.integration
def test_review_pending_rolls_back_image(db_engine, tmp_path, monkeypatch):
    s = service(db_engine, tmp_path)
    item = run(s, "save", object={"kind": "person", "title": "Review image"})["item"]
    p = payload(item)
    change_mode(db_engine, s, "art", "local_ai")
    monkeypatch.setattr(
        "shiros.content_review.local_review",
        lambda *_: {"reviewer": "synthetic", "verdict": "needs_human", "reason_code": "review"},
    )
    result = run(s, "image-upload", **p)
    assert result["status"] == "pending"
    assert (
        run(s, "image-upload-status", upload_request_id=p["upload_request_id"])["status"]
        == "pending_review"
    )
    assert run(s, "detail", id=item["id"])["item"]["image_id"] is None


@pytest.mark.integration
def test_review_approval_replays_once(db_engine, tmp_path, monkeypatch):
    from shiros.content_review import ArtReviewQueue

    s = service(db_engine, tmp_path)
    item = run(s, "save", object={"kind": "person", "title": "Approved image"})["item"]
    p = payload(item)
    change_mode(db_engine, s, "art", "local_ai")
    monkeypatch.setattr(
        "shiros.content_review.local_review",
        lambda *_: {"reviewer": "synthetic", "verdict": "needs_human", "reason_code": "review"},
    )
    candidate = run(s, "image-upload", **p)
    ArtReviewQueue(db_engine, s.actor, s.scope).decide(candidate["candidate_id"], 1, True)
    receipt = run(s, "image-upload-status", upload_request_id=p["upload_request_id"])
    assert receipt["status"] == "succeeded"
    after = run(s, "detail", id=item["id"])["item"]
    assert after["revision"] == item["revision"] + 1
    assert after["image_id"] is not None
    assert run(s, "image-upload", **p)["status"] == "succeeded"


@pytest.mark.integration
def test_interrupted_transaction_is_queryable_and_can_resume(db_engine, tmp_path, monkeypatch):
    import shiros.content_review as review

    s = service(db_engine, tmp_path)
    item = run(s, "save", object={"kind": "person", "title": "Interrupted image"})["item"]
    p = payload(item)
    original = review._upload_receipt

    def crash(*args, **kwargs):
        raise SystemExit("synthetic executor termination")

    monkeypatch.setattr(review, "_upload_receipt", crash)
    with pytest.raises(SystemExit):
        run(s, "image-upload", **p)
    assert (
        run(s, "image-upload-status", upload_request_id=p["upload_request_id"])["status"]
        == "interrupted"
    )
    assert run(s, "detail", id=item["id"])["item"]["image_id"] is None
    monkeypatch.setattr(review, "_upload_receipt", original)
    result = run(s, "image-upload", **p)
    assert result["item"]["revision"] == item["revision"] + 1
    assert (
        run(s, "image-upload-status", upload_request_id=p["upload_request_id"])["status"]
        == "succeeded"
    )


@pytest.mark.integration
def test_lost_database_session_aborts_write_and_recovers(db_engine, tmp_path, monkeypatch):
    import shiros.content_review as review
    import shiros.domains.music as music

    s = service(db_engine, tmp_path)
    item = run(s, "save", object={"kind": "person", "title": "Lost session image"})["item"]
    p = payload(item)
    normal = music.normalize

    def disconnect(data):
        review._CONNECTION.get().invalidate()
        raise RuntimeError("synthetic connection loss")

    monkeypatch.setattr(music, "normalize", disconnect)
    with pytest.raises(RuntimeError, match="synthetic connection loss"):
        run(s, "image-upload", **p)
    receipt = run(s, "image-upload-status", upload_request_id=p["upload_request_id"])
    assert receipt["status"] == "interrupted"
    assert run(s, "detail", id=item["id"])["item"]["image_id"] is None
    monkeypatch.setattr(music, "normalize", normal)
    result = run(s, "image-upload", **p)
    assert result["item"]["revision"] == item["revision"] + 1
