"""Native history stays in its source. Browser handles are tied to the observed identity."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import threading
from pathlib import Path

from shiros import antigravity_orchestrator
from shiros.agent_transport import AgentError, connection, family
from shiros.codex_review import activity, workdir

_KEY = secrets.token_bytes(32)
_HOST = os.getenv("CODEX_THREAD_ID", "")


def stamp(*parts):
    payload = json.dumps(parts, ensure_ascii=False, sort_keys=True).encode()
    return hmac.new(_KEY, payload, hashlib.sha256).hexdigest()


def _binding(rpc, profile):
    kind = family(profile)
    if kind != "codex":
        identity = stamp(profile, getattr(rpc, "login", None))
        return identity, identity if profile == "opencode" else ""
    auth = rpc.call("account/read", {"refreshToken": False})
    account = auth.get("account")
    if not account:
        raise AgentError("auth")
    user = auth.get("userId") or account.get("userId")
    email = (account.get("email") or "").strip().casefold()
    identity = stamp(profile, user, account.get("type"), email)
    principal = frozenset(
        (key, stamp("codex", key, value))
        for key, value in (("user", user), ("email", email))
        if value
    )
    return identity, principal


def _account(rpc, profile):
    return _binding(rpc, profile)[0]


def account_binding(
    profile: str,
    stop: threading.Event,
) -> tuple[str, str | frozenset[tuple[str, str]]]:
    """Return a slot-scoped identity and a private, comparable principal for delegation."""
    if family(profile) == "deepseek":
        from shiros.deepseek_bridge import account_binding as deep_binding

        if stop.is_set():
            raise AgentError("stopped")
        return deep_binding(profile)
    with connection(profile, stop) as rpc:
        return _binding(rpc, profile)


def limits(rpc):
    try:
        data = rpc.call("account/rateLimits/read", {}, timeout=12).get("rateLimits") or {}
    except AgentError:
        return []
    result = []
    for name in ("primary", "secondary"):
        window = data.get(name) or {}
        if isinstance(window.get("usedPercent"), (int, float)):
            result.append(
                dict(
                    minutes=window.get("windowDurationMins"),
                    remaining=max(0, min(100, 100 - window["usedPercent"])),
                    resets=window.get("resetsAt"),
                )
            )
    return result


def _item(profile, account, t):
    sid = t.get("sessionId") if family(profile) != "codex" else t.get("id")
    title = t.get("name") or t.get("title") or t.get("preview") or "未命名会话"
    host = profile == "codex" and sid == _HOST
    return dict(
        id=sid,
        title=" ".join(title.split())[:120],
        cwd=t.get("cwd") or "",
        updated=t.get("updatedAt"),
        host=host,
        handle=stamp(account, sid, t.get("cwd") or ""),
    )


def _acp_page(rpc, cursor):
    if "list" not in (rpc.capabilities.get("sessionCapabilities") or {}):
        raise AgentError("list")
    return rpc.call("session/list", {"cursor": cursor} if cursor else {})


def _codex_models(rpc):
    choices = rpc.call("model/list", {"limit": 100})["data"]
    return {
        m["id"]: dict(
            images="image" in (m.get("inputModalities") or []),
            efforts=[
                e["reasoningEffort"]
                for e in m.get("supportedReasoningEfforts") or []
                if e.get("reasoningEffort")
            ],
            default_effort=m.get("defaultReasoningEffort"),
        )
        for m in sorted(choices, key=lambda m: not m.get("isDefault"))
        if not m.get("hidden")
    }


def _acp_option(data, option_id):
    return next((opt for opt in data.get("configOptions") or [] if opt.get("id") == option_id), {})


def _agy_models(data):
    """Group only variants actually advertised by both Antigravity model selectors."""
    models = data.get("models") or {}
    current = models.get("currentModelId")
    variants = [m["modelId"] for m in models.get("availableModels") or [] if m.get("modelId")]
    families = _acp_option(data, "model")
    levels = _acp_option(data, "thought_level")
    caps = {}
    selected = current
    effort = ""
    grouped = set()
    for item in families.get("options") or []:
        base = item.get("value")
        if not isinstance(base, str) or not base:
            continue
        # Family IDs are distinct from the legacy ACP session/set_model variant IDs.
        options = []
        for level in antigravity_orchestrator.EFFORTS:
            variant = f"{base}-{level}"
            if variant not in variants:
                continue
            grouped.add(variant)
            options.append(level)
            if current == variant:
                selected, effort = base, level
        if base in variants or options:
            grouped.add(base)
            caps[base] = dict(images=False, efforts=options)
    for variant in variants:
        if variant not in grouped:
            caps[variant] = dict(images=False, efforts=[])
    if selected in caps and selected == families.get("currentValue"):
        advertised = [opt.get("value") for opt in levels.get("options") or []]
        if advertised:
            caps[selected]["efforts"] = [e for e in caps[selected]["efforts"] if e in advertised]
        if levels.get("currentValue") in caps[selected]["efforts"]:
            effort = levels["currentValue"]
            caps[selected]["default_effort"] = effort
    antigravity_orchestrator.add_choices(caps)
    return dict(model=selected, effort=effort, capabilities=caps)


def _acp_catalog(rpc, profile):
    if profile == "opencode":
        # The private OpenCode instance is fixed to Gemma. Session mode isn't a thought level.
        caps = {"shiros/gemma": dict(images=False, efforts=[])}
    elif family(profile) == "opencode":
        from shiros.opencode_bridge import discover

        return discover(rpc)
    else:
        data = rpc.call("session/new", dict(cwd=rpc.cwd, mcpServers=[]))
        try:
            caps = _agy_models(data)["capabilities"]
        finally:
            if data.get("sessionId") and "close" in (
                rpc.capabilities.get("sessionCapabilities") or {}
            ):
                rpc.call("session/close", dict(sessionId=data["sessionId"]))
    return dict(models=list(caps), capabilities=caps)


def options(req, stop):
    if family(req.profile) == "deepseek":
        from shiros.deepseek_bridge import options as deep_options

        return deep_options(req, stop)
    extra_args = {"discover": True} if req.profile.startswith("opencode-") else {}
    with connection(req.profile, stop, **extra_args) as rpc:
        identity = _account(rpc, req.profile)
        quota = []
        if family(req.profile) == "codex":
            capabilities = _codex_models(rpc)
            models = list(capabilities)
            if req.quota:
                quota = limits(rpc)
            return dict(identity=identity, models=models, quota=quota, capabilities=capabilities)
        extra = _acp_catalog(rpc, req.profile)
        if family(req.profile) == "antigravity" and req.quota:
            quota = rpc.limits()
        return dict(identity=identity, quota=quota, **extra)


def quota(req, stop):
    if family(req.profile) == "deepseek":
        result = options(req.model_copy(update={"quota": True}), stop)
        if req.identity and req.identity != result["identity"]:
            raise AgentError("changed")
        return dict(identity=result["identity"], quota=result["quota"])
    with connection(req.profile, stop) as rpc:
        identity = _account(rpc, req.profile)
        if req.identity and req.identity != identity:
            raise AgentError("changed")
        values = (
            limits(rpc)
            if family(req.profile) == "codex"
            else (rpc.limits() if hasattr(rpc, "limits") else [])
        )
        return dict(identity=identity, quota=values)


def _codex_page(rpc, cursor, only_id=None, limit=50):
    return rpc.call(
        "thread/list",
        dict(
            limit=limit,
            archived=False,
            currentAccountOnly=True,
            useStateDbOnly=True,
            cursor=cursor or None,
            modelProviders=[],
            **({"includedThreadIds": [only_id]} if only_id else {}),
        ),
    )


def index(req, stop):
    """Use one native process for every page. Never fetch quotas or message bodies."""
    profile = req.profile
    if family(profile) == "deepseek":
        from shiros.deepseek_bridge import catalog as deep_catalog

        return deep_catalog(
            req.model_copy(update={"cursor": "", "quota": False}), stop, all_pages=True
        )
    codex = family(profile) == "codex"
    items, seen = {}, set()
    cursor = ""
    with connection(profile, stop) as rpc:
        identity = _account(rpc, profile)
        while True:
            if cursor in seen:
                raise AgentError("list")
            seen.add(cursor)
            page = _codex_page(rpc, cursor, limit=100) if codex else _acp_page(rpc, cursor)
            for raw in page.get("data" if codex else "sessions", []):
                row = _item(profile, identity, raw)
                if row["id"]:
                    items.setdefault(row["id"], dict(row, page=cursor))
            cursor = page.get("nextCursor")
            if not cursor:
                break
        extra = {}
        if codex:
            try:
                caps = _codex_models(rpc)
                extra.update(capabilities=caps, models=list(caps))
            except AgentError:
                pass
        if profile == "opencode":
            extra.update(_acp_catalog(rpc, profile))
        return dict(items=list(items.values()), identity=identity, **extra)


def resolve(req, stop, sid):
    with connection(req.profile, stop) as rpc:
        account = _account(rpc, req.profile)
        if account != req.identity:
            raise AgentError("changed")
        for raw in _codex_page(rpc, "", sid)["data"]:
            if raw.get("id") == sid:
                row = _item(req.profile, account, raw)
                req.session, req.handle, req.cwd = sid, row["handle"], row["cwd"]
                return _read(rpc, req, account)
    raise AgentError("changed")


def catalog(req, stop, *, only_id=None):
    if family(req.profile) == "deepseek":
        from shiros.deepseek_bridge import catalog as deep_catalog

        return deep_catalog(req, stop)
    with connection(req.profile, stop) as rpc:
        profile = req.profile
        account = _account(rpc, profile)
        quota = []
        extra = {}
        if family(profile) == "codex":
            page = _codex_page(rpc, req.cursor, only_id)
            rows = page["data"]
            if req.quota:
                quota = limits(rpc)
            if getattr(req, "with_models", False):
                try:
                    extra["capabilities"] = _codex_models(rpc)
                except AgentError:
                    # History remains usable if the model catalog is unavailable.
                    extra["capabilities"] = {}
        else:
            page = _acp_page(rpc, req.cursor)
            rows = page.get("sessions", [])
            if getattr(req, "with_models", False):
                try:
                    if profile.startswith("opencode-"):
                        with connection(profile, stop, discover=True) as probe:
                            if _account(probe, profile) != account:
                                raise AgentError("changed")
                            extra.update(_acp_catalog(probe, profile))
                    else:
                        extra.update(_acp_catalog(rpc, profile))
                except AgentError:
                    extra["capabilities"] = {}
            if family(profile) == "antigravity" and req.quota and hasattr(rpc, "limits"):
                quota = rpc.limits()
        items = [_item(profile, account, row) for row in rows]
        items.sort(key=lambda item: not item["host"])
        return dict(
            items=items, cursor=page.get("nextCursor"), quota=quota, identity=account, **extra
        )


def _codex_messages(turns):
    for turn in reversed(turns):
        for item in turn.get("items", []):
            kind = item.get("type")
            if kind == "userMessage":
                value = "\n".join(
                    c["text"]
                    for c in item.get("content", [])
                    if c.get("type") == "text" and c.get("text")
                )
                count = sum(
                    c.get("type") in ("image", "localImage") for c in item.get("content", [])
                )
                if count:
                    value = f"〔图片 × {count}〕\n" + value
                role = "user"
            elif kind == "agentMessage":
                value = item.get("text")
                role = "assistant"
            elif kind == "reasoning":
                value = "\n".join(s for s in item.get("summary", []) if isinstance(s, str))
                role = "summary"
            else:
                continue
            if value:
                yield {"role": role, "text": value}


def _codex_read(rpc, req, account):
    sid = req.session
    t = rpc.call("thread/read", dict(threadId=sid, includeTurns=False))["thread"]
    item = _item(req.profile, account, t)
    if sid != item["id"] or item["handle"] != req.handle:
        raise AgentError("changed")
    turns = rpc.call(
        "thread/turns/list",
        dict(threadId=sid, limit=10, sortDirection="desc", cursor=req.cursor or None),
    )
    recent = turns.get("data") or []
    busy = t.get("status", {}).get("type") == "active" or (
        recent and recent[0].get("status") == "inProgress"
    )
    locked = (
        "host"
        if item["host"]
        else "busy"
        if busy
        else "readonly"
        if t.get("canAcceptDirectInput") is False
        else ""
    )
    revision = stamp(item["handle"], item["updated"], t.get("modelProvider"), recent[:1])
    return dict(
        item=item,
        revision=revision,
        locked=locked,
        messages=list(_codex_messages(recent)),
        cursor=turns.get("nextCursor"),
        model=t.get("model"),
        provider=t.get("modelProvider"),
    )


def _update(method, params, sid):
    if method == "session/update" and params.get("sessionId") == sid:
        return params.get("update") or {}
    return {}


def _acp_read(rpc, req, account):
    if not rpc.capabilities.get("loadSession"):
        raise AgentError("load")
    # Resolve the trusted workspace in the native listing, never from a client-supplied path.
    page = _acp_page(rpc, req.page)
    row = next((x for x in page.get("sessions", []) if x["sessionId"] == req.session), None)
    if not row:
        raise AgentError("changed")
    item = _item(req.profile, account, row)
    if item["handle"] != req.handle or not item["cwd"]:
        raise AgentError("changed")
    history = []

    def collect(method, params):
        u = _update(method, params, req.session)
        kind = u.get("sessionUpdate")
        content = u.get("content") or {}
        if (
            kind not in ("user_message_chunk", "agent_message_chunk")
            or content.get("type") != "text"
        ):
            return
        role = "user" if kind.startswith("user") else "assistant"
        mid = u.get("messageId")
        if history and history[-1]["role"] == role and history[-1]["id"] == mid:
            history[-1]["text"] += content["text"]
        else:
            history.append(dict(id=mid, role=role, text=content["text"]))

    data = rpc.call(
        "session/load",
        dict(sessionId=req.session, cwd=item["cwd"], mcpServers=getattr(req, "mcp_servers", [])),
        notify=collect,
    )
    if data.get("sessionId", req.session) != req.session:
        raise AgentError("changed")
    if req.profile.startswith("opencode-"):
        from shiros.opencode_bridge import remember

        info = remember(rpc, data)
    elif family(req.profile) == "antigravity":
        info = _agy_models(data)
    else:
        info = dict(model="shiros/gemma")
    return dict(
        item=item,
        revision=stamp(item["handle"], [(m["role"], m["text"]) for m in history]),
        messages=history,
        locked="",
        **info,
    )


def _read(rpc, req, account):
    if not req.session or req.handle != stamp(account, req.session, req.cwd):
        raise AgentError("changed")
    if family(req.profile) == "codex":
        return _codex_read(rpc, req, account)
    return _acp_read(rpc, req, account)


def read(req, stop):
    if family(req.profile) == "deepseek":
        from shiros.deepseek_bridge import read as deep_read

        return deep_read(req, stop)
    with connection(req.profile, stop) as rpc:
        return _read(rpc, req, _account(rpc, req.profile))


def _skydive_skill(rpc, cwd):
    rows = rpc.call("skills/list", {"cwds": [cwd]})["data"]
    matches = [
        s
        for row in rows
        for s in row["skills"]
        if s.get("enabled")
        and s.get("pluginId") == "computer-use@openai-bundled"
        and s.get("name") == "computer-use:computer-use"
        and s.get("path")
    ]
    if len(matches) != 1:
        raise AgentError("skydive_missing")
    return dict(type="skill", name=matches[0]["name"], path=matches[0]["path"])


def _skydive_check(rpc, sid):
    # Fixed local probe. Never send app names or window titles to the model.
    for code, expected in (
        (
            'if (!globalThis.sky) { const {sky} = await import("@oai/sky"); globalThis.sky = sky; }'
            " nodeRepl.write(typeof sky.list_apps)",
            "function",
        ),
        ("nodeRepl.write(String(Array.isArray(await sky.list_apps())))", "true"),
    ):
        response = rpc.call(
            "mcpServer/tool/call",
            dict(
                threadId=sid,
                server="node_repl",
                tool="js",
                arguments=dict(code=code, title="ShirOS · Skydive"),
            ),
            timeout=45,
        )
        if response.get("isError") or not any(
            item.get("text", "").strip() == expected for item in response.get("content", [])
        ):
            raise AgentError("skydive_unavailable")


def _codex_send(rpc, req, state, emit):
    images = getattr(req, "images", [])
    effort = getattr(req, "effort", "")
    if images or effort:
        caps = _codex_models(rpc).get(req.model)
        if not caps:
            raise AgentError("model")
        if images and not caps["images"]:
            raise AgentError("vision")
        if effort and effort not in caps["efforts"]:
            raise AgentError("effort")
    servers = {
        s["name"]: dict(
            command=s["command"],
            args=s["args"],
            env_vars=[p["name"] for p in s["env"]],
            tool_timeout_sec=140,
            enabled_tools=["delegate", "status"],
            required=True,
            startup_timeout_sec=24,
            tools={"delegate": {"approval_mode": "approve"}},
        )
        for s in getattr(req, "mcp_servers", [])
    }
    working = getattr(req, "work_mode", False)
    skydive = getattr(req, "skydive", False)
    if skydive and not working:
        raise AgentError("invalid")
    cwd = workdir(req) if working else (state["item"]["cwd"] if state else rpc.cwd)
    if not cwd:
        raise AgentError("changed")
    # Codex merges config overrides. An empty table alone leaves existing MCPs enabled.
    config = rpc.call("config/read", dict(includeLayers=False, cwd=cwd))["config"]
    existing = config.get("mcp_servers") or {}
    if set(existing).intersection(servers):
        raise AgentError("delegates")
    if not working:
        servers = {**{name: {"enabled": False} for name in existing}, **servers}
    opts = dict(
        approvalPolicy="never",
        sandbox="read-only",
        config={
            "mcp_servers": servers,
            "web_search": "disabled",
            "features": {
                "shell_tool": False,
                "multi_agent": False,
                "goals": False,
                "view_image": False,
                "apps": False,
                "plugins": False,
                "hooks": False,
                "memories": False,
            },
            "approval_policy": "never",
        },
    )
    if working:
        opts = dict(
            approvalPolicy="on-request",
            approvalsReviewer="user",
            sandbox="workspace-write",
            config={"mcp_servers": servers} if servers else {},
        )
    if skydive:
        skill = _skydive_skill(rpc, cwd)
        # Use the native profile's policy only after a separate, single-turn decision.
        # Never opt a profile into full access or silently retry with a weaker sandbox.
        opts.pop("sandbox")
        policy = config.get("sandbox_mode") or "read-only"
        expected = {
            "read-only": "readOnly",
            "workspace-write": "workspaceWrite",
            "danger-full-access": "dangerFullAccess",
        }.get(policy)
        if not expected:
            raise AgentError("policy")
        opts["config"]["features"] = {"shell_tool": False, "multi_agent": False}
        detail = (
            "可查看屏幕、操作键鼠，窗口内容可能发送给 Codex。仅允许本次任务。\n"
            f"工作目录 {cwd}\nCodex 沙箱 {policy}"
        )
        if expected == "dangerFullAccess":
            detail += "\n当前 Codex 配置为完全访问，命令、文件和网络访问不限于工作目录。"
        if not req._review.ask("Skydive 桌面操作", detail)[0]:
            raise AgentError("skydive_declined")
    if getattr(req, "model", ""):
        opts["model"] = req.model
    if state:
        result = rpc.call("thread/resume", dict(threadId=req.session, excludeTurns=True, **opts))
        t = result["thread"]
        if (
            t["id"] != req.session
            or t["cwd"] != state["item"]["cwd"]
            or t.get("modelProvider") != state.get("provider")
        ):
            raise AgentError("changed")
    else:
        result = rpc.call("thread/start", dict(cwd=cwd, **opts))
        t = result["thread"]
    if working and (
        result.get("approvalPolicy") != "on-request"
        or result.get("approvalsReviewer") != "user"
        or (result.get("sandbox") or {}).get("type") != (expected if skydive else "workspaceWrite")
        or not result.get("cwd")
        or not Path(result["cwd"]).samefile(cwd)
    ):
        raise AgentError("policy")
    if opts.get("model") and result.get("model") != opts["model"]:
        raise AgentError("model")
    sid = t["id"]
    emit("session", id=sid, model=result.get("model"))
    inputs = [dict(type="image", url=image) for image in images]
    if skydive:
        _skydive_check(rpc, sid)
        emit("activity", text="Skydive · 桌面连接已验证", status="completed", item_id="skydive")
        inputs.append(skill)
        inputs.append(
            dict(
                type="text",
                text=(
                    "本轮桌面操作请使用 Computer Use (Skydive)，遵守该技能的确认规则。"
                    "仅操作本次请求指定的应用和内容。工具失败时请说明，不改用其他方式控制桌面。"
                ),
            )
        )
    inputs.append(dict(type="text", text=req.text))
    params = dict(threadId=sid, input=inputs)
    if effort:
        params["effort"] = effort
    start = rpc.call("turn/start", params)
    tid = start["turn"]["id"]
    chunks = set()
    if working:
        rpc.review = lambda method, p: req._review.handle(method, p, sid, tid)

    def consume(method, p):
        if p.get("threadId") != sid or p.get("turnId", tid) != tid:
            return
        if working and method == "item/fileChange/patchUpdated":
            req._review.changes[p["itemId"]] = p.get("changes", [])
        if working and method in ("item/started", "item/completed"):
            item = p.get("item") or {}
            if item.get("type") == "fileChange":
                req._review.changes[item["id"]] = item.get("changes", [])
            if label := activity(item):
                status = item.get("status", "")
                emit("activity", text=label, status=status, item_id=item.get("id"))
        if method == "item/agentMessage/delta":
            chunks.add(p.get("itemId"))
            emit("text", text=p["delta"])
        elif method == "item/reasoning/summaryTextDelta":
            emit("summary", text=p["delta"])
        elif method == "item/completed":
            item = p.get("item") or {}
            if (
                item.get("type") == "agentMessage"
                and item.get("id") not in chunks
                and item.get("text")
            ):
                emit("text", text=item["text"])
        elif method == "thread/tokenUsage/updated":
            usage = p.get("tokenUsage") or {}
            emit(
                "usage",
                used=(usage.get("last") or {}).get("totalTokens"),
                size=usage.get("modelContextWindow"),
            )
        elif method == "turn/completed" and p["turn"]["id"] == tid:
            return p["turn"]["status"]

    def cancel():
        rpc.request("turn/interrupt", dict(threadId=sid, turnId=tid))

    timeout = None if effort == "persistent" else 1200
    status = rpc.wait(None, notify=consume, timeout=timeout, cancel=cancel)
    if status != "completed":
        raise AgentError("stopped" if status == "interrupted" else "incomplete")


def _acp_send(rpc, req, state, emit):
    sid = req.session
    data = state
    if not state:
        data = rpc.call(
            "session/new", dict(cwd=rpc.cwd, mcpServers=getattr(req, "mcp_servers", []))
        )
        sid = data["sessionId"]
    requested = getattr(req, "model", "")
    effort = getattr(req, "effort", "")
    actual = data.get("model")
    if family(req.profile) == "antigravity":
        info = data if state else _agy_models(data)
        caps = info["capabilities"]
        actual = info["model"]
        target = requested or actual
        if selected := getattr(req, "orchestrator", None):
            if not caps.get(target, {}).get("orchestrator") or effort:
                raise AgentError("orchestrator")
            antigravity_orchestrator.check(selected, caps)
        if requested and target not in caps:
            # Older saved configurations contain a complete variant ID.
            base, _, level = requested.rpartition("-")
            if level not in caps.get(base, {}).get("efforts", []):
                raise AgentError("model")
            target, effort = base, effort or level
        if effort and effort not in caps.get(target, {}).get("efforts", []):
            raise AgentError("effort")
        if target != actual or (effort and effort != info["effort"]):
            if effort or (
                not caps[target]["efforts"] and target not in antigravity_orchestrator.PRESETS
            ):
                # One atomic variant selection avoids setting the thought level on the old model.
                variant = f"{target}-{effort}" if effort else target
                rpc.call("session/set_model", dict(sessionId=sid, modelId=variant))
            else:
                # Confirm the preset or family. ACP doesn't echo the underlying
                # Orchestrator roles set through the CLI's session-only overlay.
                updated = rpc.call(
                    "session/set_config_option", dict(sessionId=sid, configId="model", value=target)
                )
                if _acp_option(updated, "model").get("currentValue") != target:
                    raise AgentError("changed")
            actual = target
    if req.profile.startswith("opencode-"):
        from shiros.opencode_bridge import select

        actual = select(rpc, sid, rpc.openc_state if state else data, requested, effort)
    elif req.profile == "opencode":
        if effort:
            raise AgentError("effort")
        if requested and requested != "shiros/gemma":
            raise AgentError("model")
        actual = "shiros/gemma"
    emit("session", id=sid, model=actual)

    def consume(method, p):
        u = _update(method, p, sid)
        kind = u.get("sessionUpdate")
        content = u.get("content") or {}
        if kind == "agent_message_chunk" and content.get("type") == "text":
            emit("text", text=content["text"])
        elif kind == "usage_update":
            emit("usage", used=u.get("used"), size=u.get("size"))
        elif kind == "tool_call":
            emit("activity", text="工具请求")

    def cancel():
        rpc.write(method="session/cancel", params={"sessionId": sid})

    result = rpc.call(
        "session/prompt",
        dict(sessionId=sid, prompt=[dict(type="text", text=req.text)]),
        notify=consume,
        timeout=1200,
        cancel=cancel,
    )
    if result.get("stopReason") != "end_turn":
        raise AgentError("stopped" if result.get("stopReason") == "cancelled" else "incomplete")


def send(req, stop, emit):
    orchestrator = getattr(req, "orchestrator", None)
    if orchestrator:
        if (
            family(req.profile) != "antigravity"
            or getattr(req, "model", "") not in antigravity_orchestrator.PRESETS
            or getattr(req, "effort", "")
        ):
            raise AgentError("orchestrator")
        antigravity_orchestrator.check(orchestrator)
    if family(req.profile) == "deepseek":
        from shiros.deepseek_bridge import send as deep_send

        return deep_send(req, stop, emit)
    if not req.confirm or not req.text.strip() or req.cursor:
        raise AgentError("confirm")
    if req.profile.startswith("opencode-") and not getattr(req, "model", ""):
        raise AgentError("model")
    extra = {}
    if orchestrator:
        extra["orchestrator"] = dict(orchestrator)
    if getattr(req, "mcp_servers", []):
        extra["mcp_servers"] = req.mcp_servers
    with connection(req.profile, stop, send=True, **extra) as rpc:
        account = _account(rpc, req.profile)
        if not req.identity or req.identity != account:
            raise AgentError("changed")
        state = None
        if req.session:
            state = _read(rpc, req, account)
            if state["locked"]:
                raise AgentError(state["locked"])
            if req.revision != state["revision"]:
                raise AgentError("changed")
        elif req.revision or req.handle or req.cwd:
            raise AgentError("changed")
        if stop.is_set():
            raise AgentError("stopped")
        if family(req.profile) == "codex":
            _codex_send(rpc, req, state, emit)
        else:
            _acp_send(rpc, req, state, emit)
