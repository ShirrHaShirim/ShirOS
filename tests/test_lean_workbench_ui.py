"""Browser regression for workspace switching (optional local Playwright)."""

from pathlib import Path

import pytest

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


@pytest.fixture
def page():
    with playwright.sync_playwright() as driver:
        browser = driver.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page()
        page.set_content('<span id="version"></span><main id="workbench"></main>')
        page.evaluate("""() => {
          window.ShirosI18n = {message: text => text, register() {},
            text: (node, text) => {node.textContent = text;}};
        }""")
        page.add_script_tag(path=str(WEB / "kb-lean.js"))
        page.evaluate("""() => {
          const el = (tag, text = '', cls = '') => {
            const node = document.createElement(tag);
            node.textContent = text; node.className = cls; return node;
          };
          const btn = (text, click, cls) => {
            const node = el('button', text, cls); node.type = 'button';
            node.onclick = click; return node;
          };
          window.payloads = [];
          window.state = {code: 'theorem demo : 1 + 1 = 2 := by rfl',
            title: 'Demo.lean', workspace: 'standalone', runs: [], infoTab: 'diag'};
          const version = v => ({available: true, toolchain: `Lean (version ${v})`});
          window.info = {available: true, toolchain: 'Lean (version 4.36.0)',
            workspaces: ['standalone', 'rh-compact', 'missing'], templates: [],
            workspace_details: {standalone: version('4.36.0'),
              'rh-compact': version('4.35.0'),
              missing: {available: false, required_toolchain: 'leanprover/lean4:v0.0.0'}}};
          window.context = {el, btn, leanState: state, leanInfo: info, leanLabels: {},
            notify() {}, kbEntries: [{id: 'entry', title: 'RH', has_lean_code: true}],
            onWorkspaceChanged: workspace => {
              document.querySelector('#version').textContent =
                ShirosKBLean.workspaceStatus(info, workspace).label;
            },
            fillOptions: (select, options, selected) => {
              select.replaceChildren(...options.map(([value, text]) => {
                const opt = el('option', text); opt.value = value; return opt;
              })); select.value = selected;
            },
            field: (body, text, type) => {
              const label = el('label', text), input = el(type);
              label.append(input); body.append(label); return input;
            },
            dialog: title => {
              const d = el('dialog'), form = el('form'), body = el('div'), footer = el('div');
              d.append(el('h2', title), form); form.append(body, footer);
              document.body.append(d); return {d, form, body, footer};
            },
            api: async (route, payload) => {
              if (route === 'kb/entry-detail') return {
                entry: {id: 'entry', title: 'RH', lean_code: 'import New.Main'},
                project: {lean_workspace: 'rh-compact'}, lean_runs: []};
              if (route === 'lean/verify') {
                payloads.push(payload);
                return {status: 'verified', workspace: payload.workspace,
                  toolchain: info.workspace_details[payload.workspace].toolchain,
                  diagnostics: [], axioms: {demo: []}};
              }
              return {items: []};
            }};
          ShirosKBLean.render(document.querySelector('main'), context);
        }""")
        yield page
        browser.close()


def test_switch_updates_version_retains_source_and_uses_selected_workspace(page):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    source = page.locator("textarea").input_value()
    select = page.get_by_role("combobox", name="选择 Lean 工程环境")
    assert page.locator("#version").inner_text() == "Lean 4.36.0"
    select.select_option("rh-compact")
    assert page.locator("#version").inner_text() == "Lean 4.35.0"
    assert page.locator("textarea").input_value() == source
    page.get_by_role("button", name="▶ 运行验证 (Ctrl+Enter)", exact=True).click()
    page.locator('.lean-status-banner[data-status="verified"]').wait_for()
    assert page.evaluate("payloads[0].workspace") == "rh-compact"
    assert "4.35.0" in page.locator(".lean-status-banner").inner_text()
    select.select_option("standalone")
    assert page.locator("#version").inner_text() == "Lean 4.36.0"
    assert page.locator(".lean-status-banner").count() == 0
    assert not errors


def test_missing_toolchain_never_falls_back_or_runs_with_keyboard(page):
    page.get_by_role("combobox").select_option("missing")
    assert "v0.0.0" in page.locator("#version").inner_text()
    assert page.get_by_role("button", name="▶ 运行验证 (Ctrl+Enter)", exact=True).is_disabled()
    page.locator("textarea").press("Control+Enter")
    assert page.evaluate("payloads.length") == 0


def test_loading_a_kb_entry_automatically_selects_its_project(page):
    page.get_by_role("button", name="从学术载入", exact=True).click()
    page.get_by_role("button", name="载入条目", exact=True).click()
    assert page.get_by_role("combobox", name="选择 Lean 工程环境").input_value() == "rh-compact"
    assert page.locator("#version").inner_text() == "Lean 4.35.0"
    assert page.locator("textarea").input_value() == "import New.Main"
