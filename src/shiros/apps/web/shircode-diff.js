/* Text-only unified diffs for ShirCode. The core also runs in node --test. */
(() => {
  'use strict';

  const MAX_CHARS = 2_500_000;
  const MAX_LINES = 60_000;
  const MAX_MATCHES = 180_000;
  const PAGE_SIZE = 240;
  const LINE_PREVIEW = 4096;

  // Keep the terminator on each token: "x", "x\n" and "x\n\n" are distinct.
  function lines(text) {
    const tokens = [];
    let start = 0;
    for (const match of text.matchAll(/\r\n|[\r\n]/g)) {
      if (tokens.length >= MAX_LINES) return null;
      const end = match.index + match[0].length;
      tokens.push(text.slice(start, end));
      start = end;
    }
    if (start !== text.length) tokens.push(text.slice(start));
    return tokens.length <= MAX_LINES ? tokens : null;
  }

  // Hunt–Szymanski LCS: build the increasing chain of matching line positions.
  // Repeated lines can have quadratically many matches. Once a group would
  // exceed the budget, pair its occurrences by ordinal and label the estimate.
  function matchLines(old, next, first, oldEnd, newEnd) {
    const target = new Map();
    for (let j = first; j < newEnd; j++) {
      let group = target.get(next[j]);
      if (!group) {
        group = {positions: [], count: 0, seen: 0};
        target.set(next[j], group);
      }
      group.positions.push(j);
    }
    for (let i = first; i < oldEnd; i++) {
      const group = target.get(old[i]);
      if (group) group.count++;
    }

    let approximate = false, budget = MAX_MATCHES;
    for (const group of target.values()) {
      const pairs = group.positions.length * group.count;
      group.reduced = pairs > budget && group.positions.length > 1;
      if (group.reduced) approximate = true;
      else budget = Math.max(0, budget - pairs);
    }
    const tails = [];
    function append(i, j) {
      let low = 0, high = tails.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (tails[mid].j < j) low = mid + 1;
        else high = mid;
      }
      if (tails[low]?.j !== j) tails[low] = {i, j, previous: tails[low - 1]};
    }
    for (let i = first; i < oldEnd; i++) {
      const group = target.get(old[i]);
      if (!group) continue;
      if (group.reduced) {
        const j = group.positions[group.seen++];
        if (j !== undefined) append(i, j);
      } else {
        // Descend so one old line cannot appear twice in a chain.
        for (let k = group.positions.length - 1; k >= 0; k--) append(i, group.positions[k]);
      }
    }
    const matches = [];
    for (let item = tails.at(-1); item; item = item.previous) matches.push(item);
    return {matches: matches.reverse(), approximate};
  }

  function compare(before, after) {
    const tooLarge = {tooLarge: true, identical: before === after, rows: []};
    if (before.length + after.length > MAX_CHARS) return tooLarge;
    const old = lines(before), next = lines(after);
    if (!old || !next) return tooLarge;
    let first = 0, oldEnd = old.length, newEnd = next.length;
    while (first < Math.min(oldEnd, newEnd) && old[first] === next[first]) first++;
    while (oldEnd > first && newEnd > first && old[oldEnd - 1] === next[newEnd - 1]) {
      oldEnd--;
      newEnd--;
    }
    const {matches, approximate} = matchLines(old, next, first, oldEnd, newEnd);
    const rows = [], endings = new Set();
    let i = 0, j = 0, added = 0, removed = 0;
    function emit(kind) {
      const oldLine = kind === 'add' ? null : ++i;
      const newLine = kind === 'remove' ? null : ++j;
      const token = oldLine === null ? next[j - 1] : old[i - 1];
      const eol = token.endsWith('\r\n') ? '\r\n' : /[\r\n]$/.test(token) ? token.at(-1) : '';
      if (eol) endings.add(eol);
      rows.push({kind, oldLine, newLine, text: token.slice(0, token.length - eol.length), eol});
      if (kind === 'add') added++;
      if (kind === 'remove') removed++;
    }
    function changedUntil(oldIndex, newIndex) {
      while (i < oldIndex) emit('remove');
      while (j < newIndex) emit('add');
    }
    while (i < first) emit('same');
    for (const match of matches) {
      changedUntil(match.i, match.j);
      emit('same');
    }
    changedUntil(oldEnd, newEnd);
    while (i < old.length) emit('same');
    return {
      rows, added, removed, approximate, identical: !added && !removed,
      mixedEndings: endings.size > 1, oldLines: old.length, newLines: next.length,
    };
  }

  // Keep three lines of context on each side of a change. An expanded group
  // retains the toggle at its start so it can be collapsed again.
  function fold(rows, expanded = new Set()) {
    const result = [];
    let index = 0;
    while (index < rows.length) {
      if (rows[index].kind !== 'same') {
        result.push(rows[index++]);
        continue;
      }
      const start = index;
      while (index < rows.length && rows[index].kind === 'same') index++;
      const left = start === 0 ? start : start + 3;
      const right = index === rows.length ? index : index - 3;
      if (index - start < 8 || right - left < 2) {
        for (let j = start; j < index; j++) result.push(rows[j]);
        continue;
      }
      for (let j = start; j < left; j++) result.push(rows[j]);
      result.push({kind: 'fold', start: left, count: right - left, open: expanded.has(left)});
      for (let j = expanded.has(left) ? left : right; j < index; j++) result.push(rows[j]);
    }
    return result;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = {compare, fold};
  if (typeof window === 'undefined') return;

  const element = (tag, cls, text) => {
    const node = document.createElement(tag);
    node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const button = (cls, text, onClick) => {
    const node = element('button', cls, text);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  };

  function render(before, after) {
    before = String(before ?? '');
    after = String(after ?? '');
    const result = compare(before, after);
    const english = document.documentElement.lang.toLowerCase().startsWith('en');
    const t = (zh, en) => english ? en : zh;
    const root = element('section', 'shircode-diff');
    root.setAttribute('aria-label', t('代码变更', 'Code changes'));
    const header = element('div', 'scd-head');
    const status = element('span', 'scd-copy-status');
    status.setAttribute('role', 'status');
    const copy = button('scd-copy', t('复制新代码', 'Copy new code'), async () => {
      try {
        await window.navigator.clipboard.writeText(after);
        status.textContent = t('已复制', 'Copied');
      } catch {
        status.textContent = t('无法访问剪贴板', 'Clipboard unavailable');
      }
    });
    if (result.identical) {
      header.append(element('strong', 'scd-unchanged', t('没有改动', 'No changes')));
    } else if (!result.tooLarge) {
      header.append(
        element('strong', 'scd-count scd-add', t('新增 +', 'Added +') + result.added),
        element('strong', 'scd-count scd-remove', t('删除 −', 'Removed −') + result.removed),
      );
    }
    header.append(status, copy);
    root.append(header);
    if (result.tooLarge) {
      root.append(element('p', 'scd-note', t(
        '代码过长，已跳过逐行预览。复制会保留完整的新代码。',
        'Too large for a line preview. Copy includes the entire new code.',
      )));
      return root;
    }
    if (result.approximate) {
      root.append(element('p', 'scd-note', t(
        '大量重复行按出现顺序配对，增删行数为估算。', 'Repeated lines paired in order. Counts are approximate.',
      )));
    }
    if (!result.rows.length) return root;

    const expanded = new Set();
    const content = element('div', 'scd-content');
    content.tabIndex = 0;
    content.setAttribute('aria-label', t('左列为旧行号，右列为新行号', 'Old and new line numbers'));
    const pager = element('div', 'scd-pager');
    const previous = button('scd-page', t('上一页', 'Previous'), () => paint(page - 1));
    const next = button('scd-page', t('下一页', 'Next'), () => paint(page + 1));
    const label = element('span', 'scd-page-label');
    label.setAttribute('aria-live', 'polite');
    pager.append(previous, label, next);
    root.append(content, pager);
    let page = 0, items = fold(result.rows);
    function lineNode(line) {
      const node = element('div', 'scd-row scd-' + line.kind);
      for (const n of [line.oldLine, line.newLine]) node.append(element('span', 'scd-num', n));
      const marker = line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : '';
      node.append(element('span', 'scd-mark', marker));
      // A generated file can contain a single megabyte-long physical line.
      // Bound layout work separately from comparison and clipboard contents.
      const long = line.text.length > LINE_PREVIEW;
      const preview = long
        ? line.text.slice(0, LINE_PREVIEW).replace(/[\uD800-\uDBFF]$/, '')
        : line.text;
      const text = element('code', 'scd-text', preview);
      if (long) text.append(element('span', 'scd-eol', t('… 超长行仅预览开头', '… Long line truncated')));
      if (!line.eol || (marker && result.mixedEndings)) {
        const eol = {'\r\n': 'CRLF', '\n': 'LF', '\r': 'CR', '': t('末尾无换行', 'No final newline')};
        text.append(element('span', 'scd-eol', eol[line.eol]));
      }
      node.append(text);
      return node;
    }
    function toggle(item) {
      const title = item.open
        ? t('收起 ' + item.count + ' 行', 'Collapse ' + item.count + ' lines')
        : t('展开 ' + item.count + ' 行未改动代码', 'Show ' + item.count + ' unchanged lines');
      const control = button('scd-toggle', title, () => {
        const y = content.scrollTop;
        if (item.open) expanded.delete(item.start);
        else expanded.add(item.start);
        items = fold(result.rows, expanded);
        paint(page);
        content.scrollTop = y;
        content.querySelector('[data-fold="' + item.start + '"]')?.focus({preventScroll: true});
      });
      control.dataset.fold = String(item.start);
      control.setAttribute('aria-expanded', String(item.open));
      return control;
    }
    function paint(target) {
      const pages = Math.ceil(items.length / PAGE_SIZE);
      page = Math.min(pages - 1, Math.max(0, target));
      const fragment = document.createDocumentFragment();
      for (const item of items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)) {
        fragment.append(item.kind === 'fold' ? toggle(item) : lineNode(item));
      }
      content.replaceChildren(fragment);
      content.scrollTop = 0;
      pager.hidden = pages < 2;
      previous.disabled = page === 0;
      next.disabled = page === pages - 1;
      label.textContent = (page + 1) + ' / ' + pages;
    }
    paint(0);
    return root;
  }

  window.ShirosCodeDiff = Object.freeze({render});
})();
