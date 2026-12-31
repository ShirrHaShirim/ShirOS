"""Headless Edge only. All assets and account/model lists are synthetic or local."""

from pathlib import Path
from urllib.parse import urlsplit

import pytest

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


@pytest.fixture
def picker():
    calls, errors = [], []
    remote = {"provider": "openai", "enabled": True, "model": "gpt-demo", "allow": ["query"]}
    state = {
        "settings": {
            "profiles": {
                "Local": {"provider": "llama.cpp", "enabled": True, "model": "gemma"},
                "Cloud": remote,
                "Disabled": {**remote, "enabled": False},
                "Vector": remote,
                "Blocked": {**remote, "allow": []},
            },
            "roles": {"chat": "Local", "embedding": "Vector"},
        },
        "bases": {"openai": "https://example.test/v1"},
    }
    agents = {
        "codex": {
            "identity": "account-one",
            "models": ["gpt-demo", "another"],
            "capabilities": {
                "gpt-demo": {"efforts": ["low", "high", "ultra"], "default_effort": "high"},
                "another": {"efforts": []},
            },
        },
        "codex-alt": {"models": ["gpt-demo"]},  # Not signed in.
        "antigravity": {
            "identity": "vendor-two",
            "models": ["gemini-pro-orchestrator", "gemini-4-carbon"],
            "capabilities": {
                "gemini-pro-orchestrator": {
                    "orchestrator": {
                        "planners": ["gemini-4-carbon"],
                        "executors": ["gemini-4-carbon"],
                    }
                },
                "gemini-4-carbon": {"efforts": ["low", "medium", "high"]},
            },
        },
    }

    def route_request(route):
        path = urlsplit(route.request.url).path
        if path == "/":
            return route.fulfill(content_type="text/html", body="<html><body></body></html>")
        data = route.request.post_data_json
        calls.append((path, data))
        if path == "/ui-api/native/accounts":
            return route.fulfill(
                json={"items": [{"id": key, "label": key.upper()} for key in agents]}
            )
        if path == "/ui-api/native/options":
            return route.fulfill(json=agents.get(data["profile"], {"error": "unavailable"}))
        return route.fulfill(status=404, json={})

    with playwright.sync_playwright() as driver:
        browser = driver.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page()
        page.set_default_timeout(3200)
        page.route("**/*", route_request)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://127.0.0.1:39999/")
        for sheet in ("app.css", "agent-desk.css", "assistant-handoff.css"):
            page.add_style_tag(path=WEB / sheet)
        for script in ("model-inputs.js", "assistant-handoff.js"):
            page.add_script_tag(path=WEB / script)
        page.evaluate(
            """state=>{
                window.launch=()=>{
                    window.answer='pending';
                    window.run=new AbortController();
                    ShirosHandoff.choose({state,question:'User question',partial:'Partial <script>',
                        origin:'Source',signal:run.signal}).then(result=>window.answer=result);
                };
                launch();
            }""",
            state,
        )
        yield page, calls, agents
        browser.close()
        assert not errors
        assert all(
            path in ("/ui-api/native/accounts", "/ui-api/native/options")
            and not set(data) - {"profile", "quota"}
            for path, data in calls
        )


def test_edit_preview_and_confirm_local_or_api(picker):
    page, calls, _ = picker
    target = page.get_by_label("切换到")
    submit = page.get_by_role("button", name="确认切换并发送")
    assert submit.is_disabled()
    assert target.locator("option[value='profile:Blocked']").evaluate("option=>option.disabled")
    assert not target.locator(
        "option[value='profile:Vector'],option[value='profile:Disabled']"
    ).count()
    target.select_option("profile:Cloud")
    assert "https://example.test/v1" in page.locator(".ah-recipient").inner_text()
    text = page.get_by_label("交接内容")
    assert "User question" in text.input_value() and "Partial <script>" in text.input_value()
    text.fill("   ")
    assert submit.is_disabled()
    text.fill("Only this")
    assert page.evaluate("answer") == "pending"
    submit.click()
    assert page.evaluate("answer") == {"profile": "Cloud", "text": "Only this", "agent": None}
    page.evaluate("launch()")
    target.select_option("profile:Local")
    text.fill("Local")
    submit.click()
    assert page.evaluate("answer") == {"profile": "Local", "text": "Local", "agent": None}
    assert not calls


def test_harness_identity_account_effort_and_retry(picker):
    page, _, agents = picker
    page.get_by_label("切换到").select_option("harness:codex")
    submit = page.get_by_role("button", name="确认切换并发送")
    level = page.get_by_role("slider", name="推理强度")
    level.press("End")
    assert level.get_attribute("aria-valuetext") == "Ultra"
    page.get_by_label("账号").select_option("codex-alt")
    page.get_by_role("button", name="重试").wait_for()
    assert submit.is_disabled()
    assert page.evaluate("localStorage.getItem('shiros-active-codex')") is None
    agents["codex-alt"] = {**agents["codex"], "identity": "account-two"}
    page.get_by_role("button", name="重试").click()
    level.press("Home")
    assert "CODEX-ALT" in page.locator(".ah-recipient").inner_text()
    page.get_by_label("交接内容").fill("Next")
    submit.click()
    assert page.evaluate("answer") == {
        "profile": "",
        "text": "Next",
        "agent": {
            "profile": "codex-alt",
            "identity": "account-two",
            "model": "gpt-demo",
            "effort": "low",
            "share_count": 0,
            "delegates": [],
            "acceptsImages": False,
        },
    }


def test_orchestrator_abort_and_cancel(picker):
    page, _, _ = picker
    page.set_viewport_size({"width": 375, "height": 670})
    page.get_by_label("切换到").select_option("harness:antigravity")
    page.get_by_label("自定义分工").check()
    page.get_by_role("slider", name="执行强度").press("End")
    assert page.locator(".ah-body").evaluate("el=>el.scrollWidth<=el.clientWidth")
    page.get_by_role("button", name="确认切换并发送").click()
    assert page.evaluate("answer.agent.orchestrator") == {
        "planner": "gemini-4-carbon-medium",
        "executor": "gemini-4-carbon-high",
    }
    page.evaluate("launch()")
    page.get_by_label("切换到").select_option("harness:codex")
    page.evaluate("run.abort()")
    assert not page.locator("dialog[open]").count()
    assert page.evaluate("answer") is None
    page.evaluate("launch()")
    page.keyboard.press("Escape")
    page.wait_for_function("window.answer===null")
    assert not page.locator("dialog[open]").count()


def test_late_options_do_not_override_new_target(picker):
    page, _, _ = picker
    page.evaluate(
        """()=>{
            const native=window.fetch;
            window.fetch=(url,options)=>{
                if(url.endsWith('/options')){
                    return new Promise(resolve=>window.complete=()=>resolve(
                        new Response(JSON.stringify({models:['late'],identity:'old'}))));
                }
                return native(url,options);
            };
        }"""
    )
    target = page.get_by_label("切换到")
    target.select_option("harness:codex")
    submit = page.get_by_role("button", name="确认切换并发送")
    assert submit.is_disabled()
    target.select_option("profile:Local")
    page.evaluate("complete()")
    submit.click()
    assert page.evaluate("answer.profile") == "Local"
    assert page.evaluate("answer.agent") is None
