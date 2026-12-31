"""Live ShirCode sessions use a real turn loop with in-memory model responses."""

import asyncio
import json
import threading
from collections.abc import AsyncIterator, Callable, Iterable, Iterator
from typing import Any, Literal

import pytest
from fastapi.responses import StreamingResponse
from pydantic import ValidationError
from starlette.types import Message

from shiros import shircode, shircode_core, shircode_delegation
from shiros.ai_models import ModelError, Profile, Runtime, Settings
from shiros.shircode_live import BYTE_LIMIT, Attachment, Input, Live

Event = dict[str, Any]
Engine = tuple[list[tuple[Event, set[str]]], list[str | Exception]]


def fence(kind: str, body: object) -> str:
    if not isinstance(body, str):
        body = json.dumps(body, ensure_ascii=False)
    return f"```shiros-{kind}\n{body}\n```"


FORM = fence(
    "ui",
    dict(
        title="确定格式",
        fields=[
            dict(id="mode", type="select", label="格式", options=["CSV", "JSON"]),
            dict(id="nested", type="toggle", label="嵌套"),
            dict(id="depth", type="range", label="深度", min=1, max=4),
            dict(id="prefix", type="text", label="前缀"),
        ],
    ),
)
TEAM = fence("team", dict(reason="并行处理", tasks=["检查边界", "检查效率"]))
VALUES: dict[str, str | int | bool] = dict(mode="JSON", nested=True, depth=3, prefix="示例")
FILE = dict(name="answer.py", content="print('file_body_marker')\n")
CODE = "```python\nprint(7)\n```"


@pytest.fixture
def engine(monkeypatch: pytest.MonkeyPatch) -> Engine:
    # CI may omit the optional binary. Keep the live protocol under test either way.
    if not shircode_core.executable():  # type: ignore[no-untyped-call]

        def generate(
            invoke: Callable[[], Iterable[str]], *, stop: threading.Event
        ) -> Iterator[Event]:
            yield dict(step="编写")
            parts = []
            for chunk in invoke():
                parts.append(chunk)
                yield dict(delta=chunk)
            yield dict(done=True, text="".join(parts), agents=[])

        monkeypatch.setattr(shircode, "generate", generate)
    calls: list[tuple[Event, set[str]]] = []
    replies: list[str | Exception] = []

    def send(
        self: Runtime,
        profile: Profile,
        role: str,
        kinds: set[str],
        body: Event,
        path: str,
        stream: bool,
    ) -> Iterator[Event]:
        assert self.cancel and not self.cancel.is_set()
        calls.append((body, set(kinds)))
        response = replies.pop(0)
        if isinstance(response, Exception):
            raise response
        self.calls.append({"model": profile.model, "status": "ok"})
        yield {"choices": [{"delta": {"reasoning_summary": "summary-event-marker"}}]}
        if profile.provider == "deepseek":
            yield {"choices": [{"delta": {"reasoning_content": "visible-process-marker"}}]}
        # Split fences across tokens just as a streamed provider would do.
        for chunk in (response[:2], response[2:10], response[10:]):
            yield {"choices": [{"delta": {"content": chunk}}]}

    monkeypatch.setattr(Runtime, "_request", send)
    return calls, replies


def prepare(
    live: Live, provider: Literal["openai", "deepseek"] = "openai", **options: Any
) -> StreamingResponse:
    req = shircode.CodeRequest(
        language="python", task="create", instruction="编写函数", send_external=True
    )
    settings = Settings()
    settings.profiles["test"] = Profile(
        provider=provider,
        model="fixture",
        enabled=True,
        allow={"query", "attachment"},
        window=32768,
    )
    return shircode.run(req, settings, "test", live=live, cancelled=live.stop, **options)


async def read(response: StreamingResponse, on_event: Callable[[Event], None]) -> list[Event]:
    events = []
    async for line in response.body_iterator:
        assert isinstance(line, str)
        event = json.loads(line)
        events.append(event)
        on_event(event)
    return events


def test_steering_then_form_then_fifo_keep_one_runtime_and_source(engine: Engine) -> None:
    calls, replies = engine
    replies.extend([fence("step", "已核对输入"), FORM, CODE, CODE, CODE])
    stop = threading.Event()
    live = Live(stop, True, "stable", allow_attachments=True)
    completed: list[str] = []
    ids: list[object] = []

    def interact(event: Event) -> None:
        if event.get("summary") and not ids:
            assert len(calls) == 1 and not live.closed
            for kind, text in [("queue", "排队一"), ("steer", "添加注释"), ("queue", "排队二")]:
                ids.append(
                    live.submit(Input.model_validate(dict(kind=kind, text=text)))["input_id"]
                )
            assert not stop.is_set()
        if event.get("form"):
            panel = event["panel"]
            assert event["attachments"]["bytes"] == BYTE_LIMIT
            answer = Input(
                kind="answer",
                panel=panel,
                values=VALUES,
                text="简短说明",
                files=[Attachment(**FILE)],
                confirm_external=True,
            )
            assert live.submit(answer)["accepted"]
            with pytest.raises(ModelError, match="run.expired"):
                live.submit(answer)

    def complete(raw: str, receipt: Event) -> Event:
        completed.append(raw)
        return {}

    async def run() -> list[Event]:
        response = prepare(live, complete=complete)
        return await asyncio.wait_for(read(response, interact), 15)

    events = asyncio.run(run())
    assert events[-1]["done"] and events[-1]["code"] == "print(7)"
    assert events[-1]["stages"] == [e["stage"] for e in events if "stage" in e]
    assert events[-1]["stages"] == [
        dict(question="编写函数", answer="print(7)", proposal=True, call_from=0, call_until=3),
        dict(question="排队一", answer="print(7)", proposal=True, call_from=3, call_until=4),
    ]
    assert completed == [CODE]
    assert len(calls) == 5
    assert all(body["prompt_cache_key"] == "stable" for body, _ in calls)
    for (body, _), (next_body, _) in zip(calls, calls[1:], strict=False):
        assert next_body["messages"][:-2] == body["messages"]
    assert calls[0][1] == calls[1][1] == {"query"}
    assert calls[2][1] == calls[3][1] == calls[4][1] == {"query", "attachment"}
    assert "添加注释" in calls[1][0]["messages"][-1]["content"]
    reply = calls[2][0]["messages"][-1]["content"].removeprefix("交互结果 ")
    assert json.loads(reply) == {"values": VALUES, "note": "简短说明", "files": [FILE]}
    assert calls[3][0]["messages"][-1]["content"] == "后续任务 排队一"
    assert calls[4][0]["messages"][-1]["content"] == "后续任务 排队二"
    assert [uid for event in events for uid in event.get("consumed", [])] == [
        ids[1],
        ids[0],
        ids[2],
    ]
    assert "file_body_marker" not in str(events)
    assert "answer.py" in str(events[-1]["interactions"])
    assert "summary-event-marker" not in str(calls)
    assert [e["summary"] for e in events if "summary" in e] == ["summary-event-marker"] * 5
    assert "".join(e.get("delta", "") for e in events) == CODE * 3
    assert live.closed
    with pytest.raises(ModelError, match="run.closed"):
        live.submit(Input(kind="steer", text="过期"))


def test_provider_process_only_frames_reach_stream_but_not_replay_or_receipt(
    engine: Engine,
) -> None:
    calls, replies = engine
    replies.extend([fence("step", "已准备"), CODE])
    live = Live(threading.Event(), True, "visible")
    events = asyncio.run(read(prepare(live, "deepseek"), lambda event: None))
    assert [e["reasoning"] for e in events if "reasoning" in e] == ["visible-process-marker"] * 2
    assert all(e.get("delta") != "" for e in events)
    assert "visible-process-marker" not in str(calls)
    assert "visible-process-marker" not in str(events[-1])
    assert events[-1]["code"] == "print(7)"


@pytest.mark.parametrize("grant", [False, True])
def test_form_validates_permission_answer_and_file_before_consuming(grant: bool) -> None:
    async def run() -> None:
        live = Live(threading.Event(), True, "key", allow_attachments=grant)
        stream = live.advance(FORM, 1)
        form = await anext(stream)
        assert bool(form["attachments"]) == grant
        submit: Event = dict(kind="answer", panel=form["panel"], values=VALUES)
        for key, val in [
            ("mode", "bad"),
            ("nested", 1),
            ("depth", True),
            ("depth", 5),
            ("prefix", " "),
        ]:
            with pytest.raises(ModelError, match="run.invalid"):
                live.submit(Input.model_validate({**submit, "values": {**VALUES, key: val}}))
        with pytest.raises(ModelError, match="run.expired"):
            live.submit(Input(**{**submit, "panel": "old"}))
        with pytest.raises(PermissionError):
            live.submit(Input(**submit, files=[Attachment(**FILE)], confirm_external=not grant))
        if grant:
            with pytest.raises(PermissionError):
                live.submit(
                    Input(
                        **submit,
                        files=[Attachment(name="source.txt", content="password=test")],
                        confirm_external=True,
                    )
                )
        assert not live.has_attachments
        live.submit(Input(kind="skip", panel=form["panel"]))
        assert "跳过" in (await anext(stream))["continue"]

    asyncio.run(run())


@pytest.mark.parametrize(
    "file",
    [
        dict(name="../foo.py", content="a"),
        dict(name=r"C:\foo.py", content="a"),
        dict(name="foo.exe", content="a"),
        dict(name="foo.txt", content="data\0binary"),
        dict(name="foo.txt", content="甲" * (BYTE_LIMIT // 3 + 1)),
    ],
)
def test_text_attachments_validate_path_type_and_actual_bytes(file: dict[str, str]) -> None:
    with pytest.raises(ValidationError):
        Input.model_validate(dict(kind="answer", files=[file]))


@pytest.mark.parametrize("version", ["2.3", "2.4"])
def test_disconnect_releases_waiting_form(engine: Engine, version: str) -> None:
    calls, replies = engine
    replies.append(FORM)
    live = Live(threading.Event(), False, "key")
    released: list[bool] = []

    async def run() -> None:
        waiting = asyncio.Event()

        async def receive() -> Event:
            await waiting.wait()
            return {"type": "http.disconnect"}

        async def send(item: Message) -> None:
            if b'"form"' in item.get("body", b""):
                waiting.set()

        response = prepare(live, on_close=lambda: released.append(live.stop.is_set()))
        await asyncio.wait_for(
            response(dict(type="http", asgi={"spec_version": version}), receive, send), 10
        )
        assert waiting.is_set()

    asyncio.run(run())
    assert len(calls) == 1 and live.closed and released == [True]


@pytest.mark.parametrize(
    "response,error",
    [
        (ModelError("provider_error"), "provider_error"),
        (fence("ui", '{"fields":[]}'), "run.invalid"),
    ],
)
def test_failed_generation_is_not_a_user_stop_or_a_saved_result(
    engine: Engine, response: str | Exception, error: str
) -> None:
    _, replies = engine
    replies.append(response)
    live = Live(threading.Event(), False, "key")
    released: list[bool] = []
    output: list[Event] = []

    async def run() -> None:
        async def receive() -> Event:
            await asyncio.Event().wait()
            raise AssertionError("unexpected disconnect")

        async def send(item: Message) -> None:
            if body := item.get("body"):
                output.append(json.loads(body))

        result = prepare(
            live,
            on_close=lambda: released.append(live.stop.is_set()),
            complete=lambda *args: pytest.fail("unexpected save"),
        )
        await result(dict(type="http", asgi={"spec_version": "2.3"}), receive, send)

    asyncio.run(run())
    assert live.closed and released == [False]
    assert output[-1]["detail"] == error


def test_team_choice_once_per_task_and_result_not_in_history(
    engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls, replies = engine
    replies.extend([TEAM, TEAM, CODE, TEAM, CODE])
    live = Live(threading.Event(), False, "key")
    plans: list[dict[str, str]] = []

    async def dispatch(
        runtime: Runtime, system: str, prompt: str, grants: set[str], requested: dict[str, str]
    ) -> AsyncIterator[Event]:
        plans.append(requested)
        yield {"worker": {"state": "running"}}
        yield {"result": "worker-result-marker"}

    monkeypatch.setattr(shircode_delegation, "dispatch", dispatch)
    shown: list[str] = []

    def interact(event: Event) -> None:
        if event.get("team"):
            shown.append(event["panel"])
            if len(shown) == 1:
                live.submit(Input(kind="queue", text="下一项"))
                live.submit(
                    Input(kind="answer", panel=event["panel"], values={"0": True, "1": False})
                )
            else:
                live.submit(Input(kind="skip", panel=event["panel"]))

    events = asyncio.run(read(prepare(live), interact))
    assert len(shown) == 2 and shown[0] != shown[1]
    assert plans == [{"0": "检查边界"}]
    assert "worker-result-marker" not in str(events)
    assert "worker-result-marker" in calls[1][0]["messages"][-1]["content"]
    assert "不要再次申请" in calls[2][0]["messages"][-1]["content"]
    assert events[-1]["done"]
