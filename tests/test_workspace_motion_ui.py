"""Exercise the real shell and native Edge animations with synthetic data only."""

from pathlib import Path
from urllib.parse import urlsplit

import pytest

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


def _route(route):
    path = urlsplit(route.request.url).path
    if path == "/":
        return route.fulfill(path=WEB / "index.html")
    if path == "/private-space":
        return route.fulfill(path=WEB.parent / "private_space.html")
    if path.startswith("/assets/"):
        file = (WEB / path[8:]).resolve()
        if file.is_relative_to(WEB.resolve()) and file.is_file():
            return route.fulfill(path=file)
        return route.abort()
    if path == "/ui-api/session":
        return route.fulfill(json={"stats": {}, "locale": "zh"})
    if path == "/ui-api/kb/catalog-metadata":
        source = [
            ("a", "Project A", None),
            ("b", "Project B with a wider label", None),
            ("c", "Chapter 1", "a"),
            ("d", "Chapter 2", "a"),
            ("e", "Chapter 2.1", "d"),
            ("f", "Chapter 2.2", "d"),
        ]
        projects = [dict(id=i, name=n, parent_id=p) for i, n, p in source]
        return route.fulfill(json={"projects": projects, "total_entries": 1})
    if path == "/ui-api/kb/catalog-page":
        project = route.request.post_data_json.get("project_id") or "All"
        row = dict(id="example", code="A1", kind="definition", title="Result " + project)
        return route.fulfill(json={"items": [row], "total": 1})
    return route.fulfill(json={})


@pytest.fixture
def page():
    with playwright.sync_playwright() as driver:
        browser = driver.chromium.launch(channel="msedge", headless=True)
        try:
            tab = browser.new_page(viewport={"width": 1280, "height": 860})
            tab.route("**/*", _route)
            tab.set_default_timeout(6000)
            # Freeze native animations so timing assertions never race a slow CI frame.
            tab.add_init_script("""
                const original = Element.prototype.animate;
                window.started = [];
                Element.prototype.animate = function(frames, options) {
                  const a = original.call(this, frames, options);
                  if (a.id.startsWith('workspace-')) {
                    started.push([a.id, this.id || this.className]);
                    a.pause();
                    a.currentTime = 0;
                  }
                  return a;
                };
                window.at = (group, time) => {
                  const el = document.querySelector(group);
                  const a = document.getAnimations().find(x =>
                    x.effect.target === el && x.id === 'workspace-indicator');
                  a.currentTime = time;
                  const s = getComputedStyle(el, '::before');
                  const matrix = new DOMMatrix(s.transform);
                  return [matrix.e, matrix.f, parseFloat(s.width), parseFloat(s.height)];
                };
                window.finish = () => document.getAnimations()
                  .filter(a => a.id.startsWith('workspace-')).forEach(a => a.finish());
            """)
            tab.goto("http://127.0.0.1:8001/?view=kb#token=synthetic")
            tab.wait_for_selector(".kbl-domain-pill:nth-child(3)")
            tab.get_by_text("Result All", exact=True).wait_for()
            tab.evaluate("() => { finish(); started.length = 0; }")
            yield tab
        finally:
            browser.close()


def test_catalog_replacement_and_reversal(page):
    page.locator(".kbl-domain-pill").nth(2).click()
    page.get_by_text("Result b", exact=True).wait_for()
    assert page.evaluate(
        "started.some(([id, el]) => id === 'workspace-layout' && el === 'kbl-shelf')"
    )
    assert page.evaluate(
        "started.some(([id, el]) => id === 'workspace-content' && el.includes('kbl-list'))"
    )
    first, middle, last = page.evaluate("[0,55,300].map(t => at('#kb-project-roots', t))")
    assert first[0] < middle[0] < last[0] and first[2] < middle[2] < last[2]
    page.evaluate("at('#kb-project-roots', 55)")
    page.locator(".kbl-domain-pill").first.evaluate("b => b.click()")
    page.get_by_text("Result All", exact=True).wait_for()
    assert page.evaluate("at('#kb-project-roots', 0)") == pytest.approx(middle, abs=1)
    page.evaluate("finish()")
    page.wait_for_selector("[data-motion-track]", state="detached")
    assert page.locator(".kbl-domain-pill").first.get_attribute("aria-current") == "page"
    assert page.locator("[data-motion-target]").count() == 0


def test_mobile_branches_focus_and_reduced_motion(page):
    page.set_viewport_size({"width": 390, "height": 800})
    page.locator(".kbl-shelf-toggle").click()
    page.evaluate("finish()")
    page.locator(".kbl-sub-chip").first.focus()
    page.keyboard.press("Enter")
    page.get_by_text("Result c", exact=True).wait_for()
    assert page.evaluate("document.activeElement.matches('.kbl-sub-chip.is-current')")
    assert page.evaluate("at('.kbl-sub-strip', 0)[1] < at('.kbl-sub-strip', 70)[1]")
    page.evaluate("finish()")
    page.locator(".kbl-sub-chip").nth(1).click()
    page.get_by_text("Result d", exact=True).wait_for()
    assert page.evaluate("at('.kbl-sub-strip', 80)[0] > at('.kbl-sub-strip', 0)[0]")
    assert page.locator(".kbl-shelf-toggle").get_attribute("aria-expanded") == "true"
    assert page.locator(".kbl-sub-strip").count() == 2
    page.emulate_media(reduced_motion="reduce")
    page.wait_for_selector("[data-motion-track]", state="detached")
    page.evaluate("started.length = 0")
    page.locator(".kbl-sub-strip").last.locator("button").first.click()
    page.get_by_text("Result e", exact=True).wait_for()
    assert page.evaluate("started.length") == 0
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def test_keyboard_settings_and_academic_tabs(page):
    page.locator("#kb-tab-projects").click()
    assert page.evaluate("at('.kb-nav-tabs', 60)[3]") == pytest.approx(2, abs=0.5)
    page.evaluate("finish()")
    page.locator("#topbar-settings-open").click()
    page.locator("#settings-tab-appearance").focus()
    page.keyboard.press("ArrowDown")
    assert page.locator("#settings-tab-api").get_attribute("aria-selected") == "true"
    assert page.evaluate("at('.settings-navigation', 75)[1] > at('.settings-navigation', 0)[1]")
    assert page.evaluate(
        "started.some(([id, el]) => id === 'workspace-content' && el === 'settings-page-api')"
    )
    assert page.locator(".ai-switch[data-motion-track]").count() == 0


def test_secondary_page_uses_its_own_underline(page):
    page.goto("http://127.0.0.1:8001/private-space")
    # The synthetic fixture has no session or records. Test only the secondary
    # page's actual theme, script and navigation container.
    page.evaluate("""() => {
      document.getElementById('space').hidden = false;
      const group = document.getElementById('sections');
      for (const name of ['First', 'Second']) {
        const button = document.createElement('button');
        button.textContent = name;
        button.setAttribute('aria-pressed', String(!group.children.length));
        button.onclick = () => [...group.children].forEach(b =>
          b.setAttribute('aria-pressed', String(b === button)));
        group.append(button);
      }
    }""")
    page.locator("#sections button").last.click()
    assert page.evaluate("at('#sections', 75)[3]") == pytest.approx(3, abs=0.5)
