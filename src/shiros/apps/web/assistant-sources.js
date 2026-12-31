/* Reading surfaces for the conversation and search workspace. Model output, source
   text and traces are untrusted. Only the academic DOM renderer handles markup. */
(() => {
  'use strict';

  const labels = {
    knowledge: '知识卡', memory: '记忆', file: '文件', music: '音乐', art: '艺术',
    diary: '日记', finance: '财务', person: '人物档案', report: '工作报告',
    conversation: '对话归档', primary: '知识卡与记忆', history: '历史对话',
    query: '问题', attachment: '附件', edges: '关联资料', hop: '补查',
    keyword: '关键词', semantic: '向量', light: '轻量', hybrid: '混合',
    medium: '中度', deep: '深度', research: '研究', auto: '自动',
    input: '仅本轮', none: '无检索', pinned: '固定资料',
    chat: '生成回答', reason: '规划与核对', rewrite: '改写',
    summary: '摘要', vision: '视觉', ocr: '文字识别', rerank: '重排', embedding: '向量化',
    work: '作品', recording: '录音', release: '发行', track: '曲目',
    technical_report: '技术报告', definition: '定义', theorem: '定理', proof: '证明',
    axiom: '公理', lemma: '引理', corollary: '推论', reading_note: '读书笔记',
  };
  const warn = {
    'chat.empty_result': '本机模型有一次空回复，已尝试重新生成。',
    'review.incomplete': '本轮未获得独立复核意见，请人工核对。',
    'synthesis.incomplete': '最终整合未完成，保留了研究初稿和初稿所用的原文。',
    'planner.invalid': '未获得可用的补查建议，已保留原查询。',
    'evidence.insufficient': '未找到足够相关的资料。',
    'evidence.stale': '部分资料已更新，本轮未引用过期版本。',
    'citations.missing': '报告未标注原文编号，请对照来源阅读。',
    'citations.out_of_range': '部分引用编号超出资料范围，请核对原文。',
    'source_check.unavailable': '未能核对原文，自动候选已排除。',
    'files.query_truncated': '文件检索只使用了问题开头。',
    'query.head_and_tail': '检索使用了长问题的开头与结尾。',
    'rag.indexing': '索引构建中，检索范围可能不完整。',
    'passages.index_pending': '部分片段尚未完成索引。',
    'rag.model_unavailable': '语义模型不可用，已改用关键词。',
    'rag.reranker_unavailable': '重排模型不可用。',
    'reranker.unavailable': '重排模型不可用。',
    'rerank.fallback': '外接重排不可用，已尝试本地重排。',
    'attachment.missing_pages': '部分附件页面未能提取。',
    'attachment.summarized': '长附件已压缩为摘要。',
    'followup.unavailable': '本轮补查未完成。',
  };
  const reasons = {
    vector_unavailable: '向量检索不可用', expansion_unavailable: '扩展检索不可用',
    storage_unavailable: '数据暂时不可用', index_building: '索引构建中',
    index_paused: '索引已暂停', custom_index_pending: '外接模型索引尚未就绪',
    embedding_unavailable: '外接向量服务不可用', output_limit: '达到输出上限',
  };
  const name = key => Object.hasOwn(labels, key) ? labels[key] : key;
  const compact = values => values.filter(v => v !== '' && v != null && v !== false).join(' · ');
  const numeric = n => Number.isFinite(n);
  const qty = n => numeric(n) ? n.toLocaleString('zh-CN') : '—';
  const duration = n => numeric(n) ? (n >= 1000 ? (n / 1000).toFixed(2) + ' 秒' : n + ' ms') : '';
  const unique = values => [...new Set(values.filter(Boolean))];

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function button(label, action, cls = 'as-action') {
    const b = el('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', async () => {
      if (b.disabled) return;
      b.disabled = true;
      try {
        await action();
      } catch (_) {
        const host = b.closest('.as-sources, .as-prose, .as-original') || b.parentElement;
        let note = host.querySelector('.as-error');
        if (!note) {
          note = el('p', 'as-notice as-error');
          note.setAttribute('role', 'alert');
          host.append(note);
        }
        note.textContent = '操作未完成，请检查资料是否仍然有效。';
      } finally {
        b.disabled = false;
      }
    });
    return b;
  }

  const paints = new WeakMap();
  let sequence = 0;
  function inlineReferences(root, used, read) {
    const byNumber = new Map(used.map(h => [h.n, h]));
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (!n.parentElement.closest('pre, code, button, a, .katex, .kb-math-display, .kb-math-inline')
          && /[\[【]\d/.test(n.data)) nodes.push(n);
    }
    for (const n of nodes) {
      const parts = document.createDocumentFragment();
      let cursor = 0;
      for (const m of n.data.matchAll(/[\[【](\d{1,6}(?:[ \t]*[,，、][ \t]*\d{1,6}){0,19})[\]】]/g)) {
        const grouped = /[,，、]/.test(m[1]);
        for (const number of m[0].matchAll(/\d+/g)) {
          const ref = byNumber.get(Number(number[0]));
          if (!ref) continue;
          const label = grouped ? number[0] : m[0];
          const start = m.index + (grouped ? number.index : 0);
          const b = button(label, () => read(ref), 'as-inline');
          b.title = ref.title;
          b.setAttribute('aria-label', '查看引用 ' + ref.n + '，' + ref.title);
          parts.append(n.data.slice(cursor, start), b);
          cursor = start + label.length;
        }
      }
      if (cursor) {
        parts.append(n.data.slice(cursor));
        n.replaceWith(parts);
      }
    }
  }

  function renderText(node, text, meta, read, onPrompt) {
    const raw = String(text ?? '');
    const paint = ++sequence;
    paints.set(node, paint);
    node.classList.add('as-prose');
    node.classList.add('as-pending');
    node.textContent = raw;
    function draw() {
      if (paints.get(node) !== paint || !window.ShirosKBRender) return;
      try {
        window.ShirosKBRender.renderMarkdown(raw, node, { idPrefix: 'as-' + paint, excerpt: true });
        // A wiki link is display text unless a verified target is available.
        for (const link of node.querySelectorAll('.kb-wikilink')) {
          const label = el('span', 'as-wiki');
          label.append(...link.childNodes);
          link.replaceWith(label);
        }
        if (read && meta?.context?.used?.length) inlineReferences(node, meta.context.used, read);
        if(meta?.interactive && onPrompt) window.ShirosInteractive?.enhance(node,raw,{onPrompt});
        node.classList.remove('as-pending');
      } catch (_) {
        node.textContent = raw;
      }
    }
    if (window.ShirosKBRender) draw();
    else if (window.ShirosWorkspaceAssets) {
      window.ShirosWorkspaceAssets.load('prose').then(draw).catch(() => {
        // The literal text remains readable even if a local asset could not be loaded.
      });
    }
    return node;
  }

  function disclosure(title, caption) {
    const box = el('details', 'as-disclosure');
    const row = el('summary', '', title);
    if (caption) row.append(el('span', 'as-caption', caption));
    box.append(row);
    return box;
  }

  function fact(list, title, value) {
    if (value != null && value !== '') {
      list.append(el('dt', '', title), el('dd', '', value));
    }
  }

  function warning(key) {
    if (Object.hasOwn(warn, key)) return warn[key];
    const [scope, issue] = key.split('.');
    if (scope === 'planning') return '检索规划未完成，已保留原问题。';
    return Object.hasOwn(reasons, issue) ? name(scope) + ' · ' + reasons[issue] : key;
  }

  function notes(target, meta) {
    const trace = meta.trace || {};
    const notices = unique([...(meta.warnings || []), ...(trace.warnings || [])]).map(warning);
    if (trace.finance_amounts_masked) notices.push('金额已隐去，请到财务页核对。');
    if (meta.context?.attachment_truncated) notices.push('本轮仅使用附件的部分内容。');
    if (meta.citations === 'missing') notices.push('回答未标注来源编号，请核对原文。');
    if (meta.citations === 'out_of_range') notices.push('回答中有超出本轮资料范围的编号，请核对原文。');
    if (meta.evidence?.status === 'insufficient') {
      notices.push(meta.results?.length ? '证据不足，以下资料仅供核对。' : '未找到足够相关的资料。');
    }
    if (notices.length) target.append(el('p', 'as-notice', unique(notices).join(' ')));
  }

  function recallFacts(list, channels) {
    for (const [key, data] of Object.entries(channels)) {
      if (numeric(data)) {
        const label = key.endsWith('.configured_dense')
          ? name(key.split('.')[0]) + ' · 配置向量' : name(key);
        fact(list, label, data + ' 条');
      } else if (key === 'reranker') {
        fact(list, '重排模型', data);
      } else if (key === 'hop' && data) {
        fact(list, '补查', compact([data.query, numeric(data.count) && data.count + ' 条']));
      } else if (numeric(data?.count)) {
        const channel = data.channels || {};
        fact(list, name(key), compact([
          data.count + ' 条', data.actual_mode && name(data.actual_mode),
          numeric(channel.lexical) && '词项 ' + channel.lexical,
          numeric(channel.dense) && '向量 ' + channel.dense,
          data.extra?.length > 0 && '扩展 ' + data.extra.join(' / '),
        ]));
        if (data.models?.length) fact(list, '检索模型', unique(data.models).join('、'));
        for (const [branch, counts] of Object.entries(channel)) {
          if (!numeric(counts?.dense)) continue;
          fact(list, branch === 'hyde' ? 'HyDE' : branch.replace('query_', '扩展 '),
            compact(['词项 ' + counts.lexical, '向量 ' + counts.dense]));
        }
      }
    }
  }

  function budget(context) {
    const data = el('dl', 'as-facts');
    const selection = context.source_check;
    if (selection) {
      fact(data, '原文核对', compact([
        '候选 ' + selection.considered + ' 份', '保留 ' + selection.kept + ' 份',
        '未匹配 ' + selection.rejected_quotes + ' 条',
      ]));
    }
    if (context.scopes?.length) fact(data, '输入范围', context.scopes.map(name).join('、'));
    if (context.used) fact(data, '上下文资料', context.used.length + ' 份');
    if (numeric(context.window)) {
      fact(data, '上下文', compact([
        '预计输入 ' + qty(context.estimated_input) + ' / ' + qty(context.window) + ' Token',
        '预留输出 ' + qty(context.reserved_output), '其中历史输入 ' + qty(context.history_tokens),
      ]));
      const meter = el('progress', 'as-meter');
      meter.max = context.window;
      meter.value = context.estimated_input || 0;
      meter.setAttribute('aria-label', '预计输入占上下文窗口比例');
      data.lastChild.append(meter);
    }
    return data;
  }

  function processDetails(meta, isSearch = false) {
    const trace = meta.trace || {};
    const plan = trace.plan || {};
    const ctx = meta.context || {};
    const calls = meta.calls || trace.calls || [];
    const box = disclosure(isSearch ? '检索过程' : '处理过程',
      compact([meta.mode && name(meta.mode), calls.length > 0 && calls.length + ' 次调用']));
    const steps = el('div', 'as-steps');
    function section(title, body) {
      if (!body.childNodes.length) return;
      const step = el('section', 'as-step');
      step.append(el('h4', '', title), body);
      steps.append(step);
    }
    const recall = el('dl', 'as-facts');
    fact(recall, '原始查询', trace.query);
    fact(recall, '检索模式', compact([name(meta.mode), duration(trace.ms)]));
    if (plan.models?.length) fact(recall, '规划模型', unique(plan.models).join('、'));
    if (plan.concepts?.length) fact(recall, '关联概念', plan.concepts.join('、'));
    for (const q of plan.queries || []) fact(recall, '改写与扩展', q);
    for (const q of plan.steps || []) fact(recall, '子问题', q);
    if (plan.hyde) fact(recall, 'HyDE', '已生成假设文本，仅辅助召回');
    recallFacts(recall, trace.channels || {});
    section('检索与关联', recall);
    section(isSearch ? '上下文预算' : '资料选择', budget({ ...ctx, source_check: ctx.source_check || trace.source_check }));
    const models = el('div', 'as-models');
    for (const c of calls) {
      const row = el('dl', 'as-facts');
      fact(row, name(c.role), compact([c.model, c.provider === "opencode" ? "ShirCode" : c.provider, c.status && c.status !== 'ok' && '未完成']));
      fact(row, '用量', compact([
        numeric(c.input) || numeric(c.output)
          ? '输入 ' + qty(c.input) + ' / 输出 ' + qty(c.output) + ' Token' : '服务未返回 Token 数',
        numeric(c.cached) && '缓存命中 ' + qty(c.cached) + ' Token' + (c.input ? '（' + Math.round(100*c.cached/c.input) + '%）' : ''),
        duration(c.ms), numeric(c.cost) && '费用 ' + Number(c.cost.toPrecision(6)),
      ]));
      if (c.scope?.length) fact(row, '发送范围', c.scope.map(name).join('、'));
      models.append(row);
    }
    section(isSearch ? '模型调用与用量' : '生成与用量', models);
    if (!steps.childNodes.length) steps.append(el('p', 'as-caption', '这条记录未保存处理过程。'));
    box.append(steps);
    return box;
  }

  function where(h) {
    return compact([
      name(h.source), h.code, h.kind !== h.source && Object.hasOwn(labels, h.kind) && name(h.kind),
      numeric(h.page) && '第 ' + h.page + ' 页',
      numeric(h.revision) && '修订 ' + h.revision,
      h.evidence?.ev, h.pinned && '已固定',
    ]);
  }

  function ranking(h, order) {
    const score = n => numeric(n) ? Number(n.toFixed(5)).toString() : null;
    const details = disclosure('排序依据');
    const facts = el('dl', 'as-facts');
    fact(facts, '结果位置', '第 ' + order + ' 位');
    fact(facts, '词项得分', score(h.lexical_score));
    fact(facts, '向量相似度', score(h.semantic_score));
    fact(facts, '融合排名', h.fusion_rank);
    fact(facts, 'RRF', score(h.rrf));
    fact(facts, '重排得分', score(h.rerank_score));
    fact(facts, '综合得分', score(h.combined_score ?? h.score));
    fact(facts, '关系', h.relation);
    fact(facts, '章节', h.section);
    if (numeric(h.start) && numeric(h.end)) fact(facts, '原文位置', position(h.start, h.end));
    details.append(facts);
    return details;
  }

  function card(h, index, read, pin) {
    const item = el('article', 'as-hit');
    const header = el('div', 'as-row');
    const title = button(h.title || '未命名资料', () => read(h), 'as-title');
    const view = button('原文', () => read(h));
    view.setAttribute('aria-label', '查看原文，' + h.title);
    header.append(el('span', 'as-caption', where(h)), view);
    if (pin && !h.pinned) {
      const keep = button('固定', async () => {
        await pin(h);
        keep.textContent = '已固定';
        keep.classList.add('as-confirmed');
        setTimeout(() => {
          keep.textContent = '固定';
          keep.classList.remove('as-confirmed');
        }, 1600);
      });
      keep.setAttribute('aria-label', '固定资料，' + h.title);
      header.append(keep);
    }
    item.append(header, title);
    const text = String(h.text ?? '');
    if (text) {
      const preview = el('div', 'as-preview');
      // Center the preview on the matched passage rather than a long parent preamble.
      const points = Array.from(text);
      const anchor = Math.max(0, (h.hit_start ?? h.lo ?? h.start ?? 0) - (h.start ?? 0));
      const offset = Math.max(0, Math.min(points.length - 210, anchor - 65));
      const excerpt = points.slice(offset, offset + 210).join('');
      renderText(preview, (offset ? '…\n' : '') + excerpt + (points.length > offset + 210 ? '…' : ''));
      item.append(preview);
    }
    if (!h.pinned) item.append(ranking(h, index + 1));
    return item;
  }

  function results(data, { search, read, pin }) {
    const root = el('div', 'as-sources as-results');
    const hits = data.results || [];
    if (search) notes(root, data);
    if (hits.length) {
      const box = disclosure(search ? '检索结果' : '检索候选',
        compact([hits.length + ' 份', name(data.mode), duration(data.trace?.ms)]));
      const list = el('div', 'as-list');
      const show = () => {
        if (box.open && !list.childNodes.length) {
          list.append(...hits.map((h, i) => card(h, i, read, pin)));
        }
      };
      box.append(list);
      box.open = !!search;
      show();
      box.addEventListener('toggle', show);
      root.append(box);
    } else if (search && data.evidence?.status !== 'insufficient') {
      root.append(el('p', 'as-notice', '没有检索结果。'));
    }
    if (search) root.append(processDetails(data, true));
    return root;
  }

  function refs(meta = {}, read) {
    const root = el('div', 'as-sources as-answer');
    const used = meta.context?.used || [];
    notes(root, meta);
    if (used.length) {
      const list = el('div', 'as-refs');
      list.setAttribute('aria-label', '本轮提供给模型的资料');
      for (const h of used) {
        const b = button('', () => read(h), 'as-ref');
        const title = el('span', 'as-ref-title', h.title || '未命名资料');
        b.title = h.title;
        b.append(el('span', 'as-number', h.n), title,
          el('span', 'as-caption', compact([name(h.source), h.pinned && '已固定',
            h.full ? '全文' : '片段', numeric(h.tokens) && qty(h.tokens) + ' Token'])));
        list.append(b);
      }
      root.append(el('p', 'as-heading', '本轮资料 · ' + used.length), list);
    }
    const summaries = (meta.calls || []).filter(c =>
      typeof c.reasoning_summary === 'string' && c.reasoning_summary.trim());
    if (summaries.length) {
      const summary = disclosure('推理摘要', '模型提供');
      for (const c of summaries) {
        summary.append(el('p', 'as-caption', compact([name(c.role), c.model])),
          renderText(el('div'), c.reasoning_summary));
      }
      root.append(summary);
    }
    root.append(processDetails(meta));
    return root;
  }

  function position(start, end) {
    return '第 ' + qty(start + 1) + ' 至 ' + qty(end) + ' 字';
  }

  // Server offsets count Unicode code points. Keep exact slices, even for text
  // containing supplementary characters or a hit partway through a long file.
  function pages(raw, chunk) {
    // Store sparse UTF-16 offsets rather than one JS string per document character.
    const offsets = [0];
    let size = 0, offset = 0;
    for (const point of raw) {
      offset += point.length;
      if (++size % chunk === 0) offsets.push(offset);
    }
    function at(point) {
      const index = Math.floor(point / chunk);
      let cursor = offsets[index];
      for (let i = index * chunk; i < point; i++) {
        cursor += raw.codePointAt(cursor) > 0xffff ? 2 : 1;
      }
      return cursor;
    }
    return { size, text: (from, to) => raw.slice(at(from), at(to)) };
  }

  function original(hit, record) {
    const root = el('article', 'as-original');
    const head = el('div', 'as-row');
    head.append(el('span', 'as-caption', where({ ...record, ...hit })));
    const ref = hit.citation || record.citation;
    if (ref && navigator.clipboard?.writeText) {
      const copy = button('复制引用', async () => {
        await navigator.clipboard.writeText(ref);
        copy.textContent = '已复制';
      });
      head.append(copy);
    }
    const raw = String(record.text ?? '');
    const chunk = 18000;
    const doc = pages(raw, chunk);
    const start = hit.start ?? 0;
    const end = hit.end ?? doc.size;
    const partial = Number.isInteger(start) && Number.isInteger(end)
      && start >= 0 && start < end && end <= doc.size && (start > 0 || end < doc.size);
    const nav = el('div', 'as-row as-navigation');
    const body = el('div', 'as-reader');
    body.tabIndex = -1;
    let page = 0, excerpt = partial;
    function paint() {
      const from = (excerpt ? start : 0) + page * chunk;
      const boundary = excerpt ? end : doc.size;
      const to = Math.min(boundary, from + chunk);
      const info = compact([
        excerpt ? (hit.n ? '本轮引用' : '命中片段') : to - from === doc.size ? '全文' : '原文',
        from > 0 || to < doc.size ? position(from, to) : '',
        '共 ' + qty(doc.size) + ' 字',
      ]);
      nav.replaceChildren(el('span', 'as-caption', info));
      if (partial) {
        nav.append(button(excerpt ? '查看全文' : '返回片段', () =>
          go(excerpt ? Math.floor(start / chunk) : 0, !excerpt)));
      }
      if (page > 0) nav.append(button('上一段', () => go(page - 1, excerpt)));
      if (to < boundary) nav.append(button('下一段', () => go(page + 1, excerpt)));
      renderText(body, doc.text(from, to));
    }
    function go(p, showExcerpt) {
      page = p;
      excerpt = showExcerpt;
      paint();
      nav.scrollIntoView({ block: 'nearest' });
      body.focus({ preventScroll: true });
    }
    paint();
    root.append(head, nav, body);
    return root;
  }

  window.ShirosSources = Object.freeze({ results, refs, original, renderText });
})();
