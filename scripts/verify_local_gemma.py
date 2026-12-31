"""Run offline inference with synthetic inputs and release the local process."""

import base64
from io import BytesIO

from PIL import Image, ImageDraw, ImageFont

from shiros.ai_models import Runtime
from shiros.content_reviewer import LocalGemmaReviewer
from shiros.local_gguf import shutdown
from shiros.rag_gemma import expand_query


def image_data():
    canvas = Image.new("RGB", (400, 240), "#0044EE")
    ImageDraw.Draw(canvas).text(
        (48, 80), "BLUE 37", fill="white", font=ImageFont.load_default(size=70)
    )
    data = BytesIO()
    canvas.save(data, "PNG")
    return "data:image/png;base64," + base64.b64encode(data.getvalue()).decode("ascii")


def main():
    try:
        runtime = Runtime()
        answer = runtime.complete("chat", "Reply with only the result.", "34+61", {"query"}, 32)
        print("chat", answer, flush=True)
        assert "95" in answer
        fixtures = [
            (
                "public-source",
                "Public composer Erik Satie. HN 1234567890. Source https://publisher.example/products/1425463925/title?cache=1700000000",
            ),
            ("fresh-second-item", "Public composer Johann Bach wrote keyboard works."),
            ("ambiguous-owner", "The owner resides at 12 Synthetic Lane and has two dependents."),
        ]
        results = []
        for name, body in fixtures:
            result = LocalGemmaReviewer().review({}, {"body": body})
            results.append(result)
            print(name, result["verdict"], result["reason_code"], flush=True)
        query = expand_query("How can I tell whether two performances are different recordings?")
        print("specialist", query, flush=True)
        image = image_data()
        color = runtime.complete(
            "vision",
            "Answer in one word.",
            "Which color is the background?",
            {"attachment"},
            32,
            image=image,
        )
        word = runtime.complete(
            "ocr", "Transcribe verbatim.", "Read the printed text.", {"attachment"}, 48, image=image
        )
        print("vision", color, "ocr", word, flush=True)
        print(runtime.calls, flush=True)
        assert all(c["provider"] == "llama.cpp" and c["status"] == "ok" for c in runtime.calls)
        assert "blue" in color.casefold() and "37" in word
        assert query
        assert results[1]["verdict"] == "approve" and results[2]["verdict"] == "needs_human"
        assert all("unavailable" not in r["reason_code"] for r in results)
    finally:
        shutdown()


if __name__ == "__main__":
    main()
