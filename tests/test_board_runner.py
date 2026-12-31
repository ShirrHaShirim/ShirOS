"""No server, credentials, native process or user database is used by these tests."""

from __future__ import annotations

import json
import threading
import time
from collections.abc import Iterator
from functools import partial
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

import pytest
from sqlalchemy.engine import Engine

from shiros import board_runner as br
from shiros import native_agents
from shiros.ai_models import ModelError, Profile, Runtime, Settings
from shiros.apps.assistant import _revision
from shiros.apps.native_agents import Request
from shiros.board import Board
from shiros.board import Request as BoardRequest

Row = dict[str, Any]


def profile(*grants: str) -> Settings:
    return Settings(
        profiles={
            "one": Profile(
                enabled=True,
                provider="deepseek",
                model="alpha",
                fallback="two",
                effort_levels=["low", "high"],
                allow=set(grants),
            ),
            "two": Profile(enabled=True, provider="deepseek", model="beta"),
        },
        roles={"chat": "two"},
        system_prompt="Private system instructions",
    )


def api() -> Row:
    return dict(
        id="a",
        kind="api",
        profile="one",
        settings_revision="rev",
        model="alpha",
        effort="high",
        admin=False,
    )


def native() -> Row:
    return dict(
        id="a",
        kind="native",
        profile="codex",
        identity="slot-A",
        model="alpha",
        effort="low",
        admin=False,
    )


def context() -> Row:
    return dict(
        authorized=True,
        room_name="本轮讨论",
        announcement="公开公告",
        members=[
            dict(id="me", name="我", admin=True),
            dict(id="a", name="甲", profile="private-binding"),
            dict(id="b", name="乙", identity="account-detail"),
        ],
        history=[
            dict(id="h1", author="b", name="乙", text="公开记录", target=""),
            dict(id="h2", author="a", name="甲", text="个人记录", target="me"),
            dict(id="h3", author="b", name="乙", text="无关消息", target="me"),
            dict(id="now", author="me", name="我", text="重复记录", target=""),
        ],
        message=dict(id="now", author="me", name="我", text="讨论要点", target="", files=[]),
        files=[],
    )


def frame(*actions: Row) -> str:
    return br.MARKER + "\n" + json.dumps(actions, ensure_ascii=False) + "\n```"


def call_api(
    monkeypatch: pytest.MonkeyPatch,
    settings: Settings,
    member: Row,
    ctx: Row,
    chunks: str = "正文",
    stop: threading.Event | None = None,
) -> tuple[list[str], list[br.Action], Row]:
    stop = stop or threading.Event()
    out: list[str] = []
    saved: Row = {}

    def fake(
        rt: Runtime, p: Profile, role: str, kinds: set[str], body: Row, path: str, stream: bool
    ) -> Iterator[Row]:
        assert rt.cancel is stop and not p.fallback and role == "chat"
        assert path == "/chat/completions" and stream and p.model == "alpha"
        saved.update(body=body, kinds=kinds)
        yield {"choices": [{"delta": {"reasoning_content": "忽略", "reasoning_summary": "忽略"}}]}
        for part in chunks:
            yield {"choices": [{"delta": {"content": part}}]}

    monkeypatch.setattr(Runtime, "_request", fake)
    actions = br.run(member, ctx, stop, out.append, load=lambda: (settings, "rev"))
    return out, actions, saved


def test_load_bound_revision() -> None:
    engine = MagicMock(spec=Engine)
    saved = profile("query").model_dump(mode="json")
    saved["_dpapi"] = {"one": "synthetic-ciphertext"}
    select = engine.connect.return_value.__enter__.return_value.scalar
    select.return_value = saved
    settings, rev = br.load_settings(engine, "scope", "actor")
    assert rev == _revision(saved)  # type: ignore[no-untyped-call]
    assert settings.profiles["one"]._credential
    assert select.call_args.args[1] == {"s": "scope", "a": "actor"}


def test_api_scope_and_stream(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = profile("query", "history", "attachment")
    ctx = context()
    ctx["files"] = [dict(id="f", name="input.txt", content="小组资料", path="private-path")]
    ctx["message"]["files"] = [dict(id="f", name="input.txt")]
    reply = "第一段\n```py\nprint(1)\n```\n"
    dm = dict(kind="dm", target="b", text="发给另一名成员")
    out, actions, saved = call_api(monkeypatch, settings, api(), ctx, reply + frame(dm))
    assert len(out) > 1 and "".join(out) == reply and actions == [dm]
    assert saved["kinds"] == {"query", "history", "attachment"}
    assert settings.roles["chat"] == "two" and settings.profiles["one"].fallback == "two"
    body = saved["body"]
    assert body["reasoning_effort"] == "high" and body["thinking"] == {"type": "enabled"}
    assert "Private system instructions" not in body["messages"][0]["content"]
    prompt = body["messages"][1]["content"]
    assert all(
        text not in prompt
        for text in (
            "个人记录",
            "无关消息",
            "重复记录",
            "private-path",
            "private-binding",
            "account-detail",
        )
    )
    data = json.loads(prompt)
    assert data["files"] == [{"name": "input.txt", "content": "小组资料"}]
    assert [h["text"] for h in data["history"]] == ["公开记录"]


def test_restrict_history_and_private_channel(monkeypatch: pytest.MonkeyPatch) -> None:
    ctx = context()
    _, _, saved = call_api(monkeypatch, profile("query"), api(), ctx)
    assert not json.loads(saved["body"]["messages"][1]["content"])["history"]
    assert saved["kinds"] == {"query"}
    ctx["message"]["target"] = "a"
    out, actions, saved = call_api(
        monkeypatch,
        profile("query", "history"),
        api(),
        ctx,
        "答复" + frame(dict(kind="dm", target="b", text="不能转发")),
    )
    assert "".join(out) == "答复" and not actions
    prompt = saved["body"]["messages"][1]["content"]
    assert all(text not in prompt for text in ("公开记录", "公开公告", "无关消息", "乙"))
    assert [r["text"] for r in json.loads(prompt)["history"]] == ["个人记录"]


def test_context_keeps_recent_complete_messages(monkeypatch: pytest.MonkeyPatch) -> None:
    ctx = context()
    ctx["history"].insert(0, dict(id="old", author="me", target="", text="旧" * 12000))
    _, _, saved = call_api(monkeypatch, profile("query", "history"), api(), ctx)
    assert [r["text"] for r in json.loads(saved["body"]["messages"][1]["content"])["history"]] == [
        "公开记录"
    ]
    ctx["message"]["text"] = "新" * 12000
    with pytest.raises(br.BoardError, match="^context_overflow$"):
        call_api(monkeypatch, profile("query", "history"), api(), ctx)


@pytest.mark.parametrize(
    "case,code",
    [
        ("cancel", "stopped"),
        ("unauthorized", "denied"),
        ("wrong_channel", "denied"),
        ("revoke", "changed"),
        ("different_model", "profile"),
        ("effort", "effort"),
        ("no_query", "denied"),
        ("no_file_grant", "attachment"),
        ("wrong_file", "denied"),
        ("secret", "sensitive"),
        ("disabled", "profile"),
    ],
)
def test_decline_before_network(monkeypatch: pytest.MonkeyPatch, case: str, code: str) -> None:
    network = MagicMock(side_effect=AssertionError("No request expected"))
    monkeypatch.setattr(Runtime, "_request", network)
    settings = profile("query")
    member = api()
    ctx = context()
    stop = threading.Event()
    if case == "cancel":
        stop.set()
    elif case == "unauthorized":
        ctx.pop("authorized")
    elif case == "wrong_channel":
        ctx["message"]["target"] = "b"
    elif case == "revoke":
        member["settings_revision"] = "old"
    elif case == "different_model":
        member["model"] = "beta"
    elif case == "effort":
        member["effort"] = "xhigh"
    elif case == "no_query":
        settings.profiles["one"].allow.clear()
    elif case == "disabled":
        settings.profiles["one"].enabled = False
    elif case == "secret":
        ctx["message"]["text"] = "https://demo:password@example.org/"
    else:
        if case == "wrong_file":
            settings.profiles["one"].allow.add("attachment")
        ctx["files"] = [dict(id="other", name="other", content="未选择的文件")]
    with pytest.raises(br.BoardError, match=f"^{code}$"):
        br.run(member, ctx, stop, lambda _: None, load=lambda: (settings, "rev"))
    network.assert_not_called()


def test_native_fresh_sessions_and_controls(monkeypatch: pytest.MonkeyPatch) -> None:
    stop = threading.Event()
    sessions = []
    out: list[str] = []
    actions = [
        dict(kind="assign", target="b", text="拟方案"),
        dict(kind="invite", target="a", text="助理"),
        dict(kind="rename", target="b", text="同事"),
        dict(kind="kick", target="b", text="结束任务"),
        dict(kind="notice", target="", text="进度通知"),
        dict(kind="dm", target="me", text="私信仅给本人"),
    ]

    def options(req: Request, event: threading.Event) -> Row:
        assert event is stop and not req.text and not req.quota
        return dict(
            identity="slot-A",
            models=["alpha"],
            capabilities={"alpha": dict(efforts=["low", "high"])},
        )

    def send(req: Request, event: threading.Event, emit: Any) -> None:
        assert not req.session and not req.handle and not req.revision and not req.work_mode
        assert not req.workspace and not req.mcp_servers and not req.delegates
        assert event is stop and req.confirm and req.run_id
        assert req.identity == "slot-A" and req.effort == "low" and req.profile == "codex"
        assert "讨论要点" in req.text and "个人记录" not in req.text
        assert "account-detail" not in req.text and "private-binding" not in req.text
        sessions.append(req.run_id)
        emit("session", model="alpha")
        emit("summary", text="过程并非群消息")
        emit("usage", used=1024)
        for letter in "群消息" + frame(*actions):
            emit("text", text=letter)

    monkeypatch.setattr(native_agents, "options", options)
    monkeypatch.setattr(native_agents, "send", send)
    load = MagicMock(side_effect=AssertionError("API settings are not required"))
    assert br.run(native(), context(), stop, out.append, load=load) == actions[-1:]
    admin = {**native(), "admin": True}
    assert br.run(admin, context(), stop, out.append, load=load) == actions
    assert "".join(out) == "群消息群消息" and len(set(sessions)) == 2
    load.assert_not_called()


@pytest.mark.parametrize(
    "case,code",
    [
        ("cancel", "stopped"),
        ("identity", "changed"),
        ("model", "model"),
        ("effort", "effort"),
        ("wrong_session", "changed"),
        ("tool", "tool_denied"),
        ("delegate", "tool_denied"),
        ("sdk", "unavailable"),
        ("empty", "empty"),
        ("incomplete", "incomplete"),
    ],
)
def test_native_abort(monkeypatch: pytest.MonkeyPatch, case: str, code: str) -> None:
    stop = threading.Event()
    out: list[str] = []
    catalog = dict(
        identity="slot-A", models=["alpha"], capabilities={"alpha": dict(efforts=["low"])}
    )
    if case == "identity":
        catalog["identity"] = "slot-B"
    elif case == "model":
        catalog["models"] = ["beta"]
    elif case == "effort":
        catalog["capabilities"] = {}
    monkeypatch.setattr(native_agents, "options", lambda *_: catalog)

    def send(req: Request, event: threading.Event, emit: Any) -> None:
        if case == "cancel":
            emit("text", text=br.MARKER + "\n")
            event.set()
            emit("text", text="忽略")
        elif case == "wrong_session":
            emit("session", model="beta")
        elif case == "tool":
            emit("activity", text="工具请求")
        elif case == "delegate":
            emit("delegation", text="不允许")
        elif case == "sdk":
            raise RuntimeError("Private service details must never be sent back")
        elif case == "incomplete":
            emit("text", text=br.MARKER + '\n[{"kind":"dm","text":"不发送')

    dispatch = MagicMock(side_effect=send)
    monkeypatch.setattr(native_agents, "send", dispatch)
    with pytest.raises(br.BoardError, match=f"^{code}$"):
        br.run(native(), context(), stop, out.append, load=MagicMock())
    assert not out
    assert dispatch.called == (case not in {"identity", "model", "effort"})


def test_reject_malformed_or_unauthorized_actions(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = profile("query")
    admin = {**api(), "admin": True}
    dm = dict(kind="dm", target="me", text="只给本人")
    for tail in (
        frame({**dm, "admin": True}),
        frame({**dm, "kind": "custom"}),
        frame({**dm, "target": "outsider"}),
        frame({**dm, "target": "a"}),
        frame({**dm, "kind": "kick"}),
        frame(*[dm] * 7),
        frame(dm) + "extra",
        frame(dm) + frame(dm),
    ):
        chunks, actions, _ = call_api(monkeypatch, settings, admin, context(), "公开" + tail)
        assert "".join(chunks) == "公开" and not actions
    chunks, actions, _ = call_api(monkeypatch, settings, admin, context(), frame(dm))
    assert not chunks and actions == [dm]


def test_incomplete_stream_cannot_issue_actions(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail(*_: Any) -> Iterator[Row]:
        yield {"choices": [{"delta": {"content": frame(dict(kind="dm", target="b", text="私信"))}}]}
        raise ModelError("incomplete_stream")

    monkeypatch.setattr(Runtime, "_request", fail)
    out: list[str] = []
    with pytest.raises(br.BoardError, match="^incomplete$"):
        br.run(
            api(), context(), threading.Event(), out.append, load=lambda: (profile("query"), "rev")
        )
    assert not out


def test_action_for_subgroup_is_only_an_application(monkeypatch: pytest.MonkeyPatch) -> None:
    proposal = dict(kind="subgroup", target="", members=["b"], text="工作组")
    ctx = {**context(), "can_subgroup": True}
    settings = profile("query")
    out, actions, saved = call_api(monkeypatch, settings, api(), ctx, frame(proposal))
    assert not out and actions == [proposal]
    assert "管理员批准" in saved["body"]["messages"][0]["content"]
    for override in (
        {"members": ["me"]},
        {"members": ["external"]},
        {"members": ["a"]},
        {"target": "b"},
        {"text": "多行\n消息"},
        {"text": "长" * 65},
        {"approved": True},
    ):
        _, actions, _ = call_api(
            monkeypatch, settings, api(), ctx, "公开" + frame({**proposal, **override})
        )
        assert not actions
    for restricted in (
        context(),
        {**ctx, "temporary": True},
        {**ctx, "message": {**ctx["message"], "target": "a"}},
    ):
        _, actions, saved = call_api(
            monkeypatch, settings, api(), restricted, "答复" + frame(proposal)
        )
        assert not actions and "subgroup" not in saved["body"]["messages"][0]["content"]


def test_admin_may_review_only_pending_requests(monkeypatch: pytest.MonkeyPatch) -> None:
    pending = dict(id="req", author="b", participants=["a", "b"], name="工作组", status="pending")
    ctx = {
        **context(),
        "can_subgroup": True,
        "requests": [
            {**pending, "source": "私有审批信息"},
            {**pending, "id": "mine", "author": "a"},
            {**pending, "id": "seen", "status": "approved"},
            {**pending, "id": "more", "participants": ["external"]},
        ],
    }
    approve = dict(kind="approve", target="req", text="")
    actions = frame(
        approve,
        {**approve, "kind": "reject"},
        {**approve, "target": "mine"},
        {**approve, "target": "seen"},
        {**approve, "target": "more"},
    )
    settings = profile("query")
    admin = {**api(), "admin": True}
    _, result, saved = call_api(monkeypatch, settings, admin, ctx, actions)
    assert result == [approve]
    prompt = saved["body"]["messages"][1]["content"]
    assert json.loads(prompt)["requests"] == [{k: v for k, v in pending.items() if k != "status"}]
    assert "私有审批信息" not in prompt
    for person, channel in (
        (api(), ctx),
        (admin, {**ctx, "temporary": True}),
        (admin, {**ctx, "message": {**ctx["message"], "target": "a"}}),
    ):
        _, result, saved = call_api(monkeypatch, settings, person, channel, "答复" + actions)
        assert not result and "requests" not in json.loads(saved["body"]["messages"][1]["content"])
    invite = frame(dict(kind="invite", target="a", text="新成员"))
    _, result, _ = call_api(
        monkeypatch, settings, admin, {**ctx, "temporary": True}, "答复" + invite
    )
    assert not result


def test_process_deltas_remain_separate_from_answers(monkeypatch: pytest.MonkeyPatch) -> None:
    events: list[tuple[str, str]] = []
    answer: list[str] = []
    embedded = frame(dict(kind="dm", target="me", text="不应触发私信"))

    def fake(*_: Any) -> Iterator[Row]:
        yield {"choices": [{"delta": {"reasoning_summary": "摘要", "reasoning_content": "片段1"}}]}
        assert ("summary", "摘要") in events and ("reasoning", "片段1") in events and not answer
        yield {"choices": [{"delta": {"reasoning_content": embedded}}]}
        yield {"choices": [{"delta": {"content": "正文"}}]}

    monkeypatch.setattr(Runtime, "_request", fake)
    settings = profile("query")
    actions = br.run(
        api(),
        context(),
        threading.Event(),
        answer.append,
        load=lambda: (settings, "rev"),
        on_event=lambda kind, text: events.append((kind, text)),
    )
    assert not actions and answer == ["正文"]
    assert ("reasoning", embedded) in events
    assert all("正文" not in text for _, text in events)


def test_only_upstream_disclosed_events(monkeypatch: pytest.MonkeyPatch) -> None:
    events: list[tuple[str, str]] = []
    answer: list[str] = []

    def fake(*_: Any) -> Iterator[Row]:
        yield {
            "choices": [
                {
                    "delta": {
                        "reasoning": "unrecognized",
                        "reasoning_content": "unsupported",
                        "reasoning_summary": "摘要",
                        "content": "正文",
                    }
                }
            ]
        }

    monkeypatch.setattr(Runtime, "_request", fake)
    settings = profile("query")
    settings.profiles["one"].provider = "openai"
    br.run(
        api(),
        context(),
        threading.Event(),
        answer.append,
        load=lambda: (settings, "rev"),
        on_event=lambda kind, text: events.append((kind, text)),
    )
    assert answer == ["正文"] and ("summary", "摘要") in events
    assert not any(kind == "reasoning" for kind, _ in events)


def test_native_private_events_hide_tool_payloads(monkeypatch: pytest.MonkeyPatch) -> None:
    events: list[tuple[str, str]] = []
    answer: list[str] = []
    ctx = context()
    ctx["message"].update(author="b", name="乙", target="a")
    ctx["history"].append(
        dict(
            author="a",
            name="甲",
            target="b",
            text="同一私聊中的发言",
            events=[dict(kind="reasoning", text="上次过程")],
        )
    )

    def send(req: Request, stop: threading.Event, emit: Any) -> None:
        assert "上次过程" not in req.text and "同一私聊中的发言" in req.text
        assert "个人记录" not in req.text and "无关消息" not in req.text
        emit("session", model="alpha", id="sensitive-session")
        emit("summary", text="公开摘要")
        emit("summary", text="https://demo:password@example.org/")
        emit("activity", text="full tool payload")

    monkeypatch.setattr(
        native_agents,
        "options",
        lambda *_: dict(
            identity="slot-A", models=["alpha"], capabilities={"alpha": {"efforts": ["low"]}}
        ),
    )
    monkeypatch.setattr(native_agents, "send", send)
    with pytest.raises(br.BoardError, match="^tool_denied$"):
        br.run(
            native(),
            ctx,
            threading.Event(),
            answer.append,
            load=MagicMock(),
            on_event=lambda kind, text: events.append((kind, text)),
        )
    assert not answer and ("summary", "公开摘要") in events
    assert any(kind == "tool" for kind, _ in events)
    assert all(
        secret not in text
        for _, text in events
        for secret in ("sensitive-session", "full tool payload", "password")
    )


def test_board_to_runtime_and_back(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Exercise the scheduler and real provider request builder, stopping before transport."""
    started = threading.Event()
    release = threading.Event()
    prompts: list[Row] = []
    settings = profile("query", "history")
    room = Board(tmp_path / "room.sqlite", partial(br.run, load=lambda: (settings, "rev")))

    def call(action: str, **params: Any) -> Row:
        return room.handle(action, BoardRequest.model_validate(params))

    def wait(channel: str) -> Row:
        end = time.monotonic() + 5
        while time.monotonic() < end:
            with room.lock:
                if not room.queue:
                    return dict(room.snapshot(channel)["room"])
            time.sleep(0.005)
        pytest.fail("mock worker did not complete")

    entry = api()
    entry.pop("id")
    main = call(
        "create",
        name="Main",
        nickname="Owner",
        members=[
            {**entry, "name": "A"},
            {**entry, "name": "B"},
            {**entry, "name": "C", "admin": True},
        ],
    )["room"]
    rid = main["id"]
    a, b, c = (row["id"] for row in main["members"])

    def fake(
        rt: Runtime, p: Profile, role: str, kinds: set[str], body: Row, *_: Any
    ) -> Iterator[Row]:
        packet = json.loads(body["messages"][-1]["content"])
        prompts.append(packet)
        message = packet["message"]["text"]
        if message == "plan":
            yield {"choices": [{"delta": {"reasoning_content": "ephemeral progress"}}]}
            yield {"choices": [{"delta": {"content": "Public reply"}}]}
            started.set()
            assert release.wait(5)
            reply = frame(
                dict(kind="subgroup", target="", text="Pair", members=[b]),
                dict(kind="dm", target=b, text="private dispatch"),
            )
        elif message == "review":
            reply = frame(dict(kind="approve", target=packet["requests"][0]["id"], text=""))
        elif message == "private dispatch":
            reply = "private answer"
        else:
            reply = "completed"
        for chunk in (reply[:3], reply[3:9], reply[9:]):
            yield {"choices": [{"delta": {"content": chunk}}]}

    monkeypatch.setattr(Runtime, "_request", fake)
    call("say", room=rid, text="plan", mentions=[a], confirm=True)
    try:
        assert started.wait(5)
        live = call("detail", room=rid, member=a)["jobs"][0]
        assert live["answer"] == "Public reply"
        assert live["events"][-1]["text"] == "ephemeral progress"
        assert "ephemeral progress" not in json.dumps(room.snapshot(rid))
    finally:
        release.set()
    state = wait(rid)
    assert state["requests"][0]["status"] == "pending"
    assert [r["text"] for r in state["messages"]] == ["plan", "Public reply"]
    assert prompts[-1]["you"] == b and prompts[-1]["history"] == []
    assert {r["id"] for r in prompts[-1]["members"]} == {a, b}
    assert call("detail", room=rid, member=b, target=a)["jobs"][0]["answer"] == "private answer"
    call("say", room=rid, text="review", mentions=[c], confirm=True)
    child = wait(rid)["requests"][0]["child"]
    assert child and "private dispatch" not in json.dumps(prompts[-1])
    call("say", room=child, text="continue", mentions=[b], confirm=True)
    assert wait(child)["messages"][-1]["text"] == "completed"
    assert not prompts[-1]["history"] and c not in json.dumps(prompts[-1])
    assert "ephemeral progress" not in json.dumps(prompts)
    assert b"ephemeral progress" not in room.path.read_bytes()
