"""Exercise the real workbench shell and worker with isolated academic data."""

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import pytest

pw = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"
BASE = "http://127.0.0.1:15893/?view=kb&tab=shirlean"


@pytest.fixture
def lab() -> Iterator[Any]:
    with pw.sync_playwright() as driver:
        browser = driver.chromium.launch(channel="msedge", headless=True)
        try:
            context = browser.new_context(viewport={"width": 1400, "height": 870})
            paths: list[str] = []
            errors: list[str] = []

            def route_one(route: Any) -> Any:
                path = urlsplit(route.request.url).path
                paths.append(path)
                if path == "/":
                    return route.fulfill(
                        path=WEB / "index.html",
                        headers={
                            "Content-Security-Policy": (
                                "default-src 'self'; script-src 'self'; style-src 'self'; "
                                "img-src 'self' blob:; connect-src 'self'; base-uri 'none'"
                            )
                        },
                    )
                if path.startswith("/assets/"):
                    file = (WEB / path.removeprefix("/assets/")).resolve()
                    if file.is_relative_to(WEB.resolve()) and file.is_file():
                        return route.fulfill(path=file)
                    return route.fulfill(status=404)
                if path == "/ui-api/session":
                    return route.fulfill(json={"stats": {}, "locale": "zh"})
                return route.fulfill(json={})

            context.route("**/*", route_one)
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.set_default_timeout(9000)
            page.goto(BASE + "#token=synthetic")
            page.wait_for_selector(".sl-status[data-state=ok]")
            yield page
            assert not errors
            assert "/assets/shirlean/worker.mjs" in paths
            assert not any(path.startswith("/ui-api/lean/") for path in paths)
        finally:
            browser.close()


def test_shirlean_editor_recheck_and_reopen(lab: Any) -> None:
    page = lab
    assert page.locator("#kb-tab-shirlean").get_attribute("aria-current") == "page"
    source = page.locator("#shirlean-source")
    original = source.input_value()
    assert "by trans(p, symm(q))" in original
    assert "symm" in page.locator(".sl-steps").inner_text()
    page.get_by_text("依据", exact=True).click()
    assert "1.1.17" in page.locator(".sl-basis").first.inner_text()
    assert "无呈示条件" in page.locator(".sl-disclosure").first.inner_text()
    page.locator(".sl-disclosure summary").last.click()
    assert "assume source(f) == A" in page.locator(".sl-basis").last.inner_text()
    source.fill(original.replace("symm(q)", "q"))
    assert page.locator("#shirlean-replay").is_disabled()
    source.press("Control+Enter")
    page.wait_for_selector(".sl-status[data-state=failed]")
    assert "trans" in page.locator(".sl-explain").inner_text()
    assert page.locator(".sl-code-line.sl-bad").count() == 1
    page.click("#kb-tab-entries")
    page.click("#kb-tab-shirlean")
    page.wait_for_selector(".sl-status[data-state=failed]")
    assert source.input_value() == original.replace("symm(q)", "q")
    source.fill(original)
    page.click("#shirlean-check")
    page.wait_for_selector(".sl-status[data-state=ok]")
    page.click("#shirlean-replay")
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert "回放" in page.locator(".sl-status").inner_text()
    page.select_option("#shirlean-doc", "guard")
    page.wait_for_selector(".sl-status[data-state=failed]")
    assert "source(y) == target(x)" in page.locator(".sl-explain").inner_text()
    source.evaluate(
        "s => s.setSelectionRange(s.value.indexOf('// assume'),s.value.indexOf('// assume'))"
    )
    source.press("Control+/")
    source.press("Control+Enter")
    page.wait_for_selector(".sl-status[data-state=ok]")


def test_shirlean_files_and_source_binding(lab: Any) -> None:
    page = lab
    page.select_option("#shirlean-doc", "import")
    page.wait_for_selector(".sl-status[data-state=ok]")
    page.get_by_text("呈示与各行", exact=True).click()
    assert page.locator(".sl-disclosure").count() == 18
    page.click("#shirlean-replay")
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert "回放" in page.locator(".sl-status").inner_text()
    page.select_option("#shirlean-doc", "parallel")
    page.wait_for_selector(".sl-status[data-state=ok]")
    page.locator(".sl-result").last.click()
    assert page.locator(".sl-distinction").is_visible()
    page.get_by_text("继续扩张", exact=True).click()
    table = page.locator(".sl-extension table")
    assert "source(w, 2)" in table.inner_text()
    page.select_option(".sl-axis", "128")
    assert "source(w, 128)" in table.inner_text()
    rows = table.locator("tbody tr").evaluate_all(
        "rs=>rs.map(r=>[...r.cells].map(x=>x.textContent))"
    )
    assert all(row[0] == row[3] for row in rows)
    assert rows[0][2] != rows[1][2]
    page.locator(".sl-file summary").click()
    with page.expect_download() as download:
        page.locator(".sl-action", has_text="导出证书").click()
    proof = json.loads(download.value.path().read_text(encoding="utf-8"))
    assert proof["source"] == page.locator("#shirlean-source").input_value()
    proof["answers"] = []
    page.locator(".sl-file summary").click()
    with page.expect_file_chooser() as fc:
        page.locator(".sl-action", has_text="用文件核对当前稿").click()
    fc.value.set_files(
        {"name": "bad.json", "mimeType": "application/json", "buffer": json.dumps(proof).encode()}
    )
    page.wait_for_selector(".sl-status[data-state=failed]")
    assert "证书" in page.locator(".sl-status").inner_text()
    page.locator(".sl-file summary").click()
    with page.expect_file_chooser() as fc:
        page.locator(".sl-action", has_text="打开源码或证书").click()
    fc.value.set_files(
        {
            "name": "saved.shir.json",
            "mimeType": "application/json",
            "buffer": download.value.path().read_bytes(),
        }
    )
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert "回放" in page.locator(".sl-status").inner_text()
    assert page.locator(".sl-title").input_value() == "saved"
    page.reload()
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert page.locator("#shirlean-source").input_value() == proof["source"]


def test_shirlean_layout_and_legacy_conversion(lab: Any) -> None:
    page = lab
    page.get_by_role("button", name="新稿", exact=True).click()
    source = page.locator("#shirlean-source")
    source.fill("cell A B\nf : A → B\nprove s(f) ≡ A")
    page.locator(".sl-file summary").click()
    page.locator(".sl-action", has_text="另存为代码稿").click()
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert "prove source(f) == A" in source.input_value()
    assert page.locator(".sl-picker option").count() >= 18
    page.select_option("#shirlean-doc", "def")
    page.wait_for_selector(".sl-status[data-state=ok]")
    source.fill(source.input_value().replace("horizontal(u, v)", "horizontal(v, u)"))
    source.press("Control+Enter")
    page.wait_for_selector(".sl-status[data-state=failed]")
    assert "第 19 行" in page.locator(".sl-status").inner_text()
    assert "horizontal" in page.locator(".sl-explain").inner_text()
    page.select_option("#shirlean-doc", "tower")
    page.wait_for_selector(".sl-status[data-state=ok]")
    conditional = page.locator(".sl-result", has_text="towerInjective")
    assert "1 条条件" in conditional.inner_text()
    conditional.click()
    assert "assume compose" in page.locator(".sl-evidence .sl-basis-item").inner_text()
    page.locator(".sl-result[data-result=separated]").first.click()
    assert page.locator(".sl-evidence .sl-basis-item").count() == 0
    page.select_option("#shirlean-doc", "branch")
    page.wait_for_selector(".sl-status[data-state=ok]")
    page.locator(".sl-result").last.click()
    assert "root" in page.locator(".sl-table").inner_text()
    for width in [320, 390, 720, 1024, 1366]:
        page.set_viewport_size({"width": width, "height": 800})
        assert page.locator(".sl-split").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        assert page.locator(".sl-bar").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        assert page.locator(".sl-symbols").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        assert page.locator("#shirlean-check").is_visible()
    source.evaluate("s => { s.scrollTop = s.scrollHeight; s.scrollLeft = 1e5; }")
    page.wait_for_timeout(100)
    assert page.evaluate("""() => {
        const pick = s => document.querySelector(s);
        const src = pick('.sl-input'), mirror = pick('.sl-paint');
        const font = s => getComputedStyle(pick(s)).fontFamily;
        return font('.sl-input') === font('.sl-keyword') &&
               Math.abs(src.scrollTop-mirror.scrollTop) <= 1 &&
               Math.abs(src.scrollLeft-mirror.scrollLeft) <= 1;
    }""")
