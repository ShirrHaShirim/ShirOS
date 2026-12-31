"""Full workbench, temporary loopback server and synthetic DB. Only generation is simulated."""

import os
import socket
import time
from pathlib import Path
from threading import Event, Thread

import pytest
import uvicorn
from test_review_workflow import setup

from shiros.ai_models import Runtime
from shiros.apps.workbench import create_workbench

playwright = pytest.importorskip("playwright.sync_api")


def test_conversation_home(db_engine, tmp_path, monkeypatch):
    flow, scope = setup(db_engine, tmp_path)
    sent = []
    release = Event()

    def fake(self, role, system, prompt, kinds, **kwargs):
        if kwargs.get("image"):
            assert role == "chat" and "attachment" in kinds
            assert len(kwargs["image"]) == 2
            assert all(url.startswith("data:image/png;base64,") for url in kwargs["image"])
            yield "已收到两张原图"
            return
        sent.append(prompt)
        if "ShirCode" in system:
            if '"language": "lean"' in prompt:
                yield "```lean\ndef twice (x : Nat) := x + x\n```"
            elif '"task": "revise"' in prompt and sum('"task": "revise"' in p for p in sent) > 1:
                yield "```python\nprint(42)\n```"
            else:
                yield "```python\nprint(42\n```"
            return
        if "等待校验" in prompt:
            yield "还在处理"
            release.wait(20)
            yield "，第一条独立完成。"
            return
        if "错误引注校验" in prompt:
            yield "无根据的说法 ["
            yield "97]"
            return
        time.sleep(0.4)
        yield "试验性**回答**。"
        yield "检索用样本 MangoOrchid。"

    monkeypatch.setattr(Runtime, "chat", fake)
    monkeypatch.chdir(tmp_path)
    baseline = "test-conversation"
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        app = create_workbench(db_engine, flow.identity, scope, port, token=baseline)
        server = uvicorn.Server(uvicorn.Config(app, log_level="warning", lifespan="off"))
        th = Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        th.start()
        try:
            for _ in range(100):
                if server.started:
                    break
                time.sleep(0.05)
            assert server.started
            with playwright.sync_playwright() as p:
                browser = p.chromium.launch(channel="msedge", headless=True)
                try:
                    _check_home(
                        browser.new_page(viewport=dict(width=1366, height=820)),
                        port,
                        baseline,
                        sent,
                        release,
                    )
                    _check_direct_images(browser.new_page(), port, baseline)
                finally:
                    browser.close()
        finally:
            release.set()
            server.should_exit = True
            th.join(8)


def _check_direct_images(page, port, token):
    page.set_default_timeout(12000)
    page.goto(f"http://127.0.0.1:{port}/#token={token}")
    page.wait_for_selector("#ai-model option", state="attached")
    page.click("#ai-filter")
    page.select_option("#ai-scope", "input")
    page.click("#ai-apply")
    page.locator("#ai-query").evaluate("""el=>{
      const data=new DataTransfer();
      const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0l'+
        'EQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
      const raw=Uint8Array.from(atob(png),c=>c.charCodeAt(0));
      for(const name of ['one.png','two.png']){
        data.items.add(new File([raw],name,{type:'image/png'}));
      }
      el.dispatchEvent(new ClipboardEvent('paste',{
        clipboardData:data,bubbles:true,cancelable:true
      }));
    }""")
    assert page.locator("#ai-images img").count() == 2 and not page.locator("dialog[open]").count()
    page.fill("#ai-query", "比较两张图")
    page.click("#ai-send")
    page.locator(".ai-reply").filter(has_text="已收到两张原图").wait_for()
    assert not page.locator("#ai-images img").count()
    page.close()


def _check_hints(page):
    brand = page.locator(".sidebar .brand")
    hint = page.locator("#shiros-hint")
    brand.hover()
    hint.wait_for()
    assert hint.inner_text() == "切换到历史对话"
    assert hint.bounding_box()["x"] < page.locator(".topbar").bounding_box()["x"]
    page.keyboard.press("Escape")
    hint.wait_for(state="detached")
    button = page.locator("#topbar-settings-open")
    original = button.get_attribute("title")
    button.hover()
    hint.wait_for()
    assert hint.inner_text() == original
    assert hint.bounding_box()["x"] + hint.bounding_box()["width"] <= 1366
    page.mouse.move(400, 260)
    hint.wait_for(state="detached")
    assert button.get_attribute("title") == original
    page.click("#ai-filter")
    page.hover("#ai-prefs-close")
    hint.wait_for()
    assert page.locator("#ai-prefs #shiros-hint").count() == 1
    page.keyboard.press("Escape")
    assert page.locator("#ai-prefs").is_visible()
    page.keyboard.press("Escape")
    page.wait_for_selector("#ai-prefs", state="hidden")


def _check_rail(page):
    rail = page.locator("#workspace-sidebar")
    brand = rail.locator(".brand")
    menu = rail.locator("#rail-navigation")
    history = rail.locator("#ai-sidebar-history")
    toolbar = page.locator(".topbar")
    assert rail.bounding_box()["y"] == 0 and rail.bounding_box()["height"] == 820
    assert toolbar.bounding_box()["x"] == rail.bounding_box()["width"]
    footer = rail.locator(".sidebar-settings").bounding_box()
    page.emulate_media(reduced_motion="no-preference")
    brand.click()
    history.wait_for()
    assert menu.evaluate("node=>node.inert")
    page.wait_for_function(
        "() => document.querySelector('#ai-sidebar-history').getAnimations().length === 0"
    )
    assert rail.locator(".sidebar-settings").bounding_box() == footer
    assert brand.get_attribute("aria-expanded") == "true"
    page.evaluate("""async () => {
      const button = document.querySelector('.brand');
      for (let i=0;i<5;i++) {
        button.click();
        await new Promise(requestAnimationFrame);
      }
    }""")
    history.wait_for(state="hidden")
    assert not menu.evaluate("node=>node.inert")
    assert brand.get_attribute("aria-expanded") == "false"
    page.emulate_media(reduced_motion="reduce")
    brand.press("Enter")
    assert history.is_visible() and menu.is_hidden()
    assert rail.evaluate("node=>node.getAnimations({subtree:true}).length") == 0
    page.keyboard.press("Escape")
    assert history.is_hidden() and menu.is_visible()
    page.click("#mobile-nav-toggle")
    assert toolbar.bounding_box()["x"] == 0
    page.click("#mobile-nav-toggle")
    assert toolbar.bounding_box()["x"] == rail.bounding_box()["width"]
    page.emulate_media(reduced_motion="no-preference")


def _check_combined_picker(page, shot):
    calls = []

    def options(route):
        calls.append(route.request.post_data_json)
        route.fulfill(json={"models": ["sample"], "identity": "ephemeral", "quota": []})

    page.route("**/ui-api/native/options", options)
    driver = page.locator("#ai-driver")
    menu = page.locator("#ai-harness-menu")
    assert page.locator("#ai-agents").count() == 0
    box = page.locator("#ai-query")
    box.fill("切换仍保留草稿")
    driver.click()
    assert not calls
    assert menu.locator(".hm-client").count() == 4
    assert "检索专用" not in menu.inner_text()
    shot("merged-menu")
    menu.locator('[data-profile="opencode"]').click()
    menu.locator(".hm-apply:enabled").click()
    assert page.locator("#ai-chat").get_attribute("aria-pressed") == "true"
    assert driver.inner_text() == "OpenCode · 原生账号"
    assert len(calls) == 1 and calls[0]["profile"] == "opencode-2"
    page.click("#ai-code")
    assert page.locator(".ai-code-pickers select:visible").count() == 2
    assert driver.is_visible()
    page.click("#ai-code")
    assert menu.count() == 0
    driver.click()
    assert menu.locator(".hm-client").count() == 0
    assert "检索专用" not in menu.inner_text()
    shot("merged-code")
    page.keyboard.press("Escape")
    page.click("#ai-search")
    assert not driver.is_visible()
    assert page.locator("#ai-attach").is_visible()
    page.click("#ai-chat")
    assert driver.inner_text() == "OpenCode · 原生账号"
    driver.click()
    menu.locator(".hm-model:not(.hm-client)").first.click()
    assert not driver.inner_text().startswith("OpenCode")
    assert box.input_value() == "切换仍保留草稿"
    box.fill("")
    page.unroute("**/ui-api/native/options")


def _check_home(page, port, token, sent, release):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    for endpoint in ("index", "archive"):
        page.route("**/ui-api/native/" + endpoint,
                   lambda r: r.fulfill(json={"identity": "fake", "items": []}))
    page.set_default_timeout(12000)
    snapshots = os.getenv("SHIROS_TEST_UI_SCREENSHOTS")

    def shot(name):
        if snapshots:
            page.screenshot(path=str(Path(snapshots) / (name + ".png")))

    page.goto(f"http://127.0.0.1:{port}/#token={token}")
    page.wait_for_selector("#ai-model option", state="attached")
    assert page.locator("#ai-open").get_attribute("aria-current") == "page"
    assert not page.locator("#memory-view").is_visible()
    box = page.locator("#ai-query")
    assert box.is_visible()
    page.wait_for_function(
        "()=>document.getElementById('rail-navigation').getAnimations().length===0"
    )
    shot("home")
    _check_combined_picker(page, shot)
    _check_rail(page)
    _check_hints(page)
    page.click("#ai-filter")
    page.select_option("#ai-scope", "input")
    page.select_option("#ai-mode", "keyword")
    page.click("#ai-apply")
    box.fill("自定义笔记")
    box.press("Shift+Enter")
    assert box.input_value().endswith("\n")
    box.evaluate("q=>q.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true}))")
    assert not sent and box.input_value().strip()
    box.press("Enter")
    assert not box.input_value()
    box.fill("下一条草稿")
    page.wait_for_selector("#ai-flow .ai-tools")
    assert box.input_value() == "下一条草稿"
    assert len(sent) == 1
    page.get_by_text("整理为知识卡", exact=True).click()
    page.wait_for_selector(".ai-draft")
    shot("draft")
    page.fill(".ai-draft input", "MangoOrchid")
    page.click(".ai-draft button[type=submit], .ai-draft .ai-primary")
    page.wait_for_selector(".ai-draft", state="hidden")
    page.once("dialog", lambda d: d.accept())
    page.click("#ai-new")
    page.route(
        "**/ui-api/native/options",
        lambda r: r.fulfill(json={"identity": "offline", "models": ["shiros/gemma"], "quota": []}),
    )
    page.click("#ai-driver")
    page.click(".hm-client[data-profile=opencode]")
    page.locator(".harness-menu").get_by_label("账号", exact=True).select_option("opencode")
    page.click(".hm-apply:enabled")
    page.unroute("**/ui-api/native/options")
    page.click("#ai-search")
    assert page.locator("#ai-scope").input_value() == "all"
    box.fill("MangoOrchid")
    box.press("Enter")
    assert not box.input_value()
    page.wait_for_selector("#ai-flow .as-hit")
    assert len(sent) == 1
    shot("results")
    page.locator(".as-hit").first.get_by_text("原文", exact=True).click()
    page.wait_for_selector("#ai-sub .as-original")
    assert "MangoOrchid" in page.locator("#ai-sub .as-original").inner_text()
    shot("original")
    page.keyboard.press("Escape")
    page.click(".ai-followup")
    assert page.inner_text("#ai-driver") == "OpenCode · 本机 Gemma"
    assert box.input_value() == "MangoOrchid"
    box.fill("")
    page.click("#ai-history")
    page.wait_for_selector("#ai-sidebar-history")
    page.fill("#ai-sidebar-history input", "不存在的标题")
    page.get_by_text("没有匹配的对话", exact=True).wait_for()
    page.fill("#ai-sidebar-history input", "自定义笔记")
    page.locator(".ai-thread button").first.click()
    page.wait_for_selector(".ai-reply")
    assert "试验性" in page.locator(".ai-reply").inner_text()
    shot("chat")
    page.click(".sidebar .brand")
    page.wait_for_selector("#ai-sidebar-history", state="hidden")
    page.click("#ai-filter")
    page.click("#ai-models")
    page.wait_for_selector(".api-settings")
    shot("settings")
    page.keyboard.press("Escape")
    page.wait_for_selector(".desktop-settings-dialog", state="hidden")
    page.click('.nav-item[data-view="memory"]')
    page.wait_for_selector("#memory-view")
    page.click(".sidebar .brand")
    assert box.is_visible()
    page.click("#ai-attach")
    page.locator("#ai-sub").get_by_text("ShirCode", exact=True).click()
    page.wait_for_selector("#ai-code-controls")
    assert page.locator("#sc-request:visible").count() == 0
    page.click("#ai-chat")
    # The standalone editor is still available from quick jump.
    page.click("#quick-jump-open")
    page.fill("#jump-query", "ShirCode")
    page.locator("#jump-results .jump-name", has_text="ShirCode").first.click()
    page.fill("#sc-request", "输出 42")
    page.click("#sc-go")
    page.wait_for_selector("#sc-apply")
    page.click("#sc-check")
    page.wait_for_selector("#sc-fix")
    assert "第 1 行" in page.locator("#sc-note").inner_text()
    page.click("#sc-fix")
    page.get_by_text("修复后代码未变化", exact=False).wait_for()
    assert "第 1 行" in page.locator("#sc-note").inner_text()
    page.click("#sc-fix")
    page.wait_for_selector("#sc-apply")
    page.click("#sc-check")
    page.get_by_text("Python 语法检查通过", exact=False).wait_for()
    shot("shircode")
    page.click("#sc-apply")
    py = page.locator("#kb-view .lean-code-editor")
    py.wait_for()
    assert py.input_value() == "print(42)"
    shot("py")
    py.fill("print(40)")
    page.click(".sc-trigger")
    page.select_option("#sc-task", "revise")
    page.click("#sc-go")
    page.wait_for_selector("#sc-apply")
    py.evaluate("n => { n.value='print(41)'; n.dispatchEvent(new Event('input')); }")
    page.click("#sc-apply")
    assert "已经变化" in page.locator("#sc-note").inner_text()
    assert py.input_value() == "print(41)"
    page.click("#sc-close")
    page.on("dialog", lambda d: d.accept())
    page.click("#kb-tab-lean")
    page.wait_for_selector("#kb-view .lean-code-editor")
    shot("lean")
    page.click(".sc-trigger")
    assert page.locator("#sc-language").input_value() == "lean"
    page.click("#sc-close")
    page.click("#ai-open")
    page.wait_for_selector("#ai-query")
    page.click(".sidebar .brand")
    page.click(".ai-start")
    assert page.locator("#ai-flow").inner_text() == ""
    page.click("#ai-code")
    box.fill("用 Python 输出一个整数")
    box.press("Enter")
    page.wait_for_selector(".ai-code-card")
    assert not box.input_value()
    assert page.locator("#ai-code-source").is_visible()
    page.get_by_text("检查语法", exact=True).click()
    page.get_by_text("根据诊断修复", exact=True).click()
    assert "诊断" in box.input_value()
    box.press("Enter")
    page.locator(".ai-code-card").nth(1).wait_for()
    assert "第 1 行" in sent[-1]
    page.locator(".ai-code-card").last.get_by_text("检查语法", exact=True).click()
    page.locator(".ai-code-card").last.get_by_text("Python 语法检查通过", exact=False).wait_for()
    shot("inline")
    page.locator(".ai-thread button").filter(has_text="自定义笔记").click()
    page.wait_for_selector(".ai-reply")
    page.locator(".ai-thread button").filter(has_text="用 Python").click()
    page.wait_for_selector(".ai-code-card")
    assert page.locator(".ai-code-card").count() == 2
    assert page.locator("#ai-code").get_attribute("aria-pressed") == "true"
    page.get_by_text("对比修改", exact=True).click()
    page.wait_for_selector(".ai-code-diff")
    shot("inline-history")
    page.get_by_text("查看源码", exact=True).click()
    page.locator(".ai-code-card").first.get_by_text("接着修改", exact=True).click()
    assert "版本 1" in page.locator("#ai-code-source summary").inner_text()
    box.fill("保留的草稿")
    page.click(".sidebar .brand")
    page.click(".sidebar .brand")
    assert box.input_value() == "保留的草稿"
    page.click("#ai-chat")
    assert page.locator("#ai-code-controls").is_hidden()
    box.fill("")
    for w in [390, 320]:
        page.set_viewport_size(dict(width=w, height=760))
        page.wait_for_timeout(200)
        assert page.locator("#ai-workspace").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        assert page.locator("#ai-send").bounding_box()["x"] < w - 20
        shot(f"mobile{w}")
        page.click("#mobile-nav-toggle")
        page.wait_for_selector("#workspace-sidebar.open")
        page.wait_for_function(
            "()=>Math.abs(document.querySelector('#workspace-sidebar').getBoundingClientRect().x)<1"
        )
        shot(f"history{w}")
        page.locator(".ai-thread button").filter(has_text="用 Python").click()
        page.wait_for_selector("#workspace-sidebar.open", state="hidden")
    page.set_viewport_size(dict(width=1366, height=820))
    page.wait_for_selector("#ai-sidebar-history")
    _check_parallel(page, release, shot)
    assert not errors, errors


def _check_parallel(page, release, shot):
    box = page.locator("#ai-query")

    def send(text):
        page.click("#ai-filter")
        page.select_option("#ai-scope", "input")
        page.click("#ai-apply")
        box.fill(text)
        box.press("Enter")

    page.click(".ai-start")
    send("等待校验")
    page.wait_for_selector("#ai-stop")
    box.fill("留在第一条的草稿")
    for control in ("ai-search", "ai-code", "ai-chat", "ai-filter", "ai-new", "ai-history"):
        assert page.locator("#" + control).is_enabled()
    page.click("#ai-code")
    page.wait_for_selector("#ai-code-controls")
    page.click("#ai-chat")
    page.click("#ai-new")
    assert not box.input_value()
    assert not page.locator("#ai-stop").is_visible()
    send("第二条可以独立完成")
    page.wait_for_selector(".ai-tools")
    assert "试验性" in page.locator(".ai-reply").inner_text()
    shot("background")
    box.fill("第二条草稿")
    page.locator(".ai-thread button").filter(has_text="等待校验").click()
    assert box.input_value() == "留在第一条的草稿"
    assert page.locator("#ai-stop").is_visible()
    page.locator(".ai-thread button").filter(has_text="第二条可以独立完成").click()
    release.set()
    page.wait_for_selector(".ai-in-progress", state="detached")
    assert box.input_value() == "第二条草稿"
    assert "第一条独立完成" not in page.locator("#ai-flow").inner_text()
    page.locator(".ai-thread button").filter(has_text="等待校验").click()
    page.get_by_text("第一条独立完成", exact=False).wait_for()
    assert box.input_value() == "留在第一条的草稿"
    page.click(".ai-start")
    send("错误引注校验")
    page.wait_for_selector(".ai-tools")
    assert "引用无效" in page.locator(".ai-reply").inner_text()
    assert "[97]" not in page.locator(".ai-reply").inner_text()

    def save(name):
        page.fill(".ai-organize input:not([type=checkbox])", name)
        page.click(".ai-organize .ai-primary")
        page.wait_for_selector(".ai-organize", state="hidden", timeout=4000)

    for kind, root, child in [("项目", "课程", "研讨班"), ("标签", "进度", "复习")]:
        page.locator('.ai-tree button[title="新建' + kind + '"]').click()
        save(root)
        page.locator('.ai-tree button[title="管理' + kind + " · " + root + '"]').click()
        page.get_by_text("新建子" + kind, exact=True).click()
        save(child)
        page.locator(".ai-tree-name").filter(has_text=child).wait_for()
    page.locator('.ai-thread button[aria-label*="等待校验"]').click()
    page.select_option(".ai-organize select", label="课程 / 研讨班")
    page.locator(".ai-organize fieldset label").filter(has_text="复习").locator("input").check()
    save("子项目会话")
    page.locator(".ai-tree-name").filter(has_text="课程").click()
    assert page.locator(".ai-thread").count() == 1
    page.locator(".ai-thread").filter(has_text="子项目会话").wait_for()
    page.locator(".ai-tree-name").filter(has_text="复习").click()
    assert page.locator(".ai-thread").count() == 1
    shot("organized")
    page.click(".ai-tree-clear")
    assert page.locator(".ai-thread").count() >= 3
