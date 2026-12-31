"""Codex server requests belong to a single local run and expire with the stream."""

import json
import threading
import time
from pathlib import Path
from uuid import uuid4

from shiros.agent_transport import ROOT, AgentError

COMMAND = "item/commandExecution/requestApproval"
FILES = "item/fileChange/requestApproval"
PERMS = "item/permissions/requestApproval"
MCP = "mcpServer/elicitation/request"
QUESTION = "item/tool/requestUserInput"


def workdir(req):
    if not req.work_mode:
        return ""
    if not req.profile.startswith("codex"):
        raise AgentError("invalid")
    original = req.cwd if req.session else req.workspace
    if not original:
        if req.session:
            raise AgentError("workspace")
        return str(ROOT / "profiles" / req.profile / "workspace")
    original = original.removeprefix("\\\\?\\")
    folder = Path(original)
    if not folder.is_absolute() or original.startswith(("//", "\\\\")):
        raise AgentError("workspace")
    try:
        folder = folder.resolve(strict=True)
        if not folder.is_dir() or folder == folder.parent:
            raise AgentError("workspace")
    except (OSError, RuntimeError, ValueError) as exc:
        raise AgentError("workspace") from exc
    return str(folder)


def activity(item):
    kind = item.get("type")
    if kind == "commandExecution":
        return "终端 · " + str(item.get("command") or "")[:500]
    if kind == "fileChange":
        return "文件 · " + "、".join(c.get("path", "") for c in item.get("changes", []))[:500]
    if kind == "mcpToolCall":
        return f"工具 · {item.get('server')} / {item.get('tool')}"
    if kind == "webSearch":
        return "联网搜索 · " + str(item.get("query") or "")[:300]
    return ""


class Review:
    def __init__(self, stop, emit):
        self.stop = stop
        self.emit = emit
        self.lock = threading.Lock()
        self.pending = None
        self.ready = threading.Event()
        self.changes = {}

    def answer(self, key, accept, answers):
        with self.lock:
            if not key or self.pending != key or self.stop.is_set() or self.ready.is_set():
                raise AgentError("expired")
            self.result = (accept, answers)
            self.ready.set()

    def ask(self, kind, detail, questions=None):
        key = uuid4().hex
        with self.lock:
            self.pending = key
            self.ready.clear()
        self.emit("approval", approval_id=key, operation=kind, detail=detail, questions=questions)
        deadline = time.monotonic() + 300
        try:
            while not self.stop.is_set() and time.monotonic() < deadline:
                if self.ready.wait(0.1) and not self.stop.is_set():
                    return self.result
            return False, {}
        finally:
            with self.lock:
                self.pending = None
            self.emit("resolved", approval_id=key)

    def handle(self, method, params, sid, tid):
        matches = params.get("threadId") == sid and params.get("turnId") == tid
        if method == QUESTION:
            questions = params.get("questions", [])
            if not matches or not questions or any(q.get("isSecret") for q in questions):
                return {"answers": {}}
            ok, values = self.ask("补充信息", "", questions)
            return {
                "answers": {
                    q["id"]: {"answers": [values[q["id"]]]}
                    for q in questions
                    if ok and values.get(q["id"])
                }
            }
        if method == MCP:
            schema = params.get("requestedSchema") or {}
            if (
                matches
                and params.get("mode") == "form"
                and not schema.get("properties")
                and not schema.get("required")
                and params.get("message")
            ):
                detail = str(params.get("serverName")) + "\n" + params["message"]
                if self.ask("MCP 工具确认", detail)[0]:
                    return {"action": "accept", "content": {}}
            return {"action": "decline"}
        if method not in (COMMAND, FILES, PERMS):
            return None
        fields = {
            k: params[k]
            for k in (
                "command",
                "cwd",
                "reason",
                "networkApprovalContext",
                "additionalPermissions",
                "permissions",
                "grantRoot",
                "environmentId",
                "kind",
            )
            if params.get(k) is not None
        }
        if method == FILES:
            fields["changes"] = self.changes.get(params.get("itemId"), [])
            matches = matches and bool(fields["changes"] or fields.get("grantRoot"))
        elif method == COMMAND:
            choices = params.get("availableDecisions")
            matches = matches and bool(
                fields.get("command") or fields.get("networkApprovalContext")
            )
            matches = matches and (choices is None or "accept" in choices)
        else:
            matches = matches and bool(fields.get("permissions"))
        label = {COMMAND: "执行命令", FILES: "修改文件", PERMS: "本轮追加权限"}[method]
        detail = json.dumps(fields, ensure_ascii=False, indent=2)
        ok = matches and self.ask(label, detail)[0]
        if method == PERMS:
            return {"scope": "turn", "permissions": params["permissions"] if ok else {}}
        return {"decision": "accept" if ok else "decline"}
