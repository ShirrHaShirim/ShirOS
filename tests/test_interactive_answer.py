"""Exercise the real Markdown renderer and interactive controls in offline Edge."""

import json
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest

from shiros.interactive_answer import INSTRUCTIONS

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).parents[1] / "src/shiros/apps/web"
SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 68">'
    '<title>由左向右</title><g transform="translate(0 4)">'
    '<path d="M8 24H230L212 6M230 24L212 42" stroke="currentColor" fill="none"/>'
    '<text x="12" y="55" font-size="14">流程 A → B</text></g></svg>'
)


@pytest.fixture(scope="module")
def browser() -> Iterator[Any]:
    with playwright.sync_playwright() as driver:
        instance = driver.chromium.launch(channel="msedge", headless=True)
        yield instance
        instance.close()


@pytest.fixture
def page(browser: Any) -> Iterator[Any]:
    page = browser.new_page(viewport={"width": 800, "height": 780})
    errors: list[str] = []
    page.set_default_timeout(3500)
    page.on("pageerror", lambda exc: errors.append(str(exc)))

    def reject_request(route: Any) -> None:
        errors.append(route.request.url)
        route.abort()

    page.route("**/*", reject_request)
    page.set_content(
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8">'
        '<body><div id="ai-workspace"><main class="ai-line as-prose"></main></div>'
        "<textarea></textarea></body></html>"
    )
    for css in (
        "app",
        "design",
        "assistant",
        "assistant-sources",
        "folio-chat",
        "interactive-answer",
    ):
        page.add_style_tag(path=str(WEB / f"{css}.css"))
    page.add_style_tag(content="main{width:100%;padding:16px}body{display:block;overflow:auto}")
    for script in ("kb-render", "interactive-answer"):
        page.add_script_tag(path=str(WEB / f"{script}.js"))
    page.evaluate("""() => {
      window.main = document.querySelector('main');
      window.prompts = [];
      window.copies = [];
      Object.defineProperty(navigator, 'clipboard', {configurable: true,
        value: {writeText: async text => copies.push(text)}});
      window.paint = raw => {
        ShirosKBRender.renderMarkdown(raw, main, {excerpt:true});
        return ShirosInteractive.enhance(main, raw, {onPrompt: text => {
          prompts.push(text);
          document.querySelector('textarea').value = text;
        }});
      };
    }""")
    yield page
    page.close()
    assert not errors


def test_instructions_and_inline_actions(page: Any) -> None:
    assert page.evaluate("ShirosInteractive.instructions") == INSTRUCTIONS
    assert page.evaluate("paint", INSTRUCTIONS) == 6
    raw = (
        "**已验证** `ui:expand|查看原理|体积随温度变化`，"
        "`ui:copy|复制参数|a|b` 或 `ui:prompt|再举一例|用 10°C 举例`。"
        f"方向 `ui:svg|流向|{SVG}`"
    )
    assert page.evaluate("paint", raw) == 4
    assert page.evaluate("raw => ShirosInteractive.enhance(main,raw)", raw) == 0
    assert page.locator("main p strong").inner_text() == "已验证"
    assert page.locator("main p button").count() == 3
    assert page.get_by_role("img", name="流向").is_visible()
    assert page.evaluate("[prompts, copies]") == [[], []]
    expand = page.get_by_role("button", name="查看原理")
    assert expand.get_attribute("aria-expanded") == "false"
    assert not page.locator(".sia-note").is_visible()
    expand.press("Space")
    assert page.locator(".sia-note").is_visible()
    assert expand.get_attribute("aria-expanded") == "true"
    expand.click()
    assert not page.locator(".sia-note").is_visible()
    page.get_by_role("button", name="复制参数").click()
    assert page.evaluate("copies") == ["a|b"]
    assert page.get_by_role("status").inner_text() == "已复制"
    page.get_by_role("button", name="再举一例").press("Enter")
    assert page.locator("textarea").input_value() == "用 10°C 举例"
    assert page.evaluate("prompts") == ["用 10°C 举例"]
    page.evaluate("() => { navigator.clipboard.writeText = () => Promise.reject(); }")
    page.locator(".sia-copy").click()
    assert page.get_by_role("status").inner_text() == "请手动复制 · a|b"


def test_documented_examples_render(page: Any) -> None:
    doc = (WEB.parents[3] / "docs/interactive-answer.md").read_text("utf-8")
    examples = re.findall(r"^```(\S+)\n(.*?)\n```$", doc, re.M | re.S)
    assert len(examples) == 4
    for language, body in examples:
        if language == "markdown":
            assert page.evaluate("paint", body) == 4
        else:
            assert page.evaluate("paint", f"```{language}\n{body}\n```") == 1


def test_choice_and_svg_layout(page: Any) -> None:
    choice = {
        "type": "choice",
        "label": "时间尺度",
        "options": [
            {"label": "按日", "text": "看波动"},
            {"label": "按月", "text": "看趋势", "svg": SVG},
        ],
    }
    figure = {"type": "figure", "label": "流程", "text": "第一步", "svg": SVG}
    raw = (
        f"开头\n```shiros-ui\n{json.dumps(choice)}\n```\n"
        f"```shiros-ui\n{json.dumps(figure)}\n```\n```shiros-svg\n{SVG}\n```\n结尾"
    )
    assert page.evaluate("paint", raw) == 3
    assert page.locator(".sia-block").count() == 3
    assert page.locator("p").all_text_contents() == ["开头", "结尾"]
    assert page.get_by_role("group", name="时间尺度").is_visible()
    assert page.locator(".sia-output").inner_text() == "看波动"
    page.get_by_role("button", name="按月").press("Space")
    assert page.locator(".sia-output .sia-text").inner_text() == "看趋势"
    assert page.locator(".sia-option[aria-pressed=true]").inner_text() == "按月"
    assert page.get_by_role("img", name="按月").is_visible()
    assert page.get_by_role("img", name="由左向右").is_visible()
    svg = page.locator(".sia-output svg")
    note = page.locator(".sia-output .sia-text")
    assert svg.bounding_box()["width"] > 200
    assert note.bounding_box()["x"] > svg.bounding_box()["x"] + 100
    page.set_viewport_size({"width": 320, "height": 650})
    assert note.bounding_box()["y"] > svg.bounding_box()["y"] + 40
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    page.get_by_role("button", name="按日").click()
    assert page.locator(".sia-output svg").count() == 0
    assert page.evaluate("[prompts, copies]") == [[], []]


def test_ordinary_code_unfinished_blocks_and_quotes_stay_inert(page: Any) -> None:
    for raw in (
        "**普通回答** `let x = 2`",
        f"```svg\n{SVG}\n```",
        f"```shiros-svg\n{SVG}",
        f"````markdown\n```shiros-svg\n{SVG}\n```\n````",
        "```shiros-ui\n{bad json}\n```",
        '```shiros-ui\n{"type":"run","script":"alert(1)"}\n```',
        "```txt\n`ui:prompt|代码|复制`\n```",
        "> `ui:prompt|转述|引文`",
        "[`ui:copy|复制|例子`](https://example.invalid/)",
    ):
        assert page.evaluate(
            """raw => {
          ShirosKBRender.renderMarkdown(raw, main);
          const children = [...main.childNodes];
          const before = main.innerHTML;
          return ShirosInteractive.enhance(main, raw, {onPrompt: () => {}}) === 0
            && main.innerHTML === before && children.every((c,i) => main.childNodes[i] === c);
        }""",
            raw,
        )


def test_svg_is_allowlisted_and_bounded(page: Any) -> None:
    for snippet in (
        '<image href="https://example.invalid/steal"/>',
        '<a href="https://example.invalid/"><rect/></a>',
        '<foreignObject><iframe src="https://example.invalid"/></foreignObject>',
        "<script>window.compromised=1</script>",
        '<g onload="window.compromised=1"/>',
        '<style>@import "https://example.invalid";</style>',
        '<g style="fill:red"/>',
        '<rect fill="url(&#35;x)"/>',
        '<path stroke="url(https://example.invalid)"/>',
        '<use href="#marker"/>',
        '<animate attributeName="x" to="50"/>',
        '<g xmlns="http://www.w3.org/1999/xhtml"/>',
        '<text id="ai-query">x</text>',
        '<g transform="scale(99999999999999)"/>',
        "<g>" * 10 + "</g>" * 10,
        "<circle/>" * 256,
        "x" * 20001,
    ):
        diagram = SVG.replace("</svg>", snippet + "</svg>")
        assert page.evaluate("paint", f"```shiros-svg\n{diagram}\n```") == 0
        assert page.locator("main pre code").text_content() == diagram
        assert page.locator("main svg, main script, main iframe").count() == 0
    for prefix in (
        '<!DOCTYPE svg [<!ENTITY x SYSTEM "https://example.invalid">]>',
        '<?xml-stylesheet type="text/css" href="https://example.invalid"?>',
    ):
        assert page.evaluate("paint", f"```shiros-svg\n{prefix}{SVG}\n```") == 0
    assert page.evaluate("typeof compromised") == "undefined"
    assert page.evaluate("paint", f"```shiros-svg\n{SVG}\n```\n" * 9) == 8
    raw = f"```shiros-svg\n{SVG}\n```\n```shiros-svg\n{SVG}"
    assert page.evaluate("paint", raw) == 1
    assert page.locator("main pre code").text_content() == SVG
    assert page.evaluate("paint", "`ui:copy|复制|数据` " * 26) == 24
    assert (
        page.evaluate("raw => ShirosInteractive.enhance(main, raw)", "`ui:copy|复制|数据` " * 26)
        == 0
    )
    assert page.evaluate("paint", "`ui:copy|复制|数据` " + "X" * 131072) == 0


def test_no_html_in_labels_or_panels_and_no_partial_choice(page: Any) -> None:
    payload = '<img src="https://example.invalid" onerror="alert(1)">'
    choice: dict[str, Any] = {
        "type": "choice",
        "label": payload,
        "options": [{"label": "甲", "text": payload}, {"label": "乙", "text": "备用"}],
    }
    assert page.evaluate("paint", f"```shiros-ui\n{json.dumps(choice)}\n```") == 1
    assert page.locator(".sia-text").text_content() == payload
    assert page.locator("main img").count() == 0
    choice["options"][1]["svg"] = SVG.replace("<g ", '<g onclick="alert(1)" ')
    assert page.evaluate("paint", f"```shiros-ui\n{json.dumps(choice)}\n```") == 0
    assert page.locator(".sia-option").count() == 0
    assert page.evaluate("paint", f"`ui:expand|展开|{payload}`") == 1
    page.locator(".sia-expand").click()
    assert page.locator(".sia-note").text_content() == payload
    assert page.locator("main img").count() == 0
