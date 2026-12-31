"""Check the actual ShirLean shell, two workers and copied draft in a clean browser profile."""
import json
import os
from pathlib import Path
from typing import Any

import pytest
pytest.importorskip("playwright.sync_api")
from test_shirlean_workbench_ui import lab  # noqa: E402,F401


def capture(page: Any, name: str) -> None:
    if path := os.environ.get("SHIRLEAN_TEST_SCREEN"):
        page.screenshot(path=Path(path) / (name + ".png"))


def test_math_steps_and_export(lab: Any) -> None:
    page = lab
    editor = page.locator("#shirlean-source")
    initial = editor.input_value()
    starter = page.locator("#shirlean-doc").input_value()
    page.click("#shirlean-math")
    dlg = page.get_by_role("dialog", name="两棵树的加乘")
    ok = dlg.locator(".sl-math-status[data-state=ok]")
    ok.wait_for()
    assert "不成立" in dlg.locator(".sl-math-outcome").inner_text()
    capture(page, "workbench-math")
    dlg.get_by_text("作用与代入", exact=True).click()
    ok.wait_for()
    assert "11 份原稿，共 216 个判断" in ok.inner_text()
    assert "10 步可达" in dlg.locator(".sl-math-outcome").inner_text()
    assert dlg.locator("svg").count() == 2
    dlg.locator(".sl-math-picker").select_option("7")
    before = dlg.locator(".sl-math-source").text_content()
    assert "axis=4" in before and "逆读" in before
    dlg.get_by_text("下一步", exact=True).click()
    assert "rectangle.r" in dlg.locator(".sl-math-picker option:checked").inner_text()
    dlg.get_by_text("上一步", exact=True).click()
    assert dlg.locator(".sl-math-source").text_content() == before
    capture(page, "workbench-step7")
    files = []
    for kind in ("两式问题", "折线证书"):
        dlg.locator(".sl-math-export summary").click()
        with page.expect_download() as dl:
            dlg.locator(".sl-math-download", has_text=kind).click()
        files.append(json.loads(dl.value.path().read_text(encoding="utf-8")))
    assert files[0]["left"][0] == "sub"
    assert len(files[1]["steps"]) == 10
    assert files[1]["steps"][6]["dir"] == -1
    assert editor.input_value() == initial
    dlg.get_by_text("复制为新稿", exact=True).click()
    dlg.wait_for(state="hidden")
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert editor.input_value().strip() == before.strip()
    assert page.locator("#shirlean-doc").input_value() != starter
    page.click("#shirlean-replay")
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert "回放" in page.locator(".sl-status").inner_text()
    page.select_option("#shirlean-doc", starter)
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert editor.input_value() == initial
    page.click("#shirlean-math")
    assert dlg.locator(".sl-math-picker").input_value() == "7"
    dlg.get_by_text("交换次序", exact=True).click()
    ok.wait_for()
    assert "不存在" in dlg.locator(".sl-math-outcome").inner_text()
    assert dlg.locator("tr[data-diff=true]").count() == 2
    assert dlg.locator(".sl-math-picker option").count() == 1
    edit = dlg.locator(".sl-math-input")
    edit.fill("left=sum(x)\nright=x")
    assert not dlg.locator(".sl-math-source").is_visible()
    edit.press("Control+Enter")
    dlg.locator(".sl-math-status[data-state=error]").wait_for()
    assert not dlg.locator(".sl-math-export").is_visible()
    edit.fill(json.dumps(files[0]))
    edit.press("Control+Enter")
    ok.wait_for()
    assert "11 份原稿" in ok.inner_text()
    page.keyboard.press("Escape")
    dlg.wait_for(state="hidden")
    page.click("#kb-tab-entries")
    page.click("#kb-tab-shirlean")
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert page.locator("#shirlean-math").count() == 1
    assert editor.input_value() == initial


def test_math_readings_and_breakpoints(lab: Any) -> None:
    page = lab
    picker = page.locator("#shirlean-doc")
    ids = picker.locator("option").evaluate_all(
        "rows => rows.map(row => row.value).filter(i => i.startsWith('sm-'))"
    )
    assert len(ids) >= 7
    for item in ids:
        picker.select_option(item)
        page.wait_for_selector(".sl-status[data-state=ok]")
        page.click("#shirlean-replay")
        page.wait_for_selector(".sl-status[data-state=ok]")
        assert "回放" in page.locator(".sl-status").inner_text()
    page.click("#shirlean-math")
    page.wait_for_selector(".sl-math-status[data-state=ok]")
    for w in (320, 390, 720, 900, 1280):
        page.set_viewport_size({"width": w, "height": 852})
        page.wait_for_timeout(75)
        for field in ("dialog", "body", "head", "actions", "edit", "output"):
            assert page.locator(".sl-math-" + field).evaluate(
                "el=>el.scrollWidth<=el.clientWidth+1"
            ), (field, w)
        if w == 390:
            capture(page, "workbench-mobile")
            page.locator(".sl-math-sample", has_text="交换次序").click()
            page.wait_for_selector(".sl-math-status[data-state=ok]")
            page.locator(".sl-math-outcome").scroll_into_view_if_needed()
            capture(page, "workbench-mobile-result")
    page.get_by_role("dialog").get_by_text("关闭", exact=True).click()
    page.wait_for_selector(".sl-math-dialog", state="hidden")


def test_table_restore_and_draft(lab: Any) -> None:
    page = lab
    editor = page.locator("#shirlean-source")
    original = editor.input_value()
    original_id = page.locator("#shirlean-doc").input_value()
    page.click("#shirlean-math")
    page.wait_for_selector(".sl-math-status[data-state=ok]")
    dlg = page.locator(".sl-math-dialog")
    dlg.get_by_text("看合支表", exact=True).click()
    lab_view = dlg.locator(".st-model")
    lab_view.locator(".st-state[data-state=ok]").wait_for()
    assert lab_view.locator(".st-val").all_inner_texts() == ["3", "1", "4", "3"]
    capture(page, "workbench-table")
    for w in (320, 390, 719, 890, 1280):
        page.set_viewport_size({"width": w, "height": 845})
        page.wait_for_timeout(75)
        for field in (".sl-math-dialog", ".sl-math-head", ".st-model", ".st-side", ".st-work", ".st-result", ".st-nav"):
            assert page.locator(field).evaluate("el=>el.scrollWidth<=el.clientWidth+1"), (field, w)
        if w == 390:
            capture(page, "workbench-table-phone")
    lab_view.get_by_text("不能消去", exact=True).click()
    assert "消去未通过" in lab_view.locator(".st-state").inner_text()
    assert not lab_view.locator(".st-values").is_visible()
    assert not lab_view.locator(".st-links").is_visible()
    lab_view.get_by_text("五个记号", exact=True).click()
    lab_view.locator(".st-origin").fill("3")
    lab_view.locator(".st-origin").press("Control+Enter")
    assert "只能生成 1" in lab_view.locator(".st-state").inner_text()
    assert not dlg.locator(".sl-math-body").is_visible()
    dlg.get_by_text("看两棵树", exact=True).click()
    assert dlg.locator(".sl-math-outcome").is_visible()
    dlg.get_by_text("看合支表", exact=True).click()
    assert lab_view.locator(".st-origin").input_value() == "3"
    lab_view.get_by_text("五个记号", exact=True).click()
    with page.expect_download() as dl:
        lab_view.get_by_text("原稿 .shir", exact=True).click()
    source = dl.value.path().read_text(encoding="utf-8")
    assert "assume" in source
    assert editor.input_value() == original
    lab_view.get_by_text("复制为新稿", exact=True).click()
    dlg.wait_for(state="hidden")
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert editor.input_value() == source
    page.click("#shirlean-replay")
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert "回放" in page.locator(".sl-status").inner_text()
    page.locator("#shirlean-doc").select_option(original_id)
    assert editor.input_value() == original
    page.click("#shirlean-math")
    assert dlg.locator(".sl-math-body").is_visible()
    assert not lab_view.is_visible()
    page.keyboard.press("Escape")
    dlg.wait_for(state="hidden")


def test_axes_live_panel_and_replay(lab: Any) -> None:
    page = lab
    editor = page.locator("#shirlean-source")
    original = editor.input_value()
    first = page.locator("#shirlean-doc").input_value()
    page.click("#shirlean-math")
    dialog = page.locator(".sl-math-dialog")
    dialog.get_by_text("看多轴树", exact=True).click()
    desk = dialog.locator(".ax-desk")
    desk.locator(".ax-state[data-kind=ok]").wait_for()
    assert desk.locator(".ax-value").all_inner_texts() == ["不同", "不同", "相同"]
    assert desk.locator(".ax-views svg").count() == 2
    assert desk.locator(".ax-change[data-diff=true]").count() == 2
    capture(page, "workbench-axes")
    for width in (320, 390, 545, 805, 891, 1366):
        page.set_viewport_size({"width": width, "height": 840})
        page.wait_for_timeout(70)
        for key in (".sl-math-dialog", ".sl-math-head", ".ax-desk", ".ax-side", ".ax-work", ".ax-tabs"):
            assert page.locator(key).evaluate("el=>el.scrollWidth<=el.clientWidth+1"), (key,width)
        if width == 390:
            capture(page, "workbench-axes-mobile")
    desk.get_by_text("怎样相等", exact=True).click()
    verified = desk.locator(".ax-verified[data-kind=ok]")
    verified.wait_for()
    assert "14 条条件" in verified.inner_text()
    desk.get_by_text("下一步", exact=True).click()
    assert desk.locator(".ax-stepbar select").input_value() == "1"
    assert desk.locator(".ax-route svg").count() == 2
    capture(page, "workbench-axes-proof")
    saved = {}
    for label in ("改写记录", "原稿 .shir", "内核证书"):
        with page.expect_download() as dl:
            desk.get_by_text(label,exact=True).click()
        saved[label] = dl.value.path().read_text(encoding="utf8")
    assert json.loads(saved["内核证书"])["source"] == saved["原稿 .shir"]
    assert json.loads(saved["改写记录"])["path"]["mode"] == "M"
    desk.locator("input[type=file]").set_input_files(
        {"name":"steps.json","mimeType":"application/json","buffer": saved["改写记录"].encode()})
    desk.locator(".ax-state",has_text="逐步回放通过").wait_for()
    verified.wait_for()
    desk.get_by_text("比较筒", exact=True).click()
    verified.wait_for()
    assert "0 条条件" in verified.inner_text()
    desk.get_by_label("填写方式", exact=True).select_option("M")
    assert "不同类" in desk.locator(".ax-verified[data-kind=none]").inner_text()
    assert not desk.get_by_text("复制为新稿", exact=True).count()
    desk.get_by_label("填写方式", exact=True).select_option("N")
    desk.get_by_label("逆写到哪里", exact=True).select_option("2")
    verified.wait_for()
    assert "30 条条件" in verified.inner_text() and "添名读数" in verified.inner_text()
    assert "15 个新名" in desk.locator(".ax-results").inner_text()
    capture(page, "workbench-tubes")
    desk.get_by_label("筒的两端", exact=True).select_option("MR")
    desk.get_by_label("比较阶数", exact=True).select_option("1")
    desk.get_by_label("填写方式", exact=True).select_option("M")
    verified.wait_for()
    assert "20 条条件" in verified.inner_text()
    assert "cylinder(P, Q, [h0], axis=1)" in desk.locator(".ax-results pre").text_content()
    desk.get_by_text("两支同换", exact=True).click()
    desk.get_by_text("原树接合", exact=True).click()
    verified.wait_for()
    assert "18 条条件" in verified.inner_text()
    assert "恰用 3 个名字" in desk.locator(".ax-results").inner_text()
    assert "两支同引第 2 份" in desk.locator(".ax-results").inner_text()
    with page.expect_download() as dl:
        desk.get_by_text("原树比较记录", exact=True).click()
    path = dl.value.path()
    desk.locator("input[type=file]").set_input_files(
        {"name":"原树.json","mimeType":"application/json","buffer":path.read_bytes()})
    desk.locator(".ax-state",has_text="原树记录已按当前输入复核").wait_for()
    verified.wait_for()
    desk.get_by_text("指定重面", exact=True).click()
    desk.get_by_text("原树接合", exact=True).click()
    assert "结尾的目标面逐字相同" in desk.locator(".ax-results").inner_text()
    assert not desk.get_by_text("内核证书",exact=True).count()
    desk.get_by_text("试括号", exact=True).click()
    verified.wait_for()
    assert "5 种括号，3 种有解" in desk.locator(".ax-work").inner_text()
    assert "0 条条件" in verified.inner_text()
    capture(page,"workbench-axes-brackets")
    assert desk.locator("[data-audit=ok]").count() == 1
    desk.get_by_text("两处同转", exact=True).click()
    desk.get_by_text("怎样改括号", exact=True).click()
    verified.wait_for()
    assert "必须同改 2 处" in desk.locator(".ax-results").inner_text()
    desk.get_by_label("添名的范围", exact=True).select_option("1")
    verified.wait_for()
    assert "18 条条件" in verified.inner_text()
    capture(page,"workbench-axes-sync")
    desk.get_by_text("无处落笔", exact=True).click()
    assert "真复合" in desk.locator(".ax-results").inner_text()
    assert not desk.get_by_text("原稿 .shir",exact=True).count()
    desk.get_by_text("一份反例", exact=True).click()
    verified.wait_for()
    assert "本次能接　A" in desk.locator(".ax-results").inner_text()
    desk.get_by_label("怎样填写", exact=True).select_option("small")
    verified.wait_for()
    assert "本次全部能接" in desk.locator(".ax-results").inner_text()
    desk.get_by_text("返回多轴树", exact=True).click()
    desk.get_by_text("轴列", exact=True).click()
    desk.get_by_text("一三二往复", exact=True).click()
    verified.wait_for()
    assert "216 条条件" in verified.inner_text()
    assert "23 个头部" in desk.locator(".ax-results").inner_text()
    capture(page,"workbench-axes-period")
    desk.get_by_text("一二三分支", exact=True).click()
    assert "找不到始终" in desk.locator(".ax-results").inner_text()
    assert not desk.get_by_text("原稿 .shir",exact=True).count()
    desk.get_by_text("三层 · 2,4", exact=True).click()
    verified.wait_for()
    assert "下一层不能再统一选轴" in desk.locator(".ax-results").inner_text()
    assert "192 条条件" in verified.inner_text()
    desk.get_by_label("依次取的轴",exact=True).fill("0")
    assert not desk.get_by_text("内核证书",exact=True).count()
    desk.get_by_text("新增接合", exact=True).click()
    assert desk.locator(".ax-value").all_inner_texts() == ["未形成","未形成","相同"]
    desk.get_by_text("改写证明",exact=True).click()
    verified.wait_for()
    desk.get_by_text("不能接合",exact=True).click()
    assert "未形成" in desk.locator(".ax-state").inner_text()
    query = desk.locator(".ax-editor")
    query.fill("P = row(4, 3)\nQ = e(1)")
    query.press("Control+Enter")
    assert "末项" in desk.locator(".ax-state[data-kind=error]").inner_text()
    assert not desk.locator(".ax-views").count()
    desk.get_by_text("两列四叶",exact=True).click()
    dialog.get_by_text("看合支表",exact=True).click()
    dialog.locator(".st-model").wait_for()
    assert not desk.is_visible()
    dialog.get_by_text("看多轴树",exact=True).click()
    desk.wait_for()
    assert desk.is_visible()
    assert not dialog.locator(".st-model").is_visible()
    desk.get_by_text("怎样相等",exact=True).click()
    verified.wait_for()
    assert editor.input_value() == original
    desk.get_by_text("复制为新稿",exact=True).click()
    dialog.wait_for(state="hidden")
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert editor.input_value() == saved["原稿 .shir"]
    page.click("#shirlean-replay")
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert "回放" in page.locator(".sl-status").inner_text()
    page.select_option("#shirlean-doc",first)
    assert editor.input_value() == original
    page.click("#shirlean-math")
    assert dialog.locator(".sl-math-body").is_visible()
    page.keyboard.press("Escape")
    dialog.wait_for(state="hidden")

def test_cycle_paths_and_licensed_drafts(lab: Any) -> None:
    page = lab
    doc = page.locator("#shirlean-doc")
    editor = page.locator("#shirlean-source")
    original, first = editor.input_value(), doc.input_value()
    page.click("#shirlean-math")
    dlg = page.locator(".sl-math-dialog")
    dlg.get_by_text("看整圈", exact=True).click()
    desk = dlg.locator(".cy-desk")
    desk.wait_for()
    result = desk.locator(".cy-work")
    assert "左分配在这里失败" in result.inner_text()
    for width in (320, 390, 720, 900, 1280):
        page.set_viewport_size({"width": width, "height": 852})
        for selector in (".sl-math-head", ".sl-math-actions", ".cy-desk", ".cy-side", ".cy-work", ".cy-body"):
            assert dlg.locator(selector).evaluate(
                "e => e.scrollWidth <= e.clientWidth + 1"
            ), (selector, width)
        if width in (390, 1280):
            capture(page, f"workbench-cycle-{width}")
    desk.get_by_text("读出自然数", exact=True).click()
    desk.get_by_text("试零与三", exact=True).click()
    assert "0 × 3 = 0" in result.inner_text()
    assert "1 × 7 = 7" in result.inner_text()
    desk.get_by_text("行读与列读", exact=True).click()
    assert "不能靠这些方格相连" in result.inner_text()
    desk.get_by_text("3 × 3　格 2 与格 6 同名", exact=True).click()
    assert "重放 4 次交换" in result.inner_text()
    desk.get_by_text("生成方格原稿", exact=True).click()
    desk.get_by_label("所要的阶数").select_option("4")
    page.keyboard.press("Control+Enter")
    done = desk.locator(".cy-status[data-type=ok]")
    done.wait_for()
    assert "152 条条件" in done.inner_text()
    assert editor.input_value() == original
    dlg.get_by_text("看多轴树", exact=True).click()
    dlg.locator(".ax-desk").wait_for()
    assert not desk.is_visible()
    dlg.get_by_text("看整圈", exact=True).click()
    desk.get_by_text("两条路", exact=True).click()
    desk.get_by_text("闭环长短不一", exact=True).click()
    desk.get_by_text("生成方格原稿", exact=True).click()
    desk.get_by_text("检查并重放", exact=True).click()
    done.wait_for()
    desk.get_by_text("找出和", exact=True).click()
    assert "走 2 步方格" in result.inner_text()
    desk.get_by_text("逐步看两条路", exact=True).click()
    assert "存在方格路径" in result.inner_text()
    desk.get_by_text("找出和", exact=True).click()
    desk.get_by_text("三点六箭", exact=True).click()
    assert "允许方格后有 49 类" in result.inner_text()
    desk.get_by_text("双瓣五元和", exact=True).click()
    desk.get_by_text("带着这张表看圈与矩阵", exact=True).click()
    assert "任何两份填写都将相同" in result.inner_text()
    desk.get_by_text("两条二步圈", exact=True).click()
    assert "这两次代入不能交换" in result.inner_text()
    desk.get_by_text("从正表取零", exact=True).click()
    assert "Z + XW" in result.inner_text()
    with page.expect_download() as record:
        desk.get_by_text("保存圈数记录", exact=True).click()
    import json as json_record
    data = json_record.loads(record.value.path().read_text(encoding="utf-8"))
    assert data["calculation"]["pq"] == [[1, 0], [0, 0]]
    assert data["calculation"]["qp"] == [[0, 0], [0, 1]]
    desk.get_by_text("生成代入原稿", exact=True).click()
    page.keyboard.press("Control+Enter")
    done.wait_for()
    assert "24 条条件" in done.inner_text()
    desk.get_by_text("回到圈数矩阵", exact=True).click()
    assert editor.input_value() == original
    desk.get_by_text("逐层写筒", exact=True).click()
    desk.get_by_text("五步三阶", exact=True).click()
    desk.get_by_text("检查并重放", exact=True).click()
    done.wait_for()
    with page.expect_download() as download:
        desk.get_by_text("保存 .shir", exact=True).click()
    saved = download.value.path().read_text(encoding="utf-8")
    assert "axis=3" in saved
    desk.get_by_text("复制为新稿", exact=True).click()
    dlg.wait_for(state="hidden")
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert editor.input_value() == saved
    page.click("#shirlean-replay")
    page.wait_for_selector(".sl-status[data-state=ok]")
    assert "回放" in page.locator(".sl-status").inner_text()
    doc.select_option(first)
    assert editor.input_value() == original
