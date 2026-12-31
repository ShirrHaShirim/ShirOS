"""Edge checks against the real workspace shell with synthetic personal records."""

from pathlib import Path
from urllib.parse import urlsplit

import pytest

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


@pytest.fixture
def personal():
    records = [
        dict(
            id=f"{i:08}-0000-4000-8000-000000000000",
            title="合成记录",
            text="阅读材料" * 18,
            category="technical_report",
            diary_date=f"2026-12-{22 - i}",
            kind="markdown",
        )
        for i in range(8)
    ]
    calls, errors = [], []

    def route(request):
        path = urlsplit(request.request.url).path
        if path == "/":
            return request.fulfill(path=WEB / "index.html")
        if path.startswith("/assets/"):
            asset = WEB / path[8:]
            if asset.is_file() and asset.resolve().is_relative_to(WEB.resolve()):
                return request.fulfill(path=asset)
            return request.abort()
        if path == "/ui-api/finance/overview":
            calls.append(request.request.post_data_json)
            return request.fulfill(
                json=dict(
                    currencies=[dict(code="CNY", digits=2), dict(code="USD", digits=2)],
                    balances={"CNY": "328134.50", "USD": "19.46"},
                    accounts=[dict(id="a", name="测试账户", currency="CNY", balance="234.55")],
                    items=[
                        dict(
                            id="t",
                            kind="expense",
                            account_name="测试账户",
                            currency="CNY",
                            amount="230.25",
                            category="日常开支",
                            occurred_on="2026-12-21",
                        )
                    ],
                    total=1,
                    totals=[],
                    expense_groups=[],
                    can_write=False,
                )
            )
        if path == "/ui-api/diary-calendar":
            return request.fulfill(json={"days": {}, "ai_days": {}})
        if path in {"/ui-api/library", "/ui-api/operational-logs"}:
            return request.fulfill(json={"items": records, "total": len(records)})
        if path == "/ui-api/memory-preview":
            return request.fulfill(json={"memory": records[0]})
        return request.fulfill(json={"items": []})

    with playwright.sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)
        try:
            page = browser.new_page(viewport={"width": 390, "height": 760})
            page.route("**/*", route)
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.set_default_timeout(5000)
            page.goto("http://127.0.0.1:39990/?view=personal#token=synthetic")
            yield page, calls
            assert not errors, errors
        finally:
            browser.close()


def test_narrow_list_and_reading_panes(personal):
    page, _ = personal
    for width in [390, 320]:
        page.set_viewport_size(dict(width=width, height=760))
        assert page.locator("#personal-navigation").evaluate("e=>e.clientWidth>=e.scrollWidth")
        for mode in ["diary", "ai_diary", "person_note", "logs"]:
            page.click(f'[data-personal-mode="{mode}"]')
            first = page.locator("#library-list .list-item").first
            first.wait_for()
            assert not page.is_visible("#library-detail")
            assert not page.is_visible("#library-list-return")
            first.click()
            page.wait_for_selector("#library-list-return")
            assert page.is_visible("#library-detail") and not page.is_visible("#library-browser")
            page.click("#library-list-return")
            first.wait_for()
            assert not page.is_visible("#library-detail")


def test_finance_keyboard_and_read_only_actions(personal):
    page, calls = personal
    page.evaluate("ShirosTheme.setState({style:'neumorphic',mode:'dark'})")
    page.focus('[data-personal-mode="personal"]')
    page.keyboard.press("ArrowRight")
    assert page.locator(":focus").get_attribute("data-personal-mode") == "finance"
    page.keyboard.press("Enter")
    page.wait_for_selector(".finance-entry")
    assert page.locator(".finance-balance-grid").evaluate("e=>e.clientWidth>=e.scrollWidth")
    assert not page.locator(
        ".finance-entry-actions, .finance-accounts button, .finance-heading-actions button"
    ).count()
    page.click(".finance-month-trigger")
    page.wait_for_selector(".finance-month-option:focus")
    page.keyboard.press("ArrowDown")
    month = int(page.locator(":focus").text_content().removesuffix("月"))
    with page.expect_response("**/ui-api/finance/overview"):
        page.keyboard.press("Enter")
    page.wait_for_selector(".finance-month-trigger:focus")
    assert calls[-1]["month"].endswith(f"-{month:02}")
