"""Headless Edge interactions for Lean Studio. The workspace fixture mocks HTTP."""

from test_lean_workbench_ui import page as page  # Reuse the existing DOM harness.


def install(page):
    page.evaluate("""() => {
      if (!crypto.randomUUID) crypto.randomUUID = () => 'd0de7d31-9857-4751-a745-51dc21ac38e2';
      const original = context.api;
      context.field = (parent, text, type='text') => {
        const label = document.createElement('label');
        label.textContent = text;
        const input = document.createElement(['textarea','select'].includes(type) ? type : 'input');
        if (input.tagName === 'INPUT') input.type = type;
        label.append(input);
        parent.append(label);
        return input;
      };
      window.calls = [];
      context.api = async (route, payload) => {
        calls.push([route, payload]);
        if (route === 'lean/studio') return {
          action:payload.action, status:'ran', exit_code:0, stdout:'42',
          modules:['Library','Main'], diagnostics:[],
          axioms:{demo:['basis']}, has_custom_axioms:true,
        };
        if (route === 'files/create-text')
          return {filename:payload.filename, id:'source', revision:1};
        if (route === 'files/save-text')
          return {filename:payload.filename, id:'source', revision:2};
        if (route === 'kb/search-link-targets') return {items:[{id:'f',title:'Code.lean'}]};
        if (route === 'files/read-version') return payload.offset
          ? {filename:'Code.lean', revision:9, text:'β', offset:1, truncated:false, total_chars:2}
          : {filename:'Code.lean', revision:9, text:'α', offset:0, truncated:true,
             next_offset:1, total_chars:2};
        return original(route, payload);
      };
      ShirosKBLean.render(document.querySelector('main'), context);
    }""")


def test_create_project_switch_source_run_confirmation_save_revision(page):
    install(page)
    page.get_by_role("button", name="新建", exact=True).click()
    page.get_by_text("多文件工程", exact=True).click()
    assert page.locator(".lean-code-editor").input_value().startswith("import Library")
    page.get_by_text("Library.lean", exact=True).click()
    page.locator(".lean-code-editor").fill("def value : Nat := 42")
    page.get_by_text("Main.lean · 入口", exact=True).click()
    page.get_by_role("button", name="运行 main", exact=True).click()
    assert "本机" in page.locator("dialog[open]").inner_text()
    assert page.evaluate("calls.length") == 0
    page.get_by_role("button", name="确认在本机运行").click()
    page.locator(".ls-output:visible").wait_for()
    assert page.locator(".ls-output:visible").inner_text() == "42"
    assert page.evaluate("calls[0][1].confirm_local_execution")
    assert page.evaluate("calls[0][1].sources.Library") == "def value : Nat := 42"
    assert "自定义公理" in page.locator(".lean-output-body").inner_text()
    page.get_by_role("button", name="保存", exact=True).click()
    assert page.evaluate("JSON.parse(calls[1][1].content).entry") == "Main"
    page.locator(".lean-code-editor").fill("def x := 1")
    assert not page.locator(".lean-status-banner").count()
    page.locator(".lean-code-editor").press("Control+s")
    assert page.evaluate("calls[2][1].expected_revision") == 1
    assert page.evaluate("state.dirty") is False


def test_read_all_pages_and_insert_axiom(page):
    install(page)
    page.get_by_role("button", name="打开", exact=True).click()
    page.locator("dialog[open] button[type=submit]").click()
    assert page.locator(".lean-code-editor").input_value() == "αβ"
    assert page.evaluate("calls.at(-1)[1].revision") == 9
    page.get_by_role("button", name="＋ 声明", exact=True).click()
    page.locator("dialog[open] button[type=submit]").click()
    assert "axiom relSymm" in page.locator(".lean-code-editor").input_value()
    assert page.evaluate("state.dirty")
    page.get_by_role("tab", name="大纲").click()
    assert page.locator(".ls-symbol").count() == 1


def test_reject_draft_loss_and_detach_unsaved_proof(page):
    install(page)
    page.get_by_role("button", name="从学术载入", exact=True).click()
    page.get_by_role("button", name="载入条目", exact=True).click()
    page.locator(".lean-code-editor").fill("theorem edit : True := trivial")
    page.locator(".lean-code-editor").press("Control+Enter")
    page.locator(".lean-status-banner").wait_for()
    assert page.evaluate("payloads[0].kb_entry_id") is None
    page.on("dialog", lambda dialog: dialog.dismiss())
    page.get_by_role("button", name="新建", exact=True).click()
    page.get_by_text("空白文件", exact=True).click()
    assert page.locator(".lean-code-editor").input_value() == "theorem edit : True := trivial"


def test_tab_multiline_indents_and_native_undo_redo(page):
    editor = page.locator(".lean-code-editor")
    source = "def a := 1\n  -- 注释\n\ndef b := 2\n"
    indented = "  def a := 1\n    -- 注释\n  \n  def b := 2\n"
    editor.fill(source)
    editor.press("Control+a")
    editor.press("Tab")
    assert editor.input_value() == indented
    assert page.evaluate("state.code") == indented
    editor.press("Control+z")
    assert editor.input_value() == source
    assert page.evaluate("state.code") == source
    editor.press("Control+y")
    assert editor.input_value() == indented
    editor.press("Control+a")
    editor.press("Shift+Tab")
    assert editor.input_value() == source
    editor.press("Control+z")
    assert editor.input_value() == indented
    editor.press("Control+z")
    assert editor.input_value() == source


def test_tab_line_boundaries_and_unicode_only_at_collapsed_caret(page):
    editor = page.locator(".lean-code-editor")
    editor.fill("\\to rest\nnext")
    editor.evaluate("e=>e.setSelectionRange(3,9,'backward')")
    editor.press("Tab")
    assert editor.input_value() == "  \\to rest\nnext"
    assert editor.evaluate("e=>e.selectionDirection") == "backward"
    editor.press("Shift+Tab")
    assert editor.input_value() == "\\to rest\nnext"
    editor.evaluate("e=>e.setSelectionRange(3,3)")
    editor.press("Tab")
    assert editor.input_value() == "→ rest\nnext"
    editor.press("Control+z")
    assert editor.input_value() == "\\to rest\nnext"
    editor.fill("\\forall")
    editor.press("End")
    editor.press("Space")
    assert editor.input_value() == "\\forall "
    editor.fill("  def x := 1")
    editor.press("End")
    editor.press("Shift+Tab")
    assert editor.input_value() == "def x := 1"
    editor.press("Control+z")
    assert editor.input_value() == "  def x := 1"


def test_escape_tab_leaves_editor_and_ime_keeps_its_keys(page):
    editor = page.locator(".lean-code-editor")
    editor.fill("\\to")
    editor.press("End")
    assert editor.evaluate("""e => {
      const key = options => e.dispatchEvent(new KeyboardEvent("keydown",
        {bubbles:true, cancelable:true, key:"Tab", ...options}));
      e.dispatchEvent(new CompositionEvent("compositionstart", {data:"字"}));
      const native = key({}) && key({key:"Enter",ctrlKey:true});
      e.dispatchEvent(new CompositionEvent("compositionend", {data:"字"}));
      return native && key({isComposing:true}) && key({keyCode:229}) && key({ctrlKey:true});
    }""")
    assert editor.input_value() == "\\to" and not page.evaluate("payloads.length")
    editor.press("Escape")
    page.keyboard.press("Tab")
    assert not editor.evaluate("e=>document.activeElement===e")
    assert editor.input_value() == "\\to"
    editor.focus()
    editor.press("Escape")
    page.keyboard.press("Shift+Tab")
    assert not editor.evaluate("e=>document.activeElement===e")
    editor.focus()
    editor.press("End")
    editor.press("Tab")
    assert editor.input_value() == "→"
