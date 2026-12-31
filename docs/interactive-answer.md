# 会话中的智能 UI

启用智能 UI 后，模型可以在回答里放置行内按钮和静态图解。可以直接提问“画出本周的流量变化，让我切换查看上周和本周，并在结论旁放一个展开计算过程的按钮”。模型没有绘图能力时，提示词要求它直接写 SVG。控件是否出现取决于模型输出是否符合下方协议。

## 在句子中使用控件

`expand` 在原位置显示或收起说明，`copy` 在点击时写入剪贴板，`prompt` 将问题填入草稿，发送由用户确认。`svg` 在行内显示带名称的小图。

```markdown
本周访问量 `ui:svg|先降后升|<svg viewBox="0 0 52 20"><path d="M2 6L21 16L50 3" stroke="currentColor" stroke-width="2" fill="none"/></svg>` 有所回升。
可 `ui:expand|看计算|周一到周三从 14 降到 8，周末回升到 18。`，也可 `ui:copy|复制数据|14,8,18` 或 `ui:prompt|查看趋势|请比较上周和本周的每日流量。`。
```

每个控件由一对反引号包裹，`ui:动作|标签|内容` 放在同一行。标签上限 48 个字符。前两个半角竖线是分隔符，后续竖线属于内容。文字内容上限 4096 个字符。控件内的文字按纯文本显示。剪贴板权限不足时，页面显示可手动复制的原文。

## 切换选项与图文对照

每个 `shiros-ui` 代码块写一个 JSON 对象。`choice` 的 `options` 接受 2 到 8 项，每项包含 `label`，并提供 `text`、`svg` 中的至少一种。第一项默认选中，点击或按 Tab 后按空格键切换。切换只更新当前回答中的内容。

```shiros-ui
{
  "type": "choice",
  "label": "查看各周走势",
  "options": [
    {
      "label": "上周",
      "text": "每天的访问量比较稳定。",
      "svg": "<svg viewBox='0 0 120 40'><path d='M5 22L55 16L115 21' stroke='currentColor' stroke-width='2' fill='none'/></svg>"
    },
    {
      "label": "本周",
      "text": "先降后升，周末达到本周峰值。",
      "svg": "<svg viewBox='0 0 120 40'><path d='M5 15L55 34L115 4' stroke='currentColor' stroke-width='2' fill='none'/></svg>"
    }
  ]
}
```

单张图配文使用 `figure`，必填 `label` 和 `svg`，`text` 可省略。区域宽度达到 30 rem 时图文并排，窄屏自动上下排列。

```shiros-ui
{
  "type": "figure",
  "label": "周末访问量回升",
  "svg": "<svg viewBox='0 0 120 40'><path d='M5 15L55 34L115 4' stroke='currentColor' stroke-width='2' fill='none'/></svg>",
  "text": "本周最高点出现在周末。"
}
```

## 独立 SVG

用 `shiros-svg` 围栏直接书写 SVG。根节点须带 `viewBox`，图名来自 `title`。行内和图文组件使用 `label` 作为图名。普通 `svg` 代码块始终展示源码。

```shiros-svg
<svg viewBox="0 0 300 80">
  <title>从草稿到提交</title>
  <g stroke="currentColor" fill="none" stroke-width="2">
    <rect x="4" y="10" width="90" height="60" rx="8"/>
    <rect x="206" y="10" width="90" height="60" rx="8"/>
    <path d="M112 40H188L178 30M188 40L178 50"/>
  </g>
  <g fill="currentColor" text-anchor="middle" font-size="16">
    <text x="49" y="46">草稿</text>
    <text x="251" y="46">提交</text>
  </g>
</svg>
```

- 支持 `title`、`desc`、`g`、`path`、`rect`、`circle`、`ellipse`、`line`、`polyline`、`polygon`、`text` 和 `tspan`。
- 支持基本坐标和长度、路径、点列、填色、描边、透明度、文字对齐、字号与字重。`transform` 允许一次 `translate` 或 `rotate`。推荐 `currentColor` 或十六进制颜色。
- 使用独立 XML 文档解析，再以允许的元素和属性重新创建图形。脚本、事件处理、HTML、动画、样式表、图片、引用、外链、文档类型声明和处理指令均禁用。
- 单张图最多 20000 个字符、256 个元素，根节点以下最多 8 层。每个元素最多 24 个属性。每份回答最多 24 个组件、8 张图，包含备选图。单个 JSON 代码块最多 32000 个字符，块内标签最多 80 个字符，每段文字最多 4096 个字符。字符数按 JavaScript 字符串长度计。
- 超过 131072 个字符的回答保持普通 Markdown。协议错误、未闭合的围栏、未通过检查的图形及超额组件保留原始代码。引用段、链接和普通代码块中的示例不会触发动作。

## 接入与验证

在模型回复完成 Markdown 渲染、引用处理之后调用 `window.ShirosInteractive.enhance(container, rawText, {onPrompt})`。`container` 是由 `ShirosKBRender.renderMarkdown` 渲染的回答正文。该方法返回成功增强的控件数。`onPrompt(text)` 只负责填入问题草稿，未传此回调时 `prompt` 保留源码。仅为启用该能力的模型回复调用此方法。模型提示词分别由 `shiros.interactive_answer.INSTRUCTIONS` 和 `window.ShirosInteractive.instructions` 提供。

运行 `python -m pytest -q tests/test_interactive_answer.py`。测试需要 Playwright 与 Microsoft Edge，使用本地静态资源和合成数据。测试替身记录草稿与剪贴板调用，网络请求会使测试失败。
