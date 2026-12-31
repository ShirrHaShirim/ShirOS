"""Offline browser tests for ShirCode's editor and shared live panel."""

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"

FORM = {
    "panel": "form-one",
    "attachments": {"count": 6, "bytes": 131072, "extensions": ["txt", "py", "md"]},
    "form": {
        "title": "选择格式 <img src=x>",
        "fields": [
            {"type": "select", "label": "格式", "id": "style", "options": ["普通", "详细"]},
            {"type": "range", "label": "数量", "id": "size", "min": 1, "max": 9},
            {"type": "toggle", "label": "注释", "id": "comment"},
            {"type": "text", "label": "标题", "id": "name"},
        ],
    },
}


@pytest.fixture
def page() -> Iterator[Any]:
    with playwright.sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 1300, "height": 900})
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.set_default_timeout(5000)
        page.route(
            "**/*",
            lambda route: route.fulfill(content_type="text/html", body="<main><pre></pre></main>"),
        )
        page.goto("http://127.0.0.1:39999")
        for name in ("app.css", "assistant.css", "shircode.css", "shircode-delegation.css"):
            page.add_style_tag(path=WEB / name)
        for name in ("shircode-diff.js", "shircode-delegation.js", "shircode.js"):
            page.add_script_tag(path=WEB / name)
        page.evaluate(r"""()=>{
          window.calls=[];
          window.fetch=async(url,opts)=>{
            const data=JSON.parse(opts.body);
            if(url.endsWith("/state")){
              return Response.json({shircode_available:true,settings_revision:"ok",
                settings:{roles:{},profiles:{}}});
            }
            calls.push({url,data});
            if(url.endsWith("/shircode")){
              return new Response(new ReadableStream({start(controller){
                const encoder=new TextEncoder();
                window.emit=event=>controller.enqueue(encoder.encode(JSON.stringify(event)+"\n"));
                window.end=()=>controller.close();
              }}));
            }
            return Response.json({accepted:true,input_id:"n"+calls.length});
          };
        }""")
        yield page
        browser.close()
        assert not errors


def drop(page: Any, files: list[list[str]]) -> None:
    page.get_by_label("补充说明").evaluate(
        """(node,files)=>{
      const dataTransfer=new DataTransfer();
      for(const [name,body] of files)dataTransfer.items.add(new File([body],name));
      for(const type of ["dragover","drop"]){
        const e=new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer});
        node.dispatchEvent(e);
        if(!e.defaultPrevented)throw Error("drop escaped the panel");
      }
    }""",
        files,
    )


def choose(page: Any) -> None:
    page.get_by_label("格式", exact=True).select_option("详细")
    page.get_by_label("数量", exact=True).press("End")
    page.get_by_label("注释", exact=True).check()
    page.get_by_label("标题", exact=True).fill("案例")
    page.get_by_label("补充说明").fill("兼容 UTF-8")


def test_editor_steer_queue_and_drop_reply_preserve_history_and_run(page: Any) -> None:
    page.evaluate("ShirCode.open({instruction:'写示例'})")
    page.click("#sc-go")
    page.wait_for_selector(".sc-live")
    page.evaluate("""()=>{
      emit({step:"生成中"});
      emit({summary:"公开摘要"});
      emit({reasoning:"测试服务返回的推理"});
      emit({delta:"阶段一"});
    }""")
    page.get_by_text("公开摘要", exact=True).wait_for()
    assert not page.get_by_text("测试服务返回的推理", exact=True).is_visible()
    page.get_by_text("模型返回的推理内容").click()
    assert page.get_by_text("测试服务返回的推理", exact=True).is_visible()
    note = page.get_by_placeholder("补充要求…")
    note.fill("下一项")
    page.get_by_role("button", name="排队", exact=True).click()
    note.fill("增加用例")
    note.press("Enter")
    page.wait_for_function("calls.length===3")
    assert page.locator(".sc-queued p").count() == 2
    page.evaluate("""()=>{
      emit({continue:"补充要求 增加用例",consumed:["n3"],queued:1,checkpoint:true});
    }""")
    page.get_by_text("阶段结果", exact=True).wait_for()
    assert page.locator(".sc-queued p").count() == 1
    assert "下一项" in page.inner_text(".sc-queued")
    page.evaluate("(data)=>emit(data)", FORM)
    choose(page)
    assert not page.locator(".sc-live img").count()
    drop(page, [["sample.py", "print(42)"], ["notes.md", "附注"]])
    page.get_by_role("button", name="移除 notes.md").click()
    assert page.evaluate("calls.length") == 3
    page.get_by_role("button", name="提交并继续").click()
    page.wait_for_function("calls.length===4")
    calls = page.evaluate("calls")
    assert len({call["data"]["run_id"] for call in calls}) == 1
    assert [call["data"]["code_input"]["kind"] for call in calls[1:]] == [
        "queue",
        "steer",
        "answer",
    ]
    assert calls[-1]["data"]["code_input"] == dict(
        kind="answer",
        panel="form-one",
        values=dict(style="详细", size=9, comment=True, name="案例"),
        text="兼容 UTF-8",
        files=[dict(name="sample.py", content="print(42)")],
    )
    page.evaluate("""()=>{
      window.stage={question:"写示例",answer:"print(1)",proposal:true};
      emit({continue:"后续任务 下一项",consumed:["n2"],queued:0,checkpoint:true,stage});
      const writeText=async text=>window.saved=text;
      Object.defineProperty(navigator,"clipboard",{value:{writeText}});
    }""")
    page.locator(".sc-live-stage button").click()
    assert page.evaluate("saved") == "print(1)"
    page.evaluate("""()=>{
      emit({done:true, code:"print(42)",calls:[],stages:[stage],
        interactions:["增加用例","sample.py"]});end();
    }""")
    page.wait_for_selector("#sc-apply:enabled")
    page.locator(".sc-live-stage summary").click()
    assert page.inner_text(".sc-live-stage pre") == "print(1)"
    page.locator("#sc-details summary").click()
    assert "增加用例" in page.inner_text("#sc-details")
    assert "sample.py" in page.inner_text("#sc-details")
    assert "测试服务返回的推理" not in page.inner_text("#sc-details")


def test_form_stop_notifies_server_and_removes_controls(page: Any) -> None:
    page.evaluate("ShirCode.open({instruction:'等待回答'})")
    page.click("#sc-go")
    page.wait_for_selector(".sc-live")
    page.evaluate("(data)=>emit(data)", FORM)
    page.wait_for_selector(".sc-live-form")
    page.click("#sc-stop")
    page.wait_for_selector(".sc-live-form", state="detached")
    page.evaluate("end()")
    page.wait_for_selector("#sc-go:enabled")
    calls = page.evaluate("calls")
    assert [item["url"] for item in calls] == [
        "/ui-api/assistant/shircode",
        "/ui-api/assistant/stop",
    ]
    assert calls[0]["data"]["run_id"] == calls[1]["data"]["run_id"]
    assert "已停止" in page.inner_text("#sc-note")


def test_external_form_decline_preserves_files_and_user_can_resubmit(page: Any) -> None:
    page.set_viewport_size(dict(width=370, height=760))
    page.evaluate(
        """data=>{
        const host=document.querySelector("main");
        const {signal}=new AbortController();
        window.live=ShirCode.livePanel(host,host.querySelector("pre"),"test",signal,true);
        live.receive(data);
    }""",
        FORM,
    )
    choose(page)
    drop(page, [["binary.exe", "invalid"]])
    page.locator(".sc-live-warning").get_by_text("不是支持的文本", exact=False).wait_for()
    drop(page, [["sample.py", "print(42)"]])
    page.get_by_text("sample.py", exact=True).wait_for()
    assert page.evaluate("document.body.scrollWidth<=innerWidth+1")
    prompts = []

    def decline(dialog: Any) -> None:
        prompts.append(dialog.message)
        dialog.dismiss()

    page.once("dialog", decline)
    submit = page.get_by_role("button", name="提交并继续")
    submit.click()
    assert len(prompts) == 1 and "sample.py" in prompts[0] and "附件全文" in prompts[0]
    assert page.evaluate("calls.length") == 0
    assert page.get_by_label("补充说明").input_value() == "兼容 UTF-8"
    page.once("dialog", lambda d: d.accept())
    submit.click()
    assert page.evaluate("calls[0].data.code_input.confirm_external===true")
    assert page.evaluate("calls[0].data.code_input.files[0].content") == "print(42)"


def test_ack_behind_stream_does_not_restore_consumed_queue_entry(page: Any) -> None:
    page.evaluate("""async ()=>{
      const host=document.querySelector("main");
      const {signal}=new AbortController();
      const live=ShirCode.livePanel(host,host.querySelector("pre"),"test",signal,false);
      window.fetch=async()=>{
        live.receive({continue:"后续任务 已开始",consumed:["n"],queued:0});
        return Response.json({accepted:true,input_id:"n"});
      };
      await live.submit({kind:"queue",text:"已开始"});
      live.receive({done:true});
    }""")
    assert not page.locator(".sc-queued p").count()
    assert "继续处理中" not in page.inner_text(".sc-live")


@pytest.mark.parametrize("approve", [True, False])
def test_team_selection_count_submission_skip_and_worker_progress(page: Any, approve: bool) -> None:
    page.set_viewport_size(dict(width=390, height=760))
    page.evaluate("""()=>{
      const host=document.querySelector("main");
      const {signal}=new AbortController();
      window.live=ShirCode.livePanel(host,host.querySelector("pre"),"task",signal,false);
      live.receive({panel:"plan-1",team:{
        reason:"独立核对 <img src=x>",tasks:["实现功能","检查边界","检查效率"]
      }});
    }""")
    assert not page.locator(".sc-live-team img").count()
    assert page.evaluate("document.body.scrollWidth<=innerWidth+1")
    count = page.get_by_role("spinbutton", name="子智能体数量")
    checks = page.locator(".sc-team-list input")
    assert count.input_value() == "3"
    count.fill("1")
    assert [checks.nth(i).is_checked() for i in range(3)] == [True, False, False]
    checks.nth(0).uncheck()
    assert page.get_by_role("button", name="启动 0 个").is_disabled()
    checks.nth(2).check()
    count.fill("2")
    assert [checks.nth(i).is_checked() for i in range(3)] == [True, False, True]
    assert page.evaluate("calls.length") == 0
    submit = "启动 2 个" if approve else "独立完成"
    page.get_by_role("button", name=submit, exact=True).click()
    page.wait_for_function("calls.length===1")
    call = page.evaluate("calls[0]")
    assert call["url"] == "/ui-api/assistant/shircode-input"
    assert call["data"]["run_id"] == "task"
    if not approve:
        assert call["data"]["code_input"] == dict(kind="skip", panel="plan-1")
        assert "已跳过分工" in page.inner_text(".sc-live-team")
        assert not page.locator(".sc-team-list").count()
        return
    assert call["data"]["code_input"] == dict(
        kind="answer", panel="plan-1", values={"0": True, "1": False, "2": True}
    )
    assert "检查边界" not in page.inner_text(".sc-team-list")
    assert not page.locator(".sc-team-actions").count()
    page.evaluate("""()=>{
      live.receive({worker:{id:"2",state:"running"}});
      live.receive({worker:{id:"0",state:"done"}});
    }""")
    assert "进行中" in page.inner_text('.sc-team-list [data-index="2"]')
    assert "已完成" in page.inner_text('.sc-team-list [data-index="0"]')
    page.evaluate('live.receive({worker:{id:"2",state:"failed"}})')
    assert "由主模型核对" in page.inner_text('.sc-team-list [data-index="2"]')
