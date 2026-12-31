"""Exercise routing, privacy and cancellation with a deterministic local runner."""

import json
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from pydantic import ValidationError

from shiros.board import Board, Invalid, Request, Row


def config(name: str, **options: Any) -> Row:
    return {
        **dict(name=name, kind="api", model="demo", profile="test", settings_revision="local"),
        **options,
    }


def call(board: Board, action: str, **body: Any) -> Row:
    return board.handle(action, Request.model_validate(body))


def say(board: Board, room: str, text: str, **body: Any) -> Row:
    return call(board, "say", room=room, text=text, confirm=True, **body)


def complete(board: Board, room: str) -> Any:
    end = time.monotonic() + 5
    while time.monotonic() < end:
        with board.lock:
            if not board.queue:
                return board.snapshot(room)["room"]
        time.sleep(0.005)
    pytest.fail("worker did not finish")


class Runner:
    def __init__(self) -> None:
        self.calls: list[Row] = []
        self.commands: dict[str, list[Row]] = {}

    def __call__(
        self,
        member: Row,
        context: Row,
        stop: threading.Event,
        emit: Callable[[str], None],
        *,
        on_event: Callable[[str, str], None],
    ) -> list[Row]:
        self.calls.append(context)
        text = context["message"]["text"]
        on_event("reasoning", "private ")
        on_event("reasoning", "trace " + text)
        on_event("tool", "no external tools")
        emit("reply " + text)
        return self.commands.get(text, [])


def test_room_members_limits_settings_and_files(tmp_path: Path) -> None:
    runner = Runner()
    b = Board(tmp_path / "board.sqlite", runner)
    assert call(b, "state") == dict(rooms=[], room=None)
    state = call(b, "create", name="Main", nickname="Shir", members=[config("A", count=2)])
    room = state["room"]["id"]
    assert [m["name"] for m in state["room"]["members"]] == ["A", "A 2"]
    with pytest.raises(Invalid, match="full"):
        call(b, "invite", room=room, members=[config("B", count=15)])
    assert len(b.snapshot(room)["room"]["members"]) == 2
    assert not b.snapshot(room)["room"]["messages"]
    state = call(b, "invite", room=room, members=[config("B", admin=True)])
    third = state["room"]["members"][2]["id"]
    call(b, "member", room=room, member=third, name="C", admin=True)
    call(b, "settings", room=room, name="Renamed", nickname="Owner", notice="Project")
    upload = call(b, "file", room=room, name="README.md", content="task material")
    file = upload["room"]["files"][0]["id"]
    upload = call(b, "file", room=room, name="demo.bin", data="AAEC")
    binary = upload["room"]["files"][0]["id"]
    assert call(b, "download", room=room, file=binary) == {"name": "demo.bin", "data": "AAEC"}
    with pytest.raises(Invalid, match="file"):
        say(b, room, "bad", files=[binary])
    with pytest.raises(Invalid, match="confirm"):
        call(b, "say", room=room, text="no")
    with pytest.raises(Invalid, match="file"):
        call(b, "file", room=room, name="../bad", content="no")
    other = call(b, "create", name="Other")["room"]["id"]
    with pytest.raises(Invalid, match="file"):
        call(b, "download", room=other, file=file)
    with pytest.raises(Invalid, match="member"):
        say(b, other, "no", mentions=[third])
    say(b, room, "work", files=[file])
    complete(b, room)
    assert len(runner.calls) == 1
    ctx = runner.calls[0]
    assert ctx["authorized"] and ctx["announcement"] == "Project"
    assert ctx["files"] == [dict(id=file, name="README.md", content="task material")]
    call(b, "remove-file", room=room, file=file)
    saved = Board(b.path, runner).snapshot(room)["room"]
    assert (saved["name"], saved["nickname"]) == ("Renamed", "Owner")
    assert saved["messages"][-1]["author"] == third
    assert saved["messages"][-1]["name"] == "C"
    assert len(saved["files"]) == 1 and saved["jobs"] == []
    assert b"private trace" not in b.path.read_bytes()
    with pytest.raises(ValidationError):
        Request.model_validate({"members": [config("A", api_key="not a valid field")]})


def test_parallel_mention_kick_cancels_waiting_and_discards_late_reply(tmp_path: Path) -> None:
    started = {n: threading.Event() for n in ("A", "B")}
    stopped = threading.Event()
    release = threading.Event()
    runs = []

    def run(
        member: Row, context: Row, stop: threading.Event, emit: Callable[[str], None], **_: Any
    ) -> list[Row]:
        name = member["name"]
        runs.append(name)
        emit("work")
        started[name].set()
        if name == "A":
            if stop.wait(5):
                stopped.set()
        else:
            release.wait(5)
        emit(" late " + name)
        return [dict(kind="notice", target="", text="late change")] if name == "A" else []

    b = Board(tmp_path / "b.db", run)
    row = call(b, "create", name="Work", members=[config("A", admin=True), config("B")])["room"]
    room = row["id"]
    a, d = [m["id"] for m in row["members"]]
    say(b, room, "first", mentions=[a, d, d])
    assert all(e.wait(3) for e in started.values())
    state = say(b, room, "queued", mentions=[a])["room"]
    assert [j["state"] for j in state["jobs"]] == ["running", "running", "queued"]
    assert state["jobs"][0]["text"] == "work"
    call(b, "kick", room=room, member=a)
    assert stopped.wait(2)
    release.set()
    result = complete(b, room)
    assert result["notice"] == ""
    assert sorted(runs) == ["A", "B"]
    assert sorted(j["state"] for j in result["jobs"]) == ["done", "stopped", "stopped"]
    assert [m["text"] for m in result["messages"] if m["author"] in (a, d)] == ["work late B"]
    with pytest.raises(Invalid, match="member"):
        say(b, room, "again", target=a)


def test_owner_audits_pairwise_messages_without_prompt_or_state_leak(tmp_path: Path) -> None:
    runner = Runner()
    b = Board(tmp_path / "b.db", runner)
    row = call(b, "create", name="Work", members=[config("A"), config("B")])["room"]
    room = row["id"]
    a, d = [m["id"] for m in row["members"]]
    runner.commands = {
        "public": [
            dict(kind="dm", target=d, text="agent secret"),
            dict(kind="dm", target="me", text="to owner"),
            dict(kind="kick", target=d, text="forged"),
        ],
        "agent secret": [dict(kind="dm", target="me", text="bad redirect")],
        "owner secret": [dict(kind="assign", target=d, text="bad assignment")],
    }
    say(b, room, "public", mentions=[a])
    first = complete(b, room)
    assert "agent secret" not in json.dumps(first)
    assert "to owner" in json.dumps(first)
    assert len(first["jobs"]) == 1 and all(m["active"] for m in first["members"])
    audit = call(b, "audit", room=room)["messages"]
    assert [msg["text"] for msg in audit] == ["agent secret", "reply agent secret"]
    assert not call(b, "detail", room=room, member=d)["jobs"]
    job = call(b, "detail", room=room, member=d, target=a)["jobs"][0]
    assert job["message_id"] == audit[0]["id"] and job["reply_id"] == audit[1]["id"]
    assert job["events"][0]["text"] == "private trace agent secret"
    assert job["answer"] == "reply agent secret"
    say(b, room, "owner secret", target=d)
    complete(b, room)
    assert runner.calls[-1]["history"] == []
    say(b, room, "public again", mentions=[d])
    result = complete(b, room)
    assert "private trace" not in json.dumps(result)
    assert "bad redirect" not in json.dumps(result)
    assert "bad assignment" not in json.dumps(result)
    assert [m["text"] for m in runner.calls[-1]["history"]] == ["public", "reply public"]
    assert "private trace" not in json.dumps(runner.calls)
    jobs = call(b, "detail", room=room, member=d)["jobs"]
    assert [j["target"] for j in jobs] == [d, ""]
    assert "agent secret" not in json.dumps(jobs)
    assert call(Board(b.path, runner), "detail", room=room, member=d) == {"jobs": []}


def test_admin_operations_and_delegation_budget(tmp_path: Path) -> None:
    runner = Runner()
    b = Board(tmp_path / "b.db", runner)
    row = call(
        b,
        "create",
        name="Work",
        members=[config("A", admin=True), config("B", admin=True), config("C")],
    )["room"]
    room = row["id"]
    a, d, c = [m["id"] for m in row["members"]]
    runner.commands = {
        "start": [
            dict(kind="notice", target="", text="notice"),
            dict(kind="rename", target=d, text="renamed"),
            dict(kind="invite", target=a, text="new"),
            dict(kind="kick", target=c, text=""),
            dict(kind="kick", target=d, text="another admin"),
            dict(kind="assign", target=d, text="next"),
        ],
        "next": [dict(kind="assign", target=a, text="again")],
        "again": [dict(kind="assign", target=d, text="loop")],
    }
    say(b, room, "start", mentions=[a])
    result = complete(b, room)
    assert result["notice"] == "notice"
    assert [m["name"] for m in result["members"] if m["active"]] == ["A", "renamed", "new"]
    assert not result["members"][-1]["admin"]
    assert [c["message"]["text"] for c in runner.calls] == ["start", "next", "again"]


def test_subgroup_approval_and_membership_revocation(tmp_path: Path) -> None:
    runner = Runner()
    b = Board(tmp_path / "b.db", runner)
    row = call(
        b,
        "create",
        name="Work",
        notice="parent-only",
        members=[config("A", admin=True), config("B"), config("C", admin=True)],
    )["room"]
    room = row["id"]
    a, d, c = [m["id"] for m in row["members"]]
    runner.commands["plan"] = [
        dict(kind="subgroup", target="", text="Pair", members=[d]),
        dict(kind="subgroup", target="", text="bad", members=[uuid4().hex]),
    ]
    say(b, room, "plan", mentions=[a])
    requests = complete(b, room)["requests"]
    assert len(requests) == 1 and requests[0]["status"] == "pending"
    key = requests[0]["id"]
    assert len(b.snapshot(room)["rooms"]) == 1
    runner.commands["accept"] = [dict(kind="approve", target=key, text="")]
    for reviewer in [a, d]:
        say(b, room, "accept", mentions=[reviewer])
        assert complete(b, room)["requests"][0]["status"] == "pending"
        assert runner.calls[-1]["requests"] == []
    say(b, room, "accept", mentions=[c])
    verified = complete(b, room)["requests"][0]
    assert verified["status"] == "approved" and verified["reviewer"] == c
    child = verified["child"]
    sub = b.snapshot(child)["room"]
    assert sub["parent"] == room and not sub["notice"] and not sub["messages"]
    assert [m["id"] for m in sub["members"]] == [a, d]
    with pytest.raises(Invalid, match="proposal"):
        call(b, "approve", room=room, request=key)
    with pytest.raises(Invalid, match="denied"):
        call(b, "invite", room=child, members=[config("C")])
    say(b, child, "plan", mentions=[a])
    assert complete(b, child)["requests"] == []
    assert runner.calls[-1]["temporary"] and runner.calls[-1]["history"] == []
    call(b, "member", room=room, member=a, admin=False)
    assert not b.snapshot(child)["room"]["members"][0]["admin"]
    say(b, room, "plan", mentions=[a])
    new = complete(b, room)["requests"][-1]
    call(b, "kick", room=room, member=d)
    assert not b.snapshot(child)["room"]["members"][1]["active"]
    with pytest.raises(Invalid, match="proposal"):
        call(b, "approve", room=room, request=new["id"])
    call(b, "close", room=child)
    with pytest.raises(Invalid, match="closed"):
        say(b, child, "x")
    assert b.snapshot(child)["room"]["closed"]


def test_rebinding_changes_confirmation_and_starts_new_context(tmp_path: Path) -> None:
    runner = Runner()
    b = Board(tmp_path / "b.db", runner)
    row = call(b, "create", name="Work", members=[config("A"), config("B")])["room"]
    room = row["id"]
    a, d = [m["id"] for m in row["members"]]
    runner.commands["plan"] = [dict(kind="dm", target=d, text="before handoff")]
    say(b, room, "plan", mentions=[a], revision=row["revision"])
    complete(b, room)
    say(b, room, "old private", target=d)
    previous = complete(b, room)
    latest = call(b, "member", room=room, member=d, config=config("B", profile="new"))["room"]
    with pytest.raises(Invalid, match="changed"):
        say(b, room, "stale", target=d, revision=previous["revision"])
    say(b, room, "new private", target=d, revision=latest["revision"])
    complete(b, room)
    assert not runner.calls[-1]["history"]
    say(b, room, "plan", mentions=[a])
    complete(b, room)
    assert not runner.calls[-1]["history"]
    say(b, room, "new group", mentions=[d])
    done = complete(b, room)
    assert [m["text"] for m in runner.calls[-1]["history"]] == ["plan", "reply plan"]
    assert any(m["text"] == "old private" for m in done["messages"])
    assert len(call(b, "audit", room=room)["messages"]) == 4


def test_owner_can_approve_and_close_during_live_child_work(tmp_path: Path) -> None:
    start = threading.Event()
    cancel = threading.Event()

    def run(
        member: Row, ctx: Row, stop: threading.Event, emit: Callable[[str], None], **_: Any
    ) -> list[Row]:
        if ctx["temporary"]:
            start.set()
            if stop.wait(5):
                cancel.set()
            emit("ignore")
            return []
        return [dict(kind="subgroup", target="", text="Pair", members=[d])]

    board = Board(tmp_path / "b.db", run)
    row = call(board, "create", name="Work", members=[config("A"), config("B")])["room"]
    room = row["id"]
    a, d = [m["id"] for m in row["members"]]
    say(board, room, "ask", mentions=[a])
    request = complete(board, room)["requests"][0]
    child = call(board, "approve", room=room, request=request["id"])["room"]["id"]
    say(board, child, "begin", mentions=[d])
    assert start.wait(3)
    call(board, "close", room=child)
    assert cancel.wait(3)
    done = complete(board, child)
    assert done["closed"] and done["jobs"][0]["state"] == "stopped"
    assert len(done["messages"]) == 1


def test_simultaneous_polling_and_dispatch(tmp_path: Path) -> None:
    board = Board(tmp_path / "b.db", Runner())
    room = call(board, "create", name="Parallel", members=[config("A", count=4)])["room"]
    members = [m["id"] for m in room["members"]]

    def send(index: int) -> None:
        member = members[index % len(members)]
        say(board, room["id"], str(index), mentions=[member])
        state = board.snapshot(room["id"])["room"]
        assert len({j["id"] for j in state["jobs"]}) == len(state["jobs"])
        assert all(
            j["member"] == member
            for j in call(board, "detail", room=room["id"], member=member)["jobs"]
        )

    with ThreadPoolExecutor(max_workers=6) as workers:
        list(workers.map(send, range(16)))
    result = complete(board, room["id"])
    assert len(result["messages"]) == 32
    assert len(result["jobs"]) == 16 and all(j["state"] == "done" for j in result["jobs"])
