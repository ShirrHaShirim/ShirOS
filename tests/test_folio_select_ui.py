"""Exercise the real popup in a browser with synthetic controls, no ShirOS database."""

import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

pw = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).resolve().parents[1] / "src/shiros/apps/web"
FORM = """
<form>
  <label for="mode">检索模式</label>
  <select id="mode" name="mode" aria-controls="original">
    <option value="one">Alpha</option>
    <optgroup label="不可用" disabled><option>Bravo</option></optgroup>
    <optgroup label="可用">
      <option hidden>Hidden</option>
      <option disabled>Charlie</option>
      <option value="two">Delta</option>
      <option value="two">Echo</option>
      <option value="three">Epsilon</option>
    </optgroup>
  </select>
  <button type="button">下一项</button>
</form>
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
def touch(request: pytest.FixtureRequest) -> bool:
    return bool(getattr(request, "param", False))


@pytest.fixture
def page(browser: Any, touch: bool) -> Iterator[Any]:
    tab = browser.new_page(has_touch=touch, viewport={"width": 520, "height": 420})
    tab.set_default_timeout(3000)
    errors: list[str] = []
    tab.on("pageerror", lambda error: errors.append(str(error)))
    tab.set_content('<!doctype html><meta charset="utf-8"><body>' + FORM)
    for file in ("desktop-settings.css", "folio-select.css"):
        tab.add_style_tag(path=WEB / file)
    for file in ("review-mode-picker.js", "folio-select.js"):
        tab.add_script_tag(path=WEB / file)
    tab.evaluate("""() => {
        window.events = [];
        for (const name of ['input', 'change']) {
            document.addEventListener(name, e => events.push([name, e.target.selectedIndex]));
        }
    }""")
    yield tab
    tab.close()
    assert not errors


def test_mouse_labels_disabled_groups_and_native_contract(page: Any, tmp_path: Path) -> None:
    control = page.locator("#mode")
    menu = page.locator(".folio-menu")
    page.locator("label").click()
    pw.expect(menu).to_be_visible()
    pw.expect(control).to_be_focused()
    pw.expect(menu).to_have_attribute("aria-label", "检索模式")
    assert control.evaluate("node => getComputedStyle(node).appearance") == "none"
    assert menu.locator('[role="option"]').count() == 6
    assert menu.locator('[aria-disabled="true"]').count() == 2
    page.screenshot(path=tmp_path / "grouped.png")
    menu.get_by_text("Bravo").click(force=True)
    pw.expect(menu).to_be_visible()
    menu.get_by_text("Delta").click()
    pw.expect(menu).to_have_count(0)
    pw.expect(control).to_have_value("two")
    pw.expect(control).to_have_attribute("aria-controls", "original")
    assert page.evaluate("events") == [["input", 4], ["change", 4]]
    control.click()
    menu.get_by_text("Delta").click()
    assert len(page.evaluate("events")) == 2
    control.click()
    menu.get_by_text("Echo").click()
    assert page.evaluate("events.slice(-2)") == [["input", 5], ["change", 5]]
    assert page.evaluate("new FormData(document.forms[0]).get('mode')") == "two"
    control.select_option("three")
    control.click()
    pw.expect(menu.locator('[aria-selected="true"]')).to_have_text("Epsilon")
    page.locator("button").click()
    pw.expect(menu).to_have_count(0)


def test_keyboard_navigation_escape_typeahead_and_tab(page: Any) -> None:
    control = page.locator("#mode")
    control.focus()
    page.keyboard.press("Alt+ArrowDown")
    menu = page.locator(".folio-menu")
    active = menu.locator('[data-active="true"]')
    pw.expect(active).to_have_text("Alpha")
    page.keyboard.press("ArrowDown")
    pw.expect(active).to_have_text("Delta")
    page.keyboard.press("ArrowRight")
    pw.expect(active).to_have_text("Echo")
    page.keyboard.press("ArrowLeft")
    pw.expect(active).to_have_text("Delta")
    page.keyboard.press("Escape")
    pw.expect(control).to_have_value("one")
    pw.expect(menu).to_have_count(0)
    page.keyboard.type("ep")
    pw.expect(active).to_have_text("Epsilon")
    page.keyboard.press("Enter")
    pw.expect(control).to_have_value("three")
    page.keyboard.press("Space")
    page.keyboard.press("Home")
    pw.expect(active).to_have_text("Alpha")
    page.keyboard.press("ArrowUp")
    pw.expect(active).to_have_text("Epsilon")
    page.keyboard.press("Tab")
    pw.expect(menu).to_have_count(0)
    pw.expect(page.locator("button")).to_be_focused()
    assert page.evaluate("events") == [["input", 6], ["change", 6]]


def test_dynamic_forms_assignments_and_legacy_adapters(page: Any) -> None:
    page.evaluate("""() => {
        document.body.insertAdjacentHTML('beforeend',
            '<select id="late"><option>First</option></select>' +
            '<select multiple><option>Music</option></select>' +
            '<fieldset disabled><select><option>Off</option></select></fieldset>');
        ShirosReviewModePicker.enhance(document.querySelector('#mode'));
    }""")
    menu = page.locator(".folio-menu")
    page.locator(".review-mode-picker").click()
    pw.expect(page.locator(".review-mode-menu")).to_be_visible()
    pw.expect(menu).to_have_count(0)
    page.locator(".review-mode-menu").get_by_text("Delta").click()
    pw.expect(page.locator("#mode")).to_have_value("two")
    page.locator("select[multiple]").click()
    page.locator("fieldset select").click(force=True)
    pw.expect(menu).to_have_count(0)
    control = page.locator("#late")
    control.click()
    control.evaluate("node => node.add(new Option('<New>', 'new'))")
    pw.expect(menu.get_by_text("<New>")).to_be_visible()
    control.evaluate("node => node.value = 'new'")
    pw.expect(menu.locator('[aria-selected="true"]')).to_have_text("<New>")
    control.evaluate("node => node.options[1].disabled = true")
    pw.expect(menu.locator('[data-active="true"]')).to_have_text("First")
    control.evaluate("node => node.remove()")
    pw.expect(menu).to_have_count(0)


@pytest.mark.parametrize("touch", [False, True], indirect=True, ids=["mouse", "touch"])
def test_modal_at_small_viewport_edge_and_long_list(page: Any, tmp_path: Path, touch: bool) -> None:
    page.set_viewport_size({"width": 320, "height": 280})
    page.evaluate("""() => {
        document.body.insertAdjacentHTML('beforeend',
            '<dialog style="position:fixed;inset:auto 0 0 auto;overflow:hidden;margin:0">' +
            '<div style="overflow:hidden">' +
            '<select aria-label="长列表" style="width:98px"></select></div></dialog>');
        const dialog = document.querySelector("dialog");
        const field = dialog.querySelector("select");
        for (let i = 0; i < 150; i++) field.add(new Option('资料 ' + i, String(i)));
        field.add(new Option('非常长的名称 Example_' + 'x'.repeat(90), "end"));
        field.value = "140";
        dialog.showModal();
    }""")
    field = page.locator("dialog select")
    if touch:
        field.tap()
    else:
        field.click()
    menu = page.locator(".folio-menu")
    pw.expect(menu).to_be_visible()
    pw.expect(menu).to_have_attribute("data-placement", "above")
    assert menu.evaluate("""node => {
        const r = node.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + 12, r.y + 12);
        return r.left >= 7 && r.right <= 313 && r.top >= 7 && r.bottom <= 273 &&
            node.contains(hit) && node.scrollWidth === node.clientWidth && node.scrollTop > 0;
    }""")
    page.keyboard.press("End")
    pw.expect(menu.locator('[data-active="true"]')).to_be_in_viewport()
    page.screenshot(path=tmp_path / "dialog.png")
    page.keyboard.press("Escape")
    pw.expect(menu).to_have_count(0)
    pw.expect(page.locator("dialog")).to_be_visible()
    if touch:
        field.tap()
        menu.get_by_text("资料 139", exact=True).tap()
        pw.expect(field).to_have_value("139")
    else:
        field.click()
        page.evaluate("document.querySelector('dialog').close()")
    pw.expect(menu).to_have_count(0)


def test_shipped_styles_and_nested_dialog_in_dark_mode(page: Any, tmp_path: Path) -> None:
    # Check the workbench cascade with a synthetic dialog and no application data.
    styles = re.findall(
        r'href="/assets/([^"]+\.css)"', (WEB / "index.html").read_text(encoding="utf-8")
    )
    for file in dict.fromkeys([*styles, "folio-select.css"]):
        if not file.startswith("vendor/"):
            page.add_style_tag(path=WEB / file)
    page.evaluate("""() => {
        document.documentElement.dataset.colorMode = 'dark';
        document.documentElement.style.cssText =
            '--ink:#edede8;--paper:#202431;--muted:#c6cbd6;--accent:#acbfff';
        document.body.insertAdjacentHTML('beforeend', '<dialog id="outer"></dialog>' +
            '<dialog class="ai-sheet" id="child"><header><h2>对话</h2></header>' +
            '<div class="ai-sheet-main"><div class="ai-fields"><label>模型<select id="model">' +
            '<option>本地模型</option><option>自定义服务</option></select></label></div></div></dialog>');
        document.querySelector('#outer').showModal();
        document.querySelector('#child').showModal();
    }""")
    control = page.locator("#model")
    control.click()
    menu = page.locator("#child .folio-menu")
    pw.expect(menu).to_be_visible()
    pw.expect(control).to_have_css("appearance", "none")
    pw.expect(menu).to_have_css("background-color", "rgb(32, 36, 49)")
    pw.expect(menu).to_have_css("color", "rgb(237, 237, 232)")
    assert control.evaluate(
        "node => getComputedStyle(node).backgroundImage.includes('linear-gradient')"
    )
    page.screenshot(path=tmp_path / "dark-dialog.png")
    menu.get_by_text("自定义服务").click()
    pw.expect(control).to_have_value("自定义服务")
    pw.expect(page.locator("dialog[open]")).to_have_count(2)


def test_clipped_trigger_in_a_scroll_pane_and_auto_popover(page: Any) -> None:
    page.evaluate("""() => {
        document.body.insertAdjacentHTML('beforeend',
            '<div id="panel" popover="auto"><div style="height:90px;overflow:auto">' +
            '<select id="nested"><option>One</option><option>Two</option></select>' +
            '<div style="height:300px"></div></div></div>');
        document.querySelector('#panel').showPopover();
    }""")
    control = page.locator("#nested")
    menu = page.locator(".folio-menu")
    control.click()
    menu.get_by_text("Two").click()
    pw.expect(control).to_have_value("Two")
    pw.expect(page.locator("#panel")).to_be_visible()
    control.click()
    pw.expect(menu).to_be_visible()
    control.evaluate("node => node.parentElement.scrollTop = 70")
    assert control.bounding_box()["y"] > 0
    pw.expect(menu).to_have_count(0)
    pw.expect(page.locator("#panel")).to_be_visible()
