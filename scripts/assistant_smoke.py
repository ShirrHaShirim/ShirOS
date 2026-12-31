"""Read-only check of the authorized workbench. No chat, upload or model calls."""

import json
from pathlib import Path

from playwright.sync_api import sync_playwright

session = json.loads(Path(".local/browser-session/session.json").read_text(encoding="utf8"))
with sync_playwright() as p:
    browser = p.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1366, "height": 820})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:140]))
    page.set_default_timeout(45000)
    page.goto(f"http://127.0.0.1:{session['port']}/#token={session['token']}")
    page.wait_for_selector("#ai-model option", state="attached")
    assert page.locator("#ai-open").get_attribute("aria-current") == "page"
    state = page.evaluate("""async () => {
        const r = await fetch('/ui-api/assistant/state', {method:'POST',
          headers:{'Content-Type':'application/json',
            'X-Shiros-Token':sessionStorage.getItem('shiros-token')},body:'{}'});
        const s = await r.json();
        return {features:s.features,local:Object.values(s.settings.profiles).every(
          p=>!p.enabled || p.provider==='llama.cpp'|| (p.provider==='opencode'&&!p.base))};
    }""")
    assert "shircode" in state["features"]
    if state["local"]:
        page.click("#ai-search")
        page.click("#ai-filter")
        page.select_option("#ai-mode", "keyword")
        page.select_option("#ai-scope", "selected")
        page.click("#ai-apply")
        page.fill("#ai-query", "Noether")
        page.press("#ai-query", "Enter")
        page.wait_for_selector("#ai-flow .as-hit")
        assert page.input_value("#ai-query") == ""
        print("results", page.locator("#ai-flow .as-hit").count())
        hit = page.locator("#ai-flow .as-hit").first
        hit.get_by_text("原文", exact=True).click()
        page.wait_for_selector("#ai-sub .as-reader")
        assert page.locator("#ai-sub .as-reader").inner_text().strip()
        page.keyboard.press("Escape")
        hit.get_by_text("固定", exact=True).click()
        page.wait_for_selector("#ai-context button")
    page.click("#ai-filter")
    page.click("#ai-models")
    page.wait_for_selector(".api-settings .api-row")
    page.keyboard.press("Escape")
    page.click("#ai-chat")
    page.click("#ai-attach")
    page.get_by_text("ShirCode", exact=True).first.click()
    page.wait_for_selector("#sc-request")
    page.keyboard.press("Escape")
    for w in (1366, 710, 390, 320):
        page.set_viewport_size(dict(width=w, height=820))
        overflow = page.locator("#ai-workspace").evaluate("e=>e.scrollWidth-e.clientWidth")
        print("layout", w, "overflow", overflow)
        assert overflow <= 1
    print("errors", errors)
    assert not errors
    browser.close()
