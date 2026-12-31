"""Validate imported bitmap images, strip metadata, normalize and bound storage."""

import base64
import io
import warnings
from collections import OrderedDict
from threading import RLock
from uuid import UUID

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 20_000_000

# Grid cards render at roughly 200–300 px and detail heroes below 1000 px. Serving
# the stored 1200–2048 px WebP costs 5–10× the bytes and browser decode time.
_VARIANT_LIMITS = {"card": 480, "hero": 1024}
_VARIANT_QUALITY = 82
_CACHE_BYTES = 64 * 1024 * 1024
_cache: OrderedDict[tuple[UUID, str], bytes] = OrderedDict()
_cache_bytes = 0
_cache_lock = RLock()


def variant(identifier: UUID, content: bytes, name: str) -> bytes:
    """A bounded-size WebP for one presentation slot, cached by image and slot."""
    limit = _VARIANT_LIMITS.get(name)
    if limit is None:
        return content
    key = (identifier, name)
    with _cache_lock:
        cached = _cache.get(key)
        if cached is not None:
            _cache.move_to_end(key)
            return cached
    try:
        with Image.open(io.BytesIO(content)) as image:
            if max(image.width, image.height) <= limit:
                return content
            image.load()
            factor = max(1, min(image.width, image.height) // limit)
            if factor > 1:
                # Box-reduce first: a 1200 px cover becomes 600 px in C before the
                # final Lanczos step, which is much cheaper than filtering 1200 px.
                image = image.reduce(factor)
            has_alpha = image.mode in ("RGBA", "LA") or (
                image.mode == "P" and "transparency" in image.info
            )
            result = image.convert("RGBA" if has_alpha else "RGB")
            result.thumbnail((limit, limit), Image.Resampling.BILINEAR)
            output = io.BytesIO()
            result.save(output, format="WEBP", quality=_VARIANT_QUALITY, method=1)
            rendered = output.getvalue()
    except (OSError, UnidentifiedImageError, Image.DecompressionBombError):
        return content
    with _cache_lock:
        global _cache_bytes
        previous = _cache.pop(key, None)
        if previous is not None:
            _cache_bytes -= len(previous)
        _cache[key] = rendered
        _cache_bytes += len(rendered)
        while _cache_bytes > _CACHE_BYTES and len(_cache) > 1:
            _, evicted = _cache.popitem(last=False)
            _cache_bytes -= len(evicted)
    return rendered


def warm() -> None:
    """Initialize the WebP codec before the first cover request pays for it."""
    try:
        sample = Image.new("RGB", (16, 16), (255, 255, 255))
        buffer = io.BytesIO()
        sample.save(buffer, format="WEBP", quality=80)
        with Image.open(io.BytesIO(buffer.getvalue())) as decoded:
            decoded.load()
    except (OSError, ValueError):
        pass


def normalize(encoded: str) -> tuple[bytes, int, int]:
    try:
        data = base64.b64decode(encoded, validate=True)
        if not data or len(data) > MAX_BYTES:
            raise ValueError("music.image_too_large")
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as image:
                if image.format not in ("JPEG", "PNG", "WEBP"):
                    raise ValueError("music.image_format")
                if image.width * image.height > MAX_PIXELS:
                    raise ValueError("music.image_too_large")
                image.load()
                result = ImageOps.exif_transpose(image).convert("RGBA")
                result.thumbnail((2048, 2048), Image.Resampling.LANCZOS)
                output = io.BytesIO()
                result.save(output, format="WEBP", quality=90, method=1)
                return output.getvalue(), result.width, result.height
    except (
        ValueError,
        UnidentifiedImageError,
        OSError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ) as exc:
        code = str(exc)
        raise ValueError(code if code.startswith("music.") else "music.invalid_image") from None
