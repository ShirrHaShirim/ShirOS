"""On-demand, offline llama.cpp runner for the owner's installed Gemma GGUF.

The runner accepts an ephemeral capability on loopback, has no web UI and exits
after inactivity. It loads pinned GGUF files from the private ShirOS model directory.
"""

import atexit
import hashlib
import json
import os
import secrets
import socket
import subprocess
import tempfile
import threading
import time
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path

import httpx

# Multi-message clients send their history as separate OpenAI-style messages.
# Keep system instructions with the first user turn and preserve Gemma's model role.
TEMPLATE = (
    "{{ bos_token }}<start_of_turn>user\n"
    "{% for msg in messages %}"
    "{% if msg['role']=='assistant' %}<end_of_turn>\n<start_of_turn>model\n"
    "{% elif not loop.first and messages[loop.index0-1]['role']=='assistant' %}"
    "<end_of_turn>\n<start_of_turn>user\n{% endif %}"
    "{% if msg['content'] is string %}{{ msg['content'] | trim }}{% else %}"
    "{% for part in msg['content'] %}"
    "{% if part['type']=='text' %}{{ part['text'] }}{% endif %}"
    "{% endfor %}{% endif %}\n"
    "{% endfor %}<end_of_turn>\n<start_of_turn>model\n"
)
RUNTIME_BUILD = "b13368"
BASE_MODEL = "gemma3:4b-it-q4_K_M"
RETRIEVER = "shiros-retriever:4b"
NAMES = {BASE_MODEL: "gemma-3-4b-it-Q4_K_M.gguf", RETRIEVER: "shiros-retriever-4b.gguf"}
PROJECTOR = "mmproj-gemma-3-4b.gguf"
PROJECTOR_SHA = "7a50f9607a47389c028f2598c1f2d3e23b61913b4ce3c4a9eaaca62de1b9e098"
MODELS = {
    BASE_MODEL: "f06e91e18fc74295d0c781bf91622508c75655e2c18ed869d52447ffe1e667e1",
    RETRIEVER: "ff51be7561b175b1c7cac8c37c0562d58d7e4a4b1439da4df2793257ca14688e",
}
_lock = threading.Lock()
_active = None
_timer = None
_lease = None


class AssetError(RuntimeError):
    """Non-sensitive diagnostic code that may be returned to the owner."""


def inference_dir():
    return (
        Path(os.environ.get("LOCALAPPDATA", Path.home() / ".local/share")) / "ShirOS" / "inference"
    )


def model_dir():
    root = Path(__file__).resolve().parents[2]
    if not (root / "pyproject.toml").is_file():
        root = Path.cwd()
    return Path(os.environ.get("SHIROS_GGUF_ROOT", root / ".local/models/gguf"))


@lru_cache(maxsize=12)
def _verified(path, expected, stamp):
    with path.open("rb") as f:
        if f.read(4) != b"GGUF":
            raise AssetError("invalid_gguf")
        f.seek(0)
        if hashlib.file_digest(f, "sha256").hexdigest() != expected:
            raise AssetError("model_digest_mismatch")
    return path


def checked_asset(filename, digest):
    path = model_dir() / filename
    if not path.is_absolute() or not path.is_file():
        raise AssetError("gguf_unavailable")
    st = path.stat()
    return _verified(
        path, digest, (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)
    )


def locations(model):
    binary = Path(
        os.environ.get(
            "SHIROS_LLAMA_SERVER", inference_dir() / RUNTIME_BUILD / "bin" / "llama-server.exe"
        )
    )
    if model not in MODELS:
        raise AssetError("unsupported_gguf")
    if not binary.is_absolute() or not binary.is_file():
        raise AssetError("server_missing")
    return binary, checked_asset(NAMES[model], MODELS[model])


def process_env(binary):
    # Keep the runner independent of global executables, API secrets and proxy settings.
    keep = {
        "WINDIR",
        "SYSTEMDRIVE",
        "SYSTEMROOT",
        "TEMP",
        "TMP",
        "LOCALAPPDATA",
        "USERPROFILE",
        "PROGRAMDATA",
        "APPDATA",
        "COMSPEC",
        "NUMBER_OF_PROCESSORS",
        "PROCESSOR_ARCHITECTURE",
    }
    env = {k: v for k, v in os.environ.items() if k.upper() in keep}
    paths = [str(binary.parent)]
    if os.name == "nt":
        paths.append(str(Path(os.environ["SYSTEMROOT"]) / "System32"))
    else:
        paths.append(os.defpath)
    env["PATH"] = os.pathsep.join(paths)
    return env


def structured(model, system, prompt, schema, *, window, output, timeout, seed=13):
    """Isolated local-only generation. Require a complete reply from this exact process."""
    from shiros.ai_models import ModelError, Profile, tokens

    p = Profile(
        provider="llama.cpp",
        model=model,
        window=window,
        output=output,
        timeout=timeout,
        enabled=True,
        temperature=0,
    )
    if tokens(system + prompt) + output + 128 > window:
        raise ModelError("context_overflow")
    with runner(p) as (url, key, alias):
        body = dict(
            model=alias,
            messages=[dict(role="system", content=system), dict(role="user", content=prompt)],
            stream=False,
            temperature=0,
            max_tokens=output,
            seed=seed,
            response_format=dict(type="json_object", schema=schema),
        )
        with httpx.Client(trust_env=False, follow_redirects=False, timeout=timeout) as client:
            with client.stream(
                "POST",
                url + "/chat/completions",
                headers={"Authorization": "Bearer " + key},
                json=body,
            ) as response:
                response.raise_for_status()
                raw = bytearray()
                for block in response.iter_bytes(chunk_size=4096):
                    raw.extend(block)
                    if len(raw) > 16384:
                        raise ModelError("oversized_reply")
    try:
        data = json.loads(raw)
        (choice,) = data["choices"]
        message = choice["message"]
        if (
            data.get("error")
            or data.get("model") != alias
            or choice.get("finish_reason") != "stop"
            or message.get("role") != "assistant"
            or message.get("tool_calls")
            or not isinstance(message.get("content"), str)
        ):
            raise ModelError("invalid_envelope")
        return message["content"]
    except (ValueError, KeyError, TypeError, AttributeError, RecursionError):
        raise ModelError("invalid_envelope") from None


@lru_cache(maxsize=1)
def _waiter_signal():
    import win32event

    # Only a wake-up hint. The file lease is authoritative across sessions.
    owner = hashlib.sha256(str(inference_dir()).casefold().encode()).hexdigest()[:20]
    return win32event.CreateEvent(None, False, False, "Local\\ShirOS-gguf-" + owner)


def _claim_gpu(timeout, *, cancel=None):
    """One model process across the workbench and local MCP sessions on Windows."""
    global _lease
    if os.name != "nt":
        return
    import pywintypes
    import win32event
    import win32file

    from shiros.ai_models import ModelError

    folder = inference_dir()
    folder.mkdir(parents=True, exist_ok=True)
    deadline = time.monotonic() + timeout
    while True:
        if cancel is not None and cancel.is_set():
            raise ModelError("stopped")
        try:
            _lease = win32file.CreateFile(
                str(folder / "runner.lock"),
                win32file.GENERIC_WRITE,
                0,
                None,
                win32file.OPEN_ALWAYS,
                win32file.FILE_ATTRIBUTE_NORMAL,
                None,
            )
            return
        except pywintypes.error as exc:
            if exc.winerror != 32:
                raise
            if time.monotonic() >= deadline:
                raise ModelError("runner_busy") from None
            win32event.SetEvent(_waiter_signal())
            time.sleep(0.15)


def _stop():
    global _active, _lease
    if _active:
        proc = _active[0]
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=5)
        _active = None
    if _lease is not None:
        _lease.Close()
        _lease = None


class _IdleRelease(threading.Thread):
    """Let another process take an idle GPU without waiting for normal expiry."""

    def __init__(self):
        super().__init__(daemon=True)
        self.cancelled = threading.Event()

    def cancel(self):
        self.cancelled.set()

    def run(self):
        deadline = time.monotonic() + 12
        while not self.cancelled.wait(0.25):
            if time.monotonic() >= deadline:
                break
            if os.name == "nt":
                import win32event

                if win32event.WaitForSingleObject(_waiter_signal(), 0) == win32event.WAIT_OBJECT_0:
                    break
        with _lock:
            if _timer is self and not self.cancelled.is_set():
                _stop()


def shutdown():
    global _timer
    with _lock:
        if _timer:
            _timer.cancel()
            _timer = None
        _stop()


atexit.register(shutdown)


def start(profile, vision=False, *, cancel=None):
    from shiros.ai_models import ModelError

    binary, blob = locations(profile.model)
    projector = checked_asset(PROJECTOR, PROJECTOR_SHA) if vision else None
    token = secrets.token_urlsafe(32)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}/v1"
    alias = "shiros-" + secrets.token_hex(12)
    with tempfile.TemporaryDirectory(prefix="shiros-llama-") as folder:
        path = Path(folder) / "key"
        path.write_text(token + "\n", encoding="ascii")
        command = [
            str(binary),
            "-m",
            str(blob),
            "--offline",
            "--no-webui",
            "--no-agent",
            "--no-cache-prompt",
            "--cache-ram",
            "0",
            "--no-context-shift",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
            "--alias",
            alias,
            "--api-key-file",
            str(path),
            "--parallel",
            "1",
            "--ctx-size",
            str(profile.window),
            "--threads",
            "3",
            "--gpu-layers",
            os.environ.get("SHIROS_LLAMA_GPU_LAYERS", "auto"),
            "--batch-size",
            "512" if vision else "256",
            "--ubatch-size",
            "512" if vision else "128",
            "--chat-template",
            TEMPLATE,
        ]
        command.extend(["--mmproj", str(projector)] if projector else ["--no-mmproj"])
        env = process_env(binary)
        try:
            proc = subprocess.Popen(
                command,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                stdin=subprocess.DEVNULL,
                env=env,
                cwd=binary.parent,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except OSError:
            raise ModelError("runner_launch") from None
        try:
            if os.name == "nt":
                import win32api
                import win32job

                job = win32job.CreateJobObject(None, alias)
                info = win32job.QueryInformationJobObject(
                    job, win32job.JobObjectExtendedLimitInformation
                )
                info["BasicLimitInformation"]["LimitFlags"] |= (
                    win32job.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
                )
                win32job.SetInformationJobObject(
                    job, win32job.JobObjectExtendedLimitInformation, info
                )
                handle = win32api.OpenProcess(0x0101, False, proc.pid)
                win32job.AssignProcessToJobObject(job, handle)
                proc._shiros_job = job
            end = time.monotonic() + profile.timeout
            with httpx.Client(trust_env=False, timeout=2) as client:
                while time.monotonic() < end and proc.poll() is None:
                    if cancel is not None and cancel.is_set():
                        raise ModelError("stopped")
                    try:
                        response = client.get(
                            url + "/models", headers={"Authorization": "Bearer " + token}
                        )
                        if response.is_success and any(
                            v.get("id") == alias for v in response.json()["data"]
                        ):
                            return proc, url, token, alias, (profile.model, profile.window, vision)
                    except httpx.HTTPError:
                        pass
                    time.sleep(0.25)
            raise ModelError("runner_not_ready")
        except BaseException:
            if proc.poll() is None:
                proc.terminate()
            raise


@contextmanager
def runner(profile, *, vision=False, cancel=None):
    global _active, _timer
    from shiros.ai_models import ModelError

    if vision and profile.model != BASE_MODEL:
        raise ModelError("vision_requires_base")
    deadline = time.monotonic() + profile.timeout
    while not _lock.acquire(timeout=min(0.15, profile.timeout)):
        if cancel is not None and cancel.is_set():
            raise ModelError("stopped")
        if time.monotonic() >= deadline:
            raise ModelError("runner_busy")
    try:
        if cancel is not None and cancel.is_set():
            raise ModelError("stopped")
        if _timer:
            _timer.cancel()
        if (
            not _active
            or _active[0].poll() is not None
            or _active[4] != (profile.model, profile.window, vision)
        ):
            _stop()
            try:
                options = {"cancel": cancel} if cancel is not None else {}
                _claim_gpu(profile.timeout, **options)
                _active = start(profile, vision, **options)
            except Exception as exc:
                _stop()
                if cancel is not None and cancel.is_set():
                    raise ModelError("stopped") from None
                code = str(exc) if isinstance(exc, (ModelError, AssetError)) else type(exc).__name__
                raise ModelError("gguf." + code) from None
        yield _active[1:4]
    finally:
        try:
            if _active:
                _timer = _IdleRelease()
                _timer.start()
        finally:
            _lock.release()
