"""File-grid thumbnails through the same authenticated HTTP entry point as the browser."""

import base64
import io
from collections import OrderedDict
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import Engine, event, text
from test_review_workflow import setup

from shiros import file_thumbnails as thumbs
from shiros.apps.workbench import create_workbench
from shiros.file_library import FileLibrary, FileRequest


def sample(fmt: str = "PNG") -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (1000, 500), "red").save(out, format=fmt)
    return out.getvalue()


@pytest.mark.parametrize("fmt", ["JPEG", "PNG", "GIF", "WEBP", "BMP", "TIFF"])
def test_raster_derivative(fmt: str) -> None:
    raw = thumbs._render(sample(fmt))
    assert len(raw) < thumbs.MAX_OUTPUT_BYTES
    with Image.open(io.BytesIO(raw)) as image:
        assert image.format == "JPEG" and image.size == (384, 192)
        pixel = image.getpixel((18, 18))
        assert isinstance(pixel, tuple) and pixel[0] > 220


def test_transparency_orientation_and_metadata() -> None:
    out = io.BytesIO()
    rgba = Image.new("RGBA", (200, 100), (0, 0, 0, 0))
    exif = Image.Exif()
    exif[274] = 6
    exif[315] = "synthetic author"
    rgba.save(out, format="PNG", exif=exif)
    with Image.open(io.BytesIO(thumbs._render(out.getvalue()))) as image:
        assert image.size == (100, 200)
        assert image.getpixel((0, 0)) == (255, 255, 255)
        assert not image.getexif()


def test_reject_invalid_or_oversized(monkeypatch: pytest.MonkeyPatch) -> None:
    huge_webp = b"RIFF" + bytes(4) + b"WEBPVP8X" + bytes(8) + bytes([255]) * 6
    for raw in [b"<svg/>", b"bad", sample()[:80], huge_webp]:
        with pytest.raises(ValueError, match="files.thumbnail_unavailable"):
            thumbs._render(raw)
    monkeypatch.setattr(thumbs, "MAX_PIXELS", 400_000)
    with pytest.raises(ValueError, match="files.thumbnail_unavailable"):
        thumbs._render(sample())


@pytest.mark.integration
def test_thumbnail_http_versions_scope_and_limits(
    db_engine: Engine, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    base = "http://127.0.0.1:8001"
    token = "synthetic-thumbnail"
    app = create_workbench(db_engine, workflow.identity, scope, token=token, music_enabled=False)
    url = "/ui-api/files/thumbnail"
    headers = {"X-Shiros-Token": token}
    with TestClient(app, base_url=base) as client:
        assert client.post(url, json={}).status_code == 403
        client.headers.update(headers)
        image = sample()
        uploaded = client.post(
            "/ui-api/files/upload",
            json={"filename": "test.png", "data": base64.b64encode(image).decode()},
        )
        assert uploaded.status_code == 200
        item = {"id": uploaded.json()["id"]}
        first = client.post(url, json=item)
        assert first.status_code == 200 and first.headers["content-type"] == "image/jpeg"
        assert first.content == thumbs._render(image)
        with thumbs._SLOTS, thumbs._SLOTS:
            busy = client.post(url, json=item)
            assert busy.status_code == 503 and busy.headers["retry-after"] == "1"
        assert client.post(url, json=item).content == first.content
        with monkeypatch.context() as patch:
            patch.setattr(thumbs, "MAX_SOURCE_BYTES", len(image) - 1)
            assert client.post(url, json=item).status_code == 415
        changed = client.post(
            "/ui-api/files/save-text",
            json={
                **item,
                "filename": "test.png",
                "content": "synthetic text",
                "expected_revision": 1,
            },
        )
        assert changed.status_code == 200
        assert client.post(url, json=item).status_code == 415
        assert client.post(url, json={**item, "revision": 1}).content == first.content
        assert client.post(url, json={**item, "revision": 99}).status_code == 404
        _, other_scope = setup(db_engine, tmp_path / "other")
        with db_engine.begin() as conn:
            actor = workflow.identity.current(conn)
            conn.execute(
                text("INSERT INTO local_grants VALUES (:a,:s,'reader')"),
                {"a": actor, "s": other_scope},
            )
        other_app = create_workbench(db_engine, workflow.identity, other_scope, token=token)
        with TestClient(other_app, base_url=base, headers=headers) as other:
            assert other.post(url, json={**item, "revision": 1}).status_code == 404
        with db_engine.begin() as conn:
            conn.execute(
                text("DELETE FROM local_grants WHERE actor_id=:a AND scope_id=:s"),
                {"a": actor, "s": scope},
            )
        assert client.post(url, json={**item, "revision": 1}).status_code == 403


@pytest.mark.integration
def test_cache_reads_only_metadata_and_evicts(
    db_engine: Engine, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as conn:
        actor = workflow.identity.current(conn)
    library = FileLibrary(db_engine, actor, scope)
    encoded = base64.b64encode(sample()).decode()
    requests = [
        thumbs.ThumbnailRequest(
            id=library.run("upload", FileRequest(filename=f"sample{i}.png", data=encoded))["id"]
        )
        for i in range(2)
    ]
    monkeypatch.setattr(thumbs, "_CACHE_LIMIT", 1)
    monkeypatch.setattr(thumbs, "_cache", OrderedDict())
    source_reads: list[str] = []

    def count_sql(_conn: object, _cursor: object, statement: str, *_args: object) -> None:
        if "octet_length(content)" in statement:
            source_reads.append(statement)

    event.listen(db_engine, "before_cursor_execute", count_sql)
    try:

        def read(index: int, engine: Engine = db_engine) -> bytes:
            return thumbs.file_thumbnail(engine, workflow.identity, scope, requests[index])

        first = read(0)
        assert read(0) == first and len(source_reads) == 1
        read(1)
        assert read(0) == first and len(source_reads) == 3
        assert read(0, db_engine.execution_options()) == first and len(source_reads) == 4
        assert read(0) == first and len(source_reads) == 5
        library.run("delete", FileRequest(id=requests[0].id))
        with pytest.raises(ValueError, match="files.not_found"):
            read(0)
        assert len(source_reads) == 5
    finally:
        event.remove(db_engine, "before_cursor_execute", count_sql)
