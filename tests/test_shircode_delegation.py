"""Delegation exercises the real ShirCode interaction loop with synthetic model streams."""

import asyncio
import json
import threading

import pytest
from pydantic import ValidationError

from shiros import shircode
from shiros.ai_models import ModelError, PolicyDenied, Profile, Runtime, Settings
from shiros.shircode_delegation import Plan, dispatch
from shiros.shircode_live import Input, Live

PLAN = Plan(reason="核对实现与边界", tasks=["实现", "边界", "性能"])


@pytest.mark.parametrize(
    "data",
    [
        {"reason": " ", "tasks": ["a", "b"]},
        {"reason": "why", "tasks": ["a", " "]},
        {"reason": "why", "tasks": ["a", " a "]},
        {"reason": "why", "tasks": ["x"]},
        {"reason": "why", "tasks": list("1234567")},
        {"reason": "why", "tasks": ["x", "y" * 321]},
        {"reason": "why", "tasks": ["x", 2]},
        {"reason": "why", "tasks": ["a", "b"], "provider": "other"},
    ],
)
def test_plan_is_bounded_and_cannot_select_a_provider(data):
    with pytest.raises(ValidationError):
        Plan.model_validate(data)


@pytest.mark.parametrize(
    "values",
    [{}, {"0": False}, {"2": 1}, {"0": "true"}, {"3": True}, {"-1": True}, {"01": True}],
)
def test_only_explicit_boolean_choices_of_offered_tasks_are_accepted(values):
    with pytest.raises(ModelError, match="run.invalid"):
        PLAN.accept(values)
    assert PLAN.accept({"2": True, "1": False, "0": True}) == {"0": "实现", "2": "性能"}


def route(*, concurrency=1):
    options = Settings()
    options.profiles["selected"] = Profile(
        provider="openai",
        model="gpt-5.4",
        enabled=True,
        allow={"query", "attachment"},
        effort="high",
        concurrency=concurrency,
    )
    options.roles["chat"] = "selected"
    parent = Runtime(options)
    parent.inside_shircode = True
    parent.cancel = threading.Event()
    parent.prompt_cache_key = "test-key"
    return parent


@pytest.mark.parametrize("skip", [False, True])
async def test_run_waits_for_the_right_confirmation_then_reuses_the_selected_route(
    monkeypatch, skip
):
    parent = route()
    settings = parent.settings
    settings.profiles["selected"].fallback = "GGUF"
    live = Live(parent.cancel, True, parent.prompt_cache_key)
    requests = []
    fence = "```shiros-team\n" + PLAN.model_dump_json() + "\n```"

    def generate(invoke, *, stop):
        assert stop is parent.cancel
        parts = list(invoke())
        for chunk in parts:
            yield {"delta": chunk}
        yield {"done": True, "text": "".join(parts), "agents": []}

    def request(self, profile, role, kinds, body, path, stream):
        requests.append((profile, role, kinds, body, self))
        self.calls.append({"model": profile.model, "status": "ok"})
        messages = body["messages"]
        if len(messages) == 2:
            content = "```shiros-step\n已确认输入\n```"
        elif len(messages) == 4:
            content = fence
        elif messages[-1]["content"].endswith("\n边界"):
            content = "子任务专用返回标记"
        else:
            content = "```python\nprint(1)\n```"
        yield {"choices": [{"delta": {"content": content}}]}

    monkeypatch.setattr(shircode, "generate", generate)
    monkeypatch.setattr(Runtime, "_request", request)
    response = shircode.run(
        shircode.CodeRequest(
            language="python", task="create", instruction="整合并输出", send_external=True
        ),
        settings,
        "selected",
        cancelled=parent.cancel,
        live=live,
        project={"instructions": "沿用项目约定", "sources": ["本地节选"]},
    )
    events = []
    async for line in response.body_iterator:
        item = json.loads(line)
        events.append(item)
        if "team" in item:
            assert item["team"] == PLAN.model_dump()
            assert len(requests) == 2
            key = item["panel"]
            with pytest.raises(ModelError, match="run.expired"):
                live.submit(Input(kind="answer", panel="wrong", values={"0": True}))
            with pytest.raises(ModelError, match="run.invalid"):
                live.submit(Input(kind="answer", panel=key, values={"3": True}))
            with pytest.raises(ModelError, match="run.invalid"):
                live.submit(Input(kind="answer", panel=key, values={"1": True}, text="其他任务"))
            assert len(requests) == 2
            value = (
                Input(kind="skip", panel=key)
                if skip
                else Input(kind="answer", panel=key, values={"0": False, "1": True})
            )
            assert live.submit(value)["accepted"]
            with pytest.raises(ModelError, match="run.expired"):
                live.submit(value)

    assert len(requests) == (3 if skip else 4)
    assert settings.profiles["selected"].fallback == "GGUF"
    for profile, role, grants, body, runtime in requests:
        assert profile.model == "gpt-5.4" and not profile.fallback
        assert body["reasoning_effort"] == "high" and body["prompt_cache_key"] == "test-key"
        assert role == "chat" and grants == {"query", "attachment"}
        assert runtime.cancel is parent.cancel and runtime.inside_shircode
        assert "沿用项目约定" in body["messages"][0]["content"]
        prompt = json.loads(body["messages"][1]["content"])
        assert prompt["project"] == ["本地节选"] and prompt["request"] == "整合并输出"

    workers = [event["worker"] for event in events if "worker" in event]
    receipt = events[-1]
    assert receipt["done"] and receipt["code"] == "print(1)"
    assert "子任务专用返回标记" not in json.dumps(events, ensure_ascii=False)
    parent_messages = requests[-1][3]["messages"]
    assert parent_messages[-2]["content"] == fence
    calls = [entry["worker"] for entry in receipt["calls"] if "worker" in entry]
    if skip:
        assert not workers and not calls and "跳过" in parent_messages[-1]["content"]
    else:
        assert [(w["id"], w["state"]) for w in workers] == [("1", "running"), ("1", "done")]
        assert calls == ["1"]
        worker_messages = requests[2][3]["messages"]
        assert worker_messages[1:4] == parent_messages[1:4]
        assert worker_messages[-1]["content"].endswith("\n边界")
        assert "子任务专用返回标记" in parent_messages[-1]["content"]


async def test_another_request_can_only_prompt_again_for_a_new_queued_task():
    live = Live(threading.Event(), False, "cache")
    fence = "```shiros-team\n" + PLAN.model_dump_json() + "\n```"
    first = live.advance(fence, 1)
    panel = await anext(first)
    live.submit(Input(kind="skip", panel=panel["panel"]))
    assert "跳过" in (await anext(first))["continue"]
    await first.aclose()
    duplicate = live.advance(fence, 2)
    assert "独立完成" in (await anext(duplicate))["continue"]
    assert live.panel is None
    await duplicate.aclose()
    live.submit(Input(kind="queue", text="下一项任务"))
    async for item in live.advance("第一个任务已完成", 3):
        assert "下一项任务" in item["continue"]
    next_task = live.advance(fence, 4)
    offer = await anext(next_task)
    assert offer["team"] == PLAN.model_dump() and offer["panel"] != panel["panel"]
    live.close()
    with pytest.raises(ModelError, match="stopped"):
        await anext(next_task)


async def test_parallel_limit_and_results_in_approved_order(monkeypatch):
    parent = route(concurrency=2)
    grants = {"query"}
    parent.continuation = [{"role": "user", "content": "保留的要求"}]
    lock, first_two, release = threading.Lock(), threading.Barrier(2, timeout=3), threading.Event()
    peak = active = 0

    def chat(self, role, system, prompt, kinds):
        nonlocal active, peak
        task = self.continuation[-1]["content"].splitlines()[-1]
        self.calls.append({"task": task})
        self.continuation[0]["content"] = "worker-only"
        kinds.clear()
        with lock:
            active += 1
            peak = max(peak, active)
        try:
            if task in ("实现", "边界"):
                first_two.wait()
            if task == "实现":
                assert release.wait(3)
            yield "意见"
            yield task
        finally:
            with lock:
                active -= 1

    monkeypatch.setattr(Runtime, "chat", chat)
    accepted = PLAN.accept({"0": True, "1": True, "2": True})
    done = []
    async for event in dispatch(parent, "system", "prompt", grants, accepted):
        if worker := event.get("worker"):
            if worker["state"] == "done":
                done.append(worker["id"])
                if worker["id"] == "1":
                    release.set()
        else:
            data = json.loads(event["result"].split("\n", 1)[1])

    assert peak == 2 and done[0] == "1" and len(done) == 3
    assert data == [{"task": t, "response": "意见" + t} for t in PLAN.tasks]
    assert {c["worker"]: c["task"] for c in parent.calls} == accepted
    assert parent.continuation == [{"role": "user", "content": "保留的要求"}]
    assert grants == {"query"} and not parent.cancel.is_set()


@pytest.mark.parametrize(
    "failure",
    ["empty", "limit", "model", "network", "denied", "unexpected", "secret", "nested"],
)
async def test_one_worker_failure_does_not_disclose_partial_data_or_cancel_siblings(
    monkeypatch, failure
):
    parent = route()

    def chat(self, *args):
        if self.continuation[-1]["content"].endswith("边界"):
            yield "保留结果"
            return
        self.calls.append({"status": "interrupted"})
        if failure == "empty":
            yield "  "
        elif failure == "limit":
            self.warnings.append("chat.output_limit")
            yield "PARTIAL"
        elif failure == "secret":
            yield "token=PARTIAL"
        elif failure == "nested":
            yield "```shiros-team\nPARTIAL\n```"
        else:
            yield "PARTIAL"
            raise {
                "model": ModelError,
                "network": OSError,
                "denied": PolicyDenied,
                "unexpected": RuntimeError,
            }[failure]("PRIVATE_DIAGNOSTIC")

    monkeypatch.setattr(Runtime, "chat", chat)
    selected = PLAN.accept({"0": True, "1": True})
    events = [e async for e in dispatch(parent, "system", "prompt", {"query"}, selected)]
    payload = json.dumps(events, ensure_ascii=False)
    assert "PARTIAL" not in payload and "PRIVATE_DIAGNOSTIC" not in payload
    assert [e["worker"]["state"] for e in events[:-1]] == ["running", "failed", "running", "done"]
    assert "保留结果" in events[-1]["result"] and "独立核对" in events[-1]["result"]
    assert parent.calls == [{"status": "interrupted", "worker": "0"}]
    assert not parent.cancel.is_set() and not parent.warnings


async def test_no_worker_starts_for_unsafe_or_cancelled_requests(monkeypatch):
    monkeypatch.setattr(Runtime, "chat", lambda *args: pytest.fail("unexpected worker"))
    parent = route()
    with pytest.raises(ModelError, match="run.invalid"):
        await anext(dispatch(parent, "system", "prompt", {"query"}, {}))
    with pytest.raises(PermissionError):
        await anext(dispatch(parent, "system", "prompt", {"query"}, {"0": "token=synthetic"}))
    parent.cancel.set()
    with pytest.raises(ModelError, match="stopped"):
        await anext(dispatch(parent, "system", "prompt", {"query"}, {"0": "task"}))


@pytest.mark.parametrize("close", [False, True])
async def test_stop_or_disconnect_during_a_blocked_provider_prevents_queued_work(
    monkeypatch, close
):
    parent = route(concurrency=1)
    started, release, ended = threading.Event(), threading.Event(), threading.Event()
    seen = []

    def chat(self, *args):
        seen.append(self.continuation[-1]["content"])
        started.set()
        release.wait(3)
        ended.set()
        yield "不可回传"

    monkeypatch.setattr(Runtime, "chat", chat)
    selected = PLAN.accept({"0": True, "1": True})
    stream = dispatch(parent, "system", "prompt", {"query"}, selected)
    try:
        assert (await anext(stream))["worker"]["state"] == "running"
        assert await asyncio.to_thread(started.wait, 2)
        if close:
            await asyncio.wait_for(stream.aclose(), 1)
        else:
            parent.cancel.set()
            with pytest.raises(ModelError, match="stopped"):
                await asyncio.wait_for(anext(stream), 1)
        assert parent.cancel.is_set()
    finally:
        release.set()
        await asyncio.to_thread(ended.wait, 2)
    assert len(seen) == 1
