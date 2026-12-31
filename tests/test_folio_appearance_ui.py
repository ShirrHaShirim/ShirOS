"""Exercise the workbench appearance controls offline using the shipped markup and CSP."""

from pathlib import Path
from urllib.parse import urlsplit

import pytest

pw = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as driver:
        if Path(driver.chromium.executable_path).is_file():
            instance = driver.chromium.launch()
        else:
            instance = driver.chromium.launch(channel="msedge")
        yield instance
        instance.close()


@pytest.fixture
def page(browser):
    instance = browser.new_page(reduced_motion="reduce")
    errors = []
    instance.on("pageerror", lambda exc: errors.append(str(exc)))
    instance.set_default_timeout(4500)

    def respond(route):
        path = urlsplit(route.request.url).path
        if path == "/":
            return route.fulfill(
                path=WEB / "index.html",
                headers={"Content-Security-Policy": "img-src 'self' blob:"},
            )
        if path.startswith("/assets/"):
            file = WEB / Path(path).name
            if file.is_file() and (
                file.suffix in {".css", ".svg"}
                or file.name in {"i18n.js", "theme.js", "folio-select.js"}
            ):
                return route.fulfill(path=file)
            return route.fulfill(body="", content_type="text/javascript")
        if path == "/ui-api/preferences/theme":
            return route.fulfill(json={"theme": "white", "saved": False})
        return route.fulfill(status=404, json={})

    instance.route("**/*", respond)
    instance.goto("http://127.0.0.1:39999/")
    yield instance
    instance.close()
    assert not errors


@pytest.mark.parametrize("width,height", [(320, 355), (390, 844), (1366, 768)])
def test_picker_and_saved_choice(page, width, height):
    page.set_viewport_size({"width": width, "height": height})
    trigger = page.locator("#topbar-theme-open")
    panel = page.locator("#theme-quick-options")
    trigger.click()
    pw.expect(panel).to_be_in_viewport(ratio=0.99)
    pw.expect(panel.locator("[data-theme-style-choice]")).to_have_count(5)
    for style in ("cyanotype", "studio", "flat", "neumorphic", "folio"):
        page.keyboard.press("ArrowRight")
        pw.expect(page.locator("html")).to_have_attribute("data-theme-style", style)
        pw.expect(panel.locator("[data-theme-style-choice][aria-checked=true]")).to_be_focused()
        assert panel.evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    panel.locator("[data-color-mode-choice=dark]").click()
    panel.locator("[data-theme-style-choice=studio]").click()
    page.keyboard.press("Escape")
    pw.expect(trigger).to_be_focused()
    pw.expect(panel).to_have_count(0)
    page.reload()
    pw.expect(page.locator("html")).to_have_attribute("data-theme-style", "studio")
    pw.expect(page.locator("html")).to_have_attribute("data-color-mode", "dark")
    for _ in range(2):
        trigger.click()
        trigger.click()
        pw.expect(panel).to_have_count(0)


def test_custom_pigment_readability_and_per_mode_canvas(page):
    trigger = page.locator("#topbar-theme-open")
    trigger.click()
    panel = page.locator("#theme-quick-options")
    panel.locator("[data-color-prop=canvas]").fill("#f9f0ea")
    panel.locator("[data-color-mode-choice=dark]").click()
    panel.locator("[data-color-prop=canvas]").fill("#151320")
    panel.locator("[data-color-mode-choice=light]").click()
    pw.expect(panel.locator("[data-color-prop=canvas]")).to_have_value("#f9f0ea")
    for mode, color in (("light", "#ffff82"), ("dark", "#101021")):
        panel.locator("[data-color-mode-choice=" + mode + "]").click()
        panel.locator("[data-color-prop=accent]").fill(color)
        for style in ("folio", "cyanotype", "studio", "flat", "neumorphic"):
            panel.locator("[data-theme-style-choice=" + style + "]").click()
            ratios = page.evaluate("""() => {
                const root = getComputedStyle(document.documentElement);
                const get = token => root.getPropertyValue(token);
                const rgb = token => {
                    const s = document.createElement('span');
                    s.style.color = get(token);
                    document.body.append(s);
                    const result = getComputedStyle(s).color.match(/\\d+/g).slice(0,3).map(Number);
                    s.remove();
                    return result;
                };
                const lum = col => rgb(col).map(x => x/255)
                    .map(x => x <= .04045 ? x / 12.92 : ((x+.055)/1.055)**2.4)
                    .reduce((s,x,i) => s + x*[.2126,.7152,.0722][i],.05);
                const contrast = (a,b) => Math.max(lum(a)/lum(b),lum(b)/lum(a));
                return [contrast('--rail-on','--rail-chip'), contrast('--accent','--canvas'),
                    contrast('--accent','--accent-contrast'), contrast('--accent','--accent-soft')];
            }""")
            assert min(ratios) >= 4.45, (mode, style, ratios)
            pw.expect(panel.locator("[data-color-prop=accent]")).to_have_value(color)
