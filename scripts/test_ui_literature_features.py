"""Run against literature_feature_ui_fixture.py only; requires Python Playwright."""

import json
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:58047"


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 900})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("dialog", lambda dialog: dialog.accept())
        page.goto(BASE)
        page.locator(".lit-work-card").first.wait_for()
        info = page.request.get(BASE + "/fixture/info").json()

        def api(action, payload):
            response = page.request.post(
                BASE + "/ui-api/art/literature/" + action,
                data=payload,
                headers={"X-Shiros-Token": "synthetic-literature-ui"},
            )
            assert response.ok, response.text()
            return response.json()

        def open_work(identifier):
            page.evaluate("id=>window.ShirosLiterature.open({workId:id})", identifier)
            page.locator(".lit-work-info h1").wait_for()

        def pick(group, search, text):
            group.locator("summary").click()
            group.locator("input[type=search]").fill(search)
            group.locator(".lit-picker-option").filter(has_text=text).first.click()

        def new_entry(collection=False):
            page.locator("[data-literature-create]").click()
            name = re.compile(r"^新建作品集(?:\s|$)" if collection else r"^新建作品(?:\s|$)")
            page.get_by_role("menuitem", name=name).click()

        root_listing = api("list", {"limit": 100})
        root_ids = {w["id"] for w in root_listing["items"]}
        assert root_listing["total"] == 34
        assert info["collection_id"] in root_ids and info["work_id"] not in root_ids
        assert page.locator('[data-literature-library="collection"]').count() == 0
        assert page.locator(".lit-toolbar .lit-picker").count() == 1
        genre = page.locator(".lit-toolbar .lit-picker")
        assert genre.locator("summary").inner_text().strip() == ""
        assert genre.locator("summary svg").count() == 1
        assert "Genre" in genre.locator("summary").get_attribute("aria-label")
        assert page.locator("[data-literature-create]").count() == 1
        assert page.locator("[data-literature-create-set]").count() == 0
        page.locator(f'[data-literature-id="{info["collection_id"]}"]').click()
        page.locator(".lit-work-main .lit-work-card").first.click()
        page.locator(".lit-reading-paper").first.wait_for()
        assert page.locator(".lit-breadcrumbs button").count() == 2
        page.locator(".lit-breadcrumbs button").last.click()
        page.locator(".lit-work-main .lit-work-card").first.wait_for()
        assert page.locator(".lit-work-main .lit-work-card").count() == 2
        page.get_by_role("button", name="← 文学作品", exact=True).click()
        new_entry()
        draft = page.locator("dialog.literature-dialog")
        draft.wait_for()
        assert draft.locator(".lit-picker").count() == 3
        draft.get_by_role("button", name="取消", exact=True).click()
        draft.wait_for(state="detached")
        open_work(info["work_id"])
        page.locator(".lit-annotation-marker").first.wait_for()
        assert page.locator(".lit-annotation-marker").count() == 2
        assert page.locator(".lit-text-section p").first.evaluate(
            "p=>p.childNodes.length===1&&p.firstChild.nodeType===Node.TEXT_NODE"
        )
        page.get_by_role("button", name="查看资料 →", exact=True).click()
        page.locator(".lit-detail-title button").click()
        dialog = page.locator("dialog.literature-dialog")
        dialog.wait_for()
        groups = dialog.locator(".lit-picker")
        assert groups.count() == 3
        pick(groups.nth(2), "日本語", "日本語")
        assert len(groups.nth(2).evaluate("e=>e.values")) == 3
        pick(groups.nth(1), "经典", "经典")
        pick(groups.nth(0), "writer 01", "Synthetic writer 01")
        assert len(groups.nth(0).evaluate("e=>e.values")) == 3
        dialog.get_by_label("作品信息（可选）", exact=True).fill("独立作品信息 UI 验收")
        dialog.get_by_label("创作背景", exact=True).fill("独立创作背景 UI 验收")
        dialog.get_by_role("button", name="保存资料", exact=True).click()
        dialog.wait_for(state="detached")
        saved = api("detail", {"id": info["work_id"]})["item"]
        assert saved["languages"] == ["zh", "en", "ja"]
        assert len(saved["authors"]) == len(saved["forms"]) == 3
        assert saved["work_information"] == "独立作品信息 UI 验收"
        assert saved["background"] == "独立创作背景 UI 验收"
        assert len(saved["annotations"]) == 2
        page.get_by_role("button", name="关闭详情", exact=True).click()
        page.locator(".lit-detail-panel").wait_for(state="detached")

        markers = page.locator(".lit-annotation-marker")
        markers.first.click()
        card = page.locator(".lit-annotation-card:popover-open")
        card.wait_for()
        assert "<script>只能显示为文字</script>" in card.inner_text()
        assert card.locator("script").count() == 0
        assert "人工注释" in card.inner_text()
        page.locator(".lit-work-info h1").click()
        card.wait_for(state="detached")
        markers.first.click()
        card.wait_for()
        page.locator("#art-view").evaluate("e=>e.scrollTop+=100")
        card.wait_for(state="detached")
        page.locator("#art-view").evaluate("e=>e.scrollTop=0")
        markers.nth(1).click()
        card.wait_for()
        assert "AI 注释" in card.inner_text() and "Synthetic AI" in card.inner_text()
        page.keyboard.press("Escape")
        card.wait_for(state="detached")

        page.evaluate("""()=>{const ps=document.querySelectorAll('.lit-text-section p');
          const range=document.createRange();
          range.setStart(ps[0].firstChild,2);range.setEnd(ps[1].firstChild,4);
          const selection=getSelection();selection.removeAllRanges();selection.addRange(range);}""")
        page.get_by_role("button", name="注释", exact=True).click()
        page.get_by_role("menuitem", name="添加注释", exact=False).click()
        dialog = page.locator("dialog.lit-annotation-dialog")
        dialog.get_by_label("注释内容", exact=True).fill("跨段人工注释 UI 验收")
        dialog.get_by_role("button", name="保存注释", exact=True).click()
        dialog.wait_for(state="detached")
        saved = api("detail", {"id": info["work_id"]})["item"]
        assert len(saved["annotations"]) == 3 and "\n\n" in saved["annotations"][-1]["quote"]
        page.locator("#art-view").evaluate("e=>e.scrollTop=12000")
        page.wait_for_function("!document.querySelector('.lit-annotation-marker')")
        page.locator("#art-view").evaluate("e=>e.scrollTop=0")
        page.wait_for_function("document.querySelectorAll('.lit-annotation-marker').length===3")
        markers.first.click()
        card.wait_for()
        output = Path(".local/literature-features-ui")
        output.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(output / "annotation-card.png"))
        page.keyboard.press("Escape")

        page.get_by_role("button", name="查看资料 →", exact=True).click()
        page.locator(".lit-text-record button").last.click()
        dialog = page.locator("dialog.lit-chapter-dialog")
        lang = dialog.locator(".lit-text-metadata .lit-picker")
        pick(lang, "Français", "Français")
        dialog.get_by_role("button", name="保存正文", exact=True).click()
        dialog.wait_for(state="detached")
        saved = api("detail", {"id": info["work_id"]})["item"]
        assert saved["texts"][0]["language"] == "fr"
        assert len(saved["annotations"]) == 3 and not any(n["stale"] for n in saved["annotations"])

        page.get_by_role("button", name="← 文学作品", exact=True).click()
        new_entry(collection=True)
        dialog = page.locator("dialog.literature-dialog")
        dialog.get_by_label("作品集名称", exact=True).fill("UI 合成作品集")
        member_picker = dialog.locator(".lit-picker")
        member_picker.locator("summary").click()
        member_picker.locator('[role="checkbox"]').first.click()
        member_picker.get_by_role("button", name="加载更多", exact=True).click()
        page.wait_for_function(
            "document.querySelector('dialog .lit-picker')"
            ".querySelectorAll('[role=checkbox]').length===35"
        )
        member_picker.locator('[role="checkbox"]').last.click()
        selected = member_picker.evaluate("e=>e.values")
        dialog.locator(".lit-member-order li").last.get_by_role(
            "button", name="上移", exact=False
        ).click()
        dialog.get_by_role("button", name="保存作品集", exact=True).click()
        dialog.wait_for(state="detached")
        collections = api("list", {"kind": "collection"})["items"]
        created = next(c for c in collections if c["title"] == "UI 合成作品集")
        collection = api("detail", {"id": created["id"]})["item"]
        assert collection["member_ids"] == selected[::-1]
        assert page.locator(".lit-work-main .lit-work-card").count() == 2
        page.get_by_role("button", name="编辑作品集", exact=True).click()
        page.get_by_role("button", name="删除作品集", exact=True).click()
        page.locator('[data-literature-library="work"]').wait_for()
        assert api("list", {"kind": "work", "include_members": True})["total"] == 35
        assert api("list", {})["total"] == 34
        assert {w["id"] for w in api("list", {"limit": 100})["items"]} == root_ids
        assert api("list", {"kind": "collection"})["total"] == 1
        genre = page.locator(".lit-toolbar .lit-picker")
        genre.locator("summary").click()
        genre.locator("input").fill("经典")
        genre.get_by_role("checkbox").click()
        page.wait_for_function(
            "document.querySelectorAll('.lit-work-grid>.lit-work-card').length===1"
        )
        assert genre.locator("summary").inner_text().strip() == ""
        assert "has-selection" in genre.get_attribute("class")
        genre.get_by_role("button", name="清除", exact=True).click()
        page.wait_for_function(
            "document.querySelectorAll('.lit-work-grid>.lit-work-card').length===24"
        )
        assert "has-selection" not in genre.get_attribute("class")
        page.keyboard.press("Escape")
        page.screenshot(path=str(output / "library-toolbar.png"))
        outdated = browser.new_page()
        outdated.route(
            "**/ui-api/art/literature/list",
            lambda route: route.fulfill(
                json={
                    "items": [],
                    "total": 0,
                    "resume": None,
                    "capabilities": {"editing": True, "create_works": True},
                }
            ),
        )
        outdated.goto(BASE)
        outdated.get_by_text(
            "工作台后台尚未加载更新，请重启后台后刷新页面。", exact=True
        ).wait_for()
        assert outdated.locator(".lit-work-card").count() == 0
        outdated.close()
        mobile = browser.new_page(viewport={"width": 390, "height": 844})
        mobile.on("pageerror", lambda error: errors.append(str(error)))
        mobile.goto(BASE)
        mobile.locator(".lit-work-card").first.wait_for()
        assert mobile.locator(".lit-toolbar .lit-picker").count() == 1
        group = mobile.locator(".lit-toolbar .lit-picker")
        group.locator("summary").click()
        bounds = group.locator(".lit-picker-panel").bounding_box()
        assert bounds["x"] >= 0 and bounds["x"] + bounds["width"] <= 391, bounds
        assert group.locator("summary").inner_text().strip() == ""
        mobile.screenshot(path=str(output / "genre-picker-mobile.png"))
        mobile.keyboard.press("Escape")
        mobile.locator("[data-literature-create]").click()
        assert mobile.get_by_role("menuitem").count() == 2
        mobile.screenshot(path=str(output / "create-menu-mobile.png"))
        assert not errors, errors
        print(
            json.dumps(
                {
                    "passed": True,
                    "checks": [
                        "multi-select",
                        "language native-name search",
                        "optional work information",
                        "human/AI annotations",
                        "outside/scroll/Escape dismissal",
                        "cross-paragraph selection",
                        "virtualization",
                        "collection paging/order/delete",
                        "single text language editor",
                        "mobile picker bounds",
                        "mixed root and hidden members",
                        "collection breadcrumb return",
                        "outdated backend detection",
                        "icon-only Genre filter and reset",
                        "merged creation menu",
                    ],
                    "screenshot": str(output / "annotation-card.png"),
                },
                ensure_ascii=False,
            )
        )
        browser.close()


if __name__ == "__main__":
    main()
