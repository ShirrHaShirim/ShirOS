"""Private, request-scoped stdio transport for native conversation clients."""

from __future__ import annotations

import hashlib
import json
import os
import queue
import re
import shutil
import subprocess
import threading
import time
from contextlib import ExitStack, contextmanager
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory

from shiros import __version__

ROOT = Path(__file__).resolve().parents[2] / ".local" / "agent-bridge"
AGY_SHA = {
    "3f01a04dff7563f0d88090016de55a3efcbc30fce91b129b0e74565474eb1054",
    "a96005a611213c9136a0d54c3b842076c2ee93ee7fd40455e24bd84da1203018",
}
CLIENT = {"name": "shiros", "version": __version__, "title": "ShirOS"}
_NAMES = {
    "codex": "Codex",
    "opencode": "OpenCode",
    "antigravity": "Antigravity",
    "deepseek": "DeepSeek Harness",
}
PROFILES = {
    (
        base if n == 1 else "codex-alt" if (base, n) == ("codex", 2) else f"{base}-{n}"
    ): f"{name} {letter}"
    for base, name in _NAMES.items()
    for n, letter in enumerate("ABCDEFGH", 1)
}


class AgentError(RuntimeError):
    """Only stable codes may cross the HTTP boundary."""


def family(profile: str) -> str:
    if not isinstance(profile, str) or profile not in PROFILES:
        raise AgentError("profile")
    return profile.partition("-")[0]


@lru_cache(maxsize=2)
def _verified(path, size, stamp):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest() in AGY_SHA


@lru_cache(maxsize=1)
def _store_cli():
    """The desktop launcher usually has no Codex CLI on PATH."""
    if os.name != "nt":
        return None
    ps = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    try:
        result = subprocess.run(
            [
                str(ps),
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation",
            ],
            capture_output=True,
            timeout=8,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        folder = result.stdout.decode("utf-8", errors="replace").strip()
        if folder and Path(folder).is_absolute():
            return str(Path(folder) / "app/resources/codex.exe")
    except (OSError, subprocess.TimeoutExpired):
        pass
    return None


def binary(profile):
    kind = family(profile)
    if kind == "antigravity":
        # agy silently reuses the OS keyring even under a clean USERPROFILE.
        # Never run a second login, history query or usage check as the primary user.
        if profile != kind:
            raise AgentError("account_isolation")
        file = ROOT / "antigravity" / "cli_windows_x64.exe"
        if file.is_file():
            info = file.stat()
            if not _verified(file, info.st_size, info.st_mtime_ns):
                raise AgentError("verify")
            return str(file)
        path = shutil.which("agy")
    elif kind == "opencode":
        path = shutil.which("opencode.exe" if os.name == "nt" else "opencode")
        if not path and Path("D:/opencode/opencode.exe").is_file():
            path = "D:/opencode/opencode.exe"
    elif kind == "codex":
        path = os.environ.get("CODEX_APP_RUNTIME_CLI_PATH") or shutil.which(
            "codex.exe" if os.name == "nt" else "codex"
        )
        if not path or not Path(path).is_file():
            path = _store_cli()
    else:
        raise AgentError("profile")
    if not path or not Path(path).is_file():
        raise AgentError("missing")
    return str(Path(path).resolve())


def _folder(parent, name):
    path = parent / name
    if path.resolve() != parent.resolve() / name:
        raise AgentError("account_isolation")
    path.mkdir(parents=True, exist_ok=True)
    return path


def _private_env(env, home):
    for key in (
        "HOME",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "XDG_DATA_HOME",
        "XDG_CONFIG_HOME",
        "XDG_CACHE_HOME",
        "XDG_STATE_HOME",
    ):
        env[key] = str(_folder(home, key))
    env["TEMP"] = env["TMP"] = str(_folder(home, "temp"))
    if os.name == "nt":
        env["HOMEDRIVE"], env["HOMEPATH"] = os.path.splitdrive(env["USERPROFILE"])


def launch(profile, local=None):
    kind = family(profile)
    path = binary(profile)
    home = _folder(ROOT / "profiles", profile)
    cwd = _folder(home, "workspace")
    shared = {
        "SYSTEMROOT",
        "WINDIR",
        "COMSPEC",
        "PATHEXT",
        "PATH",
        "TEMP",
        "TMP",
        "LANG",
        "PROGRAMDATA",
        "PROGRAMFILES",
        "PROGRAMFILES(X86)",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "HOME",
        "HOMEDRIVE",
        "HOMEPATH",
        "HTTPS_PROXY",
        "HTTP_PROXY",
        "NO_PROXY",
        "ALL_PROXY",
        "SSL_CERT_FILE",
        "NODE_EXTRA_CA_CERTS",
    }
    if profile == "codex":
        shared.update({"CODEX_HOME", "CODEX_SQLITE_HOME"})
    env = {k: v for k, v in os.environ.items() if k.upper() in shared}
    if kind == "codex":
        args = [path]
        if profile != "codex":
            _private_env(env, home)
            env["CODEX_HOME"] = env["CODEX_SQLITE_HOME"] = str(home)
            args.extend(["-c", 'cli_auth_credentials_store="file"'])
        return args + ["app-server", "--listen", "stdio://"], env, cwd
    if kind == "antigravity":
        return [path, "acp", "--process-per-session", "--sandbox"], env, cwd
    _private_env(env, home)
    # Expose only the local, short-lived inference endpoint to the private ACP process.
    for k in (
        "AUTOUPDATE",
        "MODELS_FETCH",
        "SHARE",
        "DEFAULT_PLUGINS",
        "PROJECT_CONFIG",
        "CLAUDE_CODE",
        "LSP_DOWNLOAD",
    ):
        env["OPENCODE_DISABLE_" + k] = "1"
    if kind == "opencode" and profile != "opencode":
        # v1 OpenCode owns auth.json in its data root. Only slot B uses that
        # existing directory. All session databases and executable config stay private.
        env["OPENCODE_DB"] = str(home / "sessions.db")
        if profile == "opencode-2":
            data = Path(os.getenv("XDG_DATA_HOME") or Path.home() / ".local/share")
            if not data.is_absolute():
                raise AgentError("account_isolation")
            env["XDG_DATA_HOME"] = str(data)
        env["OPENCODE_CONFIG_CONTENT"] = json.dumps(
            {
                "permission": "deny",
                "tools": {"*": False},
                "share": "disabled",
                "autoupdate": False,
                "agent": {
                    "build": {
                        "permission": "deny",
                        "prompt": "用用户的语言直接回答问题，结合上文，不调用工具。",
                    }
                },
            }
        )
        return [path, "acp", "--pure"], env, cwd
    for key in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"):
        env.pop(key, None)
    url, key, _ = local or ("http://127.0.0.1:1/v1", "inactive", "")
    env["NO_PROXY"] = "127.0.0.1,localhost"
    env["OPENCODE_CONFIG_CONTENT"] = json.dumps(
        {
            "permission": "deny",
            "autoupdate": False,
            "share": "disabled",
            "enabled_providers": ["shiros"],
            "agent": {
                "build": {
                    "prompt": "你是本机对话助手。用用户的语言直接回答问题，结合上文，不调用工具。",
                    "temperature": 0.12,
                    "permission": "deny",
                }
            },
            "tools": {"*": False},
            "model": "shiros/gemma",
            "small_model": "shiros/gemma",
            "provider": {
                "shiros": {
                    "npm": "@ai-sdk/openai-compatible",
                    "name": "ShirOS",
                    "options": {"baseURL": url, "apiKey": key},
                    "models": {
                        "gemma": {
                            "name": "Gemma 3 4B",
                            "tool_call": False,
                            "limit": {"context": 16384, "output": 2048},
                        }
                    },
                }
            },
        }
    )
    return [path, "acp", "--pure"], env, cwd


def _agy_command(command, args, env, cwd):
    return subprocess.run(
        [args[0], *command],
        cwd=cwd,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        timeout=18,
    )


def _agy_limits(args, env, cwd):
    try:
        proc = _agy_command(["usage", "--json"], args, env, cwd)
        data = json.loads(proc.stdout)
        if proc.returncode or data.get("status") != "SUCCESS":
            return []
        return _buckets(data["command"]["data"].get("groups", []))
    except (KeyError, ValueError, TypeError, AttributeError, OSError, subprocess.TimeoutExpired):
        return []


def _buckets(groups):
    values = []
    for group in groups:
        # Native limits are shared pools. Preserve the group and its reset windows
        # instead of assigning each model an independent balance.
        name = group.get("name") or ""
        families = list(dict.fromkeys(re.findall(r"\b(?:gemini|claude|gpt)\b", name.lower())))
        for b in group.get("buckets", []):
            fraction = b.get("remaining_fraction")
            if type(fraction) not in (float, int) or not 0 <= fraction <= 1:
                continue
            values.append(
                dict(
                    group=name,
                    **({"families": families} if families else {}),
                    remaining=round(fraction * 100, 1),
                    name=b.get("name", ""),
                    minutes={"weekly": 10080, "5h": 300}.get(b.get("window")),
                    resetDate=b.get("reset_time"),
                )
            )
    return values


class Rpc:
    review = None

    def __init__(self, args, env, cwd, stop):
        self.cwd = str(cwd)
        self.stop = stop
        self.mail = queue.Queue()
        self.next_id = 0
        self.child = subprocess.Popen(
            args,
            cwd=cwd,
            env=env,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        threading.Thread(target=self._reader, daemon=True).start()

    def _reader(self):
        try:
            while line := self.child.stdout.readline(32_000_001):
                if len(line) > 32_000_000:
                    break
                try:
                    value = json.loads(line)
                except ValueError:
                    continue
                if isinstance(value, dict):
                    self.mail.put(value)
        finally:
            self.mail.put(None)

    def close(self):
        try:
            self.child.stdin.close()
        except OSError:
            pass
        try:
            self.child.wait(timeout=2)
        except subprocess.TimeoutExpired:
            self.child.terminate()
            self.child.wait(timeout=4)
        self.child.stdout.close()

    def write(self, **message):
        self.child.stdin.write(json.dumps(dict(jsonrpc="2.0", **message)).encode() + b"\n")
        self.child.stdin.flush()

    def request(self, method, params):
        self.next_id += 1
        self.write(id=self.next_id, method=method, params=params)
        return self.next_id

    def wait(self, idx, notify=None, timeout=45, cancel=None):
        until = None if timeout is None else time.monotonic() + timeout
        while until is None or time.monotonic() < until:
            if self.stop.is_set():
                if cancel:
                    cancel()
                raise AgentError("stopped")
            try:
                message = self.mail.get(timeout=0.15)
            except queue.Empty:
                continue
            if message is None:
                raise AgentError("closed")
            method = message.get("method")
            if method:
                if "id" in message:
                    reply = (
                        self.review(method, message.get("params") or {}) if self.review else None
                    )
                    if reply is not None:
                        self.write(id=message["id"], result=reply)
                    elif method == "session/request_permission":
                        self.write(id=message["id"], result={"outcome": {"outcome": "cancelled"}})
                    elif method in (
                        "item/commandExecution/requestApproval",
                        "item/fileChange/requestApproval",
                    ):
                        self.write(id=message["id"], result={"decision": "decline"})
                    else:
                        self.write(
                            id=message["id"],
                            error={"code": -32601, "message": "Client capability unavailable"},
                        )
                elif (
                    notify
                    and (done := notify(method, message.get("params") or {})) is not None
                    and idx is None
                ):
                    return done
                continue
            if idx is not None and message.get("id") == idx:
                if err := message.get("error"):
                    if (
                        err.get("code") == -32000
                        or "authenti" in str(err.get("message", "")).lower()
                    ):
                        raise AgentError("auth")
                    raise AgentError("rpc")
                return message.get("result") or {}
        if cancel:
            cancel()
        raise AgentError("timeout")

    def call(self, method, params, **opts):
        return self.wait(self.request(method, params), **opts)


@contextmanager
def connection(profile, stop, *, send=False, mcp_servers=(), discover=False, orchestrator=None):
    kind = family(profile)
    with ExitStack() as stack:
        endpoint = None
        if send and profile == "opencode":
            from shiros.ai_models import Profile
            from shiros.local_gguf import runner

            endpoint = stack.enter_context(
                runner(Profile(provider="llama.cpp", window=16384, timeout=90), cancel=stop)
            )
        params = launch(profile, endpoint)
        if kind == "opencode" and profile != "opencode":
            from shiros.opencode_bridge import auth_version

            # A discovery ACP session is disposable. Never add it to native history.
            if discover:
                temp = Path(stack.enter_context(TemporaryDirectory(prefix="shiros-models-")))
                params[1]["OPENCODE_DB"] = str(temp / "models.db")
                params[1]["XDG_STATE_HOME"] = str(temp / "state")
            version = auth_version(params[1])
        if kind == "codex":
            for server in mcp_servers:
                params[1].update({entry["name"]: entry["value"] for entry in server["env"]})
        if kind == "antigravity":
            check = _agy_command(["login", "--status"], *params)
            if check.returncode or not check.stdout.strip():
                raise AgentError("auth")
            if send and orchestrator:
                from shiros.antigravity_orchestrator import command

                params = (command(params[0], orchestrator), params[1], params[2])
        if stop.is_set():
            raise AgentError("stopped")
        rpc = Rpc(*params, stop)
        stack.callback(rpc.close)
        if kind == "opencode" and profile != "opencode":
            rpc.login = version
            rpc.native_env = params[1]
            rpc.native_binary = params[0][0]
        if kind == "antigravity":
            rpc.login = hashlib.sha256(check.stdout.strip()).hexdigest()
            rpc.limits = lambda: _agy_limits(*params)
        if kind == "codex":
            rpc.call("initialize", dict(clientInfo=CLIENT, capabilities={"experimentalApi": True}))
            rpc.write(method="initialized", params={})
        else:
            result = rpc.call(
                "initialize", dict(protocolVersion=1, clientCapabilities={}, clientInfo=CLIENT)
            )
            rpc.capabilities = result.get("agentCapabilities") or {}
        yield rpc
