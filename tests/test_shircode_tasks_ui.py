"""Real Edge DOM and composer. All HTTP endpoints and task records are synthetic."""

import os
import re
from pathlib import Path
from uuid import UUID, uuid4

import pytest

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"
BASE = "http://127.0.0.1:16570/"


def _state():
    return {
        "features": ["shircode"],
        "settings_revision": "revision-1",
        "settings": {
            "mode": "auto",
            "roles": {"chat": "GGUF"},
            "profiles": {
                "GGUF": {"provider": "llama.cpp", "model": "gemma3:4b", "enabled": True},
                "Off": {"provider": "llama.cpp", "model": "disabled", "enabled": False},
                "Remote": {
                    "provider": "opencode",
                    "model": "paid",
                    "enabled": True,
                    "base": "https://example.invalid",
                },
                "API": {"provider": "openai", "model": "cloud", "enabled": True},
            },
        },
        "sources": ["knowledge", "memory", "file", "diary"],
        "modes": ["auto", "keyword"],
        "threads": [],
    }


def _done(job):
    job.update(
        status="done",
        text="已核对 **工作报告** [1]",
        events=[{"step": "追溯依据", "agent": "审阅员", "detail": "命中 1 项"}],
        result={
            "mode": "research",
            "agents": ["审阅员"],
            "refs": [
                {
                    "source": "knowledge",
                    "id": str(uuid4()),
                    "title": "原始知识卡",
                    "revision": 1,
                    "n": 1,
                    "text": "点击阅读",
                }
            ],
        },
        calls=[
            {
                "role": "chat",
                "model": "demo-model",
                "input": 11,
                "output": 8,
                "ms": 502,
                "cost": 0,
                "provider": "llama.cpp",
            }
        ],
    )


class Service:
    def __init__(self):
        self.posts = []
        self.projects = []
        self.jobs = []
        self.workspaces = ["授权测试工程"]
        self.fail_submit_once = False

    def response(self, action, payload):
        self.posts.append((action, payload))
        if action == "native/accounts":
            return {
                "items": [
                    {"id": "codex", "label": "账号 A"},
                    {"id": "codex-alt", "label": "账号 B"},
                    {"id": "codex-3", "label": "账号 C"},
                    {"id": "opencode", "label": "本地 A"},
                    {"id": "opencode-2", "label": "账号 B"},
                    {"id": "deepseek", "label": "账号 A"},
                    {"id": "deepseek-2", "label": "账号 B"},
                    {"id": "antigravity", "label": "当前账号"},
                ],
                "limits": {"codex": 8, "opencode": 8, "deepseek": 8, "antigravity": 1},
            }
        if action == "native/quota":
            return dict(identity=payload["identity"], quota=[])
        if action == "assistant/state":
            return _state()
        if action == "assistant/read":
            return {"text": "原文回读", "size": 4, "start": 0}
        if action == "shircode/list":
            jobs = [
                j
                for j in self.jobs
                if not payload.get("project_id") or payload["project_id"] == j.get("project_id")
            ]
            return {
                "projects": self.projects,
                "jobs": jobs,
                "total": len(jobs),
                "workspaces": self.workspaces,
            }
        if action == "shircode/project":
            p = dict(
                name=payload["name"],
                notes=payload["notes"],
                id=payload.get("project_id", str(uuid4())),
            )
            self.projects = [p] + [x for x in self.projects if x["id"] != p["id"]]
            return {"project": p}
        if action == "shircode/submit":
            if self.fail_submit_once:
                self.fail_submit_once = False
                return {"error": "queue_full"}
            job = dict(
                payload,
                id=str(uuid4()),
                status="queued",
                events=[],
                calls=[],
                text="",
                result={},
                project_notes=self.projects[0]["notes"] if payload.get("project_id") else "",
            )
            self.jobs.insert(0, job)
            return {"job": job}
        job = next(j for j in self.jobs if j["id"] == payload["id"])
        if action == "shircode/stop":
            job.update(status="stopped")
        elif action == "shircode/retry":
            job = dict(job, retry_of=job["id"], id=str(uuid4()))
            self.jobs.insert(0, job)
            _done(job)
        else:
            assert action == "shircode/detail"
            if job["status"] == "queued":
                job.update(status="running", events=[{"agent": "研究员", "step": "检索资料"}])
        return {"job": job}


@pytest.fixture(scope="module")
def browser():
    with playwright.sync_playwright() as driver:
        instance = driver.chromium.launch(channel="msedge", headless=True)
        yield instance
        instance.close()


@pytest.fixture
def ui(browser):
    service = Service()
    page = browser.new_page(viewport={"width": 1280, "height": 820})
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    index = (WEB / "index.html").read_text("utf8")
    prose = re.search(r'<template id="prose-assets">.*?</template>', index, re.S)[0]
    styles = "".join(
        re.findall(
            r'<link rel="stylesheet" href="/assets/[^"]+\.css" />',
            re.sub(r"<template.*?</template>", "", index, flags=re.S),
        )
    )
    html = (
        '<!doctype html><meta charset="utf-8">'
        + styles
        + '<link rel="stylesheet" href="/assets/shircode-tasks.css">'
        + prose
        + re.search(r'<aside id="workspace-sidebar".*?</aside>', index, re.S)[0]
        + '<main id="ai-workspace" style="padding:16px; height:100vh"></main>'
        + '<script>sessionStorage.setItem("shiros-token","synthetic");</script>'
        + "".join(
            f'<script src="/assets/{script}.js"></script>'
            for script in (
                "workspace-assets",
                "assistant-sources",
                "shircode-diff",
                "shircode",
                "shircode-tasks",
                "thread-library",
                "shircode-chat",
                "model-inputs",
                "harness-menu",
                "assistant",
            )
        )
        + "<script>ShirosConversation.activate()</script>"
    )

    def respond(route):
        request = route.request
        if request.url == BASE:
            return route.fulfill(content_type="text/html", body=html)
        if request.url.startswith(BASE + "assets/"):
            path = (WEB / request.url.split("/assets/", 1)[1]).resolve()
            if path.is_relative_to(WEB) and path.is_file():
                return route.fulfill(path=str(path))
            return route.abort()
        assert request.url.startswith(BASE + "ui-api/"), request.url
        assert request.method == "POST" and request.headers["x-shiros-token"] == "synthetic"
        response = service.response(request.url.split("/ui-api/")[1], request.post_data_json)
        route.fulfill(json=response, status=400 if response.get("error") else 200)

    page.route("**/*", respond)
    page.goto(BASE)
    page.wait_for_selector("#ai-model option", state="attached")
    yield page, service
    page.close()
    assert not errors


def _shot(page, name):
    folder = os.environ.get("SHIROS_TEST_UI_SCREENSHOTS")
    if folder:
        page.screenshot(path=str(Path(folder) / (name + ".png")))


def test_local_task_project_scope_stop_retry_and_sources(ui):
    page, service = ui
    page.fill("#ai-query", "查找并核对近期工作报告的依据")
    page.click("#ai-tasks")
    page.wait_for_selector("#sj-query")
    assert page.input_value("#sj-query") == page.input_value("#ai-query")
    assert page.locator("#sj-profile option").all_text_contents() == [
        "本机默认",
        "GGUF · gemma3:4b",
    ]
    assert page.locator("#sj-mode option").count() == 5
    assert page.input_value("#sj-workspace") == ""
    page.click("#sj-project-add")
    page.fill("#sj-project-dialog input", "独立课题")
    page.fill("#sj-project-dialog textarea", "分清实验与推导。")
    page.get_by_text("保存项目", exact=True).click()
    page.wait_for_selector("#sj-project-edit")
    page.select_option("#sj-mode", "research")
    assert "未选资料库" in page.locator("#sj-hint").inner_text()
    page.click("#sj-sources summary")
    page.check('#sj-checks input[value="knowledge"]')
    page.select_option("#sj-workspace", "授权测试工程")
    _shot(page, "task-create")
    page.press("#sj-query", "Control+Enter")
    page.get_by_text("检索资料", exact=True).wait_for()
    assert page.input_value("#ai-query") == ""
    payload = next(p for a, p in service.posts if a == "shircode/submit")
    assert payload["settings_revision"] == "revision-1"
    assert payload["workspace"] == "授权测试工程"
    assert payload["project_id"] == service.projects[0]["id"]
    assert payload["sources"] == ["knowledge"] and payload["mode"] == "research"
    assert UUID(payload["request_id"]) and not payload["profile"]
    page.click("#sj-stop")
    page.click("#sj-retry")
    page.wait_for_selector("#sj-result .as-ref")
    assert "审阅员" in page.locator("#sj-events").inner_text()
    page.locator("#sj-result .as-disclosure summary").click()
    assert "输入 11 / 输出 8" in page.locator("#sj-result .as-steps").inner_text()
    _shot(page, "task-result")
    page.click("#sj-result .as-inline")
    page.wait_for_selector("#ai-sub .as-original")
    page.keyboard.press("Escape")
    assert page.is_visible("#shircode-tasks")
    page.locator(f'#sj-list button[data-id="{service.jobs[-1]["id"]}"]').click()
    page.click("#sj-retry")
    page.wait_for_selector("#sj-result .as-ref")
    attempts = [p["request_id"] for a, p in service.posts if a == "shircode/retry"]
    assert len(attempts) == 2 and attempts[0] != attempts[1]
    page.keyboard.press("Escape")
    page.wait_for_selector("#shircode-tasks", state="hidden")
    assert [a for a, _ in service.posts].count("shircode/submit") == 1


def test_project_editor_validation_and_keyboard(ui):
    page, service = ui
    page.set_viewport_size({"width": 320, "height": 480})
    page.click("#ai-tasks")
    page.click("#sj-project-add")
    title = page.locator("#sj-project-dialog input")
    title.fill("   ")
    title.press("Enter")
    assert title.get_attribute("aria-invalid") == "true"
    assert page.locator("#sj-project-error").is_visible()
    title.fill("独立任务测试")
    assert not page.locator("#sj-project-error").is_visible()
    page.locator("#sj-project-dialog textarea").press("Control+Enter")
    page.wait_for_selector("#sj-project-dialog", state="detached")
    assert page.locator("#sj-query").evaluate("el => document.activeElement === el")
    page.click("#sj-history")
    assert page.get_attribute("#sj-history", "aria-expanded") == "true"
    page.click("#sj-history")
    assert page.get_attribute("#sj-history", "aria-expanded") == "false"
    assert not any(action == "shircode/submit" for action, _ in service.posts)


def test_tasks_narrow_screens_and_preserve_draft(ui):
    page, service = ui
    service.workspaces = []
    page.fill("#ai-query", "分析任务")
    for width in (320, 390, 506, 640, 760, 800, 1366):
        page.set_viewport_size({"width": width, "height": 688})
        page.evaluate("document.getElementById('ai-new').hidden=false")
        assert page.locator(".ai-bar").evaluate("e=>e.scrollWidth<=e.clientWidth+1"), width
        page.click("#ai-tasks")
        page.wait_for_selector("#sj-query")
        assert not page.is_visible("#sj-workspace")
        page.click("#sj-sources summary")
        for selector in ("#shircode-tasks", ".sj-main", "#sj-edit"):
            assert page.locator(selector).evaluate("e=>e.scrollWidth<=e.clientWidth+1"), (
                width,
                selector,
            )
        if width == 320:
            _shot(page, "task-mobile")
            page.click("#sj-history")
            assert page.is_visible("#sj-filter")
            page.click("#sj-new")
            assert page.input_value("#sj-query") == "分析任务"
        page.keyboard.press("Escape")
        page.wait_for_selector("#shircode-tasks", state="hidden")
        assert page.input_value("#ai-query") == "分析任务"
    assert not any(a == "shircode/submit" for a, _ in service.posts)


def test_task_failure_idempotence_and_untrusted_text(ui):
    page, service = ui
    service.fail_submit_once = True
    q = "<img src=x onerror=alert(1)> 只看输入"
    page.fill("#ai-query", q)
    page.click("#ai-tasks")
    page.click("#sj-submit")
    page.wait_for_selector("#sj-banner")
    assert page.input_value("#sj-query") == page.input_value("#ai-query") == q
    page.click("#sj-submit")
    page.wait_for_selector("#sj-title")
    assert page.locator("#sj-title").inner_text() == q
    assert not page.locator("#shircode-tasks img").count()
    sent = [p for a, p in service.posts if a == "shircode/submit"]
    assert len(sent) == 2 and sent[0] == sent[1]
    assert "workspace" not in sent[0] and not sent[0]["sources"]
    page.keyboard.press("Escape")
    assert not any(a == "shircode/stop" for a, _ in service.posts)
