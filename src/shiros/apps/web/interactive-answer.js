/* Enrich only explicitly marked Markdown code. All model output is untrusted. */
(() => {
  'use strict';

  // Keep byte-for-byte parity with shiros.interactive_answer.INSTRUCTIONS.
  const instructions = [
    "ShirOS 智能 UI 已启用。正文用 Markdown，按需在相关句子中直接穿插控件和图解。简单回答保持简洁。行内控件用一对反引号包裹，例如 `ui:expand|看原理|局部展开的说明`、`ui:copy|复制示例|要复制的原文`、`ui:prompt|继续比较|请比较这两个方案的成本`。追问只填入草稿，需用户自行发送。标签简短，内容用单行纯文本。",
    "图文对照或切换用 shiros-ui 围栏代码块，一块一个 JSON 对象，例如",
    "```shiros-ui",
    "{\"type\":\"choice\",\"label\":\"时间尺度\",\"options\":[{\"label\":\"按日\",\"text\":\"观察波动\"},{\"label\":\"按月\",\"text\":\"观察趋势\"}]}",
    "```",
    "每个选项可增加 svg 字符串。单图配文用 {\"type\":\"figure\",\"label\":\"圆形\",\"text\":\"半径为 8\",\"svg\":\"<svg viewBox='0 0 20 20'><circle cx='10' cy='10' r='8'/></svg>\"}。",
    "需要绘图而模型没有绘图能力时，直接用 SVG 绘制。小图可写成 `ui:svg|圆点|<svg viewBox=\"0 0 20 20\"><circle cx=\"10\" cy=\"10\" r=\"8\"/></svg>`。较大图用 shiros-svg 围栏代码块，例如",
    "```shiros-svg",
    "<svg viewBox=\"0 0 240 48\"><title>由左向右</title><path d=\"M8 24H230L212 6M230 24L212 42\" stroke=\"currentColor\" fill=\"none\"/></svg>",
    "```",
    "SVG 必须有 viewBox，使用 title、desc、g、path、rect、circle、ellipse、line、polyline、polygon、text、tspan，颜色用 currentColor 或十六进制。禁止脚本、样式、外链、图片、引用、动画和 HTML。每图限 20000 字符、256 个元素。"
  ].join('\n');

  const SVG = 'http://www.w3.org/2000/svg';
  const names = new Set('title desc g path rect circle ellipse line polyline polygon text tspan'.split(' '));
  const lengths = new Set('x y dx dy x1 y1 x2 y2 cx cy r rx ry width height'.split(' '));
  const enums = new Map([
    ['stroke-linecap', ['round', 'square', 'butt']],
    ['stroke-linejoin', ['round', 'bevel', 'miter']],
    ['text-anchor', ['start', 'middle', 'end']],
    ['dominant-baseline', ['auto', 'central', 'middle', 'hanging', 'alphabetic']],
    ['font-weight', ['normal', 'bold', '400', '500', '600', '700']],
    ['font-family', ['sans-serif', 'serif', 'monospace']],
    ['fill-rule', ['evenodd', 'nonzero']],
  ]);
  let sequence = 0;
  const localized = (zh, en) => document.documentElement.lang.startsWith('en') ? en : zh;

  function check(valid) {
    if (!valid) throw new Error('Invalid interactive markup');
  }

  function string(value, max) {
    check(typeof value === 'string' && value.length <= max && value.trim());
    return value;
  }

  function number(value, min = -10000, max = 10000) {
    return /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) && +value >= min && +value <= max;
  }

  function list(value) {
    return value.trim().split(/[,\s]+/);
  }

  // No free-form CSS, URL-valued attributes, namespaces, IDs or event handlers.
  function validAttribute(key, value) {
    if (lengths.has(key)) return number(value.replace(/%$/, ''));
    if (enums.has(key)) return enums.get(key).includes(value);
    switch (key) {
      case 'fill': case 'stroke': case 'color':
        return value === 'none' || (/^(?:#[\da-f]{3,8}|[a-z]{1,24})$/i.test(value) &&
          CSS.supports('color', value));
      case 'stroke-width': return number(value, 0, 64);
      case 'font-size': return number(value.replace(/px$/, ''), 1, 256);
      case 'fill-opacity': case 'stroke-opacity': case 'opacity': return number(value, 0, 1);
      case 'stroke-dasharray':
        return value === 'none' || (list(value).length <= 16 && list(value).every(v => number(v, .5)));
      case 'points': case 'd': {
        if (value.length > 4096 || !/^[MmLlHhVvCcSsQqTtAaZz,\s.+\d-]+$/.test(value)) return false;
        const coords = value.match(/[-+]?(?:\d+(?:\.\d*)?|\.\d+)/g);
        return coords && coords.length <= 1024 && coords.every(v => number(v)) &&
          (key === 'd' ? /^[Mm]/.test(value) : !/[a-z]/i.test(value));
      }
      case 'transform': {
        const match = /^(translate|rotate)\(([^()]+)\)$/.exec(value);
        if (!match) return false;
        const args = list(match[2]);
        return (args.length === 1 || args.length === (match[1] === 'rotate' ? 3 : 2))
          && args.every(v => number(v));
      }
      default: return false;
    }
  }

  // Parse inert XML, then construct an entirely new, bounded drawing in the HTML document.
  // Never adopt the XML tree or use model text as HTML, including on the fallback path.
  function drawing(source, label, budget) {
    string(source, 20000);
    check(++budget.figures <= 8 && !/<!(?!--)|<\?/i.test(source));
    const root = new DOMParser().parseFromString(source, 'application/xml').documentElement;
    check(root.nodeName === 'svg' && (!root.namespaceURI || root.namespaceURI === SVG));
    const box = list(root.getAttribute('viewBox') || '');
    check(box.length === 4 && box.every(v => number(v)) && +box[2] >= 1 && +box[3] >= 1);
    let count = 0;
    function build(node, depth) {
      const tag = node.nodeName;
      check(++count <= 256 && depth <= 8 && node.namespaceURI === root.namespaceURI &&
            (depth === 0 || names.has(tag)) && node.attributes.length <= 24);
      const out = document.createElementNS(SVG, tag);
      for (const attr of node.attributes) {
        const key = attr.name, value = attr.value.trim();
        if (!depth) {
          if ((key === 'xmlns' && value === SVG) || key === 'viewBox') continue;
          if ((key === 'width' || key === 'height') && number(value.replace(/(?:px|%)$/, ''))) continue;
        }
        check(!attr.namespaceURI && validAttribute(key, value));
        out.setAttribute(key, value);
      }
      for (const child of node.childNodes) {
        if (child.nodeType === Node.ELEMENT_NODE) out.append(build(child, depth + 1));
        else if (child.nodeType === Node.TEXT_NODE && child.data.trim()) {
          check(['title', 'desc', 'text', 'tspan'].includes(tag));
          out.append(string(child.data, 1024));
        }
      }
      return out;
    }
    const svg = build(root, 0);
    const title = svg.querySelector('title')?.textContent.trim();
    svg.setAttribute('viewBox', box.join(' '));
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', string(label || title, 160));
    svg.setAttribute('focusable', 'false');
    svg.classList.add('sia-svg');
    return svg;
  }

  function element(tag, cls, text) {
    const item = document.createElement(tag);
    item.className = cls;
    if (text != null) item.textContent = text;
    return item;
  }

  function button(label, kind) {
    const control = element('button', 'sia-button sia-' + kind, label);
    control.type = 'button';
    return control;
  }

  function inline(body, onPrompt, budget) {
    const match = /^ui:(copy|prompt|expand|svg)\|([^|\r\n]{1,48})\|(.+)$/.exec(body);
    check(match);
    const [, kind, label, payload] = match;
    string(label, 48);
    if (kind === 'svg') {
      const svg = drawing(payload, label, budget);
      svg.classList.add('sia-inline');
      return svg;
    }
    string(payload, 4096);
    const holder = element('span', 'sia-action');
    const control = button(label, kind);
    holder.append(control);
    if (kind === 'expand') {
      const note = element('span', 'sia-note', payload);
      note.id = 'sia-note-' + ++sequence;
      note.hidden = true;
      control.setAttribute('aria-expanded', 'false');
      control.setAttribute('aria-controls', note.id);
      control.addEventListener('click', () => {
        note.hidden = !note.hidden;
        control.setAttribute('aria-expanded', String(!note.hidden));
      });
      holder.append(note);
    } else if (kind === 'prompt') {
      check(typeof onPrompt === 'function');
      control.title = localized('填入草稿 · ', 'Draft · ') + payload;
      control.addEventListener('click', () => onPrompt(payload));
    } else {
      const status = element('span', 'sia-status');
      status.setAttribute('role', 'status');
      holder.append(status);
      control.title = localized('复制 · ', 'Copy · ') + payload;
      let timer;
      control.addEventListener('click', async () => {
        clearTimeout(timer);
        try {
          await navigator.clipboard.writeText(payload);
          status.textContent = localized('已复制', 'Copied');
          timer = setTimeout(() => { status.textContent = ''; }, 1800);
        } catch {
          status.textContent = localized('请手动复制 · ', 'Copy manually · ') + payload;
        }
      });
    }
    return holder;
  }

  function panel(data, budget) {
    const item = element('div', 'sia-content');
    const label = string(data.label, 80);
    if (data.svg != null) item.append(drawing(data.svg, label, budget));
    if (data.text != null) item.append(element('div', 'sia-text', string(data.text, 4096)));
    check(item.childElementCount);
    return item;
  }

  function block(kind, body, budget) {
    const item = element('figure', 'sia-block');
    if (kind === 'shiros-svg') {
      item.append(drawing(body, '', budget));
      return item;
    }
    const data = JSON.parse(string(body, 32000));
    item.append(element('figcaption', 'sia-label', string(data.label, 80)));
    if (data.type === 'figure') {
      check(data.svg && Object.keys(data).every(k => ['type', 'label', 'svg', 'text'].includes(k)));
      item.append(panel(data, budget));
      return item;
    }
    check(data.type === 'choice' && Object.keys(data).every(k => ['type', 'label', 'options'].includes(k))
      && Array.isArray(data.options) && data.options.length >= 2 && data.options.length <= 8);
    const row = element('div', 'sia-options');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', data.label);
    const output = element('div', 'sia-output');
    output.id = 'sia-choice-' + ++sequence;
    output.setAttribute('aria-live', 'polite');
    output.setAttribute('aria-atomic', 'true');
    const panels = data.options.map(opt => {
      check(Object.keys(opt).every(k => ['label', 'text', 'svg'].includes(k)));
      return panel(opt, budget);
    });
    function show(index) {
      Array.from(row.children).forEach((b, i) => b.setAttribute('aria-pressed', String(index === i)));
      output.replaceChildren(panels[index]);
    }
    data.options.forEach((opt, index) => {
      const control = button(opt.label, 'option');
      control.setAttribute('aria-controls', output.id);
      control.addEventListener('click', () => show(index));
      row.append(control);
    });
    show(0);
    item.append(row, output);
    return item;
  }

  // Markdown also renders unfinished fences as code. Require an actual closing line so
  // an interrupted stream or a literal example within a larger fence stays readable.
  function completedBlocks(raw) {
    const blocks = new Map();
    const lines = raw.replace(/\r\n?/g, '\n').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const start = /^ {0,3}(```+|~~~+)(.*)$/.exec(lines[i]);
      if (!start) continue;
      const kind = start[2].trim().toLowerCase();
      const from = ++i;
      for (; i < lines.length; i++) {
        const end = /^ {0,3}(```+|~~~+)\s*$/.exec(lines[i]);
        if (!end || start[1][0] !== end[1][0] || end[1].length < start[1].length) continue;
        if (kind === 'shiros-svg' || kind === 'shiros-ui') {
          const key = kind + '\n' + lines.slice(from, i).join('\n');
          blocks.set(key, (blocks.get(key) || 0) + 1);
        }
        break;
      }
    }
    return blocks;
  }

  function enhance(container, rawText, {onPrompt} = {}) {
    if (typeof rawText !== 'string' || rawText.length > 131072 ||
        !/`ui:|(?:```|~~~)\s*shiros-(?:ui|svg)/i.test(rawText)) return 0;
    if (container.querySelector('.sia-block, .sia-action, svg.sia-inline')) return 0;
    const blocks = completedBlocks(rawText);
    const budget = {figures: 0};
    let changed = 0;
    for (const code of container.querySelectorAll('code')) {
      if (changed >= 24) break;
      if (code.closest('a, button, summary, blockquote, .katex, .kb-math-display, .kb-math-inline')) continue;
      const body = code.textContent;
      try {
        const wrapper = code.closest('.kb-code-block');
        if (wrapper) {
          const kind = wrapper.querySelector('.kb-code-bar > span')?.textContent.toLowerCase();
          const key = kind + '\n' + body;
          if (!blocks.get(key)) continue;
          blocks.set(key, blocks.get(key) - 1);
          wrapper.replaceWith(block(kind, body, budget));
        } else {
          if (!body.startsWith('ui:') || code.closest('pre') || !rawText.includes('`' + body + '`')) continue;
          code.replaceWith(inline(body, onPrompt, budget));
        }
        changed++;
      } catch {
        // Invalid, unsupported or over-budget components stay as original Markdown code.
      }
    }
    return changed;
  }

  window.ShirosInteractive = Object.freeze({instructions, enhance});
})();
