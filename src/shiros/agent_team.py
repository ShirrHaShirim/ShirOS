"""One turn's allowlist, cancellation scope and bounded native subagent calls."""

from __future__ import annotations

import hmac
import json
import secrets
import select
import socket
import socketserver
import sys
import threading
import time
from collections import Counter
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import UUID, uuid4

from shiros.agent_team_stdio import ENV_NAME, MAX_CALLS, MAX_PARALLEL, MAX_REPLY, MAX_TASK, TIMEOUT
from shiros.agent_transport import PROFILES, AgentError, family

_MAX_STATUS = 32
_MAX_FRAME = MAX_TASK * 6 + 1024  # JSON can escape a single control character as six bytes.


@dataclass
class _Job:
    target: str
    identity: str = field(default="", repr=False)
    id: UUID = field(default_factory=uuid4)
    state: str = "running"
    stop: threading.Event = field(default_factory=threading.Event)
    exited: threading.Event = field(default_factory=threading.Event)

    def info(self) -> dict[str, str]:
        return {"id": str(self.id), "target": self.target, "state": self.state}


def _worker(job: _Job, task: str, result: dict[str, str], parent_stop: threading.Event) -> None:
    output = bytearray()

    def collect(kind: str, **data: Any) -> None:
        if kind in {"activity", "delegation"}:
            result["error"] = "tool_denied"
            job.stop.set()
            raise AgentError("tool_denied")
        if kind == "text" and not job.stop.is_set():
            left = MAX_REPLY - len(output)
            text = data["text"]
            if len(text) > left or len(chunk := text.encode()) > left:
                result["error"] = "reply_too_large"
                job.stop.set()
                raise AgentError("reply_too_large")
            output.extend(chunk)

    try:
        from shiros.native_agents import catalog, send

        # Build from scratch. A copied parent request could carry a session handle,
        # account, transcript, workspace or an MCP capability into another provider.
        child = SimpleNamespace(
            profile=job.target,
            identity=job.identity,
            confirm=True,
            text="",
            model="",
            session="",
            cursor="",
            revision="",
            cwd="",
            handle="",
            page="",
            quota=False,
            delegates=[],
            delegate_identities={},
            images=[],
            effort="",
            work_mode=False,
            run_id=job.id,
            mcp_servers=[],
            delegated=True,
        )
        if job.stop.is_set() or parent_stop.is_set():
            return
        # Legacy single-slot cross-Harness calls had no UI identity. Never replace
        # a pinned identity with whichever account happens to be logged in now.
        if not child.identity:
            child.identity = catalog(child, job.stop)["identity"]  # type: ignore[no-untyped-call]
        if not child.identity:
            raise AgentError("auth")
        if job.stop.is_set() or parent_stop.is_set():
            return
        child.text = task
        send(child, job.stop, collect)  # type: ignore[no-untyped-call]
        if not job.stop.is_set() and output.strip():
            result["text"] = output.decode()
    except AgentError as exc:
        result.setdefault(
            "error",
            {
                "changed": "delegate_changed",
                "auth": "delegate_auth",
            }.get(str(exc), "delegate_failed"),
        )
    except Exception:
        # Native exceptions can include credentials, paths and account information.
        result.setdefault("error", "delegate_failed")
    finally:
        if not result:
            result["error"] = "empty_reply"
        job.exited.set()


class _Handler(socketserver.StreamRequestHandler):
    timeout = 3
    server: _Turn

    def handle(self) -> None:
        try:
            key = self.rfile.readline(66)
            if not hmac.compare_digest(key, self.server.key.encode() + b"\n"):
                return
            self.wfile.write(self.server.proof.encode() + b"\n")
            line = self.rfile.readline(_MAX_FRAME + 1)
            if not line.endswith(b"\n") or len(line) > _MAX_FRAME:
                return
            result = self.server.invoke(json.loads(line), self.connection)
            self.wfile.write(json.dumps(result, ensure_ascii=False).encode() + b"\n")
        except (OSError, ValueError, RecursionError):
            return


class _Turn(socketserver.ThreadingTCPServer):
    """Loopback only. Neither the browser nor the relay decides which profiles can run."""

    daemon_threads = True

    def __init__(
        self,
        targets: list[str],
        identities: dict[str, str],
        stop: threading.Event,
        emit: Callable[..., None],
    ):
        self.targets = targets
        self.identities = identities
        self.stop = stop
        self.emit = emit
        self.key = secrets.token_hex(32)
        self.proof = secrets.token_hex(32)
        self.lock = threading.Lock()
        self.closed = False
        self.slots = threading.BoundedSemaphore(MAX_PARALLEL + 5)
        self.jobs: list[_Job] = []
        self.status_calls = 0
        super().__init__(("127.0.0.1", 0), _Handler)

    def verify_request(self, request: Any, client_address: Any) -> bool:
        return self.slots.acquire(blocking=False)

    def process_request_thread(self, request: Any, client_address: Any) -> None:
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()

    def invoke(self, message: Any, conn: socket.socket) -> dict[str, str]:
        if not isinstance(message, dict) or message.keys() != {"name", "arguments"}:
            return {"error": "invalid"}
        name, args = message["name"], message["arguments"]
        with self.lock:
            if self.closed or self.stop.is_set():
                return {"error": "stopped"}
            if name == "status" and args == {}:
                if self.status_calls >= _MAX_STATUS:
                    return {"error": "status_limit"}
                self.status_calls += 1
                info = {
                    "targets": self.targets,
                    "remaining": MAX_CALLS - len(self.jobs),
                    "jobs": [job.info() for job in self.jobs],
                }
                return {"text": json.dumps(info)}
            if (
                name != "delegate"
                or not isinstance(args, dict)
                or args.keys() != {"target", "task"}
            ):
                return {"error": "invalid"}
            target, task = args["target"], args["task"]
            if target not in self.targets:
                return {"error": "target_denied"}
            if not isinstance(task, str) or not task.strip() or len(task.encode()) > MAX_TASK:
                return {"error": "invalid_task"}
            if len(self.jobs) >= MAX_CALLS:
                return {"error": "delegation_limit"}
            active = [j.target for j in self.jobs if not j.exited.is_set()]
            if len(active) >= MAX_PARALLEL or (
                family(target) == "opencode" and any(family(t) == "opencode" for t in active)
            ):
                return {"error": "busy"}
            job = _Job(target, identity=self.identities.get(target, ""))
            self.jobs.append(job)
            self.emit("delegation", **job.info(), text="已开始")
            result: dict[str, str] = {}
            deadline = time.monotonic() + TIMEOUT
            threading.Thread(
                target=_worker, args=(job, task, result, self.stop), daemon=True
            ).start()

        disconnected = False
        while not job.exited.wait(0.05):
            # The relay makes one call per connection. EOF also covers client cancellation.
            try:
                disconnected = bool(select.select([conn], [], [], 0)[0])
            except OSError:
                disconnected = True
            if self.stop.is_set() or self.closed or disconnected:
                break
            if time.monotonic() >= deadline:
                break
        with self.lock:
            if self.closed or self.stop.is_set() or disconnected:
                self._finish(job, "stopped", "已停止")
                return {"error": "stopped"}
            if time.monotonic() >= deadline:
                self._finish(job, "timeout", "已超时")
                return {"error": "timeout"}
            if "error" in result:
                message = {
                    "delegate_auth": "目标账号未登录",
                    "delegate_changed": "目标账号已变更，未派发",
                }.get(result["error"], "委派失败")
                self._finish(job, "error", message)
            else:
                self._finish(job, "done", "已完成")
            return result

    def _finish(self, job: _Job, state: str, text: str) -> None:
        if job.state == "running":
            job.stop.set()
            job.state = state
            self.emit("delegation", **job.info(), text=text)

    def cancel(self) -> None:
        with self.lock:
            self.closed = True
            for job in self.jobs:
                job.stop.set()
            for job in self.jobs:
                self._finish(job, "stopped", "已停止")


def _bound_identities(req: Any, targets: list[str], stop: threading.Event) -> dict[str, str]:
    """Check live principals, never infer separate accounts from slot names alone."""
    from shiros.native_agents import account_binding

    supplied = getattr(req, "delegate_identities", {})
    if not isinstance(supplied, dict) or not supplied.keys() <= set(targets):
        raise AgentError("delegates")
    pinned = dict(supplied)
    counts = Counter(family(slot) for slot in [req.profile, *targets])
    # Multiple slots of a family require a distinct verified principal each.
    # An alternate slot always requires a UI pin, even when the source differs.
    if any(t not in pinned and (family(t) != t or counts[family(t)] > 1) for t in targets):
        raise AgentError("delegate_auth")
    expected = pinned.copy()
    if counts[family(req.profile)] > 1:
        expected[req.profile] = getattr(req, "identity", "")
    if not expected:
        return {}
    if not all(isinstance(v, str) and v.strip() and len(v) <= 96 for v in expected.values()):
        raise AgentError("delegate_auth")

    def verify(slot: str) -> dict[str, str]:
        if stop.is_set():
            raise AgentError("stopped")
        try:
            actual, principal = account_binding(slot, stop)
        except Exception:
            raise AgentError("stopped" if stop.is_set() else "delegate_auth") from None
        if stop.is_set():
            raise AgentError("stopped")
        if not actual or (counts[family(slot)] > 1 and not principal):
            raise AgentError("delegate_auth")
        if actual != expected[slot]:
            raise AgentError("delegate_changed")
        if isinstance(principal, str):
            return {"id": principal} if principal else {}
        return dict(principal)

    seen: dict[str, list[dict[str, str]]] = {}
    with ThreadPoolExecutor(max_workers=min(MAX_PARALLEL, len(expected))) as pool:
        for slot, principal in zip(expected, pool.map(verify, expected), strict=True):
            previous = seen.setdefault(family(slot), [])
            for other in previous:
                # A Codex slot may report a user ID and/or a normalized email.
                # At least one shared field must prove the principals differ.
                common = principal.keys() & other.keys()
                if not common:
                    raise AgentError("delegate_auth")
                if any(principal[k] == other[k] for k in common):
                    raise AgentError("delegate_same_account")
            previous.append(principal)
    return pinned


@contextmanager
def team(
    req: Any, stop: threading.Event, emit: Callable[..., None]
) -> Iterator[list[dict[str, Any]]]:
    targets = getattr(req, "delegates", None)
    if not targets or req.confirm is not True:
        yield []
        return
    if (
        getattr(req, "delegated", False)
        or not req.run_id
        or req.profile not in PROFILES
        or not isinstance(targets, list)
        or not all(isinstance(t, str) and t in PROFILES and t != req.profile for t in targets)
        # Non-local OpenCode profiles require explicit model selection and
        # do not expose an account principal to this model-less delegation API.
        or any(t.startswith("opencode-") for t in targets)
        or len(set(targets)) != len(targets)
    ):
        raise AgentError("delegates")
    if stop.is_set():
        raise AgentError("stopped")
    pinned = _bound_identities(req, targets, stop)
    script = Path(__file__).with_name("agent_team_stdio.py").resolve()
    if getattr(sys, "frozen", False) or not script.is_file():
        raise AgentError("unavailable")
    with _Turn(list(targets), pinned, stop, emit) as turn:
        config = dict(
            port=turn.server_address[1], targets=turn.targets, key=turn.key, proof=turn.proof
        )
        thread = threading.Thread(target=turn.serve_forever, args=(0.05,), daemon=True)
        thread.start()
        try:
            yield [
                {
                    "name": "shiros_team",
                    "command": str(Path(sys.executable).absolute()),
                    "args": ["-I", "-B", str(script)],
                    "env": [{"name": ENV_NAME, "value": json.dumps(config)}],
                }
            ]
        finally:
            try:
                turn.cancel()
            finally:
                turn.shutdown()
                thread.join()
