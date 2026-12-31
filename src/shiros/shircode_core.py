"""ShirCode 0.1 headless runtime. Two private pipes, no network listener or CLI discovery."""

from __future__ import annotations

import hashlib
import json
import os
import queue
import subprocess
import tempfile
import threading
import time
from functools import lru_cache
from pathlib import Path

from shiros.ai_models import ModelError

VERSION = "0.1.0"
UPSTREAM = "cc50b778eb1dfb909b667af0d08d26ba88e8e529"
ROOT = Path(__file__).resolve().parents[2] / "engine" / "shircode" / "dist"
IDENTITY = dict(name="ShirCode", version=VERSION, protocol=1, upstream=UPSTREAM)
LIMIT = 14_000_000


@lru_cache(maxsize=4)
def _matches(path, size, modified, expected):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest() == expected


def executable():
    # Deliberately ignore PATH, the system OpenCode installation and its environment.
    path = ROOT / ("ShirCode.exe" if os.name == "nt" else "ShirCode")
    try:
        stat = path.stat()
        expected = (ROOT / "ShirCode.sha256").read_text("ascii").strip().lower()
        if path.is_file() and _matches(path, stat.st_size, stat.st_mtime_ns, expected):
            return path
    except (OSError, ValueError):
        pass
    return None


def process_env(root):
    env = {k: v for k, v in os.environ.items() if k.upper() in {"SYSTEMROOT", "WINDIR"}}
    for name in ("TEMP", "TMP", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA"):
        env[name] = str(root)
    return env


def _read(stdout, inbox):
    try:
        while record := stdout.readline(LIMIT + 1):
            if len(record) > LIMIT or not record.endswith(b"\n"):
                break
            inbox.put(record)
    except (OSError, ValueError):
        pass
    finally:
        inbox.put(None)


def receive(inbox, timeout, stop):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if stop and stop.is_set():
            raise ModelError("stopped")
        try:
            data = inbox.get(timeout=0.2)
        except queue.Empty:
            continue
        if not data:
            raise ModelError("shircode_incomplete")
        try:
            value = json.loads(data)
        except (ValueError, TypeError):
            raise ModelError("shircode_protocol") from None
        if not isinstance(value, dict):
            raise ModelError("shircode_protocol")
        return value
    raise ModelError("shircode_timeout")


def validate(tool, args, request, count, allowed):
    # Neither model output nor a child process may enlarge the initial grant.
    if not isinstance(args, dict) or not isinstance(tool, str) or tool not in allowed:
        raise ModelError("shircode_denied")
    count[tool] = count.get(tool, 0) + 1
    if count[tool] > (2 if tool == "search" else 1):
        raise ModelError("shircode_budget")
    if tool == "search":
        query = args.get("query")
        if (
            set(args) != {"query"}
            or not request.get("evidence")
            or not isinstance(query, str)
            or not query.strip()
            or (count[tool] == 1 and query != request["query"])
            or (count[tool] == 2 and len(query) > 180)
        ):
            raise ModelError("shircode_denied")
    elif tool == "read":
        if (
            not request.get("evidence")
            or set(args) != {"index"}
            or type(args["index"]) is not int
            or not 1 <= args["index"] <= 12
        ):
            raise ModelError("shircode_denied")
    elif args or (tool == "workspace" and not request.get("workspace")):
        raise ModelError("shircode_denied")


def dispatch(request, handlers, stop=None):
    """Handlers are generators returning a public tool result. Stream model text in parallel."""
    program = executable()
    if program is None:
        raise ModelError("shircode_missing")
    if stop and stop.is_set():
        raise ModelError("stopped")
    with tempfile.TemporaryDirectory(prefix="shircode-") as tmp:
        inbox = queue.SimpleQueue()
        try:
            child = subprocess.Popen(
                [str(program), "--stdio"],
                cwd=tmp,
                env=process_env(tmp),
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except OSError:
            raise ModelError("shircode_start_failed") from None
        reader = threading.Thread(target=_read, args=(child.stdout, inbox), daemon=True)
        reader.start()

        def send(value):
            data = json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf8")
            if len(data) > LIMIT:
                raise ModelError("shircode_frame")
            try:
                child.stdin.write(data + b"\n")
                child.stdin.flush()
            except OSError:
                raise ModelError("shircode_incomplete") from None

        try:
            if receive(inbox, 15, stop) != {"event": "ready", **IDENTITY}:
                raise ModelError("shircode_identity")
            send(request)
            count = {}
            final = None
            for number in range(1, request.get("budget", 8) + 2):
                item = receive(inbox, 10, stop)
                if item.get("event") == "done":
                    if not final or item.get("text") != final:
                        raise ModelError("shircode_receipt")
                    try:
                        if child.wait(5):
                            raise ModelError("shircode_exit")
                    except subprocess.TimeoutExpired:
                        raise ModelError("shircode_timeout") from None
                    yield dict(done=True, text=final, mode=item["mode"], agents=item["agents"])
                    return
                if item.get("event") != "step" or item.get("seq") != number:
                    raise ModelError("shircode_protocol")
                frame = receive(inbox, 10, stop)
                if frame.get("event") != "call" or frame.get("id") != number:
                    raise ModelError("shircode_protocol")
                if number > request.get("budget", 8):
                    raise ModelError("shircode_budget")
                tool, args = frame.get("tool"), frame.get("args")
                validate(tool, args, request, count, handlers)
                yield dict(step=item["step"], agent=item["agent"])
                if stop and stop.is_set():
                    raise ModelError("stopped")
                result = yield from handlers[tool](args)
                if stop and stop.is_set():
                    raise ModelError("stopped")
                if not isinstance(result, str):
                    raise ModelError("shircode_result")
                if tool in {"generate", "final", "plan"}:
                    final = result
                send({"id": number, "result": result})
            raise ModelError("shircode_budget")
        finally:
            if child.poll() is None:
                child.kill()
            child.wait()
            reader.join(2)
            for stream in (child.stdin, child.stdout):
                try:
                    stream.close()
                except OSError:
                    pass


def generate(callback, *, mode="code", stop=None):
    def call(args):
        if stop and stop.is_set():
            raise ModelError("stopped")
        parts = []
        for chunk in callback():
            if stop and stop.is_set():
                raise ModelError("stopped")
            parts.append(chunk)
            yield {"delta": chunk}
        return "".join(parts)

    yield from dispatch(dict(mode=mode, budget=1), {"generate": call}, stop)


def text_session(callback):
    for event in generate(callback, mode="text"):
        if "delta" in event:
            yield event["delta"]
