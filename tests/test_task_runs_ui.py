"""Exercise the task panel in Edge. All runs and HTTP responses are synthetic."""

import os
from pathlib import Path
from uuid import uuid4

import pytest

pytest.importorskip("playwright.sync_api")
pytest_plugins = ["test_shircode_tasks_ui"]


def _run(profile, status="running", **extra):
    return {
        "id": str(uuid4()),
        "profile": profile,
        "title": "任务 " + profile,
        "model": "test-model",
        "status": status,
        "started": "2026-12-23T09:17:43",
        "finished": "2026-12-23T09:18:52" if status != "running" else None,
        "used": None,
        "children": [],
        **extra,
    }


@pytest.fixture
def runs_ui(ui):
    page, service = ui
    original = service.response
    service.runs = []
    service.fail = ""

    def response(action, payload):
        if action not in ("native/runs", "native/stop", "assistant/stop"):
            return original(action, payload)
        service.posts.append((action, payload))
        if action == service.fail:
            return {"error": "denied"}
        if action == "native/runs":
            assert payload == {"profile": "codex"}
            return {"items": service.runs}
        item = next(run for run in service.runs if run["id"] == payload["run_id"])
        item.update(status="stopped", finished="2026-12-23T09:19:30")
        return {"stopping": True} if action == "native/stop" else {"stopped": True}

    service.response = response
    page.add_script_tag(url="/assets/agent-desk.js")
    return page, service


def test_run_history_children_and_stops(runs_ui):
    page, service = runs_ui
    child = {"target": "deepseek", "state": "error", "text": "委派失败 <img src=x>"}
    native = _run("codex-alt", children=[child])
    chat = _run("chat")
    service.runs = [
        _run("opencode", "completed", used=1200),
        _run("antigravity", "failed", error="模型无响应"),
        _run("search", "stopped", used=0),
        native,
        chat,
    ]
    page.click("#ai-tasks")
    page.wait_for_selector(".sj-run")
    assert page.inner_text("#sj-run-count") == "2 项运行中 · 共 5 项"
    assert page.locator(".sj-run-stop").count() == 2
    assert page.locator(".sj-run").first.locator(".sj-run-stop").is_visible()
    assert not page.locator("#sj-runs img").count()
    text = page.inner_text("#sj-run-list")
    for value in (
        "Codex · 账号 B",
        "普通对话",
        "子调用 · DeepSeek",
        child["text"],
        "模型无响应",
        "2026",
        "09:17:43",
        "09:18:52",
        "1,200 tokens",
        "0 tokens",
        "用量未报告",
    ):
        assert value in text
    for width in (320, 390, 768, 1280):
        page.set_viewport_size(dict(width=width, height=760))
        for selector in ("#shircode-tasks", "#sj-runs", "#sj-run-list"):
            assert page.locator(selector).evaluate("el=>el.scrollWidth<=el.clientWidth+1")
        if width in (320, 1280) and (folder := os.getenv("SHIROS_TEST_UI_SCREENSHOTS")):
            page.screenshot(path=Path(folder) / f"task-runs-{width}.png")
    page.get_by_role("button", name="停止 任务 codex-alt").click()
    page.get_by_text("1 项运行中 · 共 5 项", exact=True).wait_for()
    page.get_by_role("button", name="停止 任务 chat").click()
    page.get_by_text("0 项运行中 · 共 5 项", exact=True).wait_for()
    assert not page.locator(".sj-run-stop").count()
    assert [p for p in service.posts if p[0].endswith("/stop")] == [
        ("native/stop", {"profile": "codex-alt", "run_id": native["id"]}),
        ("assistant/stop", {"run_id": chat["id"]}),
    ]


def test_run_refresh_errors_and_queue_draft(runs_ui):
    page, service = runs_ui
    page.fill("#ai-query", "保留草稿")
    page.click("#ai-tasks")
    page.wait_for_selector("#sj-query")
    service.fail = "native/runs"
    page.click("#sj-runs-tab")
    page.wait_for_selector("#sj-runs-error")
    assert "无权" in page.inner_text("#sj-runs-error")
    service.fail = ""
    page.click("#sj-runs-refresh")
    page.get_by_text("暂无运行记录", exact=True).wait_for()
    assert not page.is_visible("#sj-runs-error")
    service.runs = [_run("deepseek", model="x" * 180)]
    service.fail = "native/stop"
    page.click("#sj-runs-refresh")
    page.click(".sj-run-stop")
    page.wait_for_selector(".sj-run-problem")
    assert page.locator(".sj-run-stop").is_enabled()
    service.runs[0].update(status="completed", used=56)
    page.get_by_text("56 tokens", exact=True).wait_for()
    assert not page.locator(".sj-run-stop, .sj-run-problem").count()
    page.click("#sj-queue-tab")
    assert page.input_value("#sj-query") == "保留草稿"
    page.click("#sj-close")
    assert page.input_value("#ai-query") == "保留草稿"


def test_native_exact_thread_and_parallel_paging(runs_ui):
    page, service = runs_ui
    original = service.response

    def response(action, payload):
        if action == "native/list":
            later = bool(payload.get("cursor"))
            sid = "B" if later else "A"
            return {
                "identity": "fixture",
                "items": [{"title": "会话 " + sid, "id": sid, "handle": sid, "cwd": ""}],
                "quota": [],
                "cursor": "" if later else "more",
            }
        if action == "native/read":
            return {
                "revision": "r",
                "messages": [{"role": "user", "text": "问题 " + payload["session"]}],
                "cursor": "older",
            }
        return original(action, payload)

    service.response = response
    page.evaluate("ShirosAgents.open('opencode','B')")
    page.get_by_text("问题 B", exact=True).wait_for()
    page.fill(".nd-form textarea", "只给 B 的草稿")
    page.click(".nd-close")
    page.evaluate("ShirosAgents.open('opencode','A')")
    page.get_by_text("问题 A", exact=True).wait_for()
    assert page.input_value(".nd-form textarea") == ""
    held = []
    page.route("**/ui-api/native/read", lambda r: held.append(r))
    page.click(".nd-messages .nd-older")
    page.click(".nd-list .nd-older")
    page.get_by_text("会话 B", exact=True).wait_for()
    assert len(held) == 1
    held[0].fulfill(json={"messages": [{"role": "user", "text": "更早的记录"}]})
    page.get_by_text("更早的记录", exact=True).wait_for()
    page.unroute("**/ui-api/native/read")
    page.click(".nd-close")
    page.evaluate("ShirosAgents.open('opencode','missing')")
    page.get_by_text("未找到会话", exact=True).wait_for()
    assert not page.is_visible(".nd-form")
    assert "问题 A" not in page.inner_text(".nd-messages")
    page.locator(".nd-list .nd-item").filter(has_text="会话 B").click()
    page.wait_for_selector(".nd-form textarea")
    assert page.input_value(".nd-form textarea") == "只给 B 的草稿"


def test_native_profiles_isolate_sessions_quota_and_running_markers(runs_ui):
    page, service = runs_ui
    original = service.response
    generation = {}
    held = []

    def response(action, payload):
        if action == "native/list":
            profile = payload["profile"]
            identity = profile + generation.get(profile, "")
            return dict(
                identity=identity,
                items=[dict(id="same", title="记录 " + identity, handle=identity)],
                capabilities={"model": {"efforts": ["high"]}},
                quota=[dict(balance=len(profile), currency="CNY")],
            )
        if action == "native/read":
            assert payload["handle"].startswith(payload["profile"])
            return dict(revision="rev", messages=[dict(role="user", text=payload["handle"])])
        return original(action, payload)

    service.response = response
    page.route("**/ui-api/native/send", lambda route: held.append(route))
    page.evaluate("ShirosAgents.open('codex','same')")
    picker = page.locator(".nd-account-main select")
    draft = page.locator(".nd-form textarea")
    page.get_by_text("记录 codex", exact=True).first.wait_for()
    draft.fill("只属于 A")
    picker.select_option("codex-3")
    page.locator(".nd-list .nd-item").filter(has_text="记录 codex-3").click()
    page.locator(".nd-messages").get_by_text("codex-3", exact=True).wait_for()
    assert draft.input_value() == "" and "7 CNY" in page.inner_text(".nd-limits")
    draft.fill("只属于 C")
    page.check(".nd-consent input")
    page.click(".nd-send")
    page.wait_for_selector('.nd-live-account[data-profile="codex-3"]')
    picker.select_option("codex")
    page.locator(".nd-messages").get_by_text("codex", exact=True).wait_for()
    assert draft.input_value() == "只属于 A" and "5 CNY" in page.inner_text(".nd-limits")
    assert page.locator('nav button[data-profile="codex"].nd-running').count() == 1
    assert page.locator(".nd-stop").is_hidden()
    generation["codex"] = "-updated"
    page.click(".nd-reload")
    page.locator(".nd-list").get_by_text("记录 codex-updated").wait_for()
    assert draft.input_value() == ""
    assert len(held) == 1 and held[0].request.post_data_json["profile"] == "codex-3"
    page.set_viewport_size({"width": 360, "height": 760})
    page.locator(".nd-live-account").click()
    page.wait_for_selector(".nd-stop")
    assert picker.input_value() == "codex-3"
    page.click(".nd-back")
    assert picker.is_visible()
    assert page.locator(".nd-account").evaluate("n=>n.scrollWidth<=n.clientWidth+1")
    held[0].fulfill(
        body='{"kind":"error","error":"timeout"}\n', content_type="application/x-ndjson"
    )
    page.locator(".nd-running").wait_for(state="detached")
    assert draft.input_value() == "只属于 C"
    page.set_viewport_size({"width": 1000, "height": 800})
    page.locator('nav button[data-profile="deepseek"]').click()
    picker.select_option("deepseek-2")
    page.locator(".nd-list").get_by_text("记录 deepseek-2").wait_for()
    assert draft.input_value() == ""
    assert page.locator('.nd-work [aria-label="工作模式"]').count() == 0
    assert page.locator(".nd-import").count() == 0
    draft.fill("更换登录后不携带的草稿")
    generation["deepseek-2"] = "-updated"
    page.evaluate(
        "document.dispatchEvent(new CustomEvent('shiros:account-login',{detail:'deepseek-2'}))"
    )
    page.locator(".nd-list").get_by_text("记录 deepseek-2-updated").wait_for()
    assert draft.input_value() == ""


def test_native_opencode_archive_only_on_primary_and_external_model_selection(runs_ui):
    page, service = runs_ui
    original = service.response
    profiles = []
    sent = []

    def send(route):
        sent.append(route.request.post_data_json)
        route.fulfill(body='{"kind":"error","error":"rpc"}\n', content_type="application/x-ndjson")

    def response(action, payload):
        if action == "native/list":
            primary = payload["profile"] == "opencode"
            return dict(
                identity=payload["profile"],
                items=[],
                quota=[] if primary else [dict(balance="88.01", currency="CNY")],
                capabilities={"shiros/gemma": {"efforts": []}}
                if primary
                else {"service/one": {"public": True}, "service/two": {"efforts": ["low", "high"]}},
            )
        if action == "native/archive":
            profiles.append(payload["profile"])
            return dict(items=[])
        return original(action, payload)

    service.response = response
    page.route("**/ui-api/native/send", send)
    page.evaluate("ShirosAgents.open('opencode')")
    page.locator(".nd-empty").get_by_text("本机 Gemma", exact=False).wait_for()
    assert page.locator('.nd-work select[aria-label="OpenCode 模型"]').is_hidden()
    page.locator('.nd-pane[data-profile="opencode"] .nd-import').click()
    page.locator(".nd-copy").get_by_text("0 条会话").wait_for()
    assert profiles == ["opencode"]
    assert "Gemma" in page.inner_text(".nd-copy")
    page.locator(".nd-copy").get_by_role("button", name="关闭").click()
    page.locator(".nd-account-main select").select_option("opencode-2")
    model = page.locator('.nd-work select[aria-label="OpenCode 模型"]')
    model.wait_for()
    assert page.locator(".nd-import").count() == 0
    assert "Gemma" not in page.inner_text(".nd-pane")
    assert "公共模型" in model.locator("option").first.inner_text()
    assert "88.01 CNY" in page.inner_text(".nd-limits")
    model.select_option("service/two")
    page.locator(".nd-work").get_by_role("slider").press("End")
    assert "service/two" in page.inner_text(".nd-consent")
    page.fill(".nd-form textarea", "仅测试")
    page.check(".nd-consent input")
    page.click(".nd-send")
    page.wait_for_selector(".nd-notice.nd-error")
    assert len(sent) == 1 and sent[0]["profile"] == "opencode-2"
    assert sent[0]["model"] == "service/two" and sent[0]["effort"] == "high"


def test_native_orchestrator_customization_preserves_draft(runs_ui):
    page, service = runs_ui
    original = service.response
    sent = []
    orchestrator = "gemini-pro-orchestrator-neon"
    planners = ["gemini-4-neon", "gemini-4-carbon", "claude-opus-5-5"]
    executors = ["gemini-helium", "gemini-4-hydrogen"]
    caps = {key: {"efforts": ["low", "medium", "high"]} for key in planners + executors}
    caps[orchestrator] = dict(
        efforts=[],
        orchestrator=dict(planners=planners, executors=executors, preset=planners[0]),
    )

    def send(route):
        sent.append(route.request.post_data_json)
        route.fulfill(body='{"kind":"error","error":"rpc"}\n', content_type="application/x-ndjson")

    def response(action, payload):
        if action == "native/list":
            return dict(
                identity="fixture",
                items=[dict(id="A", title="已有会话", handle="A")],
                capabilities=caps,
                quota=[
                    dict(families=["gemini"], remaining=32),
                    dict(families=["claude", "gpt"], remaining=54),
                ],
            )
        if action == "native/read":
            return dict(revision="r", messages=[dict(role="user", text="会话 A")])
        return original(action, payload)

    service.response = response
    page.route("**/ui-api/native/send", send)
    page.evaluate("ShirosAgents.open('antigravity')")
    work = page.locator(".nd-work")
    models = work.get_by_label("Antigravity 模型", exact=True)
    models.select_option(orchestrator)
    assert not work.get_by_role("slider", name="思考等级").count()
    custom = work.get_by_role("checkbox", name="自定义分工")
    page.check(".nd-consent input")
    custom.check()
    assert not page.is_checked(".nd-consent input")
    planner = work.get_by_label("规划模型", exact=True)
    executor = work.get_by_label("执行模型", exact=True)
    planner.select_option(planners[2])
    executor.select_option(executors[1])
    work.get_by_role("slider", name="规划强度").press("End")
    work.get_by_role("slider", name="执行强度").press("End")
    assert page.locator(".nd-limits meter").count() == 2
    page.fill(".nd-form textarea", "自定义分工草稿")
    page.click(".nd-item")
    page.locator(".nd-messages").get_by_text("会话 A", exact=True).wait_for()
    assert custom.count() == 0
    page.click(".nd-new")
    assert custom.is_checked()
    assert planner.input_value() == planners[2] and executor.input_value() == executors[1]
    for width in (360, 920):
        page.set_viewport_size({"width": width, "height": 760})
        assert work.evaluate(
            "el=>el.scrollHeight<=el.clientHeight+1 && el.scrollWidth<=el.clientWidth+1"
        )
    page.check(".nd-consent input")
    page.click(".nd-send")
    page.wait_for_selector(".nd-notice.nd-error")
    assert sent[0]["model"] == orchestrator and "effort" not in sent[0]
    assert sent[0]["orchestrator"] == dict(
        planner=planners[2] + "-high", executor=executors[1] + "-high"
    )
    page.click(".nd-reload")
    custom.wait_for()
    assert custom.is_checked()
    models.select_option(planners[0])
    assert not custom.count()
    page.check(".nd-consent input")
    page.click(".nd-send")
    page.wait_for_selector(".nd-notice.nd-error")
    assert len(sent) == 2 and "orchestrator" not in sent[1]


def test_native_preview_and_single_use_review(runs_ui):
    page, service = runs_ui
    original = service.response
    decisions = []

    def response(action, payload):
        if action == "native/preview":
            return dict(
                characters=150,
                stamp="digest",
                workspace="D:/Example",
                context=[{"question": "<img src=x>", "answer": "附带的回答"}],
                resume=True,
            )
        if action == "native/review":
            decisions.append(payload)
            return {"received": True}
        return original(action, payload)

    service.response = response
    page.evaluate("""()=>{
      window.data={profile:"codex",run_id:"r",text:"测试输入",model:"local",
        delegates:["codex-alt","deepseek-2"]};
      window.confirmed=ShirosAgents.preview(data);
    }""")
    page.locator("dialog.nd-review summary").click()
    assert page.locator(".nd-destinations span").all_inner_texts() == [
        "Codex · 账号 B",
        "DeepSeek Harness · 账号 B",
    ]
    assert "已变化" in page.evaluate('ShirosAgents.describe("delegate_changed")')
    assert "同一账号" in page.evaluate('ShirosAgents.describe("delegate_same_account")')
    assert "登录" in page.evaluate('ShirosAgents.describe("delegate_auth")')
    page.get_by_text("附带的回答", exact=False).wait_for()
    assert not page.locator(".nd-review img").count()
    page.get_by_role("button", name="确认发送").click()
    assert page.evaluate("confirmed") and page.evaluate("data.preview_stamp") == "digest"
    for accept in (False, True):
        page.evaluate("""ShirosAgents.review({kind:"approval",operation:"执行命令",
            detail:"echo test",approval_id:"ask"},data)""")
        page.get_by_role("button", name="允许这一次" if accept else "拒绝").click()
        page.locator("dialog.nd-review").wait_for(state="detached")
        assert decisions[-1]["confirm"] == accept and decisions[-1]["approval_id"] == "ask"
    assert len(decisions) == 2


def _paste_images(page, selector):
    page.locator(selector).evaluate("""el=>{
      const data=new DataTransfer();
      for(const name of ['one.png','two.png']){
        data.items.add(new File([name],name,{type:"image/png"}));
      }
      el.dispatchEvent(new ClipboardEvent('paste',{
        clipboardData:data,bubbles:true,cancelable:true
      }));
    }""")


def test_paste_directly_in_both_codex_composers(runs_ui):
    page, service = runs_ui
    sent = []
    caps = {"astra": {"images": True, "efforts": ["high", "ultra", "persistent"]}}
    catalog = dict(models=list(caps), capabilities=caps, items=[], identity="fixture", quota=[])
    page.route("**/ui-api/native/options", lambda route: route.fulfill(json=catalog))
    page.route("**/ui-api/native/list", lambda route: route.fulfill(json=catalog))

    def respond(route):
        sent.append(route.request.post_data_json)
        route.fulfill(body='{"kind":"error","error":"rpc"}\n', content_type="application/x-ndjson")

    page.route("**/ui-api/native/send", respond)
    page.evaluate("window.ShirosMedia={open:()=>{throw Error('unexpected OCR')}}")
    page.click("#ai-driver")
    page.click('.hm-client[data-profile="codex"]')
    page.get_by_role("slider", name="思考等级").press("End")
    page.locator(".hm-apply").click()
    _paste_images(page, "#ai-query")
    assert page.locator("#ai-images img").count() == 2 and not sent
    page.locator("#ai-images button").first.click()
    page.fill("#ai-query", "看图")
    page.click("#ai-send")
    page.get_by_role("button", name="恢复输入").click()
    assert len(sent) == 1 and len(sent[0]["images"]) == 1 and sent[0]["effort"] == "persistent"
    assert "acceptsImages" not in sent[0]
    assert page.locator("#ai-images img").count() == 1
    page.evaluate("ShirosAgents.open('codex')")
    slider = page.locator(".nd-work").get_by_role("slider", name="思考等级")
    slider.press("End")
    slider.press("ArrowLeft")
    _paste_images(page, ".nd-form textarea")
    assert page.locator(".nd-work img").count() == 2
    page.check(".nd-consent input")
    page.click(".nd-send")
    page.wait_for_selector(".nd-notice.nd-error")
    assert len(sent) == 2 and len(sent[1]["images"]) == 2 and sent[1]["effort"] == "ultra"
    assert sent[1]["model"] == "astra"
    page.click(".nd-reload")
    page.wait_for_selector(".nd-work img")
    assert page.locator(".nd-work img").count() == 2


def test_new_work_session_preserves_mode_but_resets_consent(runs_ui):
    page, service = runs_ui
    original = service.response
    sent = []

    def response(action, payload):
        if action == "native/list":
            item = dict(id="T", title="新记录", cwd="D:/Example", handle="signed")
            return dict(identity="fixture", items=[item] if sent else [], quota=[])
        if action == "native/read":
            return dict(revision="r", messages=[dict(role="assistant", text="完成")])
        return original(action, payload)

    def send(route):
        sent.append(route.request.post_data_json)
        route.fulfill(
            body='{"kind":"session","id":"T"}\n{"kind":"done"}\n',
            content_type="application/x-ndjson",
        )

    service.response = response
    page.route("**/ui-api/native/send", send)
    page.evaluate("ShirosAgents.open('codex')")
    page.select_option(".nd-work select", "work")
    page.get_by_label("工作目录", exact=True).fill("D:/Example")
    page.fill(".nd-form textarea", "隔离测试")
    page.check(".nd-consent input")
    page.click(".nd-send")
    page.locator(".nd-messages").get_by_text("完成", exact=True).wait_for()
    assert sent[0]["workspace"] == "D:/Example" and sent[0]["work_mode"]
    assert page.input_value(".nd-work select") == "work"
    assert not page.is_checked(".nd-consent input")
    page.click(".nd-new")
    assert page.input_value(".nd-work select") == "chat"


def test_native_retry_keeps_session_draft(runs_ui):
    page, service = runs_ui
    original = service.response

    def response(action, payload):
        if action == "native/list":
            return {"identity": "fixture", "items": [{"id": "X", "title": "记录 X"}], "quota": []}
        if action == "native/read":
            return {"revision": "r", "messages": [{"role": "user", "text": "原端记录"}]}
        return original(action, payload)

    service.response = response
    page.route(
        "**/ui-api/native/send",
        lambda r: r.fulfill(
            body='{"kind":"session","id":"X"}\n{"kind":"error","error":"timeout"}\n',
            content_type="application/x-ndjson",
        ),
    )
    page.evaluate("ShirosAgents.open('opencode')")
    page.fill(".nd-form textarea", "保留原文")
    page.check(".nd-consent input")
    page.click(".nd-send")
    page.get_by_text("重新读取", exact=True).click()
    page.get_by_text("原端记录", exact=True).wait_for()
    page.wait_for_selector(".nd-form textarea")
    assert page.input_value(".nd-form textarea") == "保留原文"
    assert not page.is_checked(".nd-consent input")
    page.click(".nd-new")
    assert page.input_value(".nd-form textarea") == ""


def test_empty_draft_does_not_transfer_selected_models(runs_ui):
    page, service = runs_ui
    original = service.response

    def response(action, payload):
        if action == "assistant/state":
            state = original(action, payload)
            state["threads"] = [dict(id=key, title="聊天 " + key) for key in ("A", "B")]
            return state
        if action == "assistant/history":
            return {
                "turns": [
                    {
                        "question": "问题 " + payload["thread"],
                        "id": "test-1",
                        "answer": "正文",
                        "metadata": {"native": {"profile": "codex", "id": "t"}},
                    }
                ]
            }
        return original(action, payload)

    service.response = response
    page.evaluate("document.querySelector('#ai-open').setAttribute('aria-current','page')")
    page.click("#ai-history")

    def select(key):
        page.locator('.ai-thread button[title="聊天 ' + key + '"]').click()
        page.get_by_text("问题 " + key, exact=True).wait_for()

    select("A")
    original_model = page.input_value("#ai-model")
    select("B")
    page.click("#ai-driver")
    page.locator(".hm-model").filter(has_text="API").first.click()
    assert page.input_value("#ai-model") == "API"
    page.click("#ai-code")
    page.click("#ai-driver")
    page.locator(".hm-model").filter(has_text="API").first.click()
    assert page.input_value("#ai-code-model") == "API"
    select("A")
    assert page.input_value("#ai-model") == original_model
    assert page.input_value("#ai-code-model") == ""
    select("B")
    assert page.input_value("#ai-model") == "API"
    assert page.input_value("#ai-code-model") == "API"
    page.click(".ai-start")
    assert page.input_value("#ai-model") == original_model
    assert page.input_value("#ai-code-model") == ""


def test_active_turn_switches_to_native_then_local_without_leaking_context(runs_ui):
    page, _service = runs_ui
    page.add_script_tag(url="/assets/assistant-handoff.js")
    page.evaluate(r"""() => {
      const real=window.fetch;
      window.starts=[]; window.stops=[];
      window.fetch=async(url,opts)=>{
        const action=String(url).split("/ui-api/")[1];
        if(action==="native/options")
          return Response.json({identity:"fixture",models:["new-model"]});
        if(["assistant/stop","native/stop"].includes(action)){
          stops.push(JSON.parse(opts.body));return Response.json({stopped:true});
        }
        if(!["assistant/chat","native/send"].includes(action))return real(url,opts);
        starts.push(JSON.parse(opts.body));
        return new Response(new ReadableStream({start(c){
          const push=event=>c.enqueue(new TextEncoder().encode(JSON.stringify(event)+"\n"));
          if(action==="assistant/chat"){
            push({result:{mode:"input"}});push({reasoning:"synthetic-private"});
            push({delta:"第一段"});
          }else push({kind:"text",text:"第二段"});
          opts.signal.addEventListener("abort",()=>c.error(new DOMException("stop","AbortError")));
        }}));
      }
    }""")
    page.fill("#ai-query", "原始提问")
    page.click("#ai-send")
    page.locator(".ai-reply").filter(has_text="第一段").wait_for()
    page.fill("#ai-query", "未发出的草稿")
    driver = page.locator("#ai-driver.ai-can-transfer")
    driver.click()
    dialog = page.locator(".assistant-handoff")
    preview = dialog.get_by_label("交接内容", exact=True)
    assert "第一段" in preview.input_value() and "synthetic-private" not in preview.input_value()
    dialog.get_by_role("button", name="取消", exact=True).click()
    assert page.evaluate("stops.length===0 && starts.length===1")
    driver.click()
    dialog.get_by_label("切换到", exact=True).select_option("harness:codex")
    preview.fill("仅发这一段")
    dialog.get_by_role("button", name="确认切换并发送").click()
    page.locator(".ai-reply").filter(has_text="第二段").wait_for()
    native = page.evaluate("starts[1]")
    assert native["text"] == "仅发这一段" and native["handoff"]
    assert not native.get("images") and not native["work_mode"] and not native["delegates"]
    assert native["share_count"] == 0 and native["model"] == "new-model"
    driver.click()
    dialog.get_by_label("切换到", exact=True).select_option("profile:GGUF")
    assert "第二段" in preview.input_value()
    dialog.get_by_role("button", name="确认切换并发送").click()
    page.wait_for_function("starts.length===3")
    local = page.evaluate("starts[2]")
    assert local["profile"] == "GGUF" and local["scope"] == "input" and local["handoff"]
    assert not local["pins"] and not local["sources"] and not local["interactive"]
    assert page.evaluate("stops.every((s,i)=>s.run_id===starts[i].run_id) && stops.length===2")
    assert page.input_value("#ai-query") == "未发出的草稿"
    assert page.locator(".ai-failed").count() == 0
    page.click("#ai-stop")


def test_native_desk_handoff_waits_for_stop_before_sending(runs_ui):
    page, service = runs_ui
    original = service.response

    def response(action, payload):
        if action == "native/list":
            return dict(identity="fixture", items=[], quota=[])
        return original(action, payload)

    service.response = response
    page.add_script_tag(url="/assets/assistant-handoff.js")
    page.evaluate(r"""() => {
      const real=window.fetch;
      window.events=[];
      window.fetch=async(url,opts)=>{
        if(url.endsWith("/native/send")){
          events.push("send");
          return new Response(new ReadableStream({start(c){
            const push=e=>c.enqueue(new TextEncoder().encode(JSON.stringify(e)+"\n"));
            push({kind:"session",id:"S"});
            push({kind:"summary",text:"测试摘要"});
            push({kind:"text",text:"原端片段"});
            window.notifyStop=()=>{
              push({kind:"error",error:"stopped"});c.close();
            };
          }}));
        }
        if(url.endsWith("/native/stop")){
          events.push("stop");return Response.json({stopping:true});
        }
        if(url.endsWith("/assistant/chat")){
          events.push(JSON.parse(opts.body));
          return new Response('{"error":"test"}\n');
        }
        return real(url,opts);
      }
    }""")
    page.fill("#ai-query", "工作台已有草稿")
    page.evaluate("ShirosAgents.open('codex')")
    page.fill(".nd-form textarea", "原端问题")
    page.check(".nd-consent input")
    page.click(".nd-send")
    page.locator(".nd-messages .nd-assistant").filter(has_text="原端片段").wait_for()
    page.click(".nd-transfer")
    dialog = page.locator(".assistant-handoff")
    assert "测试摘要" not in dialog.get_by_label("交接内容", exact=True).input_value()
    dialog.get_by_label("切换到", exact=True).select_option("profile:GGUF")
    dialog.get_by_role("button", name="确认切换并发送").click()
    assert page.evaluate("events") == ["send", "stop"]
    page.evaluate("notifyStop()")
    page.wait_for_function("events.length===3")
    follow = page.evaluate("events[2]")
    assert follow["handoff"] and follow["scope"] == "input" and not follow["thread"]
    assert "原端片段" in follow["query"] and "原端问题" in follow["query"]
    assert "工作台已有草稿" not in follow["query"]
    assert not page.locator("#native-desk").is_visible()
