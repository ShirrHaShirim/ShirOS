"""Edge regression tests for cell navigation, run snapshots and offline reports.

The local studio fixture uses synthetic APIs. One test connects its run action
to the project Python runner with an explicit allowlist. No database is touched.
"""

import pytest
from test_python_studio_ui import WEB
from test_python_studio_ui import page as page


@pytest.fixture
def lab(page):  # noqa: F811
    page.add_style_tag(path=str(WEB / "python-lab.css"))
    return page


def test_markers_quoted_text_keyboard_and_confirmed_prefix(lab):
    editor = lab.locator(".lean-code-editor")
    preamble = 's = """text\n# %% literal\n"""\n'
    cells = "# %% Alpha\nx=6\n# %% Beta\nprint(x*7)\n"
    editor.fill(preamble + cells + "# %% Delta\nother()")
    menu = lab.locator(".py-cell-nav")
    assert menu.locator("option").count() == 4
    menu.select_option("3")
    assert lab.evaluate("calls.length") == 0
    assert editor.evaluate("e => e.selectionStart") == len(preamble + cells.split("print")[0])
    editor.press("Alt+PageUp")
    assert menu.input_value() == "2"
    editor.press("Alt+PageDown")
    assert menu.input_value() == "3"
    prompts = []

    def cancel(dialog):
        prompts.append(dialog.message)
        dialog.dismiss()

    lab.once("dialog", cancel)
    lab.locator(".py-through").click()
    assert len(prompts) == 1 and "1 至 7" in prompts[0]
    assert lab.evaluate("calls.length") == 0
    lab.once("dialog", lambda d: d.accept())
    editor.press("Control+Shift+Enter")
    assert lab.evaluate("calls.filter(x => x[0] === 'python/run').length") == 1
    assert lab.evaluate("calls[0][1].code") == preamble + cells
    assert "合并输出" in lab.locator(".lean-output-body").inner_text()
    editor.press("Shift+Enter")
    assert lab.evaluate("calls.filter(x => x[0] === 'python/run').at(-1)[1].code") == "print(x*7)\n"
    assert lab.locator(".py-stale").is_hidden()
    lab.get_by_role("tab", name="单元记录").click()
    assert lab.locator(".py-run-card").count() == 2
    assert "Beta" in lab.locator(".py-run-card").first.inner_text()
    editor.fill(preamble + cells.replace("x=6", "x=9") + "# %% Delta\nother()")
    assert lab.locator(".py-run-card").first.locator(".py-stale").is_hidden()
    assert lab.locator(".py-run-card").last.locator(".py-stale").is_visible()
    lab.get_by_text("查看输出", exact=True).click()
    assert "x=9" in editor.input_value()
    assert lab.locator(".py-stale").is_hidden()
    assert lab.evaluate("calls.filter(x => x[0] === 'python/run').length") == 2


def test_no_history_and_changed_stdin_mark_results_stale(lab):
    editor = lab.locator(".lean-code-editor")
    editor.fill("print(input())")
    lab.get_by_text("运行参数", exact=True).click()
    lab.locator("dialog textarea").fill("first")
    lab.locator("dialog input[type=checkbox]").uncheck()
    lab.get_by_text("应用", exact=True).click()
    editor.press("Control+Enter")
    assert not lab.evaluate("calls[0][1].save_record")
    assert lab.locator(".py-stale").is_hidden()
    lab.get_by_text("运行参数", exact=True).click()
    lab.locator("dialog textarea").fill("second")
    lab.get_by_text("应用", exact=True).click()
    assert lab.locator(".py-stale").is_visible()
    lab.get_by_role("tab", name="单元记录").click()
    assert not lab.locator(".py-run-card").count()
    assert lab.evaluate("state.cellRuns.length") == 0


def test_cell_output_and_offline_report_use_the_run_snapshot(lab):
    lab.evaluate(r"""() => {
      ctx.api = async (path, data) => {
        if (path !== 'python/run') return {items:[]};
        return {status:'ok', env:data.env, duration_ms:6, used_stdin:true,
          stdout:'<script>window.unwanted=true;</script>',
          rich_outputs:[
            {kind:'table',headers:['A','B'],rows:[['one','two']]},
            {kind:'latex',latex:'x^{2}',title:'Power'}
          ], images:[{filename:'sample.png',mime:'image/png',data_b64:
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUB' +
            'AScY42YAAAAASUVORK5CYII='}]};
      };
      window.state.stdin = 'private-value-not-echoed';
      ShirosKBPython.render(document.querySelector('main'), ctx);
    }""")
    editor = lab.locator(".lean-code-editor")
    editor.fill("# %% Demo\nprint('snapshot')")
    editor.press("Control+End")
    editor.press("Shift+Enter")
    editor.fill("unexecuted_change()")
    lab.get_by_role("tab", name="单元记录").click()
    assert lab.locator(".py-run-card .py-stale").is_visible()
    assert lab.locator(".py-result-table td").first.inner_text() == "one"
    assert lab.locator(".py-run-card .py-latex-box").is_visible()
    assert lab.locator(".py-run-card img").count() == 1
    with lab.expect_download() as saved:
        lab.get_by_text("导出记录", exact=True).click()
    assert saved.value.suggested_filename.endswith("-report.html")
    html = saved.value.path().read_text(encoding="utf-8")
    assert "private-value-not-echoed" not in html
    assert "snapshot" in html and "unexecuted_change" not in html
    assert "data:image/png;base64," in html and "blob:" not in html
    assert "x^{2}" in html and ">one</td>" in html
    assert "<script>" not in html and "&lt;script&gt;" in html
    assert "default-src 'none'" in html
    lab.get_by_text("清除单元记录", exact=True).click()
    assert lab.locator(".py-run-card").count() == 0


def test_cell_toolbar_and_output_fit_mobile(lab):
    editor = lab.locator(".lean-code-editor")
    editor.fill("# %% " + "单元" * 120 + "\nprint('result')")
    editor.press("Control+End")
    editor.press("Shift+Enter")
    lab.get_by_role("tab", name="单元记录").click()
    for width in (320, 390, 710, 1120):
        lab.set_viewport_size({"width": width, "height": 720})
        assert lab.locator(".py-studio").evaluate("e => e.scrollWidth <= e.clientWidth+1")
        assert lab.locator(".py-cell-toolbar").evaluate("e => e.scrollWidth <= e.clientWidth+1")
        assert lab.locator(".lean-output-body").evaluate("e => e.scrollWidth <= e.clientWidth+1")
        assert editor.bounding_box()["height"] > 112


def test_real_python_prefix_shares_variables_only_in_the_same_run(lab):
    from shiros.python_runner import discover_python, run_python_code

    env = discover_python()["default_env"]
    prefix = "# %% Data\nvalue=7*6\n# %% Report\n"
    use_value = "print(value)\ndisplay_table(['value'],[[value]])\ndisplay_latex('x=42')\n"
    executed = []

    def run(code):
        assert code in {use_value, prefix + use_value}
        executed.append(code)
        return run_python_code(code, env_name=env)

    lab.expose_function("localRun", run)
    lab.evaluate(
        """id => {
      state.env = ctx.pyInfo.default_env = ctx.pyInfo.environments[0].id = id;
      ctx.api = async (path, data) => path === 'python/run' ? localRun(data.code) : {items:[]};
      ShirosKBPython.render(document.querySelector('main'), ctx);
    }""",
        env,
    )
    editor = lab.locator(".lean-code-editor")
    editor.fill(prefix + use_value + "# %% Stop\nraise ValueError()")
    lab.locator(".py-cell-nav").select_option("2")
    lab.once("dialog", lambda d: d.accept())
    lab.locator(".py-through").click()
    lab.locator(".py-result-table td").wait_for(timeout=15000)
    assert lab.locator(".py-result-table td").inner_text() == "42"
    assert lab.locator(".py-console-out").inner_text().strip() == "42"
    assert lab.locator(".py-latex-box").is_visible()
    editor.press("Shift+Enter")
    diagnostic = lab.locator(".lean-diag-item")
    diagnostic.wait_for(timeout=15000)
    assert "NameError" in diagnostic.inner_text()
    assert "Ln 4" in diagnostic.inner_text()
    assert executed == [prefix + use_value, use_value]
