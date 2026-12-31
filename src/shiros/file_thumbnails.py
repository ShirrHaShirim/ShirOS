"""Small JPEG derivatives for the file library's authenticated image grid."""

import io
import struct
from collections import OrderedDict
from threading import BoundedSemaphore, Lock
from uuid import UUID
from weakref import ReferenceType, ref

from PIL import Image, ImageOps
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Engine, text

from shiros.identity import DatabasePermissions, LocalIdentity

MAX_SOURCE_BYTES = 20 * 1024 * 1024
MAX_PIXELS = 32_000_000
MAX_EDGE = 384
MAX_OUTPUT_BYTES = 192 * 1024
_SLOTS = BoundedSemaphore(2)
_FORMATS = ("JPEG", "PNG", "WEBP", "GIF", "BMP", "TIFF")
# 128 bounded JPEGs occupy at most 24 MiB. Weak keys never retain a database pool.
_CACHE_LIMIT = 128
_CacheKey = tuple[ReferenceType[Engine], UUID, UUID, int, str]
_cache: OrderedDict[_CacheKey, bytes] = OrderedDict()
_cache_lock = Lock()

_VERSION_SELECT = """
    SELECT {columns} FROM library_files f WHERE f.scope_id=:scope AND f.id=:id
    AND f.revision=coalesce(CAST(:revision AS integer), f.revision)
    UNION ALL SELECT {columns} FROM library_file_versions v WHERE v.scope_id=:scope
    AND v.file_id=:id AND v.revision=:revision AND EXISTS (
        SELECT 1 FROM library_files f WHERE f.id=v.file_id AND f.scope_id=v.scope_id
        AND f.revision<>v.revision
    )
"""
_METADATA = text(_VERSION_SELECT.format(columns="revision,sha256,size"))
_SOURCE = text(
    _VERSION_SELECT.format(
        columns="CASE WHEN sha256=:sha AND octet_length(content)<=:cap THEN content END"
    )
)


class ThumbnailRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    revision: int | None = Field(default=None, ge=1, le=2_147_483_647)


def _check_dimensions(width: int, height: int) -> None:
    if min(width, height) < 1 or width * height > MAX_PIXELS or max(width, height) > 32768:
        raise ValueError


def _check_webp_canvas(raw: bytes) -> None:
    # Pillow constructs libwebp's animation decoder (and its canvas) in Image.open.
    # Read the standard first chunk before letting it allocate that canvas.
    kind = raw[12:16]
    if kind == b"VP8X" and len(raw) >= 30:
        width = 1 + int.from_bytes(raw[24:27], "little")
        height = 1 + int.from_bytes(raw[27:30], "little")
    elif kind == b"VP8L" and len(raw) >= 25 and raw[20] == 0x2F:
        packed = int.from_bytes(raw[21:25], "little")
        width, height = (packed & 0x3FFF) + 1, ((packed >> 14) & 0x3FFF) + 1
    elif kind == b"VP8 " and raw[23:26] == b"\x9d\x01\x2a":
        width, height = struct.unpack_from("<HH", raw, 26)
        width, height = width & 0x3FFF, height & 0x3FFF
    else:
        raise ValueError
    _check_dimensions(width, height)


def _render(raw: bytes) -> bytes:
    try:
        if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
            _check_webp_canvas(raw)
        with Image.open(io.BytesIO(raw), formats=_FORMATS) as source:
            _check_dimensions(*source.size)
            # thumbnail uses JPEG draft decoding and keeps the first animation frame.
            source.thumbnail((MAX_EDGE, MAX_EDGE), Image.Resampling.LANCZOS)
            frame = ImageOps.exif_transpose(source).convert("RGBA")
            result = Image.new("RGB", frame.size, "white")
            result.paste(frame, mask=frame.getchannel("A"))
            out = io.BytesIO()
            result.save(out, format="JPEG", quality=80)
            if out.tell() > MAX_OUTPUT_BYTES:
                raise ValueError
            return out.getvalue()
    except (
        OSError,
        ValueError,
        SyntaxError,
        LookupError,
        TypeError,
        EOFError,
        struct.error,
        ArithmeticError,
        Image.DecompressionBombError,
    ):
        raise ValueError("files.thumbnail_unavailable") from None


def file_thumbnail(
    engine: Engine, identity: LocalIdentity, scope: UUID, request: ThumbnailRequest
) -> bytes:
    if not _SLOTS.acquire(timeout=2):
        raise TimeoutError("files.thumbnail_busy")
    try:
        with engine.connect() as conn:
            actor = identity.current(conn)
            DatabasePermissions(conn).require(actor, scope, "read")
            params = {"id": request.id, "scope": scope, "revision": request.revision}
            metadata = conn.execute(_METADATA, params).first()
            if metadata is None:
                raise ValueError("files.not_found")
            if metadata.size > MAX_SOURCE_BYTES:
                raise ValueError("files.thumbnail_unavailable")
            key = (ref(engine), scope, request.id, metadata.revision, metadata.sha256)
            with _cache_lock:
                cached = _cache.get(key)
                if cached is not None:
                    _cache.move_to_end(key)
                    return cached
            # Pin the metadata match across a concurrent file update.
            row = conn.execute(
                _SOURCE,
                {
                    **params,
                    "revision": metadata.revision,
                    "sha": metadata.sha256,
                    "cap": MAX_SOURCE_BYTES,
                },
            ).first()
        if row is None:
            raise ValueError("files.not_found")
        if row[0] is None:
            raise ValueError("files.thumbnail_unavailable")
        jpeg = _render(bytes(row[0]))
        with _cache_lock:
            _cache[key] = jpeg
            _cache.move_to_end(key)
            if len(_cache) > _CACHE_LIMIT:
                _cache.popitem(last=False)
        return jpeg
    finally:
        _SLOTS.release()
