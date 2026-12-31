"""Regression for conversation references in a real browser with synthetic records."""

import re
from pathlib import Path

import pytest

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"


@pytest.fixture(scope="module")
def browser():
    with playwright.sync_playwright() as driver:
        instance = driver.chromium.launch(channel="msedge", headless=True)
        yield instance
        instance.close()


@pytest.fixture
def page(browser):
    page = browser.new_page()
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    index = (WEB / "index.html").read_text("utf-8")
    template = re.search(r'<template id="prose-assets">.*?</template>', index, re.S)[0]
    html = (
        '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/assets/app.css">'
        '<link rel="stylesheet" href="/assets/design.css">'
        '<link rel="stylesheet" href="/assets/assistant.css">'
        '<link rel="stylesheet" href="/assets/assistant-sources.css">'
        "<style>body {display:block;margin:0;overflow:auto;}main{padding:15px}</style>"
        + template
        + '<main></main><script src="/assets/workspace-assets.js"></script>'
        '<script src="/assets/assistant-sources.js"></script>'
    )

    def respond(route):
        url = route.request.url
        if url == "http://example.test/":
            route.fulfill(content_type="text/html", body=html)
        elif url.startswith("http://example.test/assets/"):
            asset = WEB / url.split("/assets/", 1)[1]
            if asset.resolve().is_relative_to(WEB) and asset.is_file():
                route.fulfill(path=str(asset))
            else:
                route.abort()
        else:
            route.abort()

    page.route("**/*", respond)
    page.goto("http://example.test/")
    page.evaluate("""() => {
        window.main = document.querySelector('main');
        window.visited = [];
        window.read = hit => visited.push(hit.id);
        window.ref = {source:'knowledge', id:'a', n:1, title:'测试卡', revision:2, tokens:80};
        window.trace = {query:'找依据', ms:1234,
          plan:{queries:['第一条扩展'], steps:['核对条件'], hyde:true},
          channels:{primary:{actual_mode:'medium',count:3,channels:{lexical:4,dense:2}},
            file:{count:1},hop:{query:'进一步检索',count:2}}};
        window.meta = {mode:'research', context:{used:[ref], estimated_input:240, window:4096,
          reserved_output:512, history_tokens:36, scopes:['knowledge','query']},
          trace, calls:[{role:'chat', model:'sample', input:157, output:23, status:'ok',
            reasoning_summary:'公开的摘要', reasoning_content:'不要显示内部信息'}]};
    }""")
    yield page
    page.close()
    assert not errors


def test_chat_citations_and_academic_markup_are_readable_and_inert(page):
    page.evaluate(r"""() => {
        const node = document.createElement('div');
        main.append(node, ShirosSources.refs(meta, read));
        ShirosSources.renderText(node,':::theorem 关系\n**结论** $a^2$ [1] [2]\n:::\n\n' +
          '1. 先核对\n2. 再引用\n\n```python\nprint([1])\n```\n' +
          '<img src=x onerror=alert(1)> [危险](javascript:alert(1))', meta, read);
    }""")
    page.locator(".as-prose .katex").first.wait_for()
    assert page.locator(".kb-env-badge").inner_text() == "定理"
    assert page.locator(".as-prose li").count() == 2
    assert page.locator("pre code").inner_text() == "print([1])"
    assert page.locator("main img, main a, .kb-code-run").count() == 0
    assert page.locator(".as-inline").count() == 1
    page.locator(".as-inline").click()
    page.locator(".as-ref").click()
    assert page.evaluate("visited") == ["a", "a"]
    page.get_by_text("推理摘要", exact=False).first.click()
    assert page.get_by_text("公开的摘要").is_visible()
    page.get_by_text("处理过程", exact=False).first.click()
    details = page.locator(".as-steps").inner_text()
    for expected in ("第一条扩展", "进一步检索", "向量 2", "输入 157 / 输出 23", "预计输入 240"):
        assert expected in details
    assert "不要显示内部信息" not in page.locator("main").text_content()
    assert page.locator("pre").count() == 1


def test_search_and_generation_separate_candidates_from_references(page):
    page.evaluate("""() => {
        window.pinned=[];
        const hit = {...ref, title:'搜索结果', text:'**内容**', lexical_score:1, rerank_score:0,
          semantic_score:-0.01, rrf:0.11, fusion_rank:3, start:0, end:6};
        const data = {mode:'medium', results:[hit], trace, context:meta.context};
        const pin = hit => pinned.push(hit.id);
        main.append(ShirosSources.results(data,{search:true,read,pin}),
          ShirosSources.results(data,{search:false,read,pin}));
    }""")
    assert page.locator(".as-list .as-hit").count() == 1
    page.locator(".as-title").first.click()
    page.locator(".as-action", has_text="固定").first.click()
    assert page.evaluate("[visited,pinned]") == [["a"], ["a"]]
    page.get_by_text("排序依据").click()
    assert "向量相似度" in page.locator(".as-hit").inner_text()
    assert "0.11" in page.locator(".as-hit dd").all_text_contents()
    page.get_by_text("检索候选", exact=False).first.click()
    page.locator(".as-list .as-hit").nth(1).wait_for()
    assert page.locator("pre, .as-ref").count() == 0
    assert "[object Object]" not in page.locator("main").text_content()


def test_original_exact_codepoint_range_and_long_document_navigation(page):
    page.evaluate(r"""() => {
        const text='头😀**依据** 后文\n'+'段落'.repeat(10000)+'终点';
        main.append(ShirosSources.original({...ref, start:2, end:8}, {text}));
    }""")
    page.locator(".as-reader strong").wait_for()
    assert page.locator(".as-reader").inner_text() == "依据"
    page.get_by_text("查看全文").click()
    assert "头😀" in page.locator(".as-reader").inner_text()
    page.get_by_text("下一段").click()
    assert "终点" in page.locator(".as-reader").inner_text()
    page.get_by_text("返回片段").click()
    assert page.locator(".as-reader").inner_text() == "依据"


def test_narrow_layout_and_safe_fallback_for_older_history(page):
    page.set_viewport_size({"width": 340, "height": 820})
    page.evaluate(r"""() => {
        document.documentElement.dataset.colorMode='dark';
        const source = {...ref, title:'LongTitle'.repeat(120)};
        main.append(ShirosSources.refs({context:{used:[source]}, citations:'missing'}, read));
        const node = document.createElement('div');
        main.append(node);
        ShirosSources.renderText(node,'过时的回答');
        ShirosSources.renderText(node,'```lean\n#check '+ 'x'.repeat(200) +'\n```');
    }""")
    page.locator("pre").wait_for()
    assert "过时的回答" not in page.locator("main").inner_text()
    assert "未标注" in page.locator("main").inner_text()
    assert page.locator("main").evaluate("node => node.scrollWidth <= node.clientWidth")


def test_partial_source_across_pages_and_single_warning_for_chat(page):
    page.evaluate("""() => {
        const text='头😀'+'章'.repeat(18000)+'尾文';
        main.append(ShirosSources.original({...ref, start:2, end:18003}, {text}));
        const data={trace, evidence:{status:'insufficient'}, results:[]};
        main.append(ShirosSources.results(data,{search:false,read}));
        main.append(ShirosSources.refs({...meta,...data}, read));
    }""")
    assert page.locator(".as-notice").count() == 1
    page.get_by_text("下一段").click()
    assert page.locator(".as-reader").inner_text() == "尾"
    page.get_by_text("上一段").click()
    assert page.locator(".as-reader").inner_text() == "章" * 18000


def test_grouped_references_keep_text_and_only_link_valid_numbers(page):
    page.evaluate("""() => {
        const node = document.createElement('div');
        main.append(node);
        meta.context.used.push({...ref,id:'b',n:2});
        ShirosSources.renderText(node,'依据 [1, 2] 【2、9】 和 `array[1,2]`', meta, read);
    }""")
    page.locator(".as-inline").first.wait_for()
    assert page.locator(".as-inline").all_text_contents() == ["1", "2", "2"]
    assert "依据 [1, 2] 【2、9】 和 array[1,2]" in page.locator("main").inner_text()
    for link in page.locator(".as-inline").all():
        link.click()
    assert page.evaluate("visited") == ["a", "b", "b"]
