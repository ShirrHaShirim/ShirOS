"""OpenCode v1 account discovery and text-only ACP model selection."""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

from shiros.agent_transport import AgentError


def auth_version(env):
    """Identify account-store changes without reading credentials into ShirOS."""
    auth = Path(env["XDG_DATA_HOME"]) / "opencode" / "auth.json"
    try:
        state = auth.stat()
    except FileNotFoundError:
        return None
    return state.st_ino, state.st_mtime_ns, state.st_size


def _normalize(value):
    return re.sub("[^0-9a-z]", "", value.casefold())


def _providers(rpc):
    # Use only provider names from CLI credential status. The default OpenCode
    # public catalog is also present when no account has ever been connected.
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        result = subprocess.run(
            [rpc.native_binary, "auth", "list", "--pure"],
            env=rpc.native_env,
            cwd=rpc.cwd,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=12,
            creationflags=flags,
        )
    except (OSError, subprocess.TimeoutExpired):
        raise AgentError("unavailable") from None
    if result.returncode:
        raise AgentError("unavailable")
    text = re.sub(r"\x1b\[[0-9;]*m", "", (result.stdout + result.stderr).decode("utf-8", "replace"))
    return {
        _normalize(match[1])
        for line in text.splitlines()
        if (
            match := re.fullmatch(
                r"\W*([A-Za-z0-9][^@\r\n]{0,99})\s+(?:api|oauth|wellknown)\s*", line, re.I
            )
        )
    }


def _option(data, name):
    return next((c for c in data.get("configOptions", []) if c.get("id") == name), {})


def _models(data):
    return {
        item["value"]: item.get("name", "").partition("/")[0]
        for item in _option(data, "model").get("options") or []
        if isinstance(item.get("value"), str)
        and re.fullmatch(r"[\w.-]+/[^\s]{1,190}", item["value"])
        and len(item["value"]) <= 200
    }


def _efforts(data):
    option = _option(data, "effort")
    if option.get("category") != "thought_level":
        return []
    return [
        item["value"]
        for item in option.get("options") or []
        if isinstance(item.get("value"), str)
        and item["value"] != "default"
        and re.fullmatch(r"[a-z0-9_-]{1,48}", item["value"])
    ]


def _change(rpc, sid, data, config, value):
    if _option(data, config).get("currentValue") == value:
        return data
    updated = rpc.call(
        "session/set_config_option", dict(sessionId=sid, configId=config, value=value)
    )
    if _option(updated, config).get("currentValue") != value:
        raise AgentError("changed")
    return updated


def _available(rpc, data):
    connected = _providers(rpc)
    for model, name in _models(data).items():
        provider = model.partition("/")[0]
        linked = bool(connected.intersection((_normalize(name), _normalize(provider))))
        if provider == "opencode" and "opencodezen" in connected:
            linked = True
        public = provider == "opencode" and not linked
        if not linked and not public:
            continue
        yield model, dict(id=provider, name=name or provider, connected=linked, public=public)


def discover(rpc):
    data = rpc.call("session/new", dict(cwd=rpc.cwd, mcpServers=[]))
    sid = data["sessionId"]
    caps, providers = {}, {}
    for model, provider in _available(rpc, data):
        try:
            data = _change(rpc, sid, data, "model", model)
        except AgentError as error:
            if str(error) in ("changed", "rpc"):
                continue
            raise
        providers[provider["id"]] = provider
        caps[model] = dict(
            images=False,
            provider=provider["id"],
            connected=provider["connected"],
            public=provider["public"],
            efforts=_efforts(data),
        )
    if auth_version(rpc.native_env) != rpc.login:
        raise AgentError("changed")
    ordered = sorted(caps, key=lambda model: not caps[model]["connected"])
    return dict(
        models=ordered,
        capabilities={m: caps[m] for m in ordered},
        providers=list(providers.values()),
    )


def remember(rpc, data):
    # Preserve the checked registry on this RPC only, never in browser-supplied input.
    rpc.openc_state = data
    level = _option(data, "effort").get("currentValue")
    return dict(
        model=_option(data, "model").get("currentValue"),
        effort=level if level in _efforts(data) else "",
    )


def select(rpc, sid, data, model, effort):
    if not model or model not in _models(data):
        raise AgentError("model")
    if auth_version(rpc.native_env) != rpc.login:
        raise AgentError("changed")
    if model not in dict(_available(rpc, data)):
        raise AgentError("model")
    data = _change(rpc, sid, data, "model", model)
    if effort and effort not in _efforts(data):
        raise AgentError("effort")
    native_default = any(
        item.get("value") == "default" for item in _option(data, "effort").get("options") or []
    )
    if effort or native_default:
        data = _change(rpc, sid, data, "effort", effort or "default")
        if _option(data, "model").get("currentValue") != model:
            raise AgentError("changed")
    return model
