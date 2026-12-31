"""Edge tests for the Python studio. A fixture supplies synthetic API responses."""

from pathlib import Path

import pytest

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


@pytest.fixture
def page():
    with playwright.sync_playwright() as driver:
        browser = driver.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1120, "height": 680})
        page.set_default_timeout(3000)
        page.route(
            "http://127.0.0.1:8074/",
            lambda route: route.fulfill(
                content_type="text/html; charset=utf-8",
                body=(
                    '<!doctype html><html><body><section id="kb-view">'
                    '<div class="kb-shell-content is-tool"><main class="kb-panel"></main></div>'
                    "</section></body></html>"
                ),
            ),
        )
        page.goto("http://127.0.0.1:8074/")
        for sheet in [
            "app", "design", "desktop-settings", "workspace", "unified-ui",
            "kb", "kb-shell", "kb-library", "kb-reader-modern", "kb-python-studio",
        ]:
            page.add_style_tag(path=str(WEB / f"{sheet}.css"))
        page.add_style_tag(
            content="body {margin:0} #kb-view {display:flex;width:100vw;height:100vh;}"
        )
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        for script in ["i18n", "review-mode-picker", "kb-render", "kb-python"]:
            page.add_script_tag(path=str(WEB / f"{script}.js"))
        page.evaluate(r"""() => {
          const el = (tag, text = '', cls = '') => {
            const n = document.createElement(tag);
            n.className = cls; n.textContent = text; return n;
          };
          const btn = (title, fn, cls='secondary-button') => {
            const n = el('button', title, cls); n.type = 'button'; n.onclick = () => fn(); return n;
          };
          window.calls = [];
          window.messages = [];
          window.state = {title: 'experiment.py', code: '', runs: [{id:'old',title:'old.py'}]};
          const pyInfo = { default_env: 'academic', can_run:true, environments: [
            {id: 'academic', label: '学术环境', version: '3.12',
             available: true, packages: ['scipy']},
          ], templates: [{key:'new', title:'Template', category:'Example', code:'print(4)'}]};
          const api = async (path, data) => {
            calls.push([path, data]);
            if (path === 'python/run') {
              if (window.delay) await new Promise(r => window.resume = r);
              return data.code.includes('1/0') ? {
                env:data.env, status:'error', error:{type:'ZeroDivisionError',line:1,column:1}
              } : {env:data.env, status:'ok', stdout: '42'};
            }
            if (path === 'python/stop') { window.resume(); return {stopped: true}; }
            if (path === 'python/runs' && data.id) {
              return {title:'old.py', code:'x=8', env:'academic', status:'ok', stdout:'old output'};
            }
            if (path === 'kb/search-link-targets') return {items:[{title:'source.py',id:'source'}]};
            if (path === 'files/read-version') {
              const later = data.offset > 0;
              return {revision:later && window.conflict ? 4 : 3,
                filename:'source.py', format:'text',
                text:later ? '\nend=True' : '#'.repeat(65000), offset:data.offset,
                truncated:!later, next_offset:later ? null : 65000, total_chars:65009};
            }
            if (path === 'files/save-text' || path === 'files/create-text') {
              return {id: data.id || 'saved', filename: data.filename,
                revision:(data.expected_revision || 0)+1};
            }
            return {items:state.runs};
          };
          window.ctx = {el, btn, api, pyInfo, pyState:state, notify: text => messages.push(text),
            fillOptions: (sel, options, current) => {
              sel.replaceChildren(...options.map(([key, title]) => new Option(title, key)));
              if (current !== undefined) sel.value = current;
            },
            field: (body, text, type, value) => {
              const label = el('label', '', 'kb-field');
              label.append(el('span', text));
              const inp = el(['select', 'textarea'].includes(type) ? type : 'input');
              if (inp.tagName === 'INPUT') inp.type = type || 'text';
              inp.value = value ?? ''; label.append(inp); body.append(label); return inp;
            },
            dialog: title => {
              const d=el('dialog', '', 'kb-dialog'), form=el('form');
              const header=el('header', '', 'kb-dialog-header');
              const body=el('div', '', 'kb-dialog-body');
              const footer=el('footer', '', 'kb-dialog-footer');
              header.append(el('h2', title), btn('×', () => d.close(), 'kb-icon-btn'));
              d.append(form); form.append(header, body, footer);
              d.onclose = () => d.remove(); document.body.append(d); return {d,form,body,footer};
            }};
          ShirosKBPython.render(document.querySelector('main'), ctx);
        }""")
        yield page
        browser.close()
        assert not errors


def test_dirty_keyboard_save_and_history_detaches_from_file(page):
    source = page.locator(".lean-code-editor")
    source.fill("if True:")
    source.press("Enter")
    assert source.input_value() == "if True:\n    "
    source.press("Shift+Tab")
    assert source.input_value() == "if True:\n"
    source.fill("one\ntwo")
    source.press("Control+a")
    source.press("Tab")
    assert source.input_value() == "    one\n    two"
    source.press("Control+/")
    assert source.input_value() == "    # one\n    # two"
    source.press("Control+/")
    assert page.locator(".py-save-status").inner_text() == "未保存"
    page.once("dialog", lambda dialog: dialog.dismiss())
    page.locator(".py-toolbar").get_by_text("新建").click()
    assert source.input_value() == "    one\n    two"
    source.press("Control+s")
    assert page.locator(".py-save-status").inner_text() == "已保存 · v1"
    page.get_by_role("tab", name="运行历史").click()
    page.locator(".lean-history-row").click()
    assert source.input_value() == "x=8"
    assert page.evaluate("state.file_id") is None
    source.press("Control+s")
    assert page.evaluate("calls.at(-1)[0]") == "files/create-text"
    source.press("Control+Shift+s")
    page.locator("dialog input").fill("my-script")
    page.locator("dialog").get_by_text("保存副本").click()
    assert page.evaluate("calls.at(-1)[0]") == "files/create-text"
    assert page.evaluate("state.title") == "my-script.py"
    assert page.locator(".py-save-status").inner_text() == "已保存 · v1"


def test_complete_revision_then_save_and_refuse_mixed_page_revisions(page):
    def load():
        page.locator(".py-toolbar").get_by_text("打开").click()
        page.locator("dialog").get_by_text("打开", exact=True).click()

    source = page.locator(".lean-code-editor")
    load()
    assert source.input_value().endswith("\nend=True")
    assert page.evaluate("calls.at(-1)[1].revision") == 3
    source.fill("x=10")
    source.press("Control+s")
    assert page.evaluate("calls.at(-1)[0]") == "files/save-text"
    assert page.evaluate("calls.at(-1)[1].expected_revision") == 3
    page.evaluate("window.conflict = true")
    load()
    assert "无法完整读取" in page.locator("dialog").inner_text()
    assert source.input_value() == "x=10"
    assert page.evaluate("state.file_revision") == 4


def test_run_cell_error_navigation_and_stale_output(page):
    source = page.locator(".lean-code-editor")
    source.fill("# %%\nprint(2)\n# %%\n1/0")
    source.press("Control+End")
    source.press("Shift+Enter")
    assert page.evaluate("calls.find(x => x[0]==='python/run')[1].code") == "1/0"
    page.locator(".lean-diag-item").click()
    assert page.evaluate("document.activeElement.selectionStart") == len("# %%\nprint(2)\n# %%\n")
    assert page.locator('.lean-gutter-line[data-severity="error"]').inner_text() == "4"
    source.fill("42")
    assert page.locator(".py-stale").is_visible()
    assert page.locator(".lean-diag-item").is_disabled()
    source.press("Control+Enter")
    assert page.locator(".py-console-out").inner_text() == "42"
    assert page.locator(".py-stale").is_hidden()


def test_options_and_stop_keep_new_edits(page):
    source = page.locator(".lean-code-editor")
    source.fill("print(input())")
    page.locator(".py-env-group").get_by_text("运行参数").click()
    page.locator("dialog textarea").fill("ShirOS")
    page.locator("dialog input[type=number]").fill("30")
    page.locator("dialog input[type=checkbox]").uncheck()
    page.locator("dialog").get_by_text("应用").click()
    page.evaluate("window.delay = true")
    source.press("Control+Enter")
    request = page.evaluate("calls.at(-1)[1]")
    assert request["stdin"] == "ShirOS" and request["timeout_seconds"] == 30
    assert not request["save_record"]
    source.fill("42")
    page.locator(".py-stop").click()
    assert page.evaluate("calls.at(-1)") == ["python/stop", {"run_id": request["run_id"]}]
    assert source.input_value() == "42"
    assert page.locator(".py-stale").is_visible()
    assert page.locator(".py-stop").is_hidden()


def test_narrow_layout_is_scrollable_and_toolbar_fits(page):
    assert page.locator(".lean-code-editor").bounding_box()["height"] > 400
    page.set_viewport_size({"width": 390, "height": 700})
    page.evaluate("document.documentElement.dataset.colorMode='dark'")
    assert page.locator(".py-studio").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    assert page.locator(".lean-code-editor").bounding_box()["height"] > 130
    assert page.locator(".lean-output-box").bounding_box()["height"] > 160
