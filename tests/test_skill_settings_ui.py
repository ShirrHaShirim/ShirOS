"""Exercise settings in Edge with the isolated API editor fixture. No live keys or models."""

from test_api_settings_ui import add_remote
from test_api_settings_ui import editor as editor

from shiros.ai_models import Settings


def prompts(page):
    page.locator("#settings-tab-prompts").click()
    page.locator(".settings-prompts textarea").first.wait_for()


def save(page):
    page.get_by_role("button", name="保存指引").click()
    page.get_by_text("指引已保存", exact=True).wait_for()


def test_skill_folder_and_reopen(editor, tmp_path):
    page, requests, state = editor
    prompts(page)
    source = tmp_path / "demo"
    source.mkdir()
    files = {
        "SKILL.md": "---\nname: Demo\n---\nMain instructions",
        "references/notes.md": "Useful reference",
        "templates/report.html": "<script>window.shouldNotRun=true</script>",
        "scripts/compile.py": "print('read only')",
        "agents/openai.yaml": "interface:\n  display_name: Demo",
        "resources/binary.md": "wrong\x00encoding",
        "api_key.json": "skip",
        "credentials/config.ini": "skip",
        ".config/hidden.md": "skip",
        "references/too-big.txt": "x" * 262145,
        "misc/sensitive.toml": 'api_key="example_not_a_secret"',
    }
    for relative, content in files.items():
        file = source / relative
        file.parent.mkdir(exist_ok=True, parents=True)
        file.write_text(content, encoding="utf-8")
    page.locator(".settings-prompts input[webkitdirectory]").set_input_files(source)
    page.get_by_text("导入 4 份，跳过 6 份", exact=False).wait_for()
    assert page.get_by_label("Skill 名称").input_value() == "Demo"
    assert not requests
    assert not page.locator(".skill-resource input:checked").count()
    resource = page.locator(".skill-resource").filter(has_text="references/notes.md")
    resource.locator("summary").click()
    resource.get_by_label("资料内容").fill("New reference text")
    resource.get_by_label("随 Skill 加载").check()
    page.locator(".settings-prompts>label>textarea").fill("Global guidance")
    save(page)
    model = Settings.model_validate(state["settings"])
    assert model.instructions() == (
        "Global guidance\n\nSkill · Demo\n---\nname: Demo\n---\nMain instructions\n\n"
        "references/notes.md\nNew reference text"
    )
    assert model.instructions(external=True) == ""
    assert not page.evaluate("window.shouldNotRun")
    assert len(requests) == 1 and requests[0]["keys"] == {}
    page.locator(".desktop-settings-dialog .settings-close").click()
    page.evaluate("window.ShirosAPISettings.open()")
    prompts(page)
    page.locator(".skill-card>summary").click()
    resource.locator("summary").click()
    assert resource.get_by_label("资料内容").input_value() == "New reference text"
    assert resource.get_by_label("随 Skill 加载").is_checked()
    resource.get_by_role("button", name="移除资料").click()
    save(page)
    assert len(state["settings"]["skills"][0]["resources"]) == 3
    assert "New reference text" not in Settings.model_validate(state["settings"]).instructions()


def test_manual_skill_and_conflict(editor):
    page, requests, state = editor
    page.set_viewport_size({"width": 375, "height": 720})
    prompts(page)
    page.get_by_role("button", name="添加 Skill").click()
    page.get_by_label("Skill 名称").fill("One")
    page.get_by_label("指引内容").fill("Test")
    page.get_by_role("button", name="添加资料").click()
    page.get_by_label("相对路径").fill("../x")
    page.get_by_label("资料内容").fill("My first draft")
    page.get_by_role("button", name="保存指引").click()
    page.get_by_text("请填写不重复的相对路径", exact=False).wait_for()
    assert not requests
    page.get_by_label("相对路径").fill("a.txt")
    page.get_by_role("button", name="添加资料").click()
    page.get_by_label("相对路径").last.fill("A.txt")
    page.get_by_role("button", name="保存指引").click()
    page.get_by_text("请填写不重复的相对路径", exact=False).wait_for()
    assert not requests
    page.get_by_role("button", name="移除资料").last.click()
    page.locator(".skill-files input[type=file]").set_input_files(
        {"name": "other.txt", "mimeType": "text/plain", "buffer": b"additional"}
    )
    page.get_by_text("已导入 1 份资料。").wait_for()
    assert page.locator(".desktop-settings-content").evaluate(
        "(el)=>el.scrollWidth<=el.clientWidth"
    )
    page.get_by_label("随 Skill 加载").first.check()
    page.get_by_label("允许将全局指引发送给选定的外接 API").check()
    save(page)
    assert "My first draft" in Settings.model_validate(state["settings"]).instructions(
        external=True
    )
    page.get_by_role("button", name="移除 Skill").click()
    page.locator(".skill-tools>input[accept]").set_input_files(
        {"name": "hello.md", "mimeType": "text/markdown", "buffer": b"single"}
    )
    page.get_by_label("Skill 名称").wait_for()
    assert page.get_by_label("Skill 名称").input_value() == "hello"
    state["settings"]["system_prompt"] = "concurrent user"
    state["settings_revision"] = "changed"
    page.get_by_role("button", name="保存指引").click()
    page.get_by_text("其他窗口更新了指引", exact=False).wait_for()
    assert page.get_by_label("指引内容").input_value() == "single"
    assert len(requests) == 1


def test_prompt_save_merges_api_changes(editor):
    page, _, state = editor
    prompts(page)
    page.locator(".settings-prompts>label>textarea").fill("Keep this")
    page.locator("#settings-tab-api").click()
    add_remote(page)
    prompts(page)
    save(page)
    assert "remote" in state["settings"]["profiles"]
    assert state["settings"]["system_prompt"] == "Keep this"
    page.locator("#settings-tab-api").click()
    page.locator(".api-row").filter(has_text="remote").click()
    page.get_by_label("模型 ID").fill("draft")
    prompts(page)
    page.locator(".settings-prompts>label>textarea").fill("Keep this too")
    save(page)
    page.locator("#settings-tab-api").click()
    assert page.get_by_label("模型 ID").input_value() == "draft"
    page.get_by_role("button", name="保存配置").click()
    page.locator(".api-list").wait_for()
    assert state["settings"]["profiles"]["remote"]["model"] == "draft"
    assert state["settings"]["system_prompt"] == "Keep this too"
