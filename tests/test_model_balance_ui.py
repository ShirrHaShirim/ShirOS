"""Headless browser, local HTML and intercepted requests only."""

from pathlib import Path
from urllib.parse import urlsplit

import pytest

from shiros.ai_models import BASES, GRANTS, ROLES, Profile, Settings
from shiros.rag_plan import MODES

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


@pytest.fixture
def monitor():
    settings = Settings()
    settings.profiles["DS"] = Profile(provider="deepseek", model="deepseek-chat", enabled=True)
    settings.profiles["Other"] = Profile(
        provider="compatible", base="https://api.deepseek.com.example.com/v1", enabled=True
    )
    state = dict(
        bases=BASES,
        roles=ROLES,
        modes=list(MODES),
        grants=sorted(GRANTS),
        settings=settings.model_dump(mode="json"),
        settings_revision="1",
        stored_keys=["DS", "Other"],
        key_storage=True,
        shircode_available=True,
    )
    requests, errors = [], []
    result = dict(
        is_available=True,
        checked_at="2026-12-28T14:00:00+00:00",
        balance_infos=[
            dict(
                currency="CNY",
                total_balance="12.30",
                topped_up_balance="12",
                granted_balance="0.30",
            )
        ],
    )

    def respond(route):
        path = urlsplit(route.request.url).path
        if path == "/":
            return route.fulfill(
                content_type="text/html",
                body='<main id="settings" style="height:840px"></main>'
                '<div id="ai-workspace"><div class="ai-composer">'
                '<div class="ai-bar"><button id="driver"></button></div></div></div>',
            )
        if path == "/ui-api/assistant/state":
            return route.fulfill(json=state)
        if path == "/ui-api/assistant/balance":
            requests.append(route.request.post_data_json)
            return route.fulfill(json=result, status=400 if result.get("error") else 200)
        return route.fulfill(status=404, json={})

    with playwright.sync_playwright() as driver:
        browser = driver.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 860, "height": 1030})
        page.set_default_timeout(4000)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/*", respond)
        page.goto("http://127.0.0.1:39999/")
        for name in ["i18n", "model-inputs", "model-balance", "api-settings"]:
            page.add_script_tag(path=WEB / f"{name}.js")
        for name in ["assistant", "api-settings", "model-balance"]:
            page.add_style_tag(path=WEB / f"{name}.css")
        page.evaluate(
            """state => {
                const driver = document.querySelector("#driver");
                window.choose = id => ShirosBalance.composer(driver,state,id);
                window.mount = () => ShirosAPISettings.mount(document.querySelector("#settings"));
            }""",
            state,
        )
        yield page, requests, result
        browser.close()
        assert not errors


def test_saved_balance_sync_and_monitor_lifecycle(monitor):
    page, requests, result = monitor
    page.clock.install()
    page.evaluate("window.settingsPanel=mount()")
    panel = page.locator(".api-list .model-balance")
    panel.get_by_text("CNY 12.30").wait_for()
    assert panel.count() == 1
    assert requests == [{"profile": "DS", "settings_revision": "1", "force": False}]
    page.evaluate("choose('DS')")
    compact = page.locator(".mb-compact")
    compact.get_by_text("CNY 12.30").wait_for()
    compact.get_by_role("button", name="余额明细").click()
    assert "赠送 0.30" in compact.inner_text()
    assert len(requests) == 1
    result["balance_infos"][0].update(total_balance="0.75", topped_up_balance="0.45")
    panel.get_by_role("button", name="刷新余额").click()
    compact.get_by_text("余额较低").wait_for()
    assert requests[-1]["force"] and len(requests) == 2
    result["is_available"] = False
    page.evaluate("""() => {
        Object.defineProperty(document,'hidden',{configurable:true,value:true});
        document.dispatchEvent(new Event('visibilitychange'));
    }""")
    page.clock.fast_forward(66000)
    assert len(requests) == 2
    page.evaluate("""() => {
        document.dispatchEvent(new CustomEvent('shiros:prompts-saved',
            {detail:{previous:'1',revision:'2',instructions:{}}}));
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
    }""")
    panel.get_by_text("账户不可用").wait_for()
    assert len(requests) == 3 and not requests[-1]["force"]
    assert requests[-1]["settings_revision"] == "2"
    result["balance_infos"] = []
    page.clock.fast_forward(66000)
    page.wait_for_function("document.querySelector('.model-balance').ariaBusy==='false'")
    assert len(requests) == 4
    assert "账户不可用" in compact.inner_text() and "CNY" not in compact.inner_text()
    page.evaluate("choose('Other');settingsPanel.dispose()")
    page.clock.fast_forward(130000)
    assert len(requests) == 4 and compact.count() == 0


def test_manual_draft_and_invalid_target(monitor):
    page, requests, result = monitor
    page.evaluate("mount()")
    page.get_by_role("button", name="添加 API").click()
    page.get_by_label("服务商").select_option("deepseek")
    page.get_by_label("API Key").fill("example-test-key")
    section = page.locator(".api-editor .model-balance")
    section.get_by_text("查询余额").wait_for()
    assert all("catalog" not in item for item in requests)
    section.get_by_role("button", name="刷新余额").click()
    section.get_by_text("CNY 12.30").wait_for()
    assert requests[-1]["catalog"] == dict(
        provider="deepseek", base="", auth="key", key="example-test-key"
    )
    assert "example-test-key" not in section.inner_text()
    result.update(error="ModelError", detail="balance.auth")
    section.get_by_role("button", name="刷新余额").click()
    section.get_by_text("请检查 DeepSeek 密钥").wait_for()
    assert "CNY" not in section.inner_text()
    page.get_by_label("服务地址").fill("https://api.deepseek.com.invalid")
    assert section.count() == 0
