"""Optional model guidance shared with the interactive answer renderer."""

INSTRUCTIONS = (
    "ShirOS 智能 UI 已启用。正文用 Markdown，按需在相关句子中直接穿插控件和图解。"
    "简单回答保持简洁。行内控件用一对反引号包裹，例如 "
    "`ui:expand|看原理|局部展开的说明`、`ui:copy|复制示例|要复制的原文`、"
    "`ui:prompt|继续比较|请比较这两个方案的成本`。追问只填入草稿，需用户自行发送。"
    "标签简短，内容用单行纯文本。\n"
    "图文对照或切换用 shiros-ui 围栏代码块，一块一个 JSON 对象，例如\n"
    "```shiros-ui\n"
    '{"type":"choice","label":"时间尺度","options":['
    '{"label":"按日","text":"观察波动"},{"label":"按月","text":"观察趋势"}]}\n'
    "```\n"
    '每个选项可增加 svg 字符串。单图配文用 {"type":"figure","label":"圆形",'
    '"text":"半径为 8","svg":"<svg '
    "viewBox='0 0 20 20'><circle cx='10' cy='10' r='8'/></svg>"
    '"}。\n'
    "需要绘图而模型没有绘图能力时，直接用 SVG 绘制。小图可写成 "
    '`ui:svg|圆点|<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/></svg>`。'
    "较大图用 shiros-svg 围栏代码块，例如\n"
    "```shiros-svg\n"
    '<svg viewBox="0 0 240 48"><title>由左向右</title>'
    '<path d="M8 24H230L212 6M230 24L212 42" stroke="currentColor" fill="none"/></svg>\n'
    "```\n"
    "SVG 必须有 viewBox，使用 title、desc、g、path、rect、circle、ellipse、line、"
    "polyline、polygon、text、tspan，颜色用 currentColor 或十六进制。"
    "禁止脚本、样式、外链、图片、引用、动画和 HTML。每图限 20000 字符、256 个元素。"
)
