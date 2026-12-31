"""Real Edge and ShirCode composer controls, with synthetic API settings and no requests."""

from pathlib import Path

import pytest

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


@pytest.fixture
def composer():
    with playwright.sync_playwright() as driver:
        browser = driver.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page()
        errors, requests = [], []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda req: requests.append(req.url))
        page.route("**/*", lambda route: route.abort())
        page.set_content('<div id="ai-code-controls"></div><textarea id="ai-query"></textarea>')
        for script in ("shircode.js", "shircode-chat.js"):
            page.add_script_tag(path=WEB / script)
        page.evaluate("""() => {
            const $ = id => document.getElementById("ai-" + id);
            const el = (tag, label) => {
                const node = document.createElement(tag);
                node.textContent = label || "";
                return node;
            };
            window.codeChat = ShirCodeChat.create({
                $, el, query: $("query"), activate: () => {}, locked: () => false,
                button: (label, handler) => Object.assign(el("button", label), {onclick: handler})
            });
            const api = {enabled:true, provider:"openai", model:"example-model",
                         allow:["query", "attachment"]};
            window.config = {
                shircode_available:true, shircode_default_model:"gemma3:4b-it-q4_K_M",
                bases:{openai:"https://example.invalid/v1"}, grants:["query", "attachment"],
                settings:{
                    roles:{chat:"Cloud", embedding:"Vector", transcription:"Audio"},
                    profiles:{
                        Local:{...api,provider:"llama.cpp",allow:[]},
                        Cloud:api, Vector:api, Audio:api,
                        Query:{...api,allow:["query"]}, Denied:{...api,allow:[]},
                        Off:{...api,enabled:false}
                    }
                }
            };
            codeChat.configure(config);
            window.changes = [];
            $("code-controls").addEventListener("change", e => changes.push(e.target.value));
            $("query").value = "保留我的草稿";
        }""")
        yield page
        browser.close()
        assert not requests and not errors


def test_model_menu_and_native_select_stay_in_sync(composer):
    page = composer
    options = page.evaluate("codeChat.models()")
    assert [o["value"] for o in options] == ["", "Local", "Cloud", "Query", "Denied"]
    assert options[0] == dict(value="", label="本机 · Gemma 3 4B", selected=True, disabled=False)
    assert options[2]["label"] == "外接 · Cloud · example-model"
    assert options[-1]["disabled"] and "当前问题" in options[-1]["label"]
    assert not page.evaluate("codeChat.chooseModel('Denied')")
    assert not page.evaluate("codeChat.chooseModel('Audio')")
    assert page.evaluate("codeChat.chooseModel('Cloud')")
    assert page.input_value("#ai-code-model") == "Cloud"
    assert page.input_value("#ai-query") == "保留我的草稿"
    assert page.evaluate("changes") == ["Cloud"]
    assert not page.locator("dialog").count()
    page.evaluate("codeChat.busy(true)")
    assert not page.evaluate("codeChat.chooseModel('Local')")
    page.evaluate("codeChat.busy(false)")
    page.select_option("#ai-code-model", "Local")
    assert page.evaluate("codeChat.models().find(o => o.selected).value") == "Local"
    assert not page.evaluate("codeChat.build('新建').code_request.send_external")
    page.evaluate("codeChat.chooseModel('Cloud'); window.prior = codeChat.snapshot()")
    page.evaluate("config.settings.profiles.Cloud.enabled = false; codeChat.configure(config)")
    page.evaluate("codeChat.restore(prior)")
    assert page.input_value("#ai-code-model") == ""
    assert not page.evaluate("codeChat.build('新建').code_request.send_external")


def test_adding_source_and_diagnostics_rechecks_permission_before_confirmation(composer):
    page = composer
    assert page.evaluate("codeChat.chooseModel('Query')")
    page.evaluate("""codeChat.use({language:'python', title:'input.py',
                                   code:'print(0)', diagnostics:'line 1'})""")
    selected = page.evaluate("codeChat.models().find(o => o.selected)")
    assert selected["value"] == "Query" and selected["disabled"] and "附件" in selected["label"]
    with pytest.raises(playwright.Error, match="需授权「附件」"):
        page.evaluate("codeChat.build('修改')")
    assert page.evaluate("codeChat.chooseModel('Cloud')")
    prompts = []

    def confirm(dialog):
        prompts.append(dialog.message)
        if len(prompts) == 1:
            dialog.dismiss()
        else:
            dialog.accept()

    page.on("dialog", confirm)
    assert page.evaluate("codeChat.build('修改')") is None
    result = page.evaluate("codeChat.build('修改')")
    assert len(prompts) == 2
    for field in [
        "本轮要求",
        "源码",
        "诊断",
        "Cloud",
        "example-model",
        "https://example.invalid/v1",
    ]:
        assert field in prompts[0]
    assert result["profile"] == "Cloud"
    assert result["code_request"]["send_external"]
    assert result["code_request"]["code"] == "print(0)"
    page.get_by_role("button", name="移除").click()
    assert page.evaluate("codeChat.chooseModel('Query')")
    assert page.evaluate("codeChat.chooseModel('')")
    assert not page.evaluate("codeChat.build('新建').code_request.send_external")
    assert len(prompts) == 2
