"""Library navigation in a real browser, with an isolated synthetic owner."""

import socket
import time
from threading import Thread

import pytest
import uvicorn
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench

pw = pytest.importorskip("playwright.sync_api")


@pytest.fixture
def library_page(db_engine, tmp_path, monkeypatch):
    workflow, scope = setup(db_engine, tmp_path)
    # Keep the last synthetic record in the manual queue regardless of local defaults.
    monkeypatch.setattr("shiros.review_workflow.approve_new_candidate", lambda *a, **kw: None)
    for i in range(4):
        preview = workflow.preview_text(scope, f"Sample {i}.md", f"Reading note number {i}")
        candidate = workflow.stage(scope, preview.id)
        if i < 3:
            workflow.approve(scope, candidate.id)
    monkeypatch.chdir(tmp_path)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        app = create_workbench(db_engine, workflow.identity, scope, port, token="test-ui-library")
        server = uvicorn.Server(uvicorn.Config(app, log_level="warning", lifespan="off"))
        worker = Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        worker.start()
        try:
            for _ in range(100):
                if server.started:
                    break
                time.sleep(0.05)
            assert server.started
            with pw.sync_playwright() as playwright:
                browser = playwright.chromium.launch(channel="msedge", headless=True)
                page = browser.new_page(viewport={"width": 390, "height": 820})
                page.set_default_timeout(8000)
                try:
                    page.goto(f"http://127.0.0.1:{port}/?view=memory#token=test-ui-library")
                    page.wait_for_selector("#memory-list .list-item")
                    yield page
                finally:
                    browser.close()
        finally:
            server.should_exit = True
            worker.join(8)


def test_library_mobile_reader_queue_and_file_controls(library_page):
    page = library_page
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))

    def nav(view):
        page.click("#mobile-nav-toggle")
        page.click(f'.nav-item[data-view="{view}"]')
        page.wait_for_selector(f"#{view}-view")

    page.click("#expand-memory")
    first = page.locator("#library-list .list-item").first
    first.wait_for()
    assert not page.locator("#library-detail").is_visible()
    page.locator("#library-search").press("ArrowDown")
    assert first.evaluate("el=>el===document.activeElement")
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    page.wait_for_selector("#library-detail .memory-body-reader")
    assert not first.is_visible()
    page.click("#library-list-return")
    assert (
        page.locator("#library-list .list-item").nth(1).evaluate("el=>el===document.activeElement")
    )
    page.click('[data-library-mode="conversations"]')
    page.wait_for_selector("#library-list .empty-list")
    assert not page.locator("#library-detail").is_visible()
    assert not page.locator("#library-page").is_visible()

    nav("review")
    page.locator("#review-list .list-item").first.click()
    page.wait_for_selector("#candidate-edit")
    assert not page.locator("#review-list").is_visible()
    page.fill("#candidate-edit", "unsaved changes")
    page.once("dialog", lambda dialog: dialog.dismiss())
    page.click("#review-list-return")
    assert page.locator("#candidate-edit").input_value() == "unsaved changes"
    page.once("dialog", lambda dialog: dialog.accept())
    page.click("#review-list-return")
    assert page.locator("#review-list").is_visible()

    assert page.evaluate("""async () => (await fetch('/ui-api/files/create-text', {
        method:'POST',headers:{'X-Shiros-Token':'test-ui-library','Content-Type':'application/json'},
        body:JSON.stringify({filename:'Long title for small screen layouts.txt',content:'test'})
    })).ok""")
    nav("files")
    trigger = page.locator("#files-list .file-touch-actions").first
    trigger.wait_for()
    page.set_viewport_size({"width": 320, "height": 760})
    page.wait_for_timeout(150)
    assert page.locator("#files-list .file-primary").first.evaluate(
        "e=>e.scrollWidth<=e.clientWidth+1"
    )
    trigger.click()
    page.wait_for_selector(".file-context-menu")
    page.keyboard.press("Escape")
    assert trigger.evaluate("el=>el===document.activeElement")

    nav("knowledge")
    page.click(".knowledge-main .library-jump")
    assert page.locator(".knowledge-sidebar .library-jump").evaluate(
        "el=>el===document.activeElement"
    )
    page.click(".knowledge-sidebar .library-jump")
    assert page.locator(".knowledge-tabs [aria-selected=true]").evaluate(
        "el=>el===document.activeElement"
    )
    assert not errors


@pytest.mark.parametrize("width", [390, 1366])
@pytest.mark.parametrize(
    ("workspace", "filename"), [("Python", "sample.py"), ("Lean", "Proof.lean")]
)
def test_preview_to_code_workspace(library_page, width, workspace, filename):
    page = library_page
    page.set_viewport_size({"width": width, "height": 820})
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    comment = "--" if workspace == "Lean" else "#"
    source = comment + (" abc" * 16500) + "\n" + comment + " 最后一行\n"
    file_id = page.evaluate(
        """async ([filename, content]) => {
        const post = async (action, data) => {
            const response = await fetch('/ui-api/files/'+action, {
                method:'POST',
                headers:{'X-Shiros-Token':'test-ui-library','Content-Type':'application/json'},
                body:JSON.stringify(data)
            });
            if (!response.ok) throw Error(await response.text());
            return response.json();
        };
        const {id} = await post('create-text', {filename,content:'original'});
        await post('save-text', {id, filename, content, expected_revision:1});
        return id;
    }""",
        [filename, source],
    )
    if width < 600:
        page.click("#mobile-nav-toggle")
    page.click('.nav-item[data-view="files"]')
    trigger = page.locator("#files-list .folder-open", has_text=filename)
    preview = page.locator(".file-preview-dialog[open]")
    action = preview.locator(".file-preview-controls button", has_text=workspace + " 工作台")

    # Even a 200 response must not expose partial source in an editor.
    page.route("**/ui-api/files/read", lambda route: route.fulfill(status=200, body="partial"))
    trigger.click()
    preview.get_by_text("源码读取不完整", exact=False).wait_for()
    assert not action.count()
    page.keyboard.press("Escape")
    preview.wait_for(state="hidden")
    page.unroute("**/ui-api/files/read")

    trigger.click()
    action.wait_for()
    box = action.bounding_box()
    assert box and 0 <= box["x"] and box["x"] + box["width"] <= width
    assert page.evaluate("ShirosWorkspaceAssets.needed('kb')")
    # Seed an unsaved draft as soon as the real modules load, then exercise
    # their actual confirmation and file binding on both attempts.
    page.evaluate(
        """workspace => {
        const load = ShirosWorkspaceAssets.load;
        ShirosWorkspaceAssets.load = async view => {
            await load(view);
            if (view !== 'kb' || window.previewTestReady) return;
            window.previewTestReady = true;
            const editor = window['ShirosKB' + workspace];
            const guard = editor.allowReplace;
            editor.allowReplace = state => {
                if (!window.previewTestState) {
                    window.previewTestState = state;
                    Object.assign(state, {dirty: true, savedCode: '', code: 'unsaved draft'});
                }
                return guard(state);
            };
        };
    }""",
        workspace,
    )
    page.once("dialog", lambda dialog: dialog.dismiss())
    action.click()
    preview.locator(".file-preview-body[aria-busy]").wait_for(state="detached")
    assert preview.is_visible()
    assert page.evaluate("previewTestState.code") == "unsaved draft"
    page.once("dialog", lambda dialog: dialog.accept())
    action.click()
    preview.wait_for(state="hidden")
    editor = page.locator("#kb-view .lean-code-editor").first
    editor.wait_for()
    assert editor.input_value() == source
    assert page.evaluate("[previewTestState.file_id, previewTestState.file_revision]") == [
        file_id,
        2,
    ]
    assert not errors


def test_folder_name_ime_and_submit_once(library_page):
    page = library_page
    page.click("#mobile-nav-toggle")
    page.click('.nav-item[data-view="files"]')
    page.click("#files-new-folder")
    field = page.locator(".file-dialog[open] .file-text-input")
    field.fill("示例")
    submitted = []
    page.on("request", lambda r: submitted.append(r) if r.url.endswith("/folder-create") else None)
    field.evaluate("""field => {
        for (const opts of [{isComposing:true}, {keyCode:229}, {repeat:true}])
            field.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', ...opts}));
    }""")
    assert field.is_editable()
    field.evaluate("""field => {
        for (let i=0; i<2; i++)
            field.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}));
    }""")
    page.locator("#files-list .folder-open", has_text="示例").wait_for()
    assert len(submitted) == 1
