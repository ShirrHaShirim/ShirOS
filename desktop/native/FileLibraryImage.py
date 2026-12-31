"""Stream native-size-bounded PNG frames to the desktop preview."""
import io
import re
import struct
import sys
import warnings
import xml.etree.ElementTree as ET

from PIL import Image, ImageOps


def svg_image(data):
    import resvg_py

    if re.search(br"<!\s*(?:DOCTYPE|ENTITY)", data, re.I):
        raise ValueError("External SVG definitions are unsupported")
    tree = ET.fromstring(data)
    if tree.tag.split("}")[-1] != "svg":
        raise ValueError("Expected SVG")
    for element in tree.iter():
        for key, value in list(element.attrib.items()):
            local = value.strip().startswith("#") or re.match(r"^data:image/(?:png|jpeg|gif|webp);base64,", value, re.I)
            if key.split("}")[-1] in {"href", "src", "base"} and not local:
                del element.attrib[key]
        if element.tag.split("}")[-1] == "style" and element.text:
            element.text = re.sub(r"@import[^;]*;", "", element.text, flags=re.I)
    markup = ET.tostring(tree, encoding="unicode")
    data = resvg_py.svg_to_bytes(svg_string=markup, width=1800, height=1500)
    return Image.open(io.BytesIO(data))


def main():
    data = sys.stdin.buffer.read(50 * 1024 * 1024 + 1)
    if len(data) > 50 * 1024 * 1024:
        raise ValueError("Image exceeds upload limit")
    warnings.simplefilter("error", Image.DecompressionBombWarning)
    im = svg_image(data) if sys.argv[1] == "svg" else Image.open(io.BytesIO(data))
    with im:
        frames = getattr(im, "n_frames", 1)
        # A sequence is played from this pipe so even long animations use bounded GUI memory.
        loop = im.info.get("loop", 1)
        rounds = 0
        while True:
            for frame_number in range(frames):
                im.seek(frame_number)
                frame = ImageOps.exif_transpose(im).convert("RGBA")
                frame.thumbnail((1800, 1500), Image.Resampling.LANCZOS)
                encoded = io.BytesIO()
                frame.save(encoded, "PNG")
                png = encoded.getvalue()
                delay = max(20, min(60000, int(im.info.get("duration", 100)))) if frames > 1 else 0
                sys.stdout.buffer.write(struct.pack("<II", len(png), delay))
                sys.stdout.buffer.write(png)
                sys.stdout.buffer.flush()
            rounds += 1
            if frames < 2 or (loop and rounds >= loop + 1):
                break


if __name__ == "__main__":
    try:
        main()
    except BrokenPipeError:
        pass
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
