"""Local protocol fixtures. No user account, history, or network service is used."""

import base64
import io
import json
import queue
import sqlite3
import threading
from contextlib import contextmanager
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from shiros import agent_transport as transport
from shiros import native_agents as agents
from shiros import opencode_history as archive
from shiros.agent_transport import AgentError
from shiros.apps.native_agents import Request, mount


class Rpc:
    cwd = "work"
    capabilities = {"loadSession": True, "sessionCapabilities": {"list": {}}}

    def __init__(self):
        self.calls = []
        self.body = "native"
        self.account = "first"
        self.sid = "threadA"
        self.turn = "complete"

    def call(self, method, params, **opts):
        self.calls.append((method, params))
        t = dict(
            id=self.sid,
            cwd=self.cwd,
            preview="Example",
            status={"type": "notLoaded"},
            modelProvider="test",
        )
        row = dict(sessionId=self.sid, cwd=self.cwd, title="Example")
        if method == "config/read":
            return {"config": {"mcp_servers": {"existing": {"command": "never_run"}}}}
        if method == "account/read":
            return {"account": {"type": "chatgpt", "email": "private"}, "userId": self.account}
        if method == "model/list":
            return {
                "data": [
                    {
                        "id": "vision",
                        "inputModalities": ["text", "image"],
                        "isDefault": True,
                        "supportedReasoningEfforts": [
                            {"reasoningEffort": e} for e in ("high", "ultra", "persistent")
                        ],
                    },
                    {"id": "plain", "inputModalities": ["text"]},
                ]
            }
        if method == "account/rateLimits/read":
            return {"rateLimits": {"primary": {"usedPercent": 61, "windowDurationMins": 300}}}
        if method == "thread/list":
            assert params["currentAccountOnly"]
            assert params["useStateDbOnly"] is True
            return {"data": [t]}
        if method in ("thread/read", "thread/resume", "thread/start"):
            if method != "thread/read":
                if params["sandbox"] == "workspace-write":
                    assert params["approvalPolicy"] == "on-request"
                    assert params["approvalsReviewer"] == "user"
                    assert "features" not in params["config"]
                    assert "existing" not in params["config"].get("mcp_servers", {})
                    return dict(
                        thread=t,
                        cwd=self.cwd,
                        sandbox={"type": "workspaceWrite"},
                        approvalPolicy="on-request",
                        approvalsReviewer="user",
                    )
                assert params["config"]["mcp_servers"]["existing"] == {"enabled": False}
            return {"thread": t, "model": params.get("model", "")}
        if method == "thread/turns/list":
            return {
                "data": [
                    dict(
                        status=self.turn,
                        items=[
                            dict(type="userMessage", content=[dict(type="text", text="one")]),
                            dict(type="reasoning", summary=["short"], content=["private"]),
                            dict(type="agentMessage", text=self.body),
                        ],
                    )
                ]
            }
        if method == "turn/start":
            return {"turn": {"id": "t"}}
        if method == "session/list":
            return {"sessions": [row]}
        if method == "session/load":
            for kind, content in [
                ("user_message_chunk", "one"),
                ("agent_thought_chunk", "private"),
                ("agent_message_chunk", self.body),
            ]:
                opts["notify"](
                    "session/update",
                    dict(
                        sessionId=self.sid,
                        update=dict(sessionUpdate=kind, content=dict(type="text", text=content)),
                    ),
                )
            return {}
        if method == "session/prompt":
            for sid, kind in [
                ("other", "agent_message_chunk"),
                (self.sid, "agent_thought_chunk"),
                (self.sid, "agent_message_chunk"),
            ]:
                opts["notify"](
                    "session/update",
                    dict(
                        sessionId=sid,
                        update=dict(sessionUpdate=kind, content=dict(type="text", text="ok")),
                    ),
                )
            return {"stopReason": "end_turn"}
        raise AssertionError(method)

    def wait(self, idx, notify, **kwargs):
        self.timeout = kwargs["timeout"]
        for sid in ["other", self.sid]:
            for event in (
                "agentMessage/delta",
                "reasoning/textDelta",
                "reasoning/summaryTextDelta",
            ):
                notify("item/" + event, dict(threadId=sid, turnId="t", delta="ok"))
        return notify(
            "turn/completed", dict(threadId=self.sid, turn=dict(id="t", status="completed"))
        )


@pytest.fixture
def client(monkeypatch):
    rpc = Rpc()

    @contextmanager
    def fake(*args, **kwargs):
        yield rpc

    monkeypatch.setattr(agents, "connection", fake)
    monkeypatch.setattr(agents, "_HOST", "another")
    app = FastAPI()

    def admin(scope):
        if rpc.account == "denied":
            raise PermissionError()

    mount(app, SimpleNamespace(require_backup_admin=admin), uuid4(), lambda flag: "owner")
    with TestClient(app) as http:

        def call(action, **data):
            return http.post("/ui-api/native/" + action, json=data)

        yield call, rpc


def ready(call, profile):
    catalog = call("list", profile=profile, quota=True).json()
    assert "private" not in str(catalog)
    assert catalog["identity"] != "first"
    if profile == "codex":
        assert catalog["quota"][0]["remaining"] == 39
    item = catalog["items"][0]
    req = dict(
        profile=profile,
        session=item["id"],
        cwd=item["cwd"],
        handle=item["handle"],
        identity=catalog["identity"],
    )
    info = call("read", **req).json()
    assert "private" not in str(info)
    assert [i["text"] for i in info["messages"] if i["role"] != "summary"] == ["one", "native"]
    return dict(**req, revision=info["revision"], run_id=str(uuid4()), text="next", confirm=True)


@pytest.mark.parametrize("profile", ["codex", "opencode", "antigravity"])
def test_original_continuation(client, profile):
    call, rpc = client
    req = ready(call, profile)
    events = [json.loads(line) for line in call("send", **req).iter_lines()]
    assert events[0]["id"] == "threadA"
    assert [e["kind"] for e in events] == (
        ["session", "text", "summary", "done"]
        if profile == "codex"
        else ["session", "text", "done"]
    )
    name, args = rpc.calls[-1]
    assert name in ("turn/start", "session/prompt")
    assert args.get("sessionId", args.get("threadId")) == "threadA"
    assert "native" not in str(args)
    assert "busy" in call("send", **req).text


@pytest.mark.parametrize(
    "change,code",
    [
        ("account", "changed"),
        ("host", "host"),
        ("text", "changed"),
        ("turn", "busy"),
        ("confirm", "confirm"),
        ("handle", "changed"),
        ("cwd", "changed"),
    ],
)
def test_no_silent_fork_or_cross_account_write(client, monkeypatch, change, code):
    call, rpc = client
    req = ready(call, "codex")
    if change == "host":
        monkeypatch.setattr(agents, "_HOST", "threadA")
    elif change == "account":
        rpc.account = "second"
    elif change == "text":
        rpc.body = "updated"
    elif change == "turn":
        rpc.turn = "inProgress"
    elif change == "confirm":
        req["confirm"] = False
    else:
        req[change] = "invalid"
    assert json.loads(call("send", **req).text)["error"] == code
    assert not any(m in ("turn/start", "thread/start", "thread/resume") for m, _ in rpc.calls)


def test_inline_routes_and_keeps_authorized_context(monkeypatch):
    from shiros.apps.native_agents import _inline

    saved = []
    forwarded = []
    events = []
    tid = uuid4()
    turns = [
        dict(question="older", answer="not shared", metadata={}),
        dict(question="second", answer="visible", metadata={}),
        dict(question="third", answer="recent", metadata={}),
    ]

    def dispatch(req, stop, emit):
        forwarded.append(req.text)
        emit("session", id="native", model="sample")
        emit("text", text="reply")

    monkeypatch.setattr(agents, "send", dispatch)
    for count in (0, 2):
        req = Request(
            profile="codex",
            confirm=True,
            identity="current",
            text="ask",
            thread=tid,
            inline=True,
            share_count=count,
        )
        _inline(
            req,
            "me",
            "scope",
            threading.Event(),
            lambda k, **d: events.append(k),
            lambda args: turns,
            lambda *args: saved.append(args) or uuid4(),
        )
    assert forwarded[0] == "ask" and "older" not in forwarded[1] and "visible" in forwarded[1]
    assert all(s[1] == tid and s[2] == "ask" for s in saved)
    assert saved[-1][4]["native"]["shared"] == 2 and events[-1] == "saved"


def _picture():
    raw = io.BytesIO()
    Image.new("RGB", (3, 2), "red").save(raw, format="PNG")
    return "data:image/png;base64," + base64.b64encode(raw.getvalue()).decode()


@pytest.mark.parametrize("effort", ["high", "ultra", "persistent"])
def test_codex_original_images_and_effort(client, effort):
    call, rpc = client
    opts = call("options", profile="codex").json()
    assert opts["capabilities"]["vision"]["images"]
    assert effort in opts["capabilities"]["vision"]["efforts"]
    assert (
        call("list", profile="codex", with_models=True).json()["capabilities"]
        == opts["capabilities"]
    )
    req = ready(call, "codex")
    img = _picture()
    events = call("send", **req, model="vision", effort=effort, images=[img, img]).text
    assert "done" in events and img not in events
    body = rpc.calls[-1][1]
    assert body["effort"] == effort
    assert body["input"] == [{"type": "image", "url": img}] * 2 + [{"type": "text", "text": "next"}]
    assert rpc.timeout == (None if effort == "persistent" else 1200)


@pytest.mark.parametrize(
    "field,bad,code",
    [
        ("images", ["file:///private"], "image"),
        ("images", ["data:image/png;base64,YWJj"], "image"),
        ("effort", "invalid", "effort"),
        ("model", "plain", "vision"),
    ],
)
def test_reject_invalid_native_input(client, field, bad, code):
    call, rpc = client
    data = {**ready(call, "codex"), "model": "vision", "images": [_picture()], field: bad}
    assert code in call("send", **data).text
    assert not any(m in {"thread/resume", "turn/start"} for m, _ in rpc.calls)


def test_persistent_wait_can_be_cancelled():
    rpc = transport.Rpc.__new__(transport.Rpc)
    rpc.stop = threading.Event()
    rpc.stop.set()
    interrupted = []
    with pytest.raises(AgentError, match="stopped"):
        rpc.wait(None, timeout=None, cancel=lambda: interrupted.append(True))
    assert interrupted == [True]


def test_skydive_scope_and_preview(client, tmp_path):
    from shiros.apps.native_agents import _preview

    call, _ = client
    for profile, work, handoff in [
        ("codex", False, False),
        ("opencode", True, False),
        ("codex", True, True),
    ]:
        result = call(
            "send",
            profile=profile,
            work_mode=work,
            handoff=handoff,
            skydive=True,
            run_id=str(uuid4()),
        )
        assert result.status_code == 400
    req = Request(profile="codex", work_mode=True, workspace=str(tmp_path))
    before = _preview(req, "owner", "scope")
    req.skydive = True
    assert before["stamp"] != _preview(req, "owner", "scope")["stamp"]


@pytest.mark.parametrize("scenario", ["ok", "missing", "denied", "failed", "policy"])
def test_skydive_turn(tmp_path, scenario):
    rpc = Rpc()
    calls = []
    skill = dict(
        name="computer-use:computer-use",
        path="plugin/SKILL.md",
        pluginId="computer-use@openai-bundled",
        enabled=scenario != "missing",
    )

    def call(method, params, **opts):
        calls.append((method, params))
        if method == "config/read":
            return {"config": {"sandbox_mode": "workspace-write"}}
        if method == "skills/list":
            return {"data": [{"skills": [skill]}]}
        if method == "thread/start":
            assert "sandbox" not in params
            return dict(
                thread={"id": rpc.sid},
                cwd=str(tmp_path),
                approvalPolicy="on-request",
                approvalsReviewer="user",
                sandbox={
                    "type": ("dangerFullAccess" if scenario == "policy" else "workspaceWrite")
                },
            )
        if method == "mcpServer/tool/call":
            assert params["threadId"] == rpc.sid and params["server"] == "node_repl"
            code = params["arguments"]["code"]
            assert "private task" not in code
            return dict(
                isError=scenario == "failed",
                content=[{"text": "function" if "@oai/sky" in code else "true"}],
            )
        assert method == "turn/start"
        return {"turn": {"id": "t"}}

    rpc.call = call
    req = Request(
        profile="codex", text="private task", work_mode=True, skydive=True, workspace=str(tmp_path)
    )
    req._review = SimpleNamespace(ask=lambda *args: (scenario != "denied", {}))
    if scenario != "ok":
        expected = {
            "missing": "skydive_missing",
            "denied": "skydive_declined",
            "failed": "skydive_unavailable",
            "policy": "policy",
        }
        with pytest.raises(AgentError, match=expected[scenario]):
            agents._codex_send(rpc, req, None, lambda *a, **kw: None)
        assert not any(m == "turn/start" for m, _ in calls)
        if scenario != "failed":
            assert not any(m == "mcpServer/tool/call" for m, _ in calls)
        return
    agents._codex_send(rpc, req, None, lambda *a, **kw: None)
    assert calls[-1][0] == "turn/start"
    inputs = calls[-1][1]["input"]
    assert inputs[0] == dict(type="skill", name=skill["name"], path=skill["path"])
    assert inputs[-1] == dict(type="text", text=req.text)


def test_work_mode_resumes_with_user_review(client, tmp_path):
    call, rpc = client
    rpc.cwd = str(tmp_path)
    req = ready(call, "codex")
    events = [json.loads(line) for line in call("send", **req, work_mode=True).iter_lines()]
    assert events[-1]["kind"] == "done"
    assert rpc.calls[-2][0] == "thread/resume"
    assert call("send", profile="opencode", work_mode=True, run_id=str(uuid4())).status_code == 400
    assert call("review", profile="codex", run_id=req["run_id"]).json()["error"] == "expired"


def test_review_is_single_use_and_scoped():
    from shiros.codex_review import COMMAND, FILES, MCP, PERMS, Review

    received = []

    def emit(kind, **data):
        if kind == "approval":
            received.append(data)
            with pytest.raises(AgentError, match="expired"):
                review.answer("stale", True, {})
            review.answer(data["approval_id"], True, {})
            with pytest.raises(AgentError, match="expired"):
                review.answer(data["approval_id"], True, {})

    review = Review(threading.Event(), emit)
    params = dict(threadId="s", turnId="t", command="echo ok")
    assert review.handle(COMMAND, params, "s", "other") == {"decision": "decline"}
    assert review.handle(COMMAND, {**params, "availableDecisions": ["decline"]}, "s", "t") == {
        "decision": "decline"
    }
    assert not received
    assert review.handle(COMMAND, params, "s", "t") == {"decision": "accept"}
    review.changes["file"] = [{"path": "test", "diff": "+ok"}]
    assert review.handle(FILES, {**params, "itemId": "file"}, "s", "t")["decision"] == "accept"
    assert "+ok" in received[-1]["detail"]
    permissions = {"network": {"enabled": True}}
    assert review.handle(PERMS, {**params, "permissions": permissions}, "s", "t") == {
        "permissions": permissions,
        "scope": "turn",
    }
    assert review.handle(MCP, {**params, "mode": "url"}, "s", "t") == {"action": "decline"}
    assert len(received) == 3


def test_preview_full_history_and_head_change(monkeypatch):
    rpc = Rpc()

    @contextmanager
    def connection(*args, **kwargs):
        yield rpc

    monkeypatch.setattr(agents, "connection", connection)
    app = FastAPI()
    scope = uuid4()
    turns = [dict(question=str(i), answer="other", metadata={}) for i in range(25)]
    turns.append(
        dict(
            question="private",
            answer="native",
            metadata={"native": {"id": rpc.sid, "profile": "codex"}},
        )
    )
    mount(
        app,
        SimpleNamespace(require_backup_admin=lambda s: None),
        scope,
        lambda flag: "actor",
        load_history=lambda args: turns,
        save=lambda *args: uuid4(),
    )
    with TestClient(app) as http:
        data = dict(
            profile="codex",
            inline=True,
            text="question",
            confirm=True,
            thread=str(uuid4()),
            run_id=str(uuid4()),
            identity=agents._account(rpc, "codex"),
        )
        for count, expected in [(0, 0), (16, 15), (-1, 25)]:
            data["share_count"] = count
            preview = http.post("/ui-api/native/preview", json=data).json()
            assert len(preview["context"]) == expected
            assert preview["resume"] and "private" not in str(preview)
        assert any(
            m == "thread/list" and p.get("includedThreadIds") == [rpc.sid] for m, p in rpc.calls
        )
        data["preview_stamp"] = preview["stamp"]
        turns[0]["answer"] = "changed"
        assert "changed" in http.post("/ui-api/native/send", json=data).text
        assert not any(m == "turn/start" for m, _ in rpc.calls)
        data["run_id"] = str(uuid4())
        data["preview_stamp"] = http.post("/ui-api/native/preview", json=data).json()["stamp"]
        assert "saved" in http.post("/ui-api/native/send", json=data).text
        assert rpc.calls[-1][0] == "turn/start"
        assert "changed" in str(rpc.calls[-1]) and "private" not in str(rpc.calls[-1])


def test_owner_only(client):
    call, rpc = client
    assert call("list", profile="codex", binary="other").status_code == 400
    assert call("terminal", profile="codex", confirm=True).status_code == 400
    rpc.account = "denied"
    for action in ("send", "stop", "read", "list", "terminal"):
        assert call(action, profile="codex").status_code == 403
    assert not rpc.calls


def test_do_not_forward_ambient_secrets(tmp_path, monkeypatch):
    monkeypatch.setattr(transport, "ROOT", tmp_path)
    monkeypatch.setattr(transport, "binary", lambda p: "fixed")
    monkeypatch.setenv("OPENAI_API_KEY", "secret")
    monkeypatch.setenv("CODEX_HOME", "primary")
    monkeypatch.setenv("OPENCODE_CONFIG_CONTENT", "secret")
    for profile in transport.PROFILES:
        args, env, cwd = transport.launch(profile)
        assert "secret" not in env.values()
        assert cwd.is_relative_to(tmp_path)
        if profile == "opencode":
            assert env["XDG_DATA_HOME"].startswith(str(tmp_path))
            assert json.loads(env["OPENCODE_CONFIG_CONTENT"])["permission"] == "deny"
        if profile == "codex-alt":
            assert env["CODEX_HOME"] != "primary"
            assert "cli_auth_credentials_store" in str(args)


def test_quota_fractions_use_native_buckets():
    assert transport._buckets(
        [
            {
                "name": "Model group",
                "buckets": [
                    dict(window="weekly", remaining_fraction=0.12345),
                    dict(window="5h", remaining_fraction=0),
                    dict(window="monthly"),
                ],
            }
        ]
    ) == [
        dict(group="Model group", name="", minutes=10080, remaining=12.3, resetDate=None),
        dict(group="Model group", name="", minutes=300, remaining=0, resetDate=None),
    ]


def test_snapshot_import_is_explicit_and_uses_copy_only(tmp_path, monkeypatch):
    origin = tmp_path / "opencode.db"
    original = sqlite3.connect(origin)
    original.execute("PRAGMA journal_mode=WAL")
    original.execute("CREATE TABLE session(id,title,time_updated,time_archived,parent_id)")
    original.execute("INSERT INTO session VALUES('ses_1','title',1234,NULL,NULL)")
    original.commit()
    monkeypatch.setattr(transport, "ROOT", tmp_path / "private")
    monkeypatch.setattr(transport, "binary", lambda profile: "fixed")
    monkeypatch.setattr(archive, "source", lambda: origin)
    before = {p: p.read_bytes() for p in tmp_path.glob("opencode.db*")}
    req = Request(profile="opencode")
    row = archive.history(req)["items"][0]
    req.session, req.handle = row["id"], row["handle"]
    with pytest.raises(AgentError, match="confirm"):
        archive.history(req, copy=True)
    req.confirm = True

    def cli(program, env, cwd, action, arg):
        assert str(transport.ROOT) in env["XDG_DATA_HOME"]
        if action == "export":
            assert arg == "ses_1"
            return json.dumps(
                dict(
                    info=dict(id=arg, share="old", permission="allow"),
                    messages=[dict(info=dict(role="user", sessionID=arg))],
                )
            )
        data = json.loads(archive.Path(arg).read_text("utf-8"))
        assert "share" not in data["info"] and "permission" not in data["info"]
        assert data["info"]["directory"] == str(cwd)
        assert data["messages"][0]["info"]["model"]["providerID"] == "shiros"
        return b"Imported session: ses_1"

    monkeypatch.setattr(archive, "_run", cli)
    assert archive.history(req, copy=True) == {"id": "ses_1"}
    assert all(path.read_bytes() == content for path, content in before.items())
    assert not list(transport.ROOT.glob("import-*"))
    original.execute("UPDATE session SET time_updated=1235")
    original.commit()
    with pytest.raises(AgentError, match="changed"):
        archive.history(req, copy=True)
    original.close()


def test_stop_while_model_is_starting(client, monkeypatch):
    call, _ = client
    entered = threading.Event()

    def blocked(req, stop, emit):
        entered.set()
        assert stop.wait(4)
        raise RuntimeError("local inference interrupted")

    monkeypatch.setattr(agents, "send", blocked)
    key = dict(profile="opencode", run_id=str(uuid4()))
    result = []
    worker = threading.Thread(target=lambda: result.append(call("send", **key)))
    worker.start()
    assert entered.wait(3)
    assert call("stop", **key).json() == {"stopping": True}
    worker.join(4)
    assert json.loads(result[0].text) == {"kind": "error", "error": "stopped"}


def test_permission_requests_and_cancellation():
    rpc = object.__new__(transport.Rpc)
    rpc.stop = threading.Event()
    rpc.mail = queue.Queue()
    replies = []
    rpc.write = lambda **kw: replies.append(kw)
    rpc.mail.put(dict(method="session/request_permission", id=3))
    rpc.mail.put(dict(method="item/fileChange/requestApproval", id=4))
    rpc.mail.put(dict(id=3, result={"finished": True}))
    assert rpc.wait(3)["finished"]
    assert replies[0]["result"]["outcome"]["outcome"] == "cancelled"
    assert replies[1]["result"]["decision"] == "decline"
    rpc.stop.set()
    with pytest.raises(AgentError, match="stopped"):
        rpc.wait(3, cancel=lambda: replies.append("cancelled"))
    assert replies[-1] == "cancelled"
