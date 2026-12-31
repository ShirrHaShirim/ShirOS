"""Web workbench regressions with intercepted synthetic academic data."""

from pathlib import Path
from urllib.parse import urlsplit

import pytest

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


def _route(route):
    path = urlsplit(route.request.url).path
    if path == "/":
        return route.fulfill(path=WEB / "index.html")
    if path.startswith("/assets/"):
        asset = (WEB / path.removeprefix("/assets/")).resolve()
        if asset.is_relative_to(WEB.resolve()) and asset.is_file():
            return route.fulfill(path=asset)
        return route.fulfill(status=404)
    project = {"id": "project", "name": "测试项目", "parent_id": None}
    lecture = {
        "id": "lecture",
        "title": "示例讲义",
        "body": "\n\n".join(f"## Section {i}\n\n" + "Paragraph. " * 200 for i in range(5)),
        "entry_ids": [],
        "updated_at": "2026-12-01",
        "card_count": 0,
        "occurrences": 0,
    }
    rows = [
        {"id": str(i), "code": f"T {i}", "kind": "definition", "title": f"测试条目 {i}"}
        for i in range(45)
    ]
    data = {
        "session": {"stats": {}, "locale": "zh"},
        "kb/catalog-metadata": {"projects": [project], "total_entries": len(rows)},
        "kb/catalog-page": {"items": rows, "total": len(rows)},
        "kb/entry-index": {"items": rows},
        "kb/graph": {
            "nodes": rows[:6],
            "edges": [
                {"source_entry_id": "1", "target_entry_id": "2", "relation_type": "refers_to"}
            ],
        },
        "kb/lectures": {"items": [lecture], "total": 1, "can_write": True},
        "kb/lecture-detail": {"lecture": lecture, "cards": [], "references": [], "can_write": True},
    }
    route.fulfill(json=data.get(path.removeprefix("/ui-api/"), {}))


@pytest.fixture
def page():
    with playwright.sync_playwright() as driver:
        browser = driver.chromium.launch(channel="msedge", headless=True)
        try:
            tab = browser.new_page(viewport={"width": 320, "height": 760})
            tab.route("**/*", _route)
            tab.set_default_timeout(6000)
            tab.goto("http://127.0.0.1:8001/?view=kb#token=synthetic")
            tab.wait_for_selector(".kbl-shelf-toggle")
            yield tab
        finally:
            browser.close()


def test_narrow_navigation_and_filter_reveal(page):
    assert page.locator(".kb-nav-tabs").evaluate("e=>e.scrollWidth<=e.clientWidth")
    page.click(".kbl-shelf-toggle")
    assert page.locator(".kbl-domain-strip").is_visible()
    page.locator(".kbl-library").evaluate("el=>el.scrollTop=1200")
    page.click(".kbl-filter-button")
    toolbar = page.locator(".kbl-search-tools").bounding_box()
    assert page.locator(".kbl-controls").bounding_box()["y"] >= toolbar["y"] + toolbar["height"]
    page.focus("#kb-tab-entries")
    page.keyboard.press("End")
    assert page.evaluate("document.activeElement.id") == "kb-tab-python"
    page.keyboard.press("Home")
    page.keyboard.press("ArrowRight")
    page.keyboard.press("Enter")
    page.wait_for_selector(".kl-row")
    assert page.evaluate("document.activeElement.id") == "kb-tab-lectures"


def test_tabs_fit_beside_environment_and_create_actions(page):
    page.click("#kb-tab-lean")
    page.wait_for_selector(".kb-nav-actions .kb-env-switcher", state="attached")
    for width in [320, 390, 470, 506, 602, 710, 750, 830, 992, 1050, 1366]:
        page.set_viewport_size({"width": width, "height": 390})
        assert page.locator(".kb-nav-tabs").evaluate("""t => {
            const rail = t.getBoundingClientRect(), tabs = [...t.querySelectorAll('button')];
            const ids = tabs.map(tab => tab.dataset.kbTab).join(',');
            return ids === 'entries,lectures,projects,graph,shirlean,lean,python'
              && t.scrollWidth <= t.clientWidth && tabs.every(tab => {
                const b = tab.getBoundingClientRect();
                return b.width > 0 && b.height > 0 && b.left >= rail.left - .5 &&
                    b.right <= rail.right + .5 && b.bottom <= rail.bottom + .5;
            });
        }"""), width


def test_lecture_outline_and_card_picker(page):
    page.click("#kb-tab-lectures")
    page.click(".kl-row")
    page.select_option(".kl-outline-select", "4")
    page.wait_for_function("document.querySelector('.kl-scroll').scrollTop>1000")
    assert page.locator(".kl-outline-select").input_value() == "4"
    page.set_viewport_size({"width": 1300, "height": 850})
    page.locator(".kl-toc button").nth(1).click()
    assert page.locator(".kl-toc [aria-current]").inner_text() == "Section 1"
    page.get_by_text("编辑讲义", exact=True).click()
    page.get_by_text("嵌入卡片", exact=True).click()
    page.wait_for_selector(".kl-picker-row")
    page.locator(".kb-dialog .kl-search").press("ArrowDown")
    page.keyboard.press("End")
    page.keyboard.press("Enter")
    assert page.evaluate("document.activeElement.textContent.includes('测试条目 40')")
    page.keyboard.press("ArrowUp")
    assert page.evaluate("document.activeElement.textContent.includes('测试条目 39')")
    page.keyboard.press("Enter")
    assert "![[39|" in page.locator(".kl-source").input_value()
    assert "未保存" in page.locator(".kl-editor-status").inner_text()


def test_graph_keyboard_wrap_and_selection(page):
    page.click("#kb-tab-graph")
    page.wait_for_selector(".kg-canvas:not([aria-busy])")
    page.locator(".kg-search").fill("测试")
    page.wait_for_selector(".kg-hit")
    page.keyboard.press("ArrowUp")
    assert page.locator(".kg-hit").last.get_attribute("aria-selected") == "true"
    page.keyboard.press("ArrowDown")
    first = page.locator(".kg-hit-title").first.inner_text()
    page.keyboard.press("Enter")
    assert page.locator(".kg-detail-title").inner_text() == first
    assert not page.locator(".kg-hits").is_visible()


def test_notes_and_project_covers(page):
    page.click(".kbl-epigraph-focus")
    page.click(".kbl-next-note")
    assert page.locator(".kbl-notes blockquote").inner_text()
    page.keyboard.press("Escape")
    page.wait_for_selector(".kbl-epigraph-focus:focus")
    page.get_by_text("问知识库", exact=True).first.click()
    page.locator('.kbl-ask-tier[data-mode="deep"]').press("ArrowRight")
    selected = page.locator('.kbl-ask-tier[aria-checked="true"]')
    assert selected.get_attribute("data-mode") == "research"
    page.keyboard.press("Escape")
    page.click("#kb-tab-projects")
    cover = page.locator(".kbl-mono-card-head")
    cover.wait_for()
    assert cover.locator("svg").get_attribute("aria-hidden") == "true"
    assert cover.evaluate("e => e.scrollWidth <= e.clientWidth")
    page.fill(".kbl-projects-bar input", "测试")
    page.click(".kbl-mono-card-foot .kbl-text")
    page.wait_for_selector(".kbl-entry")
    assert page.locator(".kbl-epigraph").is_visible()
    assert page.locator(".kbl-scope-banner").is_visible()
    page.fill("#kb-search-input", "测试")
    assert page.locator(".kbl-epigraph").is_visible()
    page.click(".kbl-epigraph-focus")
    page.wait_for_selector(".kbl-notes")


@pytest.mark.parametrize("tab", ["lean", "python"])
def test_editor_commands_are_reachable_on_small_screens(page, tab):
    page.click("#kb-tab-" + tab)
    page.wait_for_selector(".lean-symbol-bar")
    for width in [320, 390, 580, 768, 1366]:
        page.set_viewport_size({"width": width, "height": 820})
        for selector in [".lean-toolbar-right", ".lean-symbol-bar"]:
            assert page.locator(selector).evaluate("""bar => {
                const box = bar.getBoundingClientRect();
                return [...bar.querySelectorAll("button:not([hidden])")].every(button => {
                    const rect = button.getBoundingClientRect();
                    return rect.left >= box.left - 1 && rect.right <= box.right + 1 &&
                        rect.width > 0 && rect.height > 0 &&
                        button.scrollWidth <= button.clientWidth + 1;
                });
            }"""), (width, selector)
    page.set_viewport_size({"width": 320, "height": 760})
    page.locator(".lean-symbol-bar .lean-sym-btn").last.click()
    assert page.locator(".lean-code-editor").input_value()
    if tab == "lean":
        page.click(".ls-insert")
        page.locator(".kb-dialog select").first.click()
        page.wait_for_selector('.kb-dialog .folio-menu[role="listbox"]')
        page.keyboard.press("ArrowDown")
        page.keyboard.press("Enter")
        assert page.locator(".kb-dialog .ls-output").inner_text().startswith("def ")
        page.keyboard.press("Escape")


@pytest.mark.parametrize("kind", ["lean", "python"])
def test_editor_without_history_and_status_retry(page, kind):
    page.route(
        f"**/ui-api/{kind}/runs",
        lambda r: r.fulfill(status=403, json={"error": "permission.denied"}),
    )
    page.route(
        f"**/ui-api/{kind}/status",
        lambda r: r.fulfill(status=503, json={"error": "unavailable"}),
        times=1,
    )
    page.click("#kb-tab-" + kind)
    panel = page.locator("#kb-active-panel")
    panel.get_by_role("button", name="重试").click()
    editor = panel.locator(".lean-code-editor").first
    editor.wait_for(state="visible")
    assert editor.is_editable()


def test_drawer_exit_and_quick_jump_row_bounds(page):
    page.click("#mobile-nav-toggle")
    page.click("#sidebar-close")
    assert page.evaluate("document.activeElement.id") == "mobile-nav-toggle"
    page.click("#mobile-nav-toggle")
    page.keyboard.press("Escape")
    assert page.evaluate("document.activeElement.id") == "mobile-nav-toggle"
    for width, height in [(320, 568), (1440, 900), (1280, 720)]:
        page.set_viewport_size({"width": width, "height": height})
        page.click("#quick-jump-open")
        results = page.locator("#jump-results")
        results.locator("[role=option]").first.wait_for(state="visible")
        assert results.evaluate("""el => {
          const {top, bottom} = el.getBoundingClientRect();
          return [...el.querySelectorAll(".jump-heading,[role=option]")].every(row => {
            const r = row.getBoundingClientRect();
            return r.top >= bottom || (r.top >= top-1 && r.bottom <= bottom+1);
          });
        }""")
        page.keyboard.press("Escape")
