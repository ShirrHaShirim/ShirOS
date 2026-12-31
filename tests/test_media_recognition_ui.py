"""Exercise the recognition dialog in Edge. Requests stay in the route fixture."""

import base64
import io
import wave
from pathlib import Path
from urllib.parse import urlsplit

import pytest

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)
PHOTO = {"name": "图.png", "mimeType": "image/png", "buffer": PNG}


@pytest.fixture
def recognition():
    calls, errors = [], []
    tasks = ["ocr", "vision", "transcription"]
    options = {
        "local": dict.fromkeys(tasks, True),
        "api": dict.fromkeys(tasks, True),
        "engines": {
            "local": dict.fromkeys(tasks, "Local"),
            "api": dict.fromkeys(tasks, "api.test"),
        },
        "settings_revision": "r1",
        "max_bytes": 12 * 1024 * 1024,
    }

    def serve(route):
        path = urlsplit(route.request.url).path
        if path == "/":
            return route.fulfill(path=WEB / "index.html")
        if path.startswith("/assets/"):
            file = WEB / Path(path).name
            if file.suffix == ".css" or file.name in {
                "theme.js",
                "i18n.js",
                "folio-select.js",
                "api-settings.js",
                "media-recognition.js",
            }:
                return route.fulfill(path=file)
            return route.fulfill(body="", content_type="text/javascript")
        if path == "/ui-api/recognition/options":
            assert route.request.post_data_json == {}
            return route.fulfill(json=options)
        if path == "/ui-api/recognition/extract":
            data = route.request.post_data_json
            calls.append(data)
            if data["mode"] == "api" and data["settings_revision"] != options["settings_revision"]:
                return route.fulfill(status=409, json={"error": "settings.changed"})
            return route.fulfill(
                json={"text": "<img onerror=bad()>文字", "engine": "Test", "warnings": ["校对"]}
            )
        return route.abort()

    with playwright.sync_playwright() as driver:
        browser = driver.chromium.launch(
            channel="msedge", headless=True, args=["--use-fake-device-for-media-stream"]
        )
        page = browser.new_page(permissions=["microphone"])
        page.set_default_timeout(5000)
        page.route("**/*", serve)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto("http://127.0.0.1:39999")
        page.evaluate("""() => {
            window.inserted = [];
            window.recognize = file => ShirosMedia.open({file, onText:text=>inserted.push(text)});
        }""")
        yield page, calls, options
        browser.close()
        assert not errors


def test_local_image_review_and_edit(recognition):
    page, calls, _ = recognition
    page.evaluate("recognize()")
    page.locator(".media-pick input").set_input_files(PHOTO)
    page.locator(".media-preview img").wait_for()
    assert page.locator(".media-mode").input_value() == "local"
    assert not calls
    page.locator(".media-run").click()
    text = page.get_by_label("核对并编辑文字")
    text.wait_for()
    assert text.input_value() == "<img onerror=bad()>文字"
    assert calls == [
        {
            "filename": PHOTO["name"],
            "mode": "local",
            "role": "ocr",
            "upload": "data:image/png;base64," + base64.b64encode(PNG).decode(),
        }
    ]
    assert not page.evaluate("inserted")
    assert "校对" in page.locator(".media-status").inner_text()
    text.fill("  ")
    assert page.locator(".media-insert").is_disabled()
    text.fill("修改后的文字")
    page.locator(".media-insert").click()
    assert page.evaluate("inserted") == ["修改后的文字"]
    page.locator(".media-recognition").wait_for(state="detached")


def test_api_consent_is_specific_to_file_task_and_revision(recognition):
    page, calls, options = recognition
    page.set_viewport_size({"width": 320, "height": 568})
    page.evaluate("ShirosI18n.setLocale('en');recognize()")
    picker = page.locator(".media-pick input")
    picker.set_input_files(PHOTO)
    run = page.locator(".media-run")
    consent = page.get_by_role("checkbox", name="api.test")
    page.get_by_label("Run with").select_option("api")
    assert run.is_disabled()
    consent.check()
    page.get_by_label("Task").select_option("vision")
    assert not consent.is_checked() and run.is_disabled()
    consent.check()
    picker.set_input_files({**PHOTO, "name": "long" * 40 + ".png"})
    assert page.locator(".media-mode").input_value() == "local"
    page.get_by_label("Run with").select_option("api")
    page.get_by_label("Task").select_option("vision")
    assert not consent.is_checked() and not calls
    assert page.locator(".media-recognition .ai-sheet-main").evaluate(
        "e=>e.scrollWidth<=e.clientWidth"
    )
    consent.check()
    options["settings_revision"] = "r2"
    run.click()
    page.get_by_text("Recognition settings changed.", exact=False).wait_for()
    assert not consent.is_checked() and run.is_disabled()
    assert len(calls) == 1 and calls[0]["settings_revision"] == "r1"
    consent.check()
    run.click()
    page.get_by_label("Review and edit text").wait_for()
    assert calls[-1]["consent"] is True and calls[-1]["settings_revision"] == "r2"
    assert calls[-1]["mode"] == "api" and calls[-1]["role"] == "vision"
    page.keyboard.press("Escape")
    assert not page.evaluate("inserted")


def test_direct_document_and_unsupported_file(recognition):
    page, calls, _ = recognition
    page.evaluate("recognize(new File(['doc'], 'local.md', {type:'text/plain'}))")
    page.get_by_text("local.md").wait_for()
    assert page.locator(".media-mode").is_disabled()
    page.locator(".media-run").click()
    page.locator(".media-insert").wait_for()
    assert calls[0]["role"] == "document" and calls[0]["mode"] == "local"
    page.keyboard.press("Escape")
    page.locator(".media-recognition").wait_for(state="detached")
    page.evaluate("recognize(new File(['script'], 'unknown.exe'))")
    page.get_by_text("不支持这种文件格式", exact=False).wait_for()
    assert len(calls) == 1 and not page.evaluate("inserted")


def test_paste_drop_remove_and_unavailable_api(recognition):
    page, calls, options = recognition
    options["api"]["ocr"] = False
    page.evaluate("recognize()")
    page.evaluate("""() => {
        const target=document.querySelector('.media-recognition');
        const data=new DataTransfer();
        data.items.add(new File(['img'],'capture.png',{type:'image/png'}));
        target.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data}));
    }""")
    page.get_by_text("capture.png").wait_for()
    page.locator(".media-mode").select_option("api")
    page.get_by_text("分配对应角色", exact=False).wait_for()
    assert page.locator(".media-run").is_disabled()
    assert not page.locator(".media-consent").is_visible()
    page.get_by_role("button", name="移除附件").click()
    assert page.locator(".media-record").is_visible()
    page.evaluate("""() => {
        const data=new DataTransfer();
        data.items.add(new File(['text'],'dropped.txt',{type:'text/plain'}));
        document.querySelector('.media-recognition').dispatchEvent(
            new DragEvent('drop',{dataTransfer:data}));
    }""")
    page.get_by_text("dropped.txt").wait_for()
    assert page.locator(".media-mode").input_value() == "local"
    page.get_by_role("button", name="取消").click()
    assert not calls and not page.evaluate("inserted")


def test_recording_uses_local_pcm_and_stops_microphone(recognition):
    page, calls, _ = recognition
    page.evaluate("""() => {
        const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia=async opts=>window.stream=await capture(opts);
        recognize();
    }""")
    page.get_by_role("button", name="开始录音").click()
    page.get_by_text("录音中 · 00:01", exact=False).wait_for()
    page.get_by_role("button", name="停止录音").click()
    page.locator(".media-preview audio").wait_for()
    assert page.evaluate("stream.getTracks().every(t=>t.readyState==='ended')")
    assert not calls
    page.locator(".media-run").click()
    page.locator(".media-insert").wait_for()
    data = calls[0]
    assert data["mode"] == "local" and data["role"] == "transcription"
    assert data["filename"].endswith(".wav")
    with wave.open(io.BytesIO(base64.b64decode(data["upload"].split(",")[1]))) as audio:
        assert audio.getparams()[:3] == (1, 2, 16000) and audio.getnframes() > 0
    page.keyboard.press("Escape")
    page.locator(".media-recognition").wait_for(state="detached")
    page.evaluate("recognize()")
    page.locator(".media-record").click()
    page.get_by_text("录音中", exact=False).wait_for()
    page.keyboard.press("Escape")
    page.wait_for_function("stream.getTracks().every(t=>t.readyState==='ended')")
    assert len(calls) == 1 and not page.evaluate("inserted")
