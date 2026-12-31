"""Headless UI and local board integration. No accounts, provider calls or user database."""

import os
import re
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from shiros.board import Board, Request

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


def _runner(member, context, stop, emit, *, on_event):
    message = context["message"]
    on_event("status", "开始处理")
    on_event("summary", "核对需求")
    on_event("reasoning", "样例推理内容")
    if message["text"] == "保持运行":
        emit("任务进行中")
        stop.wait(12)
        return []
    if message["target"]:
        emit("收到私信")
        return []
    emit("已整理测试清单。")
    other = next(m for m in context["members"] if m["id"] not in ("me", member["id"]))
    return [
        {"kind": "dm", "target": other["id"], "text": "仅成员互聊"},
        {"kind": "subgroup", "target": "", "text": "临时测试组", "members": [other["id"]]},
    ]


@pytest.fixture
def ui(tmp_path):
    calls, errors = [], []
    board = Board(tmp_path / "board.sqlite3", _runner)
    state = {
        "settings_revision": "r1",
        "settings": {
            "roles": {},
            "profiles": {
                "DeepSeek": {
                    "enabled": True,
                    "provider": "deepseek",
                    "base": "https://api.deepseek.com",
                    "model": "deepseek-v4-pro",
                    "allow": ["query", "history", "attachment"],
                    "effort_levels": ["low", "high"],
                    "effort": "high",
                }
            },
        },
    }

    def route_request(route):
        path = urlsplit(route.request.url).path
        if path == "/":
            return route.fulfill(
                content_type="text/html", body="<!doctype html><html><body></body></html>"
            )
        if route.request.method != "POST":
            return route.abort()
        data = route.request.post_data_json
        action = path.rsplit("/", 1)[1]
        calls.append((action, data))
        if path == "/ui-api/native/accounts":
            return route.fulfill(json={"items": [{"id": "codex", "label": "账号 A"}]})
        if path == "/ui-api/native/options":
            return route.fulfill(
                json={
                    "identity": "sample",
                    "models": ["demo", "demo-fast"],
                    "capabilities": {
                        "demo": {"efforts": ["low", "high"], "default_effort": "high"}
                    },
                }
            )
        if not path.startswith("/ui-api/board/"):
            return route.abort()
        try:
            result = board.handle(action, Request.model_validate(data))
        except Exception as exc:
            errors.append(str(exc))
            return route.fulfill(status=400, json={"error": "request", "message": str(exc)})
        return route.fulfill(json=result)

    with playwright.sync_playwright() as driver:
        browser = driver.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1366, "height": 820})
        page.set_default_timeout(4500)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/*", route_request)
        page.goto("http://127.0.0.1:39999/")
        sheets = re.findall(
            r'href="/assets/([^"]+\.css)"', (WEB / "index.html").read_text(encoding="utf-8")
        )
        for sheet in dict.fromkeys([*sheets, "board.css"]):
            if (WEB / sheet).is_file():
                css = re.sub(r"@import[^;]+;", "", (WEB / sheet).read_text(encoding="utf-8"))
                page.add_style_tag(content=css)
        for script in ("model-inputs.js", "board.js"):
            page.add_script_tag(path=WEB / script)
        page.evaluate("state=>ShirosBoard.open(state)", state)
        yield page, calls
        browser.close()
    assert not errors


def snap(page, name):
    if folder := os.getenv("SHIROS_BOARD_PREVIEWS"):
        page.screenshot(path=Path(folder) / f"board-{name}.png", animations="disabled")


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def create(page):
    button(page, "新建群聊").click()
    page.get_by_label("群名称").fill("发布协作")
    page.get_by_label("我的昵称").fill("Shir")
    page.get_by_label("群公告").fill("先整理版本计划，再分工验收。")
    page.get_by_label("成员昵称").fill("统筹")
    page.get_by_label("群管理员").check()
    page.locator("select[aria-label='模型或 Harness 账号']").select_option("api:DeepSeek")
    button(page, "添加一组").click()
    card = page.locator(".sb-card").last
    card.get_by_label("成员昵称").fill("开发")
    card.get_by_label("数量").fill("2")
    card.locator("select[aria-label='模型或 Harness 账号']").select_option("native:codex")
    card.locator("select[aria-label='原生模型']").wait_for()
    snap(page, "create")
    button(page, "创建群聊").click()
    page.locator(".sb-member").nth(2).wait_for()


def say(page, text):
    page.get_by_label("编辑消息").fill(text)
    button(page, "发送").click()
    button(page, "确认发送").click()


def test_group_member_timeline_and_subgroups(ui):
    page, calls = ui
    create(page)
    specs = next(data["members"] for action, data in calls if action == "create")
    assert specs[0]["settings_revision"] == "r1"
    assert specs[0]["admin"] and specs[0]["effort"] == "high"
    assert specs[1]["identity"] == "sample" and specs[1]["count"] == 2
    button(page, "上传群文件").click()
    page.locator("input[type=file]").set_input_files(
        [
            {"name": "plan.md", "mimeType": "text/plain", "buffer": b"test"},
            {"name": "more.md", "mimeType": "text/plain", "buffer": b"extra"},
        ]
    )
    button(page, "上传").click()
    button(page, "附加 plan.md").click()
    button(page, "提及成员").click()
    button(page, "@统筹").click()
    page.get_by_label("编辑消息").fill("请整理测试清单并安排协作。")
    button(page, "发送").click()
    assert not any(action == "say" for action, _ in calls)
    button(page, "确认发送").click()
    button(page, "刷新发言板").click()
    button(page, "批准建群").wait_for()
    body = next(data for action, data in calls if action == "say")
    assert len(body["files"]) == len(body["mentions"]) == 1
    assert body["confirm"] and not body["target"]
    assert "仅成员互聊" not in page.locator(".sb-feed").inner_text()
    snap(page, "chat")
    page.locator(".sb-message .sb-name").first.click()
    page.get_by_text("模型返回的思考", exact=True).wait_for()
    assert page.get_by_text("样例推理内容", exact=True).is_hidden()
    page.get_by_text("模型返回的思考", exact=True).click()
    page.get_by_text("样例推理内容", exact=True).wait_for()
    snap(page, "private")
    say(page, "检查下进度")
    button(page, "刷新发言板").click()
    page.locator(".sb-feed").get_by_text("收到私信", exact=True).wait_for()
    assert page.locator(".sb-task-detail option").count() == 2
    button(page, "返回群聊").click()
    assert "检查下进度" not in page.locator(".sb-feed").inner_text()
    button(page, "成员互聊").click()
    modal = page.locator(".sb-sheet")
    modal.get_by_text("仅成员互聊", exact=True).wait_for()
    assert modal.locator("textarea").count() == 0
    modal.locator(".sb-task-detail > summary").filter(has_text="开发").click()
    modal.locator(".sb-task-detail[open] .sb-task-log").get_by_text("思考摘要").wait_for()
    button(modal, "关闭").click()
    button(page, "批准建群").click()
    button(page, "结束子群").click()
    button(page, "确认结束").click()
    page.locator(".sb-compose").wait_for(state="hidden")
    button(page, "返回主群").click()
    button(page, "管理 统筹").wait_for()
    page.set_viewport_size({"width": 390, "height": 750})
    button(page, "群成员与文件").click()
    button(page, "管理 统筹").wait_for()
    snap(page, "mobile")
    assert page.locator(".sb-board").evaluate("e=>e.scrollWidth<=e.clientWidth")
    page.keyboard.press("Escape")
    button(page, "关闭发言板").click()


def test_edit_member_invite_and_stop(ui):
    page, calls = ui
    create(page)
    button(page, "群设置").click()
    page.get_by_label("我的昵称").fill("作者")
    button(page, "保存").click()
    button(page, "作者").wait_for()
    button(page, "邀请成员").click()
    page.locator("select[aria-label='模型或 Harness 账号']").select_option("api:DeepSeek")
    page.get_by_label("成员昵称").fill("校对")
    button(page, "确认邀请").click()
    button(page, "管理 校对").click()
    page.get_by_label("成员昵称").fill("审稿")
    button(page, "保存").click()
    page.locator(".sb-member").last.locator(".sb-avatar").click()
    say(page, "保持运行")
    button(page, "停止 审稿 的任务").wait_for()
    button(page, "管理 审稿").click()
    button(page, "移出群聊").click()
    button(page, "确认移出").click()
    page.locator(".sb-job").wait_for(state="hidden")
    assert page.get_by_label("编辑消息").is_disabled()
    assert any(action == "kick" for action, _ in calls)
    button(page, "关闭发言板").click()


def test_rebind_mentions_drafts_cancel_and_stop(ui):
    page, calls = ui
    create(page)
    button(page, "管理 统筹").click()
    page.get_by_label("更换模型或账号").check()
    page.locator("select[aria-label='模型或 Harness 账号']").select_option("native:codex")
    page.locator("select[aria-label='原生模型']").select_option("demo-fast")
    button(page, "保存").click()
    page.locator(".sb-member").get_by_text("demo-fast", exact=True).wait_for()
    binding = next(data["config"] for action, data in calls if action == "member")
    assert binding["identity"] == "sample" and binding["model"] == "demo-fast"
    draft = "@开发 2 请先核实问题。"
    editor = page.get_by_label("编辑消息")
    editor.fill(draft)
    button(page, "发送").click()
    page.locator(".sb-sheet").get_by_text("开发 2", exact=True).wait_for()
    button(page, "取消").click()
    assert not any(action == "say" for action, _ in calls)
    button(page, "私聊 统筹").click()
    assert not editor.input_value()
    say(page, "保持运行")
    button(page, "停止 统筹 的任务").click()
    page.locator(".sb-job").wait_for(state="hidden")
    button(page, "返回群聊").click()
    assert editor.input_value() == draft
    say(page, draft)
    page.locator(".sb-feed").get_by_text(draft, exact=True).wait_for()
    messages = [data for action, data in calls if action == "say"]
    assert len(messages) == 2
    assert messages[0]["target"] and not messages[0]["mentions"]
    assert len(messages[1]["mentions"]) == 1
    assert len(messages[1]["revision"]) == 64
    assert any(action == "stop" for action, _ in calls)
    button(page, "关闭发言板").click()
