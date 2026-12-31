"""Validate image inputs once at the HTTP boundary, without rewriting the originals."""

import base64
import io

from PIL import Image

_FORMATS = {
    "data:image/png;base64": "PNG",
    "data:image/jpeg;base64": "JPEG",
    "data:image/webp;base64": "WEBP",
}


def validate_images(images: list[str]) -> None:
    total = 0
    for image in images:
        prefix, _, encoded = image.partition(",")
        if prefix not in _FORMATS or len(encoded) > 15_333_336:
            raise ValueError("image.invalid")
        data = base64.b64decode(encoded, validate=True)
        total += len(data)
        if len(data) > 11_500_000 or total > 22_000_000:
            raise ValueError("image.size")
        try:
            with Image.open(io.BytesIO(data), formats=[_FORMATS[prefix]]) as opened:
                if opened.width * opened.height > 40_000_000:
                    raise ValueError("image.size")
                opened.verify()
        except (OSError, SyntaxError, Image.DecompressionBombError) as error:
            raise ValueError("image.invalid") from error
