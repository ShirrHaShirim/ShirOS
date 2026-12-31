"""Local Edge regression. All requests are intercepted. No model calls or real keys."""

from pathlib import Path
from urllib.parse import urlsplit

import pytest

from shiros.ai_models import BASES, GRANTS, ROLES, Settings
from shiros.rag_plan import MODES

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


@pytest.fixture
def editor():
    state = dict(
        bases=BASES,
        grants=sorted(GRANTS),
        roles=ROLES,
        modes=list(MODES),
        settings=Settings().model_dump(mode="json"),
        settings_revision="1",
        key_storage=True,
        stored_keys=[],
        shircode_available=True,
        shircode_version="0.1.0",
    )
    requests, errors = [], []
    scripts = {
        "i18n.js",
        "i18n-en.js",
        "theme.js",
        "desktop-settings.js",
        "model-inputs.js",
        "agent-desk.js",
        "api-settings.js",
        "capture.js",
        "content-review.js",
        "review-mode-picker.js",
        "workbench-shell.js",
    }

    def respond(route):
        path = urlsplit(route.request.url).path
        if path == "/":
            return route.fulfill(path=WEB / "index.html")
        if path.startswith("/assets/"):
            file = WEB / Path(path).name
            if file.is_file() and (file.name in scripts or file.suffix == ".css"):
                return route.fulfill(path=file)
            return route.fulfill(body="", content_type="text/javascript")
        if path == "/ui-api/assistant/state":
            return route.fulfill(json=state)
        if path == "/ui-api/assistant/configure":
            data = route.request.post_data_json
            requests.append(data)
            if data["settings_revision"] != state["settings_revision"]:
                return route.fulfill(status=409, json={"error": "settings.changed"})
            settings = Settings.model_validate(data["settings"])
            state["settings"] = settings.model_dump(mode="json")
            state["stored_keys"] = [
                name
                for name in settings.profiles
                if data["keys"].get(name, name in state["stored_keys"])
            ]
            state["settings_revision"] = str(int(state["settings_revision"]) + 1)
            return route.fulfill(json={"saved": True})
        if path == "/ui-api/assistant/test":
            data = route.request.post_data_json
            requests.append(data)
            return route.fulfill(json={"calls": [{"status": "ok", "model": "stub", "ms": 10}]})
        if path in {"/ui-api/client-connections", "/ui-api/quick-jump"}:
            return route.fulfill(json={"items": []})
        return route.fulfill(status=404, json={})

    with playwright.sync_playwright() as driver:
        browser = driver.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page()
        page.set_default_timeout(4000)
        page.route("**/*", respond)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto("http://127.0.0.1:39999")
        page.evaluate("""() => {
            window.changed = 0;
            document.addEventListener('shiros:models-changed', () => window.changed++);
            window.ShirosAPISettings.open();
        }""")
        page.locator(".api-list").wait_for()
        yield page, requests, state
        browser.close()
        assert not errors


def add_remote(page):
    page.get_by_role("button", name="添加 API").click()
    page.get_by_label("配置名称").fill("remote")
    page.get_by_label("模型 ID").fill("custom-v1")
    page.get_by_label("服务地址").fill("https://example.test/v1")
    page.get_by_label("API Key").fill("example-secret")
    page.get_by_label("启用此配置").check()
    page.get_by_label("当前问题", exact=True).check()
    page.get_by_role("button", name="保存配置").click()
    page.locator(".api-list").wait_for()


def test_profile_key_lifecycle_and_authorization(editor):
    page, requests, state = editor
    add_remote(page)
    assert "example.test" in page.locator(".api-row").filter(has_text="remote").inner_text()
    assert requests[0]["keys"] == {"remote": "example-secret"}
    assert requests[0]["settings"]["profiles"]["remote"]["allow"] == ["query"]
    assert "example-secret" not in str(state)
    assert page.evaluate("changed") == 1
    remote = page.locator(".api-row").filter(has_text="remote")
    remote.click()
    assert page.get_by_label("API Key").input_value() == ""
    page.get_by_label("模型 ID").fill("custom-v2")
    page.get_by_role("button", name="保存配置").click()
    remote.click()
    assert requests[-1]["keys"] == {}
    page.get_by_label("API Key").fill("second-secret")
    page.get_by_role("button", name="保存配置").click()
    remote.click()
    assert requests[-1]["keys"] == {"remote": "second-secret"}
    page.get_by_label("服务地址").fill("https://other.test/v1")
    assert not page.get_by_label("启用此配置").is_checked()
    assert not page.get_by_label("当前问题", exact=True).is_checked()
    page.get_by_role("button", name="保存配置").click()
    assert "请填写密钥" in page.locator(".api-status").inner_text()
    page.once("dialog", lambda dialog: dialog.accept())
    page.get_by_role("button", name="返回列表").click()
    remote.click()
    page.get_by_role("button", name="清除密钥").click()
    page.get_by_role("button", name="保存配置").click()
    remote.click()
    assert requests[-1]["keys"] == {"remote": None}
    page.once("dialog", lambda dialog: dialog.accept())
    page.get_by_role("button", name="删除配置").click()
    page.locator(".api-list").wait_for()
    assert "remote" not in state["settings"]["profiles"]


def test_transcription_role_and_audio_test_guidance(editor):
    page, requests, state = editor
    add_remote(page)
    page.locator(".api-row").filter(has_text="remote").click()
    page.get_by_label("附件", exact=True).check()
    page.get_by_role("button", name="保存配置").click()
    page.get_by_role("button", name="角色分配").click()
    transcription = page.get_by_role("combobox", name="语音转写", exact=True)
    assert "GGUF" not in transcription.inner_text()
    transcription.select_option("remote")
    page.get_by_role("button", name="保存分配").click()
    page.locator(".api-list").wait_for()
    assert state["settings"]["roles"]["transcription"] == "remote"
    page.locator(".api-row").filter(has_text="remote").click()
    assert page.get_by_label("测试角色").input_value() == "transcription"
    count = len(requests)
    page.get_by_role("button", name="测试连接").click()
    page.get_by_text("请在附件识别中选择音频", exact=False).wait_for()
    assert len(requests) == count


def test_shircode_roles_and_probe(editor):
    page, requests, state = editor
    page.get_by_role("button", name="添加 ShirCode 配置").click()
    page.get_by_label("启用此配置").check()
    page.get_by_label("设为默认对话模型").check()
    page.get_by_role("button", name="保存配置").click()
    page.locator(".api-row").filter(has_text="ShirCode").click()
    assert state["settings"]["roles"]["chat"] == "ShirCode"
    profile = state["settings"]["profiles"]["ShirCode"]
    assert profile["provider"] == "opencode"
    assert profile["base"] == "" and profile["allow"] == []
    page.get_by_label("测试角色").select_option("summary")
    page.get_by_role("button", name="测试连接").click()
    page.get_by_text("连接正常", exact=False).wait_for()
    assert requests[-1] == {
        "profile": "ShirCode",
        "role": "summary",
        "settings_revision": state["settings_revision"],
    }
    page.get_by_role("button", name="返回列表").click()
    page.get_by_role("button", name="角色分配").click()
    assert "ShirCode" not in page.get_by_role("combobox", name="向量", exact=True).inner_text()
    assert "ShirCode" not in page.get_by_role("combobox", name="视觉", exact=True).inner_text()
    page.get_by_role("combobox", name="摘要", exact=True).select_option("ShirCode")
    page.get_by_role("button", name="保存分配").click()
    page.locator(".api-list").wait_for()
    assert state["settings"]["roles"]["summary"] == "ShirCode"


def test_profile_return_focus_and_appearance_keyboard(editor):
    page, requests, _ = editor
    page.set_viewport_size({"width": 320, "height": 600})
    row = page.locator(".api-row").last
    row.focus()
    page.keyboard.press("Enter")
    page.get_by_role("button", name="返回列表").click()
    assert row.evaluate("el => el === document.activeElement")
    page.get_by_role("tab", name="外观与语言").click()
    assert page.locator(".settings-navigation").evaluate("el => el.scrollWidth <= el.clientWidth")
    options = page.locator(".theme-choices [role=radio]")
    options.first.focus()
    page.keyboard.press("ArrowRight")
    assert options.nth(1).evaluate("el => el === document.activeElement && el.tabIndex === 0")
    assert options.nth(1).get_attribute("aria-checked") == "true"
    assert options.first.get_attribute("tabindex") == "-1"
    page.keyboard.press("Home")
    assert options.first.get_attribute("aria-checked") == "true"
    assert not requests


def test_client_permissions_without_loading_knowledge_workspace(editor):
    page, _, _ = editor
    page.set_viewport_size({"width": 320, "height": 568})
    profile = dict(
        client="codex",
        status="connected",
        memory_read=True,
        sessions=[
            dict(connected=True, model_name="model-" * 14, last_activity="2026-12-22T00:00:00Z")
        ],
    )
    page.route(
        "**/ui-api/client-connections", lambda route: route.fulfill(json={"items": [profile]})
    )
    page.click("#settings-tab-clients")
    chip = page.locator('.cap-toggle-chip[data-capability="file_write"]')
    chip.wait_for()
    assert chip.evaluate("e => getComputedStyle(e).appearance === 'none'")
    assert page.locator(".settings-client-card").evaluate("e => e.scrollWidth <= e.clientWidth")
    chip.focus()
    profile["file_write"] = True
    page.locator(".settings-clients-refresh").evaluate("e => e.click()")
    page.wait_for_selector('.cap-toggle-chip[data-capability="file_write"][aria-pressed=true]')
    assert chip.evaluate("e => e === document.activeElement")


def test_native_identity_and_failed_submission(editor):
    page, _, _ = editor
    identity = "first"
    calls = []

    def serve(route):
        request = route.request.post_data_json
        if route.request.url.endswith("/accounts"):
            return route.fulfill(json={"items": []})
        if route.request.url.endswith("/quota"):
            return route.fulfill(json=dict(identity=identity, quota=[]))
        calls.append(request)
        if route.request.url.endswith("/send"):
            return route.fulfill(
                body='{"kind":"session","id":"A"}\n{"kind":"error","error":"rpc"}\n',
                content_type="application/x-ndjson",
            )
        if not identity or request["profile"] == "codex-alt":
            return route.fulfill(status=400, json={"error": "auth"})
        return route.fulfill(json=dict(items=[], quota=[], identity=identity))

    page.route("**/ui-api/native/*", serve)
    page.click("#settings-tab-clients")
    page.click("#settings-native-open")
    page.click(".nd-new:enabled")
    field = page.locator(".nd-form textarea")
    field.fill("do not share this draft")
    field.press("Enter")
    assert len(calls) == 1
    page.check(".nd-consent input")
    field.press("Enter")
    page.wait_for_selector(".nd-notice.nd-error")
    page.click(".nd-reload")
    field.wait_for()
    assert field.input_value() == "do not share this draft"
    identity = ""
    page.click(".nd-reload")
    page.wait_for_selector(".nd-empty:has-text('请先在账号栏登录')")
    identity = "second"
    page.click(".nd-reload")
    field.wait_for()
    assert field.input_value() == ""
    page.set_viewport_size(dict(width=320, height=640))
    page.locator(".nd-account-main select").select_option("codex-alt")
    page.locator(".nd-account-main .ha-login").wait_for()
    page.click('nav [data-profile="opencode"]')
    page.click('nav [data-profile="codex"]')
    page.locator(".nd-account-main .ha-login").wait_for()
    assert page.input_value(".nd-account-main select") == "codex-alt"
    assert page.locator("#native-desk").evaluate("e=>e.scrollWidth <= e.clientWidth")


def test_settings_navigation_narrow_screen_stale_save(editor):
    page, _, state = editor
    page.set_viewport_size({"width": 375, "height": 650})
    page.get_by_role("tab", name="外观与语言").click()
    page.keyboard.press("ArrowRight")
    page.get_by_role("button", name="添加 API").click()
    page.get_by_label("服务商").select_option("openai")
    page.get_by_label("配置名称").fill("Custom")
    page.get_by_label("API Key").fill("example-secret")
    page.get_by_label("模型 ID").fill("stub")
    page.evaluate("window.ShirosAPISettings.open()")
    assert page.locator(".desktop-settings-dialog").count() == 1
    assert page.locator(".desktop-settings-content").evaluate(
        "el => el.scrollWidth <= el.clientWidth"
    )
    state["settings_revision"] = "100"
    page.get_by_role("button", name="保存配置").click()
    page.get_by_text("设置已从其他窗口更新", exact=False).wait_for()
    assert page.evaluate("changed") == 0
    assert "example-secret" not in page.content()
    page.once("dialog", lambda dialog: dialog.dismiss())
    page.keyboard.press("Escape")
    assert page.locator(".desktop-settings-dialog").is_visible()
    page.once("dialog", lambda dialog: dialog.accept())
    page.keyboard.press("Escape")
    page.locator(".desktop-settings-dialog").wait_for(state="detached")


def test_multiple_models_keep_distinct_permissions_and_test_explicitly(editor):
    page, requests, state = editor
    add_remote(page)
    page.get_by_role("button", name="添加 API").click()
    page.get_by_label("配置名称").fill("other")
    page.get_by_label("服务商").select_option("deepseek")
    page.get_by_label("模型 ID").fill("test-model")
    page.get_by_label("密钥来源").select_option("env")
    page.get_by_role("textbox", name="环境变量").fill("SHIROS_AI_OTHER")
    page.get_by_label("启用此配置").check()
    page.get_by_label("知识卡", exact=True).check()
    page.get_by_role("button", name="保存配置").click()
    page.locator(".api-row").filter(has_text="other").click()
    assert requests[-1]["keys"] == {}
    assert state["stored_keys"] == ["remote"]
    assert state["settings"]["profiles"]["other"]["allow"] == ["knowledge"]
    assert state["settings"]["profiles"]["other"]["key_env"] == "SHIROS_AI_OTHER"
    page.get_by_role("button", name="测试连接").click()
    assert "请先授权" in page.locator(".api-status").inner_text()
    assert len(requests) == 2
    page.get_by_role("button", name="返回列表").click()
    page.locator(".api-row").filter(has_text="remote").click()
    page.once("dialog", lambda dialog: dialog.dismiss())
    page.get_by_role("button", name="测试连接").click()
    assert len(requests) == 2
    page.once("dialog", lambda dialog: dialog.accept())
    page.get_by_role("button", name="测试连接").click()
    page.get_by_text("连接正常", exact=False).wait_for()
    assert requests[-1] == {
        "profile": "remote",
        "role": "chat",
        "settings_revision": state["settings_revision"],
    }


def test_shircode_local_and_external_have_distinct_grants(editor):
    page, requests, state = editor
    page.locator(".api-shircode").get_by_text("ShirCode 0.1.0").wait_for()
    page.get_by_role("button", name="添加 ShirCode 配置").click()
    assert page.locator(".api-permissions").is_hidden()
    assert page.get_by_label("运行方式").input_value() == "local"
    page.get_by_label("启用此配置").check()
    page.get_by_role("button", name="保存配置").click()
    page.get_by_role("button", name="添加 ShirCode 配置").click()
    assert page.get_by_label("配置名称").input_value() == "ShirCode 2"
    page.get_by_label("运行方式").select_option("remote")
    assert not page.get_by_label("当前问题", exact=True).is_checked()
    page.get_by_label("服务地址").fill("https://example.test/v1")
    page.get_by_label("模型 ID").fill("external")
    page.get_by_label("API Key").fill("example-secret")
    page.get_by_label("当前问题", exact=True).check()
    page.get_by_label("附件", exact=True).check()
    page.get_by_label("启用此配置").check()
    page.get_by_role("button", name="保存配置").click()
    page.locator(".api-list").wait_for()
    profiles = state["settings"]["profiles"]
    assert profiles["ShirCode"]["allow"] == [] and not profiles["ShirCode"]["base"]
    assert set(profiles["ShirCode 2"]["allow"]) == {"query", "attachment"}
    assert profiles["ShirCode 2"]["base"] == "https://example.test/v1"
    assert requests[-1]["keys"] == {"ShirCode 2": "example-secret"}
    page.locator(".api-row").filter(has_text="ShirCode 2").click()
    page.get_by_label("运行方式").select_option("local")
    assert not page.get_by_label("启用此配置").is_checked()
    assert page.locator(".api-permissions").is_hidden()
    page.get_by_role("button", name="保存配置").click()
    page.locator(".api-list").wait_for()
    assert requests[-1]["keys"] == {"ShirCode 2": None}
    assert not state["settings"]["profiles"]["ShirCode 2"]["allow"]
    assert state["settings"]["profiles"]["ShirCode"]["enabled"]


def test_engine_unavailable_preserves_existing_connections_and_local_models(editor):
    page, requests, state = editor
    page.get_by_role("button", name="添加 ShirCode 配置").click()
    page.get_by_label("配置名称").fill("OpenCode")
    page.get_by_label("启用此配置").check()
    page.get_by_role("button", name="保存配置").click()
    page.locator(".api-list").wait_for()
    state["shircode_available"] = False
    state["opencode_available"] = True
    page.keyboard.press("Escape")
    page.locator(".desktop-settings-dialog").wait_for(state="detached")
    page.evaluate("window.ShirosAPISettings.open()")
    page.get_by_role("button", name="重新检测").wait_for()
    old = page.locator(".api-row").filter(has_text="OpenCode")
    assert "ShirCode" in old.inner_text() and "引擎不可用" in old.inner_text()
    old.click()
    assert page.get_by_role("button", name="测试连接").is_disabled()
    page.get_by_role("button", name="返回列表").click()
    page.locator(".api-row").filter(has_text="GGUF").click()
    page.get_by_role("button", name="测试连接").click()
    page.get_by_text("连接正常", exact=False).wait_for()
    assert requests[-1]["profile"] == "GGUF"
    page.get_by_role("button", name="返回列表").click()
    state["shircode_available"] = True
    page.get_by_role("button", name="重新检测").click()
    page.get_by_role("button", name="添加 ShirCode 配置").wait_for()
    assert state["settings"]["profiles"]["OpenCode"]["enabled"]


def test_shircode_english_and_small_viewport(editor):
    page, _, _ = editor
    page.set_viewport_size({"width": 320, "height": 720})
    page.evaluate("window.ShirosI18n.setLocale('en')")
    page.get_by_text("Local engine ready").wait_for()
    assert "OpenCode" not in page.locator(".api-main").inner_text()
    assert page.locator(".api-main").evaluate("e=>e.scrollWidth <= e.clientWidth")
    page.get_by_role("button", name="Add ShirCode connection").click()
    assert page.get_by_label("Run with").input_value() == "local"
    page.get_by_label("Run with").select_option("remote")
    page.get_by_text("Use an OpenAI-compatible API.", exact=False).wait_for()
    assert page.get_by_label("Current question", exact=True).is_visible()
    assert page.locator(".api-main").evaluate("e=>e.scrollWidth <= e.clientWidth")


def test_local_profile_with_external_fallback_is_visible(editor):
    page, _, state = editor
    add_remote(page)
    page.get_by_role("button", name="添加 ShirCode 配置").click()
    page.get_by_label("启用此配置").check()
    page.get_by_text("高级参数", exact=True).click()
    page.get_by_label("备用生成模型").select_option("remote")
    page.get_by_text("若切换到外接备用模型", exact=False).wait_for()
    page.get_by_role("button", name="保存配置").click()
    page.locator(".api-row").filter(has_text="ShirCode").get_by_text("外接备用").wait_for()
    assert state["settings"]["profiles"]["ShirCode"]["fallback"] == "remote"


def test_shircode_quick_jump_uses_workspace_actions(editor):
    page, _, _ = editor
    page.keyboard.press("Escape")
    page.locator(".desktop-settings-dialog").wait_for(state="detached")
    page.evaluate("""() => {
        document.querySelector('#locked-screen').classList.add('hidden');
        document.querySelector('.shell').inert = false;
        const tasks = document.createElement('button');
        tasks.id = 'ai-tasks';
        tasks.onclick = () => window.opened = 'tasks';
        document.querySelector('#ai-workspace').append(tasks);
        window.ShirCode = {open() { window.opened = 'editor'; }};
    }""")
    for query, expected in [("ShirCode", "editor"), ("ShirCode 任务", "tasks")]:
        page.keyboard.press("Control+k")
        page.locator("#jump-query").fill(query)
        page.locator("#jump-query").press("Enter")
        assert page.evaluate("window.opened") == expected
    page.evaluate("window.ShirosI18n.setLocale('en')")
    page.keyboard.press("Control+k")
    page.locator("#jump-query").fill("ShirCode settings")
    page.locator("#jump-query").press("Enter")
    page.get_by_role("button", name="Add ShirCode connection").wait_for()


def test_discover_choose_and_save_model_effort(editor):
    page, requests, state = editor
    page.route(
        "**/ui-api/assistant/models",
        lambda r: r.fulfill(
            json={"models": [{"id": "gpt-6.2-sol"}, {"id": "gpt-5.4-mini"}, {"id": "gpt-5"}]}
        ),
    )
    page.get_by_role("button", name="添加 API").click()
    page.get_by_label("配置名称").fill("gpt")
    page.get_by_label("服务商").select_option("openai")
    page.get_by_label("API Key").fill("synthetic-key")
    page.get_by_role("button", name="获取模型").click()
    page.locator(".api-candidate").first.wait_for()
    assert page.locator(".api-candidate").count() == 3
    page.get_by_label("搜索模型").fill("mini")
    page.get_by_role("button", name="gpt-5.4-mini").click()
    page.locator(".api-advanced summary").click()
    assert page.get_by_label("上下文窗口").input_value() == "400000"
    assert page.get_by_label("最大输出 Token").input_value() == "128000"
    page.get_by_label("超时（秒）").fill("")
    page.get_by_role("slider", name="推理强度").press("End")
    page.get_by_role("button", name="保存配置").click()
    page.locator(".api-list").wait_for()
    profile = state["settings"]["profiles"]["gpt"]
    assert profile["effort"] == "xhigh" and profile["effort_levels"][-1] == "xhigh"
    assert profile["timeout"] is None and profile["temperature"] is None
    assert profile["image_input"]
