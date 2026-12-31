"""Exercise the Lean infoview against the editor fixture. No production database."""

import threading

import pytest
from test_lean_studio_ui import install
from test_lean_workbench_ui import WEB
from test_lean_workbench_ui import page as page

from shiros import lean_studio, lean_verifier


@pytest.fixture
def research(page):
    page.set_default_timeout(3600)
    page.add_style_tag(path=str(WEB / "kb.css"))
    page.add_style_tag(path=str(WEB / "kb-lean-studio.css"))
    page.add_style_tag(path=str(WEB / "lean-research.css"))
    page.add_script_tag(path=str(WEB / "lean-research.js"))
    install(page)
    yield page


def outline(page, section):
    page.get_by_role("tab", name="大纲").click()
    page.locator(".lr-controls").get_by_role("button", name=section).click()


def test_definition_imports_and_unsaved_source_survive_roundtrip(research):
    p = research
    editor = p.locator(".lean-code-editor")
    p.get_by_role("button", name="新建", exact=True).click()
    p.get_by_text("多文件工程", exact=True).click()
    source = "public import Library\n#check Library.twice\n"
    editor.fill(source)
    editor.evaluate("e => e.setSelectionRange(31,31)")
    editor.press("F12")
    assert editor.get_attribute("aria-label") == "Library.lean 源码"
    assert "def twice" in editor.evaluate("e=>e.value.slice(e.selectionStart,e.selectionEnd)")
    p.get_by_role("button", name="返回上处").click()
    assert editor.input_value() == source and p.evaluate("state.dirty")
    outline(p, "依赖")
    p.get_by_role("button", name="→ Library.lean").click()
    assert editor.get_attribute("aria-label") == "Library.lean 源码"
    p.locator(".lr-module").filter(has_text="被导入").get_by_text("Main", exact=True).click()
    assert editor.input_value() == source
    assert not p.evaluate("calls.length")


def test_outline_nested_comments_qualified_names_and_real_audit_separate(research):
    p = research
    editor = p.locator(".lean-code-editor")
    editor.fill(
        "/- /- def ghost := 0 -/\ntheorem ghost := by sorry\n-/\n"
        'def msg := "admit sorry"\n-- axiom falseTag : False\n'
        "namespace 世界\nsection\n@[simp] theorem 定理 : True := by sorry\n"
        "end\nend 世界\ndef sorryExtra := 0\nexample : True := by admit"
    )
    p.evaluate("state.lastResult = {status:'sorry',has_sorry:true,axioms:{定理:['sorryAx']}}")
    editor.press("Control+Shift+o")
    field = p.get_by_role("searchbox", name="查找工程符号")
    field.fill("世界.定理")
    assert p.locator(".lr-symbol").count() == 1
    field.fill("ghost")
    assert p.locator(".lr-symbol").count() == 0
    outline(p, "缺口")
    assert p.locator(".lr-symbol").count() == 2
    assert "sorryAx" in p.locator(".lr-module").inner_text()
    editor.fill("theorem clear : True := trivial")
    p.get_by_text("当前草稿尚无验证结果。", exact=False).wait_for()
    assert not p.locator(".lr-symbol").count()
    assert "sorryAx" not in p.locator(".lr-panel").inner_text()


def test_goals_in_lake_are_unsaved_and_stale_probes_disappear(research):
    p = research
    p.get_by_role("combobox", name="选择 Lean 工程环境").select_option("rh-compact")
    p.evaluate("""() => {
      window.context.api = (route,payload,signal) => new Promise(resolve => {
        calls.push([route,payload]);
        window.finish = () => resolve({status:'verified',diagnostics:[
          {line:2,severity:'information',kind:'trace',message:'old result'}
        ]});
      });
      ShirosKBLean.render(document.querySelector('main'),context);
    }""")
    editor = p.locator(".lean-code-editor")
    editor.fill("theorem ex : True := by\n  trivial")
    editor.press("End")
    outline(p, "目标")
    p.get_by_role("button", name="查看行前目标").click()
    path, payload = p.evaluate("calls[0]")
    assert path == "lean/verify" and payload["workspace"] == "rh-compact"
    assert payload["save_record"] is False and "kb_entry_id" not in payload
    assert payload["code"].splitlines()[1] == "  trace_state"
    editor.fill("theorem replacement : True := trivial")
    p.evaluate("window.finish()")
    p.get_by_text("第 1 行", exact=True).wait_for()
    assert "old result" not in p.locator(".lr-panel").inner_text()
    assert p.evaluate("state.lastResult == null && state.dirty")


def test_knowledge_is_opt_in_preserves_draft_and_does_not_execute_html(research):
    p = research
    p.set_viewport_size({"width": 320, "height": 780})
    p.evaluate("""() => {
      window.ShirosNavigation = {showView:(view,options)=>window.destination=[view,options]};
      context.api = async (route,payload) => {
        calls.push([route,payload]);
        if(route==='kb/entry-detail') return {entry:{body:'<img src="no"> test'}};
        if(route==='kb/catalog-page') return {total:1,items:[{id:'card',title:'证明',code:'P1'}]};
        throw Error('unexpected');
      };
      ShirosKBLean.render(document.querySelector('main'), context);
    }""")
    editor = p.locator(".lean-code-editor")
    editor.fill("def 证明 := 1")
    editor.evaluate("e => e.setSelectionRange(4,6)")
    outline(p, "知识卡")
    assert p.get_by_role("searchbox").input_value() == "证明"
    assert not p.evaluate("calls.length")
    p.get_by_role("searchbox").press("Enter")
    p.get_by_role("button", name="摘录").click()
    assert "<img" in p.locator(".lr-excerpt").inner_text()
    assert not p.locator(".lr-excerpt img").count()
    assert p.locator(".lr-panel").evaluate("p=>p.scrollWidth<=p.clientWidth+1")
    p.get_by_role("button", name="打开卡片").click()
    assert p.evaluate("destination") == ["kb", {"tab": "entries", "entryId": "card"}]
    assert editor.input_value() == "def 证明 := 1"
    assert p.evaluate("state.dirty")


def test_real_lean_reports_goal_from_draft_copy(research, tmp_path, monkeypatch):
    if not lean_verifier.discover_lean()["available"]:
        pytest.skip("Lean 4 not installed")
    monkeypatch.setattr(lean_verifier, "LOCAL_RUNS", tmp_path)
    p = research

    def compile_copy(route, data):
        assert route == "lean/studio" and data["action"] == "check"
        return lean_studio.build(lean_studio.StudioRequest(**data), threading.Event())

    p.expose_function("compileCopy", compile_copy)
    p.evaluate("""() => {
      window.ShirCode = {open: opts => window.handoff = opts};
      context.api = (path,payload)=>compileCopy(path,payload);
      ShirosKBLean.render(document.querySelector('main'), context);
    }""")
    source = "theorem shirosTraceFlip (a b : Nat) (h : a = b) : b = a := by\n  exact h.symm"
    editor = p.locator(".lean-code-editor")
    editor.fill(source)
    editor.press("End")
    outline(p, "目标")
    p.get_by_role("button", name="查看行前目标").click()
    trace = p.locator(".lr-trace").inner_text(timeout=40000)
    assert "h : a = b" in trace and "⊢ b = a" in trace
    assert p.evaluate("!window.handoff")
    p.get_by_role("button", name="用 ShirCode 检查这一步").click()
    assert trace in p.evaluate("handoff.diagnostics")
    assert p.evaluate("handoff.editor.value") == source
    assert editor.input_value() == source and p.evaluate("!state.lastResult && state.dirty")
    assert not list(tmp_path.iterdir())


def test_goal_inspection_requires_manual_run_and_respects_compiler_permission(research):
    p = research
    p.evaluate("""() => {
      info.can_verify = false;
      ShirosKBLean.render(document.querySelector('main'),context);
    }""")
    p.locator(".lean-code-editor").press("Control+Shift+g")
    assert p.get_by_role("button", name="查看行前目标").is_disabled()
    assert not p.evaluate("calls.length")


def test_stop_goal_probe_does_not_cancel_editor_run(research):
    p = research
    p.evaluate("""() => {
      context.api = (route,payload,signal) => {
        calls.push([route,payload]);
        if (route === 'lean/studio-stop') return Promise.resolve({stopped:true});
        return new Promise((resolve,reject) => {
          signal.addEventListener('abort',()=>reject(Error('cancelled')));
        });
      };
      ShirosKBLean.render(document.querySelector('main'),context);
    }""")
    p.get_by_role("button", name="查目标").click()
    assert not p.evaluate("calls.length")
    p.get_by_role("button", name="查看行前目标").click()
    p.locator(".lr-goal").get_by_role("button", name="停止").click()
    p.get_by_text("已取消查询。").wait_for()
    req, cancel = p.evaluate("calls")
    assert req[0] == "lean/studio"
    assert cancel == ["lean/studio-stop", {"run_id": req[1]["run_id"]}]
    assert p.evaluate("!state.runId && !state.lastResult && !state.dirty")
