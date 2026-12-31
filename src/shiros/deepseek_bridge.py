"""ShirOS-owned sessions on the installed DeepSeek Harness ACP runtime."""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory
from uuid import UUID

import httpx
from pydantic import SecretStr

from shiros import ai_credentials, native_agents
from shiros.agent_transport import CLIENT, ROOT, AgentError, Rpc

_HOME = ROOT / "profiles" / "deepseek"
_INSTALL = Path("D:/DSHWIN")
_API = "https://api.deepseek.com"
_BINDING = b"ShirOS DeepSeek Harness v1 https://api.deepseek.com"
_ACCOUNT_LOCK = threading.RLock()
_MODELS = ("deepseek-flash", "deepseek-v4-pro")
_DISABLED = """
    hmr credentials authorization deepseek-account llm-pi-ai llm-retry plugin-manager
    config-editor settings tool-plugin-manager session-log-deepseek
    plugin-package-inventory-deepseek session-telemetry-otel session-title-llm
    tool-web tool-fs tool-fs-search tool-bash tool-pwsh tool-goal tool-skill tool-subagent
    tool-subagent-fork tool-workflow tool-todo tool-jobs tool-working-directory
    tool-subagent-control agent-instructions skill-filesystem
""".split()

# The built-in ACP adapter emits a committed text block, not live deltas. Subscribe
# only to the native text feed. Do not export reasoning, tool arguments or headers.
_LIVE = r"""
exports.name = "shiros-live";
exports.apply = ctx => ctx.on("agent/assistant-stream", ({agent, frame}) => {
    const chunk = frame.chunk;
    if (chunk?.type !== "text-delta" || !chunk.text) return;
    const params = {sessionId: agent.session.id, text: chunk.text};
    process.stdout.write(JSON.stringify({jsonrpc:"2.0", method:"shiros/delta", params}) + "\n");
});
"""


def _local(path: Path) -> Path:
    """Account data may not cross a filesystem link, including a Windows junction."""
    try:
        if (
            not path.is_relative_to(_HOME)
            or ".." in path.parts
            or path.resolve() != path.absolute()
        ):
            raise AgentError("changed")
    except (OSError, RuntimeError):
        raise AgentError("changed") from None
    return path


def _slot(profile: str) -> tuple[Path, bytes]:
    if profile == "deepseek":
        return _local(_HOME), _BINDING
    if not isinstance(profile, str) or not re.fullmatch(r"deepseek-[2-8]", profile):
        raise AgentError("invalid")
    return _local(_HOME / "accounts" / profile), _BINDING + b" " + profile.encode("ascii")


def configured(profile: str) -> bool:
    root, _ = _slot(profile)
    return _local(root / "key.dpapi").is_file()


def _scope(profile, key):
    root, binding = _slot(profile)
    scope = hashlib.sha256(binding + key.encode("ascii")).hexdigest()
    return native_agents.stamp(profile, scope), _local(root / scope), key


def configure(profile: str, key: SecretStr) -> str:
    """Replace one slot atomically. Its old key's native sessions remain separate."""
    root, binding = _slot(profile)
    if not isinstance(key, SecretStr):
        raise AgentError("invalid")
    with _ACCOUNT_LOCK:
        try:
            blob = ai_credentials.protect(key, binding)
            identity, home, _ = _scope(profile, key.get_secret_value().strip())
            target = _local(root / "key.dpapi")
            if not home.exists():
                _local(home / "workspace").mkdir(parents=True, exist_ok=True)
            tmp = None
            try:
                with NamedTemporaryFile(dir=root, delete=False) as out:
                    tmp = Path(out.name)
                    out.write(blob.encode("ascii"))
                tmp.replace(target)
            finally:
                if tmp is not None:
                    tmp.unlink(missing_ok=True)
            return identity
        except (OSError, ValueError):
            raise AgentError("auth") from None


def provision() -> None:
    """Keep the original local bootstrap and DPAPI binding for the default account."""
    configure("deepseek", SecretStr(os.environ.get("DEEPSEEK_API_KEY", "")))


def _account(profile="deepseek"):
    root, binding = _slot(profile)
    with _ACCOUNT_LOCK:
        try:
            blob = _local(root / "key.dpapi").read_text("ascii")
            key = ai_credentials.unlock((blob, binding))
            return _scope(profile, key)
        except (OSError, ValueError):
            raise AgentError("auth") from None


def account_binding(profile: str) -> tuple[str, str]:
    """DSH exposes API keys only. Recognize the same key across slots within this process."""
    identity, _, key = _account(profile)
    return identity, native_agents.stamp("deepseek-key", key)


def _bound(req):
    profile = req.profile
    account, home, key = _account() if profile == "deepseek" else _account(profile)
    if getattr(req, "identity", "") and req.identity != account:
        raise AgentError("changed")
    _local(home / "sessions")
    return account, home, key


def _workspace(home):
    # Existing default sessions embed this exact path in their native v4 headers.
    workspace = _local(home / "workspace")
    if home.parent == _HOME and not workspace.exists():
        return _local(_HOME / "workspace")
    return workspace


def _command():
    exe = _INSTALL / "DeepSeek Harness.exe"
    package = _INSTALL / "resources" / "app.asar"
    if not exe.is_file() or not package.is_file():
        raise AgentError("missing")
    entry = package / "dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
    return [str(exe), "--expose-internals", str(entry), "--profile", "acp"]


def _quota(key):
    try:
        response = httpx.get(
            _API + "/user/balance",
            headers={"Authorization": "Bearer " + key},
            trust_env=False,
            follow_redirects=False,
            timeout=6,
        )
        if response.status_code in (401, 403):
            raise AgentError("auth")
        if response.status_code != 200:
            return []
        data = response.json()
        return [
            dict(currency=b["currency"], balance=b["total_balance"], available=data["is_available"])
            for b in data["balance_infos"]
            if b["currency"] in ("CNY", "USD")
            and re.fullmatch(r"-?\d{1,20}(?:\.\d{1,12})?", b["total_balance"])
            and isinstance(data["is_available"], bool)
        ]
    except (httpx.HTTPError, ValueError, TypeError, KeyError):
        return []


def _check(stop):
    if stop.is_set():
        raise AgentError("stopped")


def _text(msg):
    return "".join(b["text"] for b in msg.get("content", []) if b.get("type") == "text")


def _history(file, home, account, stop, *, preview=False):
    """ACP offers resume but no loadSession. Read the native v4 session projection."""
    sid = file.parent.name
    cwd = str(_workspace(home))
    digest = hashlib.sha256()
    messages = []
    model = ""
    effort = ""
    if not file.is_relative_to(home / "sessions") or file.resolve() != file.absolute():
        raise ValueError("session")
    with file.open("rb") as source:
        raw = source.readline(16384)
        header = json.loads(raw)
        if (
            header.get("type") != "session"
            or header.get("version") != 4
            or header.get("id") != sid
            or str(UUID(sid)) != sid
            or header.get("cwd") != cwd
            or header.get("origin") == "subagent"
        ):
            raise ValueError("session")
        digest.update(raw)
        for line in source:
            _check(stop)
            digest.update(line)
            event = json.loads(line)
            kind = event.get("type")
            data = event.get("data") or {}
            if kind == "user/message" and data.get("source", {}).get("kind") == "user":
                text = _text(data)
                if text:
                    messages.append(dict(role="user", text=text))
                    if preview:
                        break
            elif kind == "assistant/message":
                text = _text(data["message"])
                if text:
                    messages.append(dict(role="assistant", text=text))
            elif (
                kind in ("model/selection", "request/context")
                and data.get("provider") == "deepseek-official"
            ):
                if kind == "model/selection" or data.get("model") != model:
                    effort = ""
                model = data.get("model", "")
                effort = data.get("reasoningEffort") or effort
    title = next((m["text"] for m in messages if m["role"] == "user"), "未命名会话")
    item = dict(
        id=sid,
        cwd=cwd,
        title=" ".join(title.split())[:120],
        updated=file.stat().st_mtime,
        handle=native_agents.stamp(account, sid, cwd),
    )
    return dict(
        item=item,
        revision=native_agents.stamp(item["handle"], digest.hexdigest()),
        locked="",
        messages=messages,
        model=model,
        effort=effort,
    )


def options(req, stop):
    _check(stop)
    account, _, key = _bound(req)
    return dict(
        identity=account,
        models=list(_MODELS),
        capabilities=_capabilities(stop),
        quota=_quota(key) if req.quota else [],
    )


def catalog(req, stop, *, all_pages=False):
    _check(stop)
    _command()
    account, home, key = _bound(req)
    if req.cursor and not re.fullmatch(r"\d{1,9}", req.cursor):
        raise AgentError("invalid")
    offset = int(req.cursor or 0)
    items = []
    for file in (home / "sessions").glob("*/*/session.v4.jsonl"):
        try:
            items.append(_history(file, home, account, stop, preview=True)["item"])
        except (ValueError, KeyError, OSError, TypeError, AttributeError):
            continue
    items.sort(key=lambda item: item["updated"], reverse=True)
    end = len(items) if all_pages else offset + 50
    extra = {}
    if not all_pages or getattr(req, "with_models", False):
        extra["models"] = list(_MODELS)
    if getattr(req, "with_models", False):
        extra["capabilities"] = _capabilities(stop)
    return dict(
        items=items[offset:end],
        cursor=str(end) if end < len(items) else None,
        identity=account,
        quota=_quota(key) if req.quota else [],
        **extra,
    )


def _read(req, stop, account, home):
    _check(stop)
    if req.cwd != str(_workspace(home)) or req.handle != native_agents.stamp(
        account, req.session, req.cwd
    ):
        raise AgentError("changed")
    try:
        if str(UUID(req.session)) != req.session:
            raise ValueError("session")
        (file,) = (home / "sessions").glob(f"*/{req.session}/session.v4.jsonl")
        return _history(file, home, account, stop)
    except (ValueError, KeyError, OSError, TypeError, AttributeError):
        raise AgentError("changed") from None


def read(req, stop):
    account, home, _ = _bound(req)
    return _read(req, stop, account, home)


@contextmanager
def _connection(home, key, model, stop, *, workspace=None):
    command = _command()
    cwd = workspace or _workspace(home)
    cwd.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="dsh-") as run:
        plugin = Path(run) / "live.cjs"
        plugin.write_text(_LIVE, encoding="utf-8")
        patch = Path(run) / "acp.yaml"
        # Each invocation uses a pristine DSH_HOME. Only its native session
        # persistence backend points at the stable per-account directory.
        entries = [dict(id=name, disabled=True) for name in _DISABLED]
        entries.extend(
            [
                dict(
                    id="session-persistence-jsonl",
                    config=dict(root=str(home / "sessions"), compression="none"),
                ),
                dict(id="llm-deepseek", config=dict(baseURL=_API + "/anthropic")),
                dict(id="acp", config=dict(provider="deepseek-official", model=model)),
                dict(insert=[dict(id="shiros-live", name=plugin.as_posix())]),
            ]
        )
        patch.write_text(json.dumps(entries), encoding="utf-8")
        shared = {"SYSTEMROOT", "WINDIR", "TEMP", "TMP", "COMSPEC", "PATH", "PATHEXT"}
        env = {k: v for k, v in os.environ.items() if k.upper() in shared}
        env.update(
            ELECTRON_RUN_AS_NODE="1",
            DSH_HOME=run,
            HOME=run,
            USERPROFILE=run,
            APPDATA=run,
            LOCALAPPDATA=run,
            DSH_PERMISSION_MODE="read-only",
            DEEPSEEK_API_KEY=key,
        )
        _check(stop)
        rpc = Rpc([*command, "--patch", str(patch)], env, cwd, stop)
        try:
            rpc.call(
                "initialize", dict(protocolVersion=1, clientCapabilities={}, clientInfo=CLIENT)
            )
            yield rpc
        finally:
            rpc.close()


def _select(rpc, sid, options, model):
    value = json.dumps(["deepseek-official", model], separators=(",", ":"))

    def selected(result):
        return any(
            opt.get("id") == "model" and opt.get("currentValue") == value
            for opt in result.get("configOptions", [])
        )

    if not selected(options):
        options = rpc.call(
            "session/set_config_option", dict(sessionId=sid, configId="model", value=value)
        )
        if not selected(options):
            raise AgentError("changed")
    return options


def _thought_level(options):
    opt = native_agents._acp_option(options, "reasoning_effort")
    if opt.get("type") != "select" or opt.get("category") != "thought_level":
        return dict(images=False, efforts=[])
    levels = [
        item["value"]
        for item in opt.get("options") or []
        if isinstance(item.get("value"), str) and re.fullmatch("[a-z0-9_-]{1,48}", item["value"])
    ]
    return dict(images=False, efforts=levels, default_effort=opt.get("currentValue"))


@lru_cache(maxsize=2)
def _probe_models(package, size, modified):
    """Discover native options once per installed DSH version without using account data."""
    result = {}
    with TemporaryDirectory(prefix="shiros-dsh-models-") as run:
        root = Path(run)
        with _connection(root, "inactive", _MODELS[0], threading.Event(), workspace=root) as rpc:
            data = rpc.call("session/new", dict(cwd=rpc.cwd, mcpServers=[]))
            sid = data["sessionId"]
            for model in _MODELS:
                data = _select(rpc, sid, data, model)
                result[model] = _thought_level(data)
            rpc.call("session/close", dict(sessionId=sid))
    return result


def _capabilities(stop):
    _check(stop)
    package = _INSTALL / "resources" / "app.asar"
    try:
        stat = package.stat()
        result = _probe_models(package, stat.st_size, stat.st_mtime_ns)
    except (OSError, AgentError, KeyError, ValueError):
        result = {model: dict(images=False, efforts=[]) for model in _MODELS}
    _check(stop)
    return result


def _set_effort(rpc, sid, options, effort):
    if not effort:
        return
    current = _thought_level(options)
    if effort not in current["efforts"]:
        raise AgentError("effort")
    if current.get("default_effort") == effort:
        return
    changed = rpc.call(
        "session/set_config_option",
        dict(sessionId=sid, configId="reasoning_effort", value=effort),
    )
    if _thought_level(changed).get("default_effort") != effort:
        raise AgentError("effort")


def send(req, stop, emit):
    if not req.confirm or not req.text.strip() or req.cursor:
        raise AgentError("confirm")
    _check(stop)
    account, home, key = _bound(req)
    if account != req.identity:
        raise AgentError("changed")
    model = getattr(req, "model", "")
    if req.session:
        state = _read(req, stop, account, home)
        if state["revision"] != req.revision:
            raise AgentError("changed")
        model = model or state["model"]
    elif req.handle or req.revision or req.cwd:
        raise AgentError("changed")
    model = model or _MODELS[0]
    if model not in _MODELS:
        raise AgentError("invalid")
    with _connection(home, key, model, stop) as rpc:
        params = dict(cwd=rpc.cwd, mcpServers=getattr(req, "mcp_servers", None) or [])
        if req.session:
            sid = req.session
            options = rpc.call("session/resume", dict(sessionId=sid, **params))
        else:
            options = rpc.call("session/new", params)
            sid = options["sessionId"]
        options = _select(rpc, sid, options, model)
        _set_effort(rpc, sid, options, getattr(req, "effort", ""))
        _check(stop)
        emit("session", id=sid, model=model)
        streamed = False

        def consume(method, data):
            nonlocal streamed
            if data.get("sessionId") != sid:
                return
            if method == "shiros/delta":
                streamed = True
                emit("text", text=data["text"])
            elif method == "session/update":
                u = data.get("update") or {}
                kind = u.get("sessionUpdate")
                content = u.get("content") or {}
                if kind == "agent_message_chunk" and not streamed and content.get("type") == "text":
                    emit("text", text=content["text"])
                elif kind == "usage_update":
                    emit("usage", used=u.get("used"), size=u.get("size"))
                elif kind == "tool_call":
                    emit("activity", text="工具请求")

        def cancel():
            rpc.write(method="session/cancel", params={"sessionId": sid})

        _check(stop)
        result = rpc.call(
            "session/prompt",
            dict(sessionId=sid, prompt=[dict(type="text", text=req.text)]),
            notify=consume,
            timeout=1200,
            cancel=cancel,
        )
        rpc.call("session/close", dict(sessionId=sid))
        reason = result.get("stopReason")
        if reason != "end_turn":
            raise AgentError("stopped" if reason == "cancelled" else "incomplete")
