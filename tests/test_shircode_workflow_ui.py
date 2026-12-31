"""Edge tests for the ShirCode dialog. All API responses are local fixtures."""

import json
import os
from pathlib import Path
from urllib.parse import urlsplit

import pytest

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


@pytest.fixture
def studio():
    requests, errors = [], []
    model = dict(enabled=True, provider="openai", base="", model="example")
    state = dict(
        shircode_available=True,
        shircode_version="0.1.0",
        settings_revision="1",
        bases={"openai": "https://example.invalid/v1"},
        settings={
            "roles": {"chat": "shared", "embedding": "vector"},
            "profiles": {
                "shared": model,
                "vector": model,
                "off": dict(model, enabled=False),
                "local": dict(model, provider="llama.cpp"),
                "secondary": dict(model, provider="custom", base="https://other.invalid"),
            },
        },
    )
    codes = []
    checks = []

    def respond(route):
        path = urlsplit(route.request.url).path
        if path == "/":
            return route.fulfill(path=WEB / "index.html")
        if path.startswith("/assets/"):
            asset = WEB / Path(path).name
            if asset.is_file() and (
                asset.suffix == ".css" or asset.name in {"shircode.js", "shircode-diff.js"}
            ):
                return route.fulfill(path=asset)
            return route.fulfill(body="", content_type="text/javascript")
        if path == "/ui-api/assistant/state":
            return route.fulfill(json=state)
        request = route.request.post_data_json
        requests.append((path, request))
        if path == "/ui-api/assistant/shircode":
            code = codes.pop(0)
            if isinstance(code, list):
                return route.fulfill(
                    body="\n".join(json.dumps(evt) for evt in code),
                    content_type="application/x-ndjson",
                )
            if not isinstance(code, str):
                return route.fulfill(status=409, json=code)
            events = [
                dict(step="代码生成", agent="ShirCode"),
                dict(delta=code),
                dict(done=True, code=code, calls=[dict(model="test", input=10, output=8)]),
            ]
            return route.fulfill(
                body="\n".join(json.dumps(event) for event in events),
                content_type="application/x-ndjson",
            )
        if path == "/ui-api/lean/studio-stop":
            return route.fulfill(json={"stopped": True})
        if path in {"/ui-api/assistant/python-syntax", "/ui-api/lean/studio"}:
            result = checks.pop(0)
            if result is None:
                return  # Hold until the user cancels the pending compilation.
            return route.fulfill(json=result)
        return route.fulfill(status=404, json={})

    with playwright.sync_playwright() as driver:
        browser = driver.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1366, "height": 820})
        page.set_default_timeout(6000)
        page.route("**/*", respond)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("http://127.0.0.1:39999")
        yield page, requests, state, codes, checks
        browser.close()
    assert not errors


def snapshot(page, name):
    if target := os.getenv("SHIROS_TEST_UI_SCREENSHOTS"):
        page.screenshot(path=str(Path(target) / f"{name}.png"))


def test_auto_check_one_repair_history_and_apply(studio):
    page, requests, _, codes, checks = studio
    codes.extend(["40 +", "40 + 2"])
    checks.extend([dict(ok=False, line=1, message="invalid syntax"), dict(ok=True)])
    page.evaluate("""() => {
        window.edit = document.createElement('textarea');
        document.body.append(edit);
        edit.value = 'print(7)';
        edit.setSelectionRange(6,7);
        ShirCode.open({editor:edit,instruction:'换成等于 42 的算式',
                       diagnostics:'older diagnostic'});
    }""")
    page.wait_for_selector("#sc-go:enabled")
    assert not page.is_checked("#sc-diag")
    assert not page.is_checked("#sc-verify")
    assert not page.is_visible("#sc-retry")
    page.check("#sc-verify")
    page.check("#sc-retry")
    page.click("#sc-go")
    page.get_by_text("Python 语法检查通过", exact=False).wait_for()
    assert [r[0].split("/")[-1] for r in requests] == [
        "shircode",
        "python-syntax",
        "shircode",
        "python-syntax",
    ]
    first, first_check, second, second_check = [r[1]["code_request"] for r in requests]
    assert first["code"] == "7" and first["diagnostics"] == ""
    assert first_check["code"] == "print(40 +)"
    assert second["task"] == "revise" and second["code"] == "40 +"
    assert "invalid syntax" in second["diagnostics"] and not second["send_external"]
    assert second_check["code"] == "print(40 + 2)"
    assert page.evaluate("edit.value") == "print(7)"
    page.click("#sc-trace summary")
    assert "代码生成" in page.locator("#sc-trace").inner_text()
    assert "10 / 8 Token" in page.locator("#sc-use").inner_text()
    page.select_option("#sc-base", "1")
    assert "40 +" in page.locator(".scd-row.scd-remove code").inner_text()
    snapshot(page, "shircode-compare")
    page.select_option("#sc-revision", "1")
    assert "invalid syntax" in page.locator("#sc-note").inner_text()
    page.select_option("#sc-revision", "2")
    assert "通过" in page.locator("#sc-note").inner_text()
    for size in [390, 320]:
        page.set_viewport_size(dict(width=size, height=760))
        assert page.locator("#shircode").evaluate(
            """d=>[d,...d.querySelectorAll('.sc-body,.sc-review,.sc-controls')].every(
             el=>el.scrollWidth <= el.clientWidth + 1)"""
        )
        page.locator("#sc-apply").scroll_into_view_if_needed()
        snapshot(page, f"shircode-compare-{size}")
    page.click("#sc-apply")
    assert page.evaluate("edit.value") == "print(40 + 2)"


def test_external_per_request_confirmation_and_rejected_revision(studio):
    page, requests, _, codes, checks = studio
    codes.extend(["print(", {"error": "settings.changed"}])
    checks.append(dict(ok=False, line=1, message="incomplete"))
    page.evaluate("ShirCode.open({instruction:'示例'})")
    page.wait_for_selector("#sc-go:enabled")
    assert page.locator("#sc-profile option").evaluate_all("opts => opts.map(o=>o.value)") == [
        "",
        "shared",
        "local",
        "secondary",
    ]
    page.check("#sc-verify")
    page.check("#sc-retry")
    page.select_option("#sc-profile", "shared")
    assert not page.is_visible("#sc-retry") and not page.is_checked("#sc-retry")
    alerts = []

    def confirm(dialog):
        alerts.append(dialog.message)
        if len(alerts) == 2:
            dialog.dismiss()
        else:
            dialog.accept()

    page.on("dialog", confirm)
    page.click("#sc-go")
    page.wait_for_selector("#sc-fix:enabled")
    assert len(requests) == 2
    assert "https://example.invalid/v1" in alerts[0]
    assert requests[0][1]["code_request"]["send_external"]
    page.click("#sc-fix")
    assert "诊断信息" in alerts[1] and len(requests) == 2
    page.click("#sc-fix")
    page.locator("#sc-note").get_by_text("模型配置已改变", exact=False).wait_for()
    assert "incomplete" in page.locator("#sc-note").inner_text()
    assert page.is_visible("#sc-fix") and page.is_visible("#sc-apply")
    assert len(alerts) == 3 and len(requests) == 3


def test_lean_project_checks_and_cancellation(studio):
    page, requests, _, codes, checks = studio
    codes.extend(["def n := 42", "def n := 21 + 21"])
    checks.extend([dict(status="verified", custom_axioms=["MyLaw"]), None])
    page.evaluate("""() => ShirCode.open({
        language:'lean', code:'def n := 2', diagnostics:'repair',
        project:{active:'Library',entry:'Main',
                 sources:{Library:'def n := 2',Main:'import Library'}},
        toolchain:'example'
    })""")
    page.check("#sc-verify")
    page.check("#sc-retry")
    page.click("#sc-go")
    page.get_by_text("MyLaw", exact=False).wait_for()
    checked = requests[1][1]
    assert checked["action"] == "check" and checked["toolchain"] == "example"
    assert checked["entry"] == "Main"
    assert checked["sources"] == {"Main": "import Library", "Library": "def n := 42"}
    page.set_viewport_size(dict(width=320, height=760))
    with page.expect_request("**/ui-api/lean/studio"):
        page.click("#sc-go")
    snapshot(page, "pending")
    with page.expect_request("**/ui-api/lean/studio-stop") as stopped:
        page.click("#sc-stop")
    page.locator("#sc-note").get_by_text("已停止", exact=False).wait_for()
    assert stopped.value.post_data_json["run_id"] == requests[3][1]["run_id"]
    assert len(requests) == 5
    assert page.is_visible("#sc-apply") and not page.is_visible("#sc-fix")
    assert not page.is_visible("#sc-stop")


def test_auto_repair_bounded_on_second_failure(studio):
    page, requests, _, codes, checks = studio
    codes.extend(["print(", "print(1"])
    checks.extend([dict(ok=False, line=1, message="still broken")] * 2)
    page.evaluate("ShirCode.open({instruction:'输出数字'})")
    page.check("#sc-verify")
    page.check("#sc-retry")
    page.click("#sc-go")
    page.wait_for_selector("#sc-fix:enabled")
    assert len(requests) == 4
    assert "still broken" in page.locator("#sc-note").inner_text()
    assert page.locator("#sc-revision").input_value() == "2"


def test_missing_runtime_disables_generation(studio):
    page, requests, state, _, _ = studio
    state["shircode_available"] = False
    page.evaluate("ShirCode.open({instruction:'输出数字'})")
    page.get_by_text("未找到 ShirCode", exact=False).wait_for()
    assert page.is_disabled("#sc-go")
    page.locator("#sc-request").press("Control+Enter")
    assert not requests


@pytest.mark.parametrize(
    "broken_stream",
    [
        [dict(delta="print(9)")],
        [dict(done=True, code="print(1)"), dict(done=True, code="print(2)")],
        [dict(delta="print(9)"), dict(error="ModelError", detail="incomplete_stream")],
    ],
)
def test_partial_or_ambiguous_stream_cannot_replace_editor(studio, broken_stream):
    page, requests, _, codes, checks = studio
    codes.extend(["print(1)", broken_stream])
    checks.append(dict(ok=True))
    page.evaluate("""() => {
        window.edit = document.createElement('textarea');
        document.body.append(edit);
        edit.value = 'print(0)';
        ShirCode.open({editor:edit, instruction:'修改'});
    }""")
    page.select_option("#sc-task", "revise")
    page.check("#sc-verify")
    page.check("#sc-retry")
    page.click("#sc-go")
    page.get_by_text("Python 语法检查通过", exact=False).wait_for()
    page.click("#sc-go")
    page.wait_for_selector("#sc-note.sc-error")
    assert not page.is_visible("#sc-history")
    assert page.is_visible("#sc-apply") and not page.is_visible("#sc-fix")
    assert len(requests) == 3
    assert page.evaluate("edit.value") == "print(0)"
    page.click("#sc-apply")
    assert page.evaluate("edit.value") == "print(1)"


def test_identical_repair_keeps_diagnostics_and_manual_default(studio):
    page, requests, _, codes, checks = studio
    codes.extend(["print(", "print("])
    checks.append(dict(ok=False, line=1, message="incomplete"))
    page.evaluate("ShirCode.open({instruction:'输出数字'})")
    page.click("#sc-go")
    page.wait_for_selector("#sc-apply:enabled")
    assert len(requests) == 1
    page.click("#sc-check")
    page.click("#sc-fix")
    page.locator("#sc-note").get_by_text("修复后代码未变化", exact=False).wait_for()
    assert "incomplete" in page.locator("#sc-note").inner_text()
    assert page.is_visible("#sc-fix")
    assert len(requests) == 3 and not page.is_visible("#sc-history")


def test_lean_explicit_evaluation_requires_review(studio):
    page, requests, _, codes, checks = studio
    codes.append("def main : IO Unit := IO.println 1\n#eval main")
    page.evaluate("ShirCode.open({language:'lean',instruction:'编写程序'})")
    page.check("#sc-verify")
    page.check("#sc-retry")
    page.click("#sc-go")
    page.locator("#sc-note").get_by_text("请审阅代码后手动编译", exact=False).wait_for()
    page.once("dialog", lambda dialog: dialog.dismiss())
    page.click("#sc-check")
    assert len(requests) == 1
    checks.append(dict(status="verified"))
    page.once("dialog", lambda dialog: dialog.accept())
    page.click("#sc-check")
    page.locator("#sc-note").get_by_text("编译通过", exact=False).wait_for()
    assert len(requests) == 2 and requests[-1][1]["action"] == "check"


def test_adjusted_instructions_keep_prior_proposal_visible(studio):
    page, _, _, codes, _ = studio
    codes.extend(["print(1)", "print(2)"])
    page.evaluate("ShirCode.open({instruction:'输出一'})")
    page.click("#sc-go")
    page.wait_for_selector("#sc-apply:enabled")
    page.fill("#sc-request", "输出二")
    assert "要求已更改" in page.locator("#sc-note").inner_text()
    page.click("#sc-go")
    page.wait_for_selector("#sc-history")
    page.select_option("#sc-base", "1")
    assert "print(1)" in page.locator(".scd-row.scd-remove code").inner_text()
    assert "print(2)" in page.locator(".scd-row.scd-add code").inner_text()
    page.select_option("#sc-revision", "1")
    assert "要求已更改" in page.locator("#sc-note").inner_text()


def test_follow_up_uses_selected_proposal_and_retains_original_scope(studio):
    page, requests, _, codes, checks = studio
    codes.extend(["2 + 3", "2 + 4", "6 * 7"])
    checks.append(dict(ok=True))
    page.evaluate("""() => {
        window.edit = document.createElement('textarea');
        document.body.append(edit);
        edit.value = 'print(7)';
        edit.setSelectionRange(6,7);
        ShirCode.open({editor:edit, instruction:'换成算式', diagnostics:'old problem'});
    }""")
    page.check("#sc-diag")
    page.click("#sc-go")
    page.click("#sc-continue")
    assert not page.is_visible("#sc-diag-label")
    assert "提案 1" in page.inner_text("#sc-origin")
    assert "2 + 3" in page.text_content("#sc-input pre")
    page.fill("#sc-request", "将第二项加一")
    page.click("#sc-go")
    page.wait_for_selector("#sc-history")
    assert requests[1][1]["code_request"] == dict(
        language="python",
        task="revise",
        instruction="将第二项加一",
        code="2 + 3",
        diagnostics="",
        selection=True,
        send_external=False,
    )
    assert page.input_value("#sc-base") == "1"
    page.click("#sc-check")
    assert requests[2][1]["code_request"]["code"] == "print(2 + 4)"
    assert page.evaluate("edit.value") == "print(7)"
    page.select_option("#sc-revision", "1")
    assert "提案 1" in page.inner_text("#sc-origin")
    page.select_option("#sc-profile", "local")
    page.fill("#sc-request", "换成乘法")
    page.click("#sc-go")
    page.wait_for_selector("#sc-apply:enabled")
    assert requests[-1][1]["code_request"]["code"] == "2 + 3"
    assert page.input_value("#sc-revision") == "3"
    assert "基于提案 1" in page.inner_text("#sc-preview")
    page.click("#sc-original")
    assert page.text_content("#sc-input pre") == "7"
    page.click("#sc-apply")
    assert page.evaluate("edit.value") == "print(6 * 7)"


def test_restore_bound_to_snapshot_and_identity(studio):
    page, requests, _, codes, _ = studio
    codes.extend(["print(2)", "print(3)"])
    page.evaluate("""() => {
        window.edit = document.createElement('textarea');
        document.body.append(edit);
        edit.value = 'print(1)';
        window.reopen = () => ShirCode.open({editor:edit, title:"main.py"});
        reopen();
    }""")
    page.select_option("#sc-task", "revise")
    page.fill("#sc-request", "改成二")
    page.click("#sc-go")
    page.wait_for_selector("#sc-apply:enabled")
    page.click("#sc-close")
    page.wait_for_selector("#shircode", state="detached")
    page.evaluate("edit.value='print(9)'; reopen()")
    assert not page.is_visible("#sc-recover")
    page.click("#sc-close")
    page.wait_for_selector("#shircode", state="detached")
    page.evaluate("edit.value='print(1)'; reopen()")
    page.click("#sc-restore")
    assert page.input_value("#sc-request") == "改成二"
    assert len(requests) == 1
    page.click("#sc-continue")
    page.fill("#sc-request", "再加一")
    page.click("#sc-go")
    page.wait_for_selector("#sc-history")
    assert requests[-1][1]["code_request"]["code"] == "print(2)"
    page.click("#sc-close")
    page.wait_for_selector("#shircode", state="detached")
    page.evaluate("sessionStorage.setItem('shiros-token','another');reopen()")
    assert not page.is_visible("#sc-restore")
    assert "print(3)" not in page.inner_text("#shircode")


def test_check_without_model_and_repair_original(studio):
    page, requests, state, codes, checks = studio
    state["shircode_available"] = False
    checks.extend([dict(ok=False, line=1, message="missing bracket")] * 2)
    page.evaluate("ShirCode.open({code:'print(6'})")
    page.get_by_text("未找到 ShirCode", exact=False).wait_for()
    page.click("#sc-local")
    page.get_by_text("missing bracket", exact=False).first.wait_for()
    assert page.is_disabled("#sc-fix") and not page.is_visible("#sc-apply")
    assert len(requests) == 1 and requests[0][0].endswith("python-syntax")
    page.click("#sc-close")
    page.wait_for_selector("#shircode", state="detached")
    state["shircode_available"] = True
    codes.append("print(6)")
    page.evaluate("ShirCode.open({code:'print(6'})")
    page.click("#sc-local")
    page.click("#sc-fix")
    page.wait_for_selector("#sc-apply:enabled")
    assert requests[-1][1]["code_request"]["task"] == "revise"
    assert "missing bracket" in requests[-1][1]["code_request"]["diagnostics"]


def test_lean_audit_and_summary_belong_to_selected_revision(studio):
    page, requests, _, codes, checks = studio
    codes.extend(
        [
            [
                dict(
                    done=True,
                    code="theorem t : True := h",
                    calls=[dict(reasoning_summary="公开摘要 <img src=x>")],
                )
            ],
            "theorem t : True := by sorry",
        ]
    )
    checks.extend(
        [
            dict(
                status="verified",
                toolchain="Lean 4",
                modules=["Main"],
                audit_status="complete",
                custom_axioms=["h"],
                axioms={"Main.lean · t": ["h"]},
            ),
            dict(status="sorry", has_sorry=True, axioms={"Main.lean · t": ["sorryAx"]}),
        ]
    )
    page.evaluate("ShirCode.open({language:'lean',instruction:'证明'})")
    page.check("#sc-verify")
    page.click("#sc-go")
    page.wait_for_selector("#sc-continue:enabled")
    page.click("#sc-details summary")
    assert "Main.lean · t → h" in page.inner_text("#sc-details")
    assert "公开摘要 <img src=x>" in page.inner_text("#sc-details")
    assert page.locator("#sc-details img").count() == 0
    snapshot(page, "shircode-audit")
    page.click("#sc-continue")
    page.fill("#sc-request", "不使用自定义公理")
    page.click("#sc-go")
    page.wait_for_selector("#sc-fix:enabled")
    assert "证明未完成" in page.inner_text("#sc-note")
    assert "公开摘要" not in page.inner_text("#sc-details")
    assert "sorryAx" in page.inner_text("#sc-details")
    page.select_option("#sc-revision", "1")
    assert "依赖自定义公理" in page.inner_text("#sc-note")
    assert "sorryAx" not in page.inner_text("#sc-details")
    for width in [390, 320]:
        page.set_viewport_size({"width": width, "height": 760})
        page.locator("#sc-details").scroll_into_view_if_needed()
        assert page.locator("#shircode").evaluate(
            """d=>[d,...d.querySelectorAll('.sc-body,.sc-review,.sc-controls,footer')].every(
              el=>el.scrollWidth<=el.clientWidth+1)"""
        )
        snapshot(page, f"shircode-audit-{width}")


def test_continue_external_preview_and_review_never_send_automatically(studio):
    page, requests, _, codes, _ = studio
    codes.extend(["x = 6", [dict(delta="本轮解释"), dict(done=True, calls=[])]])
    page.evaluate("ShirCode.open({instruction:'示例'})")
    page.click("#sc-go")
    page.click("#sc-continue")
    page.select_option("#sc-profile", "shared")
    page.select_option("#sc-task", "explain")
    page.fill("#sc-request", "解释这个赋值")
    prompts = []

    def refuse(dialog):
        prompts.append(dialog.message)
        dialog.dismiss()

    page.once("dialog", refuse)
    page.click("#sc-go")
    assert len(requests) == 1
    assert "提案 1" in prompts[0] and "example.invalid" in prompts[0]
    page.select_option("#sc-profile", "local")
    page.click("#sc-go")
    page.wait_for_selector("#sc-return")
    assert requests[-1][1]["code_request"]["task"] == "explain"
    assert requests[-1][1]["code_request"]["code"] == "x = 6"
    assert not page.is_visible("#sc-apply")
    page.click("#sc-return")
    assert "x = 6" in page.inner_text("#sc-output")
    assert page.is_visible("#sc-apply")


def test_no_false_pass_when_audit_is_incomplete(studio):
    page, requests, _, _, checks = studio
    checks.append(
        dict(status="verified", audit_status="incomplete", audit_missing=["Main.lean · t"])
    )
    page.evaluate("ShirCode.open({language:'lean',code:'theorem t : True := by trivial'})")
    page.click("#sc-local")
    page.wait_for_selector("#sc-note.sc-error")
    assert "审计不完整" in page.inner_text("#sc-note")
    assert "未取得依赖" in page.text_content("#sc-details")
    assert len(requests) == 1 and requests[0][0].endswith("/lean/studio")


def test_explanation_can_return_to_original_check_without_proposals(studio):
    page, requests, _, codes, checks = studio
    checks.append(dict(ok=True))
    codes.append([dict(delta="一条赋值"), dict(done=True)])
    page.evaluate("ShirCode.open({code:'a = 3'})")
    page.click("#sc-local")
    page.wait_for_selector("#sc-check:enabled")
    page.click("#sc-go")
    page.get_by_role("button", name="返回原稿检查").click()
    assert "语法检查通过" in page.inner_text("#sc-note")
    assert not page.is_visible("#sc-apply")
    assert len(requests) == 2
