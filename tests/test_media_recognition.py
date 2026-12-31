"""Search attachments. All provider requests go to in-process fixture transports."""

import base64
import io
import json
import os
import wave
from unittest.mock import MagicMock
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont
from PIL.PngImagePlugin import PngInfo

from shiros import media_recognition as media
from shiros.ai_models import ModelError, Profile, Runtime, Settings
from shiros.apps.media_recognition import mount

OPTIONS = "/ui-api/recognition/options"
EXTRACT = "/ui-api/recognition/extract"


def _data(raw):
    return "data:application/octet-stream;base64," + base64.b64encode(raw).decode("ascii")


def _png():
    out = io.BytesIO()
    metadata = PngInfo()
    metadata.add_text("Notes", "excluded metadata")
    Image.new("RGB", (50, 50), "blue").save(out, "PNG", pnginfo=metadata)
    return out.getvalue()


def _wav(frames=b"\x00\x00" * 320):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(16000)
        audio.writeframes(frames)
    return buf.getvalue()


def _configured():
    settings = Settings()
    settings.profiles["external"] = Profile(
        provider="compatible",
        enabled=True,
        model="mock",
        base="https://fixture.invalid/v1",
        key_env="SHIROS_AI_MEDIA_FIXTURE",
        allow={"attachment"},
        fallback="GGUF",
    )
    settings.roles.update(ocr="external", vision="external", transcription="external")
    return settings


def _client(settings, guard=None, actor=None):
    actor, scope = actor or uuid4(), uuid4()
    engine = MagicMock()
    scalar = engine.connect.return_value.__enter__.return_value.scalar

    def read(statement, params):
        assert params == {"actor": actor, "scope": scope}
        assert "scope_id=:scope AND actor_id=:actor" in str(statement)
        return settings.model_dump(mode="json")

    scalar.side_effect = read
    app = FastAPI()
    mount(app, engine, MagicMock(), scope, guard or (lambda: actor))
    return TestClient(app)


@pytest.fixture
def fixture(monkeypatch):
    monkeypatch.setattr(media, "_windows_models", lambda: {"ocr": "zh-Hans", "speech": "zh-CN"})
    monkeypatch.setattr(media, "_vision_profile", lambda s, role: None)
    monkeypatch.setenv("SHIROS_AI_MEDIA_FIXTURE", "fixture-only")
    monkeypatch.setattr(
        httpx.HTTPTransport, "handle_request", lambda *a, **kw: pytest.fail("unexpected HTTP")
    )
    return _configured()


def _mock(monkeypatch, respond):
    real = httpx.Client
    monkeypatch.setattr(
        httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(respond), **kw)
    )


def test_document_and_offline_modes_never_use_assigned_api(fixture, monkeypatch):
    client = _client(fixture)
    state = client.post(OPTIONS, json={}).json()
    assert state["local"] == {"ocr": True, "vision": False, "transcription": True}
    assert state["api"]["ocr"] and "fixture.invalid" in state["engines"]["api"]["ocr"]
    assert "fixture-only" not in str(state) and "SHIROS_AI_MEDIA" not in str(state)
    assert "fixture.invalid/v1" not in str(state)
    doc = dict(filename="doc.md", upload=_data("说明\n正文".encode()), role="document")
    assert client.post(EXTRACT, json=doc).json()["text"] == "说明\n正文"
    monkeypatch.setattr(media, "_windows", lambda *a, **kw: "中 文 Music 123")
    img = dict(filename="img.png", upload=_data(_png()), role="ocr")
    assert client.post(EXTRACT, json=img).json()["text"] == "中文 Music 123"
    audio = dict(filename="voice.wav", upload=_data(_wav()), role="transcription")
    assert client.post(EXTRACT, json=audio).json()["text"] == "中 文 Music 123"
    r = client.post(EXTRACT, json={**img, "role": "vision"})
    assert r.status_code == 503 and r.json()["error"] == "local.unavailable"


def test_remote_requires_current_settings_explicit_consent_and_attachment_grant(fixture):
    client = _client(fixture)
    payload = dict(mode="api", filename="voice.wav", role="transcription", upload=_data(_wav()))
    assert client.post(EXTRACT, json=payload).status_code == 409
    payload["settings_revision"] = client.post(OPTIONS, json={}).json()["settings_revision"]
    assert client.post(EXTRACT, json=payload).status_code == 403
    assert client.post(EXTRACT, json={**payload, "consent": 1}).status_code == 400
    payload["consent"] = True
    fixture.profiles["external"].allow = {"query"}
    assert client.post(EXTRACT, json=payload).status_code == 409
    state = client.post(OPTIONS, json={}).json()
    assert not any(state["api"].values())
    payload["settings_revision"] = state["settings_revision"]
    assert client.post(EXTRACT, json=payload).status_code == 403


def test_mock_transcription_endpoint_receives_only_audio_and_model(fixture, monkeypatch):
    client = _client(fixture)
    raw = _wav()
    calls = []

    def respond(req):
        calls.append(req)
        assert str(req.url) == "https://fixture.invalid/v1/audio/transcriptions"
        assert req.headers["authorization"] == "Bearer fixture-only"
        assert req.headers["content-type"].startswith("multipart/form-data;")
        assert b'name="file"; filename="audio.wav"' in req.content
        assert b'name="model"\r\n\r\nmock' in req.content
        assert raw in req.content and b"private-name" not in req.content
        return httpx.Response(200, json={"text": "语音转写样本"})

    _mock(monkeypatch, respond)
    payload = dict(
        mode="api",
        consent=True,
        role="transcription",
        filename="private-name.wav",
        upload=_data(raw),
        settings_revision=client.post(OPTIONS, json={}).json()["settings_revision"],
    )
    response = client.post(EXTRACT, json=payload)
    assert len(calls) == 1 and response.json()["text"] == "语音转写样本"
    assert "fixture-only" not in response.text


def test_mock_image_strips_metadata_and_disables_fallback(fixture, monkeypatch):
    client = _client(fixture)
    calls = []

    def respond(req):
        calls.append(req)
        assert str(req.url) == "https://fixture.invalid/v1/chat/completions"
        user = json.loads(req.content)["messages"][-1]["content"]
        url = user[1]["image_url"]["url"]
        assert url.startswith("data:image/png;base64,")
        assert b"excluded metadata" not in base64.b64decode(url.partition(",")[2])
        return httpx.Response(500, text="fixture-only")

    _mock(monkeypatch, respond)
    monkeypatch.setattr(media.local_gguf, "runner", lambda *a, **kw: pytest.fail("fallback"))
    payload = dict(
        mode="api",
        role="ocr",
        consent=True,
        filename="test.png",
        upload=_data(_png()),
        settings_revision=client.post(OPTIONS, json={}).json()["settings_revision"],
    )
    r = client.post(EXTRACT, json=payload)
    assert len(calls) == 1 and r.status_code == 502
    assert "fixture-only" not in r.text


def test_untrusted_input_and_identity_checks(fixture):
    denied = _client(fixture, guard=MagicMock(side_effect=PermissionError()))
    assert denied.post(OPTIONS, json={}).status_code == 403
    client = _client(fixture)
    for role, filename in [("ocr", "a.jpg"), ("transcription", "a.wav"), ("document", "a.zip")]:
        payload = dict(role=role, filename=filename, upload=_data(b"not media"))
        res = client.post(EXTRACT, json=payload)
        assert res.status_code == 400 and payload["upload"] not in res.text
    payload = dict(role="document", filename="a.txt", upload=_data(b"local test"))
    for extra in ({"scope": "override"}, {"actor": "override"}, {"base": "https://other.invalid"}):
        res = client.post(EXTRACT, json={**payload, **extra})
        assert res.status_code == 400 and payload["upload"] not in res.text
    actor = uuid4()
    client = _client(fixture, guard=MagicMock(side_effect=[actor, uuid4()]), actor=actor)
    assert client.post(EXTRACT, json=payload).status_code == 403


def test_transcription_is_not_a_chat_role(fixture):
    with pytest.raises(ModelError, match="requires_audio"):
        Runtime(fixture).complete("transcription", "s", "q", {"query"})
    with pytest.raises(ValueError, match="unsupported transcription provider"):
        Settings(roles={"chat": "GGUF", "transcription": "GGUF"})


def test_document_limits_and_partial_results(fixture, monkeypatch):
    client = _client(fixture)
    payload = dict(role="document", filename="a.docx", upload=_data(b"not a zip"))
    assert client.post(EXTRACT, json=payload).json()["error"] == "document.invalid"
    payload.update(filename="a.md", upload=_data(b"x" * (media.MAX_TEXT + 1)))
    result = client.post(EXTRACT, json=payload).json()
    assert len(result["text"]) == media.MAX_TEXT and len(result["warnings"]) == 1
    monkeypatch.setattr(media, "MAX_BYTES", 5)
    assert client.post(EXTRACT, json=payload).status_code == 413
    payload["upload"] = "data:text/plain;base64,?invalid"
    assert client.post(EXTRACT, json=payload).json()["error"] == "file.invalid"


def test_no_implicit_api_when_local_model_fails(fixture, monkeypatch):
    local = fixture.profiles["GGUF"].model_copy(update={"fallback": "external"})
    monkeypatch.setattr(media, "_vision_profile", lambda s, role: local)

    def fail_local(self, profile, *a, **kw):
        assert profile.provider == "llama.cpp" and profile.fallback == ""
        raise ModelError("unavailable")

    monkeypatch.setattr(Runtime, "_request", fail_local)
    payload = dict(role="vision", filename="photo.png", upload=_data(_png()))
    res = _client(fixture).post(EXTRACT, json=payload)
    assert res.status_code == 502 and res.json()["error"] == "model.failed"
    assert local.fallback == "external"


@pytest.mark.skipif(
    os.getenv("SHIROS_TEST_WINDOWS_MEDIA") != "1" or os.name != "nt",
    reason="opt-in Windows OCR and zh-CN offline speech synthesis/recognition",
)
def test_windows_models_read_real_in_memory_inputs():
    image = Image.new("RGB", (1050, 190), "white")
    font = ImageFont.truetype("arial.ttf", 76)
    ImageDraw.Draw(image).text((40, 30), "SHIROS SEARCH 1926", font=font, fill="black")
    buf = io.BytesIO()
    image.save(buf, "PNG")
    image_item = media.Attachment(role="ocr", filename="sample.png", upload=_data(buf.getvalue()))
    assert "1926" in media.recognize(image_item, Settings())["text"]
    audio = media._windows("""
        Add-Type -AssemblyName System.Speech
        $s = [System.Speech.Synthesis.SpeechSynthesizer]::new()
        $s.SelectVoice('Microsoft Huihui Desktop')
        $m = [System.IO.MemoryStream]::new()
        $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,16,1)
        $s.SetOutputToAudioStream($m,$format)
        $s.Speak('今天天气很好。我们一起去公园。')
        $s.SetOutputToNull()
        [Convert]::ToBase64String($m.ToArray())
    """)
    audio_item = media.Attachment(
        role="transcription", filename="sample.wav", upload=_data(_wav(base64.b64decode(audio)))
    )
    result = media.recognize(audio_item, Settings())
    assert "天气" in result["text"] and "公园" in result["text"]
