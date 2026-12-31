"""Read-only checks against the running local workbench. Never print record text or credentials."""

import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "src/shiros/apps/web"


def verify() -> None:
    session = json.loads((ROOT / ".local/browser-session/session.json").read_text(encoding="utf8"))
    base = f"http://127.0.0.1:{int(session['port'])}"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 860})
        page.set_default_timeout(16000)
        errors = []
        page.on("pageerror", lambda error: errors.append(type(error).__name__))
        page.on(
            "response",
            lambda res: (
                errors.append("static " + str(res.status))
                if "/assets/" in res.url and res.status >= 400
                else None
            ),
        )
        home = page.request.get(base + "/")
        assert home.ok and home.text() == (WEB / "index.html").read_text(encoding="utf8")
        files = sorted(WEB.glob("folio-*"))
        for name in (
            "theme.js desktop-settings.js api-settings.js shircode.js shircode-tasks.js "
            "app.js assistant.js i18n-en.js workbench-shell.js "
            "kb-lectures.js kb-network.js kb.js library-interactions.js files.js private-space.css "
            "art-home.js film.js literature.js music.js visual.js personal-people.js personal.js"
        ).split():
            files.append(WEB / name)
        for file in files:
            response = page.request.get(base + "/assets/" + file.name)
            assert response.ok and response.body() == file.read_bytes(), file.name
        print("asset bytes verified", len(files), "+ index")
        page.goto(base + "/#token=" + session["token"])
        page.locator("#ai-model option").first.wait_for(state="attached")
        page.locator("#topbar-theme-open").click()
        expect(page.locator("#theme-quick-options [data-theme-style-choice]")).to_have_count(5)
        page.keyboard.press("Escape")
        page.locator("#ai-filter").click()
        page.locator("#ai-mode").click()
        menu = page.locator(".folio-menu")
        expect(menu).to_be_in_viewport(ratio=0.99)
        expect(menu.get_by_role("option")).to_have_count(6)
        page.keyboard.press("Escape")
        expect(page.locator("#ai-prefs")).to_be_visible()
        page.keyboard.press("Escape")
        page.locator("#topbar-settings-open").click()
        page.locator(".desktop-settings-dialog .settings-language").click()
        expect(menu).to_be_in_viewport(ratio=0.99)
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        for view in (
            "memory",
            "kb",
            "art",
            "personal",
            "files",
            "review",
            "knowledge",
            "conversation",
        ):
            target = page.locator(f'#workspace-sidebar button[data-view="{view}"]')
            target.click()
            expect(target).to_have_attribute("aria-current", "page")
            page.wait_for_function(
                "() => document.querySelectorAll('main section.view:not([hidden])').length"
            )
            page.evaluate("() => document.fonts.ready")
            expect(page.locator(".topbar")).to_be_visible()
            page.wait_for_timeout(400)
            overflow = page.evaluate("document.documentElement.scrollWidth - innerWidth")
            assert overflow <= 1, view
            print("view", view, "overflow", overflow)
        browser.close()
        assert not errors, errors
        print("uncaught JS errors and failed assets", len(errors))


if __name__ == "__main__":
    verify()
