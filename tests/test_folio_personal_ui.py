"""Visual regression probes for the personal workbench with synthetic records only."""

import os
from pathlib import Path

import pytest

pytest.importorskip("playwright.sync_api")
pytest_plugins = ["test_personal_archive_ui"]


def shot(page, name):
    if folder := os.getenv("SHIROS_FOLIO_SHOTS"):
        # Wait only for short, finite entry transitions before capturing evidence.
        page.evaluate("""() => Promise.all(document.getAnimations().filter(a =>
            a.playState === 'running' && a.effect.getComputedTiming().endTime < 1000
        ).map(a => a.finished.catch(() => {})))""")
        page.screenshot(path=Path(folder) / (name + ".png"), animations="disabled")


def workspace(personal, width, height=880):
    page, _ = personal
    page.set_viewport_size(dict(width=width, height=height))
    page.wait_for_selector(".journal-entry")
    return page


def within(page, selectors):
    for selector in selectors:
        for element in page.locator(selector).all():
            if element.is_visible():
                assert element.evaluate("e=>e.scrollWidth<=e.clientWidth+1"), selector


def finance(route):
    route.fulfill(
        json=dict(
            currencies=[
                dict(code="CNY", digits=2, name="人民币"),
                dict(code="USD", digits=2, name="美元"),
            ],
            balances={"CNY": "328134.50", "USD": "19.46"},
            accounts=[
                dict(id="a", name="日常账户", currency="CNY", balance="234.55"),
                dict(
                    id="b",
                    name="旅行账户 · " + "verylongname" * 4,
                    currency="CNY",
                    balance="300.05",
                ),
            ],
            items=[
                dict(
                    id="t",
                    kind="expense",
                    account_name="日常账户",
                    currency="CNY",
                    amount="230.25",
                    category="日常开支",
                    occurred_on="2026-12-21",
                )
            ],
            total=1,
            totals=[dict(kind="expense", currency="CNY", amount="230.25")],
            expense_groups=[dict(category="日常开支", count=1)],
            templates=[
                dict(key="cash", name="现金", kind="cash"),
                dict(key="other", name="其他", kind="other"),
            ],
            today="2026-12-22",
            categories={"income": ["稿费"], "expense": ["日常开支", "饮食"]},
            can_write=True,
        )
    )


@pytest.mark.parametrize("width", [320, 390, 800, 1024, 1440])
def test_journal_and_people(personal, width):
    page = workspace(personal, width)
    shot(page, f"journal-{width}")
    within(
        page,
        [
            "#personal-view",
            ".journal-cover",
            "#personal-navigation",
            ".journal-layout",
            ".personal-daybook",
        ],
    )
    page.click('[data-journal-kind="ai_diary"]')
    page.wait_for_selector('#journal-recent-list[data-mode="ai_diary"] .journal-entry')
    page.click("#personal-prev-month")
    page.click("#personal-current-month")
    page.click('[data-personal-mode="person_note"]')
    page.locator("#library-list .list-item").first.click()
    page.wait_for_selector("#library-detail:not([aria-busy]) .people-profile")
    shot(page, f"people-{width}")
    within(page, ["#library-view", "#library-detail", ".people-hero", ".people-actions"])
    page.click("#personal-entry-add")
    page.wait_for_selector(".people-dialog")
    shot(page, f"people-new-{width}")
    within(page, [".people-dialog", ".people-form", ".people-form-grid"])
    page.keyboard.press("Escape")
    page.click('[data-personal-mode="logs"]')
    page.locator("#library-list .list-item").first.click()
    page.wait_for_selector("#library-detail:not([aria-busy]) .memory-body-reader")
    shot(page, f"reports-{width}")
    within(page, ["#library-view", "#library-detail"])


@pytest.mark.parametrize("width", [320, 390, 800, 1024, 1440])
def test_ledger_and_month_picker(personal, width):
    page = workspace(personal, width)
    page.route("**/ui-api/finance/overview", finance)
    page.click('[data-personal-mode="finance"]')
    page.wait_for_selector(".finance-entry")
    shot(page, f"finance-{width}")
    within(
        page,
        [
            "#finance-view",
            ".finance-toolbar",
            ".finance-balance-grid",
            ".finance-workspace",
            ".finance-account",
            ".finance-entry",
            ".finance-balance",
        ],
    )
    page.click(".finance-month-trigger")
    page.wait_for_selector(".finance-month-option:focus")
    shot(page, f"months-{width}")
    page.keyboard.press("Escape")
    page.wait_for_selector(".finance-month-trigger:focus")
    page.click(".finance-heading-actions .primary-button")
    page.wait_for_selector(".finance-dialog")
    shot(page, f"transaction-{width}")
    within(page, [".finance-dialog", ".finance-form-grid", ".finance-field"])
    category = page.locator(".finance-category-control input")
    category_picker = page.locator(".finance-category-picker")
    category_picker.focus()
    page.keyboard.press("ArrowDown")
    page.wait_for_selector(".finance-menu:visible")
    page.keyboard.press("Enter")
    assert category.input_value() == "日常开支"
    category.fill("临时分类")
    category_picker.focus()
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    assert category.input_value() == "日常开支"
    page.locator(".finance-form-grid .finance-select").first.click()
    page.get_by_role("option", name="账户转账").click()
    shot(page, f"transfer-{width}")
    assert not page.locator(".finance-field").filter(has_text="分类").is_visible()
    page.keyboard.press("Escape")
    page.click(".finance-heading-actions .secondary-button")
    page.wait_for_selector(".finance-templates")
    page.click('[data-template="cash"]')
    assert page.locator('.finance-dialog input[aria-label="账户名称"]').input_value() == "现金"
    shot(page, f"account-{width}")
    page.keyboard.press("Escape")
    page.click(".finance-browse button:nth-child(2)")
    page.wait_for_selector(".finance-browse .finance-select")
    within(page, [".finance-browse", ".finance-browse .finance-field"])


def test_calendar_and_composer(personal):
    page = workspace(personal, 1080, 760)
    page.evaluate("ShirosTheme.setState({style:'neumorphic',mode:'dark'})")
    shot(page, "journal-dark")
    page.route(
        "**/ui-api/diary-calendar",
        lambda route: route.fulfill(
            json={
                "days": {route.request.post_data_json["diary_month"] + "-08": 2},
                "ai_days": {route.request.post_data_json["diary_month"] + "-08": 1},
            }
        ),
    )
    page.click("#personal-prev-month")
    page.wait_for_selector(".has-diary.has-ai-diary")
    page.locator("#personal-calendar button").first.focus()
    page.keyboard.press("ArrowDown")
    assert page.locator(":focus").text_content() == "8"
    page.keyboard.press("Enter")
    page.wait_for_selector("#diary-choice .diary-choice-group")
    shot(page, "calendar-dark")
    page.click("#personal-write-diary")
    page.wait_for_selector(".personal-entry-dialog")
    page.locator(".personal-entry-dialog textarea").fill("合成测试，仅检查取消操作。")
    shot(page, "diary-dark")
    page.click(".personal-entry-dialog .secondary-button")
    assert not page.is_visible(".personal-entry-dialog")
    page.click('[data-personal-mode="person_note"]')
    page.locator("#library-list .list-item").first.click()
    page.click(".people-timeline .people-section-heading button")
    page.wait_for_selector(".people-form-event")
    page.click(".people-form-event .text-button")
    assert page.locator(".people-form .people-section-heading button:focus").count()
    page.click(".people-form .people-section-heading button")
    page.click(".people-form-event select")
    page.wait_for_selector(".folio-menu")
    shot(page, "event-select-dark")
    page.keyboard.press("Escape")
    assert not page.is_visible(".folio-menu")
    assert page.is_visible(".people-form-event")


def test_resize_popover_and_long_account(personal):
    page = workspace(personal, 1280, 720)
    page.route("**/ui-api/finance/overview", finance)
    page.click('[data-personal-mode="finance"]')
    page.wait_for_selector(".finance-entry")
    page.click(".finance-month-trigger")
    page.wait_for_selector(".finance-month-option:focus")
    page.click(".finance-month-trigger")
    page.wait_for_selector(".finance-month-menu", state="hidden")
    page.click(".finance-month-trigger")
    page.wait_for_selector(".finance-month-option:focus")
    page.set_viewport_size(dict(width=320, height=440))
    page.wait_for_function("""() => {
        const box = document.querySelector('.finance-month-menu').getBoundingClientRect();
        return box.width > 0 && box.left >= 0 && box.top >= 0
            && box.bottom <= innerHeight && box.right <= innerWidth;
    }""")
    shot(page, "month-rotated")
    page.keyboard.press("Escape")
    page.click(".finance-toolbar .finance-select")
    page.get_by_role("option", name="旅行账户", exact=False).click()
    page.wait_for_function(
        "() => document.querySelector('.finance-toolbar .finance-select')"
        ".textContent.includes('旅行账户')"
    )
    within(page, ["#finance-view", ".finance-toolbar", ".finance-toolbar .finance-select"])
    shot(page, "long-account")


def test_english_archive_and_long_labels(personal):
    page = workspace(personal, 320, 700)
    page.evaluate("window.ShirosI18n.setLocale('en')")
    page.evaluate("ShirosTheme.setState({style:'studio',mode:'light'})")
    page.wait_for_selector(".journal-entry")
    shot(page, "english-diary")
    within(page, ["#personal-view", "#personal-navigation", ".journal-layout", ".journal-cover"])
    page.click('[data-personal-mode="logs"]')
    page.locator("#library-list .list-item").first.wait_for()
    shot(page, "english-reports")
    within(page, ["#library-view", "#library-browser", "#report-filters"])
    page.locator("#library-list .list-item").first.click()
    page.wait_for_selector("#library-detail .memory-body-reader")
    shot(page, "english-report-detail")
    within(page, ["#library-view", "#library-detail", ".detail-header", ".detail-actions"])
    page.click('[data-personal-mode="finance"]')
    page.wait_for_selector(".finance-entry")
    shot(page, "english-ledger")
    within(page, ["#finance-view", ".finance-toolbar", ".finance-workspace"])
