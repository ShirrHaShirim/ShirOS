"""Workspace frame permissions, local window bridge and live page isolation."""

import asyncio
import json
import socket
import time
from collections.abc import AsyncIterator
from pathlib import Path
from threading import Event, Thread
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
import uvicorn
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from starlette.requests import Request
from starlette.responses import StreamingResponse
from starlette.routing import Route
from test_review_workflow import setup

from shiros.apps.workbench import create_workbench
from shiros.desktop_settings import DesktopSettings


def test_open_window_bridge_rejects_nonlocal_calls_and_urls() -> None:
    origin = "http://127.0.0.1:8001"
    current = origin + "/"
    calls: list[bool] = []
    bridge = DesktopSettings(
        origin, lambda: current, lambda: False, None, lambda: None,
        lambda: False, lambda _: None, lambda: None, lambda: None,
        open_workspace=calls.append,
    )
    bridge.open_workspace_window()
    bridge.open_workspace_window(True)
    with pytest.raises(ValueError):
        bridge.open_workspace_window("https://example.invalid")  # type: ignore[arg-type]
    for url in ("http://127.0.0.1:9000/", "https://example.invalid/", "file:///"):
        current = url
        with pytest.raises(PermissionError):
            bridge.open_workspace_window()
    assert calls == [False, True]


@pytest.mark.integration
def test_workspace_only_allows_one_level_of_local_frames(
    db_engine: Engine, tmp_path: Path,
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    app = create_workbench(db_engine, workflow.identity, scope, token="test-workspace-pages")
    headers = {"Sec-Fetch-Site": "same-origin", "Sec-Fetch-Dest": "iframe"}
    with TestClient(app, base_url="http://127.0.0.1:8001") as client:
        for path in ("/", "/private-space", "/assets/index.html"):
            response = client.get(path, headers=headers)
            assert response.status_code == 200
            assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
        for denied in (
            {}, {**headers, "Sec-Fetch-Dest": "document"}, {**headers, "Sec-Fetch-Site": "none"},
            {**headers, "Sec-Fetch-Site": "cross-site"}, {**headers, "Sec-Fetch-Site": "same-site"},
            {**headers, "Origin": "http://127.0.0.1:9000"},
        ):
            assert client.get("/workspace-page", headers=denied).status_code == 403
        page = client.get("/workspace-page", headers=headers)
        assert page.status_code == 200 and page.text == client.get("/").text
        policy = page.headers["content-security-policy"]
        assert "frame-ancestors 'self'" in policy and "frame-src 'none'" in policy
        assert "test-workspace-pages" not in page.text
        assert client.post("/ui-api/session", json={}, headers=headers).status_code == 403


@pytest.mark.integration
def test_edge_live_tabs_and_popup(
    db_engine: Engine, tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    pw = pytest.importorskip("playwright.sync_api")
    workflow, scope = setup(db_engine, tmp_path)
    monkeypatch.chdir(tmp_path)
    finish = Event()

    # A gated model response lets us switch away *during* generation. The UI,
    # authenticated API boundary and both browser documents are real.
    async def stream() -> AsyncIterator[str]:
        yield '{"result":{"mode":"input"}}\n{"delta":"first"}\n'
        assert await asyncio.to_thread(finish.wait, 15)
        yield '{"delta":"-complete"}\n'
        yield json.dumps({"done": True, "thread": str(uuid4()), "turn": str(uuid4()), "meta": {}})

    async def chat(_: Request) -> StreamingResponse:
        return StreamingResponse(stream(), media_type="application/x-ndjson")

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        base = f"http://127.0.0.1:{port}"
        token = "synthetic-tabs"
        app = create_workbench(db_engine, workflow.identity, scope, port, token=token)
        app.router.routes.insert(0, Route("/ui-api/assistant/chat", chat, methods=["POST"]))
        server = uvicorn.Server(uvicorn.Config(app, log_level="warning", lifespan="off"))
        worker = Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        worker.start()
        try:
            for _ in range(100):
                if server.started:
                    break
                time.sleep(0.05)
            assert server.started
            with pw.sync_playwright() as driver:
                browser = driver.chromium.launch(channel="msedge", headless=True)
                context = browser.new_context(viewport={"width": 1440, "height": 860})
                page = context.new_page()
                page.set_default_timeout(10000)
                errors: list[str] = []
                urls: list[str] = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                context.on("request", lambda request: urls.append(request.url))
                page.goto(f"{base}/#token={token}")
                page.fill("#ai-query", "primary draft")
                page.click("#workspace-tab-new")
                page.wait_for_selector("iframe.workspace-page:not([inert])")
                second = page.frames[1]
                second.locator("#ai-model option").first.wait_for(state="attached")
                assert not second.input_value("#ai-query")
                second.fill("#ai-query", "second draft")
                tabs = ".workspace-tab button[role=tab]"
                second.locator(tabs).first.click()
                assert page.input_value("#ai-query") == "primary draft"
                page.locator(tabs).last.click()
                assert second.input_value("#ai-query") == "second draft"
                second.click("#ai-send")
                second.wait_for_selector(".ai-reply")
                second.locator(tabs).first.click()
                page.wait_for_selector(".workspace-tab.is-busy")
                page.click('.nav-item[data-view="memory"]', modifiers=["Control"])
                pw.expect(page.locator("iframe.workspace-page")).to_have_count(2)
                page.wait_for_selector("iframe.workspace-page:last-of-type:not([inert])")
                third = page.frames[2]
                third.wait_for_selector("#memory-view")
                assert not third.child_frames
                third.evaluate("window.ShirosTheme.setState({style:'cyanotype',mode:'dark'})")
                for frame in (page, second):
                    pw.expect(frame.locator("html")).to_have_attribute("data-color-mode", "dark")
                    pw.expect(frame.locator("html")).to_have_attribute(
                        "data-theme-style", "cyanotype"
                    )
                finish.set()
                pw.expect(second.locator(".ai-reply").first).to_contain_text("first-complete")
                pw.expect(third.locator(".workspace-tab.is-busy")).to_have_count(0)
                third.fill("#memory-search", "local search")
                for width in (1440, 1024, 651, 390, 320):
                    page.set_viewport_size({"width": width, "height": 840})
                    assert third.locator(".topbar").evaluate(
                        "e=>e.scrollWidth<=e.clientWidth+1 && "
                        "document.querySelector('#view-title').clientWidth>20"
                    )
                page.set_viewport_size({"width": 1440, "height": 840})
                third.locator(tabs).nth(1).click()
                second.fill("#ai-query", "discard?")
                with page.expect_popup() as popup:
                    second.click("#workspace-window-new")
                other = popup.value
                other.locator("#ai-model option").first.wait_for(state="attached")
                assert other.url == base + "/" and other.evaluate("window.opener===null")
                assert not other.input_value("#ai-query")
                other.close()
                close = ".workspace-tab.is-active .workspace-tab-close"
                page.once("dialog", lambda dialog: dialog.dismiss())
                second.click(close)
                assert len(page.frames) == 3
                page.once("dialog", lambda dialog: dialog.accept())
                second.click(close)
                assert third.input_value("#memory-search") == "local search"
                history_length = page.evaluate("history.length")
                third.click('.nav-item[data-view="kb"]')
                third.click("#kb-tab-lectures")
                pw.expect(third.locator("#kb-tab-lectures")).to_have_attribute(
                    "aria-current", "page"
                )
                assert page.evaluate("history.length") == history_length
                third.click("#topbar-nav-back")
                pw.expect(third.locator("#kb-tab-entries")).to_have_attribute(
                    "aria-current", "page"
                )
                third.click(close)
                assert page.input_value("#ai-query") == "primary draft"
                assert len(page.frames) == 1 and not errors
                assert all(token not in urlsplit(url).query for url in urls)
                browser.close()
        finally:
            finish.set()
            server.should_exit = True
            worker.join(8)
