"""Exercise the composer pickers in a real browser with synthetic, manually resolved options."""

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

pw = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).resolve().parents[1] / "src/shiros/apps/web"
HTML = """
<!doctype html><html lang="zh-CN" data-theme-style="folio"><meta charset="utf-8">
<body><div id="ai-workspace" style="position:fixed;width:285px;right:12px;bottom:12px">
  <div class="ai-switch">
    <button id="ai-chat">对话</button><button id="ai-code">ShirCode</button>
    <button id="ai-agents">智能体</button><button id="ai-send">发送</button>
  </div>
  <select id="ai-model" hidden>
    <option disabled value="off">不可用</option><option selected value="one">本机</option>
    <option value="two" title="提供方 · 示例模型">云端</option>
  </select>
</div></body></html>
"""
SETUP = """
() => {
  const byId = id => document.getElementById("ai-" + id);
  window.calls = []; window.changes = []; window.sent = 0;
  window.ShirosAgents = {open: profile => changes.push(["history", profile])};
  window.codeModels = [
    {label:"禁用", value:"off", disabled:true},
    {label:"默认", value:"default", selected:true}, {label:"备用", value:"other"}
  ];
  window.picker = ShirosHarnessMenu.create({
    anchor:byId("agents"), code:byId("code"), chat:byId("chat"),
    getChat:() => byId("model"), codeChat:{models:() => codeModels},
    onSelect:s => changes.push(["select", s]), onRich:v => changes.push(["rich", v]),
    onChat:v => changes.push(["chat", v]), onCode:v => changes.push(["code", v]),
    request:(action, body) => new Promise((resolve, reject) => {
      calls.push({action, body, resolve, reject});
    })
  });
  byId("send").onclick = () => sent++;
  for (const id of ["code", "chat", "agents"]) byId(id).onclick = () => picker.open(id);
  window.done = (index, extra = {}) => calls[index].resolve({
    identity:"stamp-" + index, models:["alpha", "beta"],
    quota:[{minutes:300, remaining:67, resets:2048000000}], ...extra
  });
}
"""


@pytest.fixture(scope="module")
def browser() -> Iterator[Any]:
    with pw.sync_playwright() as driver:
        chrome = driver.chromium
        if Path(chrome.executable_path).exists():
            instance = chrome.launch()
        elif Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe").exists():
            instance = chrome.launch(channel="msedge")
        else:
            pytest.skip("Install Playwright Chromium or Microsoft Edge")
        yield instance
        instance.close()


@pytest.fixture
def page(browser: Any) -> Iterator[Any]:
    tab = browser.new_page(viewport={"width": 800, "height": 800})
    tab.set_default_timeout(3000)
    errors: list[str] = []
    tab.on("pageerror", lambda e: errors.append(str(e)))
    tab.route("**/*", lambda route: route.abort())
    tab.route(
        "https://fixture.invalid/", lambda route: route.fulfill(body=HTML, content_type="text/html")
    )
    tab.goto("https://fixture.invalid/")
    for name in (
        "app",
        "design",
        "assistant",
        "folio-shell",
        "folio-chat",
        "folio-theme",
        "folio-select",
        "agent-desk",
        "harness-menu",
    ):
        tab.add_style_tag(path=WEB / f"{name}.css")
    for name in ("folio-select", "model-inputs", "harness-menu"):
        tab.add_script_tag(path=WEB / f"{name}.js")
    tab.evaluate(SETUP)
    yield tab
    tab.close()
    assert not errors


def test_explicit_confirm_and_reset_permissions_on_switch(page: Any) -> None:
    page.locator("#ai-agents").click()
    assert page.evaluate("calls.map(c => [c.action, c.body])") == [
        ["native/options", {"profile": "codex", "quota": False}]
    ]
    menu = page.locator(".harness-menu")
    apply = menu.locator(".hm-apply")
    assert apply.is_disabled()
    page.evaluate("done(0)")
    assert menu.get_by_label("附加历史").input_value() == "0"
    assert menu.get_by_role("meter").get_attribute("aria-label") == "5 小时剩余百分比"
    assert "重置" in menu.inner_text()
    menu.locator("summary").click()
    assert menu.locator("input[value=codex]").count() == 0
    menu.locator("input[value=opencode]").check()
    menu.get_by_label("附加历史").select_option("2")
    menu.get_by_label("模型").select_option("beta")
    assert menu.get_by_label("附加历史").input_value() == "0"
    assert menu.locator("input:checked").count() == 0
    menu.get_by_label("附加历史").select_option("5")
    menu.locator("summary").click()
    menu.locator("input[value=deepseek]").check()
    menu.locator("input[value=opencode]").check()
    assert page.evaluate("changes") == []
    apply.click()
    assert page.evaluate("changes") == [
        [
            "select",
            {
                "profile": "codex",
                "identity": "stamp-0",
                "model": "beta",
                "delegates": ["deepseek", "opencode"],
                "share_count": 5,
            },
        ]
    ]
    assert page.evaluate("sent") == 0
    assert menu.count() == 0


def test_reasoning_levels_follow_current_model(page: Any) -> None:
    page.locator("#ai-agents").click()
    page.evaluate("""done(0, {capabilities:{
      alpha:{images:true,efforts:['low','medium','high','xhigh','max','ultra','persistent']},
      beta:{images:false,efforts:['medium']}
    }})""")
    menu = page.locator(".harness-menu")
    effort = menu.get_by_role("slider", name="思考等级")
    effort.press("End")
    assert effort.get_attribute("aria-valuetext") == "持续模式"
    assert "适合长任务" in menu.inner_text()
    menu.get_by_label("模型").select_option("beta")
    assert effort.input_value() == "0" and effort.get_attribute("max") == "1"
    menu.get_by_label("模型").select_option("alpha")
    effort.press("End")
    effort.press("ArrowLeft")
    menu.locator(".hm-apply").click()
    selection = page.evaluate("changes[0][1]")
    assert selection["effort"] == "ultra" and selection["acceptsImages"]


def test_skydive_selection_is_explicit(page: Any) -> None:
    page.locator("#ai-agents").click()
    page.evaluate("done(0)")
    panel = page.locator(".harness-menu")
    mode = panel.get_by_label("工作模式")
    assert mode.input_value() == "chat"
    mode.select_option("skydive")
    assert panel.get_by_label("工作目录").is_visible()
    panel.locator(".hm-apply").click()
    choice = page.evaluate("changes[0][1]")
    assert choice["work_mode"] and choice["skydive"]
    page.evaluate("picker.open('agents',changes[0][1])")
    assert mode.input_value() == "skydive"
    mode.select_option("work")
    panel.locator(".hm-apply").click()
    assert "skydive" not in page.evaluate("changes[1][1]")


def test_work_and_history_controls(page: Any) -> None:
    page.locator("#ai-agents").click()
    page.evaluate("done(0)")
    panel = page.locator(".harness-menu")
    panel.get_by_label("工作模式").select_option("work")
    panel.get_by_label("工作目录").fill("D:/Example")
    panel.get_by_label("附加历史").select_option("custom")
    panel.get_by_label("最近轮数").fill("0")
    assert panel.locator(".hm-apply").is_disabled()
    panel.get_by_label("最近轮数").fill("45")
    panel.locator(".hm-apply").click()
    value = page.evaluate("changes[0][1]")
    assert value["share_count"] == 45 and value["work_mode"] and value["workspace"] == "D:/Example"
    page.evaluate("picker.open('agents',changes[0][1])")
    assert panel.get_by_label("最近轮数").input_value() == "45"
    panel.get_by_label("附加历史").select_option("-1")
    assert panel.get_by_label("最近轮数").is_hidden()
    panel.locator(".hm-apply").click()
    assert page.evaluate("changes[1][1].share_count") == -1


def test_pending_stale_and_failed_refresh_never_commit(page: Any) -> None:
    page.locator("#ai-agents").click()
    menu = page.locator(".harness-menu")
    menu.get_by_label("账号", exact=True).click()
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    assert menu.get_by_label("账号", exact=True).input_value() == "codex-alt"
    page.evaluate("done(1, {models:['correct']}); done(0, {models:['stale']})")
    assert menu.get_by_label("模型").input_value() == "correct"
    menu.get_by_label("附加历史").select_option("10")
    menu.locator(".hm-settings .hm-card button").click()
    assert menu.locator(".hm-apply").is_disabled()
    assert menu.get_by_label("附加历史").is_disabled()
    assert menu.locator("details").evaluate("n => n.inert")
    page.evaluate("calls[2].reject(Error('private error text'))")
    assert "private error text" not in menu.inner_text()
    assert menu.locator(".hm-apply").is_disabled()
    menu.locator(".hm-settings .hm-card button").click()
    page.evaluate("done(3, {identity:'new-account', models:['correct']})")
    assert menu.get_by_label("附加历史").input_value() == "0"
    assert "已变化" in menu.inner_text()
    page.locator("#ai-send").click()
    assert menu.count() == 0
    assert page.evaluate("[sent, changes]") == [0, []]
    page.locator("#ai-send").click()
    assert page.evaluate("sent") == 1


def test_aggregate_quota_requires_request_and_does_not_change_picker(page: Any) -> None:
    page.locator("#ai-agents").click()
    page.evaluate("done(0)")
    page.get_by_text("额度总览").click()
    assert page.evaluate("calls.length") == 1
    page.get_by_role("button", name="刷新全部").click()
    assert page.evaluate("calls.slice(1).map(c => c.body.profile)") == [
        "codex",
        "codex-alt",
        "antigravity",
        "deepseek",
        "opencode-2",
    ]
    page.evaluate("""() => {
      done(1, {identity:"stamp-0"}); done(2, {quota:[]});
      done(3, {quota:[{group:"Pro", minutes:10080, remaining:0, resetDate:"2030-01-01"}]});
      done(5, {quota:[]});
      done(4, {quota:[{currency:"CNY", balance:"0.00", available:false}]});
    }""")
    info = page.locator(".hm-overview").inner_text()
    assert "CNY 0.00" in info and "不可用" in info
    assert "Pro · 7 天" in info and "剩余 0%" in info and "未返回额度" in info
    page.get_by_text("返回配置").click()
    assert (
        page.get_by_role("dialog", name="Harness").get_by_label("Harness", exact=True).input_value()
        == "codex"
    )
    page.get_by_role("button", name="原生历史").click()
    assert page.evaluate("changes") == [["history", "codex"]]
    assert page.locator(".harness-menu").count() == 0


def test_local_agent_and_saved_identity(page: Any) -> None:
    page.evaluate("""picker.open("agents", {
        profile:"deepseek", identity:"stamp-0", model:"beta",
        delegates:["deepseek","opencode","invalid"], share_count:2
    }); done(0)""")
    menu = page.locator(".harness-menu")
    assert menu.get_by_label("附加历史").input_value() == "2"
    assert menu.get_by_label("模型").input_value() == "beta"
    assert menu.locator("input:checked").count() == 1
    menu.get_by_label("Harness", exact=True).select_option("opencode")
    assert page.evaluate("calls[1].body.profile") == "opencode-2"
    menu.get_by_label("账号", exact=True).select_option("opencode")
    page.evaluate("done(2, {models:['gemma'], quota:[]})")
    assert menu.locator("details").is_hidden()
    assert "本机运行" in menu.inner_text()
    menu.locator(".hm-apply").click()
    assert page.evaluate("changes[0][1]") == {
        "profile": "opencode",
        "identity": "stamp-2",
        "model": "gemma",
        "delegates": [],
        "share_count": 0,
    }


def test_saved_permissions_survive_only_a_matching_refresh(page: Any) -> None:
    page.locator("#ai-agents").click()
    page.evaluate("done(0)")
    menu = page.locator(".harness-menu")
    menu.get_by_label("模型").select_option("beta")
    menu.get_by_label("附加历史").select_option("10")
    menu.locator("summary").click()
    menu.locator("input[value=deepseek]").check()
    menu.get_by_text("额度总览").click()
    menu.get_by_role("button", name="刷新 Codex · 账号 A 额度", exact=True).click()
    menu.get_by_role("button", name="刷新 DeepSeek Harness · 账号 A 额度").click()
    page.evaluate("done(1, {identity:'stamp-0'}); done(2)")
    menu.get_by_text("返回配置").click()
    assert menu.get_by_label("模型").input_value() == "beta"
    assert menu.get_by_label("附加历史").input_value() == "10"
    assert menu.locator("input[value=deepseek]").is_checked()
    menu.get_by_label("Harness", exact=True).select_option("deepseek")
    assert page.evaluate("calls.length") == 3
    assert menu.get_by_label("模型").input_value() == "alpha"
    assert menu.get_by_label("附加历史").input_value() == "0"
    assert menu.locator("input:checked").count() == 0
    assert menu.locator("input[value=deepseek]").count() == 0


def test_long_quota_lists_are_available_without_hiding_the_config(page: Any) -> None:
    page.evaluate("""picker.open('agents', {profile:'antigravity'});
      done(0, {quota:Array.from({length:12}, (_, i) => ({
        group:'group-' + i, minutes:300, remaining:80
      }))})""")
    menu = page.locator(".harness-menu")
    assert menu.get_by_role("meter").count() == 2
    menu.get_by_text("查看全部 12 项额度").click()
    assert menu.get_by_role("meter").count() == 12
    assert page.evaluate("calls.length") == 1
    menu.get_by_text("返回配置").click()
    assert menu.get_by_label("Harness", exact=True).input_value() == "antigravity"


def test_keyboard_rich_preference_and_live_model_recheck(page: Any) -> None:
    page.locator("#ai-chat").click()
    menu = page.locator(".harness-menu")
    assert page.evaluate("picker.rich()") is False
    assert menu.get_by_text("不可用").is_disabled()
    assert "提供方 · 示例模型" in menu.inner_text()
    menu.get_by_role("switch").check()
    assert page.evaluate("picker.rich()") is True
    page.keyboard.press("Escape")
    pw.expect(page.locator("#ai-chat")).to_be_focused()
    page.locator("#ai-chat").click()
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    page.locator("#ai-code").click()
    assert menu.get_by_role("switch").count() == 0
    page.evaluate("codeModels[2].disabled = true")
    menu.get_by_text("备用").click()
    assert page.evaluate("changes") == [["rich", True], ["chat", "two"]]
    menu.get_by_text("默认").click()
    assert page.evaluate("changes.at(-1)") == ["code", "default"]
    assert page.evaluate("calls.length") == 0
    page.evaluate(SETUP)
    assert page.evaluate("picker.rich()") is True


def test_small_screen_nested_escape_and_close_before_response(page: Any) -> None:
    page.set_viewport_size({"width": 320, "height": 440})
    page.locator("#ai-agents").click()
    menu = page.locator(".harness-menu")
    rect = menu.bounding_box()
    assert rect["x"] >= 7 and rect["x"] + rect["width"] <= 313
    assert rect["y"] >= 7 and rect["y"] + rect["height"] <= 432
    assert menu.evaluate("n => n.scrollWidth <= n.clientWidth")
    menu.get_by_label("Harness", exact=True).click()
    page.keyboard.press("Escape")
    assert menu.is_visible() and not page.locator(".folio-menu").count()
    page.keyboard.press("Escape")
    pw.expect(page.locator("#ai-agents")).to_be_focused()
    page.locator("#ai-agents").click()
    page.evaluate("done(0)")
    assert page.evaluate("calls.length") == 1
    menu.locator(".hm-apply").click()
    assert page.evaluate("changes[0][1].identity") == "stamp-0"


def test_antigravity_switches_svg_levels_and_quota_together(page: Any) -> None:
    page.locator("#ai-agents").click()
    menu = page.locator(".harness-menu")
    menu.get_by_label("Harness", exact=True).select_option("antigravity")
    page.evaluate("""() => {
      done(1,{identity:"agy",quota:[],models:["gemini-4-neon","claude-sonnet","gemini-orchestrator"],capabilities:{
        'gemini-4-neon':{efforts:['low','medium','high','xhigh'],default_effort:'high'},
        'claude-sonnet':{efforts:['low','medium','high']},'gemini-orchestrator':{efforts:[]}
      }});
    }""")
    page.wait_for_function("calls.some(x=>x.action==='native/quota')")
    page.evaluate("""() => calls.find(x=>x.action==='native/quota').resolve({identity:"agy",quota:[
      {families:['gemini'],group:'Gemini',minutes:300,remaining:23},
      {families:['gemini'],group:'Gemini',minutes:10080,remaining:14},
      {families:['claude','gpt'],minutes:300,remaining:77},
      {families:['claude','gpt'],minutes:10080,remaining:88}
    ]})""")
    slider = menu.get_by_role("slider")
    assert slider.get_attribute("max") == "3"
    assert menu.locator(".me-label").all_inner_texts() == ["低", "中", "高", "极高"]
    assert menu.locator("[data-brand=gemini] svg path").count() == 4
    menu.get_by_text("极高", exact=True).click()
    assert slider.get_attribute("aria-valuetext") == "极高"
    area = menu.locator(".hm-settings .hm-quota")
    assert "23%" in area.inner_text() and "77%" not in area.inner_text()
    model = menu.get_by_label("模型", exact=True)
    model.select_option("claude-sonnet")
    assert slider.get_attribute("max") == "2"
    assert menu.locator("[data-brand=claude] svg path").count() == 1
    assert "极高" not in menu.locator(".me-label").all_inner_texts()
    assert (
        "23%" not in area.inner_text() and "77%" in area.inner_text() and "88%" in area.inner_text()
    )
    assert "Claude 与 GPT 共享" in area.inner_text()
    model.select_option("gemini-orchestrator")
    assert slider.is_disabled()
    model.select_option("claude-sonnet")
    slider.press("End")
    menu.locator(".hm-apply").click()
    assert page.evaluate("changes[0][1].effort") == "high"


def test_codex_account_selection_pins_delegated_identity(page: Any) -> None:
    page.locator("#ai-agents").click()
    page.evaluate("done(0)")
    menu = page.locator(".harness-menu")
    assert menu.get_by_label("Harness", exact=True).locator("option").count() == 4
    menu.locator("summary").click()
    menu.locator(".hm-checks input[value=codex-alt]").check()
    menu.locator(".hm-apply").click()
    assert page.evaluate("calls[1].body.profile") == "codex-alt"
    assert page.evaluate("changes") == []
    page.evaluate("done(1)")
    selection = page.evaluate("changes[0][1]")
    assert selection["profile"] == "codex"
    assert selection["delegates"] == ["codex-alt"]
    assert selection["delegate_identities"] == {"codex-alt": "stamp-1"}
