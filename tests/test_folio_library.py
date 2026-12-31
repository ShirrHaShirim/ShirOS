"""Exercise the folio interface in Edge with synthetic notes, files and a queue."""

from pathlib import Path

pytest_plugins = ["test_library_workbench_ui"]


def test_archive_controls(library_page, tmp_path):
    page = library_page
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    root = Path(__file__).resolve().parents[1]
    shots = tmp_path / "folio-check"
    shots.mkdir(exist_ok=True)
    css = root / "src/shiros/apps/web/folio-library.css"
    assert css.exists() and page.locator('link[href*="folio-library"]').count()

    def shot(label, width=1320):
        page.set_viewport_size({"width": width, "height": 850})
        page.wait_for_timeout(280)
        page.screenshot(path=str(shots / (label + ".png")))
        over = page.evaluate("document.documentElement.scrollWidth - innerWidth")
        assert over < 2, (label, over)

    def nav(view):
        if page.viewport_size["width"] <= 650:
            page.click("#mobile-nav-toggle")
        page.click(f'.nav-item[data-view="{view}"]')
        page.wait_for_selector(f"#{view}-view")

    shot("notes")
    page.locator("#memory-search").press("ArrowDown")
    page.keyboard.press("ArrowRight")
    assert page.locator("#memory-list .list-item").nth(1).evaluate("e=>e===document.activeElement")
    page.keyboard.press("ArrowDown")
    assert page.locator("#memory-list .list-item").nth(2).evaluate("e=>e===document.activeElement")
    shot("notes-mobile", 360)
    page.locator("#memory-list .list-item").first.click()
    page.wait_for_selector("#memory-detail .memory-body-reader")
    shot("reader-mobile", 360)
    shot("reader")
    page.click("#expand-memory")
    page.wait_for_selector("#library-list .list-item")
    shot("archive")
    nav("review")
    page.wait_for_selector(".review-intro button")
    shot("review")
    page.click(".review-intro button")
    page.wait_for_selector("#candidate-edit")
    shot("reviewer")
    shot("reviewer-mobile", 340)
    nav("knowledge")
    shot("maintenance")
    page.click("#knowledge-tab-jobs")
    shot("jobs-mobile", 320)
    page.click("#knowledge-job-filter")
    page.wait_for_selector(".folio-menu")
    shot("jobs-filter", 320)
    page.keyboard.press("Escape")
    page.click(".knowledge-domain-settings summary")
    page.locator(".knowledge-domain-settings").scroll_into_view_if_needed()
    shot("controls-mobile", 360)

    for fn in [
        "Long_title_for_small_screen_layouts" * 3 + ".txt",
        "意大利建筑与巴洛克艺术.md",
        "Archive.py",
    ]:
        assert page.evaluate(
            """async filename => (await fetch('/ui-api/files/create-text', {
            method:'POST',headers:{'X-Shiros-Token':'test-ui-library','Content-Type':'application/json'},
            body:JSON.stringify({filename,content:'test'})
        })).ok""",
            fn,
        )
    nav("files")
    for folder in ["声乐与室内乐", "Reading lists", "Archive collection"]:
        page.click("#files-new-folder")
        field = page.locator(".file-dialog[open] .file-text-input")
        field.fill(folder)
        if folder == "声乐与室内乐":
            shot("dialog-mobile", 360)
        field.press("Enter")
        page.locator("#files-list .folder-open", has_text=folder).first.wait_for()
    shot("files-mobile", 320)
    shot("files")
    page.click("button.files-col-name")
    page.wait_for_selector("button.files-col-name[aria-pressed=true][data-dir=asc]")
    page.keyboard.press("Enter")
    page.wait_for_selector("button.files-col-name[aria-pressed=true][data-dir=desc]")
    assert page.locator("button.files-col-name").evaluate("e=>e===document.activeElement")
    shot("sort")
    page.click("#files-filter-clear")
    page.wait_for_selector("button.files-col-name[aria-pressed=false]")
    page.click(".files-type-picker")
    page.wait_for_selector(".toolbar-picker-menu")
    shot("filter")
    page.locator(".toolbar-picker-menu .review-mode-option", has_text="文档").first.click()
    page.wait_for_selector("#files-list[data-file-type=document]")
    page.click("#files-filter-clear")
    page.wait_for_selector("#files-list[data-file-type=all]")
    page.click("#files-view-grid")
    shot("grid")
    page.locator("#files-search").press("ArrowDown")
    page.keyboard.press("ArrowRight")
    assert page.locator(".folder-row").nth(1).evaluate("e=>e===document.activeElement")
    page.keyboard.press("ArrowDown")
    assert (
        page.locator(".file-row:not(.folder-row)").nth(1).evaluate("e=>e===document.activeElement")
    )
    shot("grid-mobile", 390)
    page.locator(".file-touch-actions").first.click()
    page.wait_for_selector(".file-context-menu")
    shot("menu-mobile", 390)
    page.keyboard.press("Escape")
    page.locator("#files-list .folder-open", has_text="Long_title").first.click()
    page.wait_for_selector(".file-preview-dialog .file-preview-body")
    shot("preview-small", 320)
    assert page.locator(".file-preview-dialog").evaluate("n => n.scrollWidth<=n.clientWidth+1")
    page.keyboard.press("Escape")
    page.click("#files-tools-toggle")
    shot("tools", 390)
    page.keyboard.press("Escape")
    page.evaluate("ShirosTheme.setState({mode:'dark'})")
    shot("dark-grid", 1280)
    assert (
        page.locator(".folder-row .folder-open").first.evaluate("e=>getComputedStyle(e).color")
        == "rgb(32, 35, 44)"
    )
    nav("memory")
    shot("dark-memory", 1280)
    assert not errors


def test_archive_breakpoints(library_page, tmp_path):
    import json

    root = tmp_path / "folio-check"
    root.mkdir(exist_ok=True)
    page = library_page
    problems = {}
    for view, nodes in [
        ("memory", [".memory-toolbar", ".heading-actions", ".searchbox", "#memory-list"]),
        (
            "files",
            [
                ".files-toolbar",
                ".files-library-bar",
                ".files-filter-controls",
                ".files-view-switch",
                "#files-list",
            ],
        ),
        (
            "knowledge",
            [
                ".knowledge-hero",
                ".knowledge-stats",
                ".knowledge-workspace",
                ".knowledge-main",
                ".knowledge-tabs",
            ],
        ),
        ("review", [".review-layout", "#review-list"]),
    ]:
        page.set_viewport_size({"width": 1300, "height": 800})
        page.click(f'.nav-item[data-view="{view}"]')
        page.wait_for_selector(f"#{view}-view")
        for width, height in [
            (320, 568),
            (390, 667),
            (600, 620),
            (652, 740),
            (701, 760),
            (768, 780),
            (860, 820),
            (990, 700),
            (1024, 660),
            (1280, 720),
        ]:
            page.set_viewport_size({"width": width, "height": height})
            page.wait_for_timeout(175)
            found = page.locator(f"#{view}-view").evaluate(
                """(view, nodes) => {
                let found = [];
                for(const sel of nodes) {
                    let el = view.querySelector(sel);
                    const rect = el.getBoundingClientRect();
                    if (rect.width < 1 || rect.height < 20
                        || rect.right > innerWidth+1 || rect.left < -1
                        || (el.scrollWidth > el.clientWidth+2
                            && getComputedStyle(el).overflowX !== 'auto')
                        || (sel.endsWith('-list') && rect.height < 85))
                      found.push([sel, Math.round(rect.left), Math.round(rect.right),
                                  Math.round(rect.height), el.scrollWidth-el.clientWidth]);
                }
                return found;
            }""",
                nodes,
            )
            if found:
                problems[f"{view}-{width}"] = found
                page.screenshot(path=str(root / f"overflow-{view}-{width}.png"))
    (root / "matrix.json").write_text(json.dumps(problems))
    assert not problems
