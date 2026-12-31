/* A manuscript owns prose and citation order. Embedded cards stay in the pool. */
(() => {
  'use strict';
  const I = window.ShirosI18n;
  const t = I.message;
  I.register({
    '知识池': 'Card pool', '讲义': 'Lectures', '新建讲义': 'New lecture',
    '保存讲义': 'Save lecture', '编辑讲义': 'Edit lecture', '删除讲义': 'Delete lecture',
    '删除这篇讲义？': 'Delete this lecture?', '讲义标题': 'Lecture title',
    '讲义正文': 'Lecture manuscript', '嵌入卡片': 'Embed card', '讲义图谱': 'Lecture graph',
    '搜索讲义标题或正文': 'Search lecture titles or text', '搜索编号或卡片标题': 'Search by code or title',
    '还没有讲义': 'No lectures yet', '没有匹配的讲义': 'No matching lectures',
    '撰写正文时，可从知识池反复嵌入同一张卡片。': 'Embed cards from the pool wherever you need them, including more than once.',
    '卡片已不可用': 'Card unavailable', '正文支持 Markdown 和 LaTeX': 'Write in Markdown and LaTeX',
    '引用本卡的讲义': 'Lectures citing this card', '返回讲义列表': 'Back to lectures',
    '共 {0} 张卡片 · 引用 {1} 次': '{0} cards · {1} citations',
    '第 {0} 处引用': 'Citation {0}', '继续撰写': 'Continue writing', '预览讲义': 'Preview lecture',
    '加载更多': 'Load more', '正在读取讲义…': 'Loading lectures…',
    '请输入讲义标题': 'Enter a lecture title', '请检查嵌入卡片的编号或可用状态。': 'Check the embedded card IDs and availability.',
    '讲义不存在或已删除。': 'Lecture unavailable or deleted.',
    '有未保存的修改，确定放弃编辑？': 'Discard unsaved changes?',
    '文章目录': 'Contents', '未保存': 'Unsaved', '保存中…': 'Saving…',
    '共 {0} 字': '{0} characters', '保存快捷键': 'Save shortcut',
    '正在读取卡片…': 'Loading cards…', '重试': 'Retry',
  });

  function mount(host, options) {
    const { api, el, btn, mathEl, dialog, renderRichText, openEntry, openLecture,
      openGraph, notify, kinds, state, onRead, getIndex } = options;
    const controller = new AbortController();
    const signal = controller.signal;
    const panel = el('section', '', 'kl-panel');
    host.replaceChildren(panel);
    const action = (label, fn, cls = 'kl-action') => btn(t(label), fn, cls);
    const fail = error => { if (!signal.aborted) notify(error.message); };
    let draft = null;
    let picker;
    function canLeave() {
      if (draft?.saving) return false;
      if (draft?.dirty && !confirm(String(t('有未保存的修改，确定放弃编辑？')))) return false;
      return true;
    }
    function beforeUnload(event) {
      if (draft?.dirty || draft?.saving) {
        event.preventDefault();
        event.returnValue = '';
      }
    }
    window.addEventListener('beforeunload', beforeUnload, { signal });

    function manuscript(target, lecture, content, preview = false) {
      const cards = new Map(content.cards.map(card => [card.id, card]));
      const embeds = new Map();
      content.references.forEach(({ line, entry_id }, index) => {
        const card = cards.get(entry_id);
        const block = el('section', '', 'kl-embed');
        block.id = 'kl-ref-' + (index + 1);
        block.dataset.entryId = entry_id;
        if (card) {
          const head = el('header', '', 'kl-card-head');
          head.append(el('small', [t(kinds[card.kind]?.label || card.kind), card.code].filter(Boolean).join(' · ')),
            mathEl('strong', card.title));
          if (!preview) head.append(action('打开卡片', () => openEntry(card.id), 'kl-link'));
          block.append(head);
          for (const field of ['summary', 'body']) {
            if (!card[field]?.trim() || (field === 'summary' && card.summary === card.body)) continue;
            const prose = el('div', '', 'kb-prose kl-' + field);
            renderRichText(card[field], prose, { idPrefix: block.id + '-' + field });
            block.append(prose);
          }
        } else {
          block.append(el('strong', t('卡片已不可用')), el('code', entry_id));
        }
        embeds.set(line, block);
      });
      const article = el('article', '', 'kl-article');
      article.append(mathEl('h1', lecture.title, 'kb-article-title'));
      const prose = el('div', '', 'kb-prose');
      article.append(prose);
      const outline = renderRichText(lecture.body, prose, { idPrefix: 'kl-text', embeds });
      target.replaceChildren(article);
      return outline;
    }

    function read(data) {
      const { lecture, can_write } = data;
      const bar = el('div', '', 'kl-bar');
      bar.append(action('返回讲义列表', () => openLecture(), 'kl-link'), el('span', '', 'kl-fill'));
      if (lecture.entry_ids.length) bar.append(action('讲义图谱', () => openGraph(lecture.id)));
      if (can_write) bar.append(action('编辑讲义', () => edit(lecture)));
      const layout = el('div', '', 'kl-reading');
      const scroll = el('div', '', 'kl-scroll');
      const outline = manuscript(scroll, lecture, data);
      let track;
      if (outline.headings.length) {
        const toc = el('nav', '', 'kl-toc');
        toc.setAttribute('aria-label', String(t('文章目录')));
        const compact = el('select', '', 'kl-outline-select');
        compact.setAttribute('aria-label', String(t('文章目录')));
        compact.add(new Option(String(t('文章目录')), ''));
        const sections = [];
        const jump = index => {
          const target = sections[Number(index) - 1]?.heading;
          // The shared reader applies a scroll margin to headings. Keep the target
          // inside our tracking band without moving ancestors of this scroll pane.
          scroll.scrollTop = target
            ? scroll.scrollTop + target.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 20
            : 0;
          track();
        };
        compact.onchange = () => jump(compact.value);
        for (const item of outline.headings) {
          const heading = scroll.querySelector('#' + CSS.escape(item.id));
          if (!heading) continue;
          const index = String(sections.length + 1);
          const link = btn('', () => jump(index), 'kl-link');
          link.append(mathEl('span', item.text));
          link.dataset.level = String(item.level);
          toc.append(link);
          compact.add(new Option(item.text, index));
          sections.push({heading, link});
        }
        let active = -1;
        track = () => {
          const top = scroll.getBoundingClientRect().top + 30;
          let lo = 0, hi = sections.length;
          while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            if (sections[mid].heading.getBoundingClientRect().top <= top) lo = mid + 1;
            else hi = mid;
          }
          if (scroll.scrollTop > 0 && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2)
            lo = sections.length;
          if (lo - 1 === active) {
            compact.value = lo ? String(lo) : '';
            return;
          }
          sections[active]?.link.removeAttribute('aria-current');
          active = lo - 1;
          compact.value = lo ? String(lo) : '';
          const current = sections[active]?.link;
          if (!current) return;
          current.setAttribute('aria-current', 'location');
          if (toc.clientHeight && (current.offsetTop < toc.scrollTop ||
              current.offsetTop + current.offsetHeight > toc.scrollTop + toc.clientHeight)) {
            toc.scrollTop = current.offsetTop - toc.clientHeight / 3;
          }
        };
        scroll.addEventListener('scroll', track, { passive: true });
        window.addEventListener('resize', track, {signal});
        layout.append(toc, compact);
      }
      layout.append(scroll);
      panel.replaceChildren(bar, layout);
      onRead(lecture, scroll);
      if (state.position) {
        scroll.querySelector('#kl-ref-' + state.position)?.scrollIntoView({ block: 'center' });
      }
      track?.();
    }

    async function list() {
      const section = el('div', '', 'kl-catalog');
      const head = el('header', '', 'kl-bar');
      head.append(el('h1', t('讲义')), el('span', '', 'kl-fill'));
      const create = action('新建讲义', () => edit(), 'kl-primary');
      create.hidden = true;
      head.append(create);
      const search = el('input', '', 'kl-search');
      search.type = 'search';
      search.placeholder = String(t('搜索讲义标题或正文'));
      search.setAttribute('aria-label', search.placeholder);
      search.maxLength = 400;
      const rows = el('div', '', 'kl-results');
      const more = action('加载更多', () => load(rows.childElementCount));
      more.hidden = true;
      section.append(head, search, rows, more);
      panel.replaceChildren(section);
      let generation = 0;
      let timer;
      async function load(offset) {
        const current = ++generation;
        more.disabled = true;
        const data = await api('kb/lectures', { query: search.value, offset }, signal);
        if (signal.aborted || current !== generation || !section.isConnected) return;
        if (!offset) rows.replaceChildren();
        create.hidden = !data.can_write;
        for (const item of data.items) {
          const row = btn('', () => openLecture(item.id), 'kl-row');
          row.append(mathEl('strong', item.title), el('small', t('共 {0} 张卡片 · 引用 {1} 次', item.card_count, item.occurrences)),
            el('time', item.updated_at.slice(0, 10)));
          rows.append(row);
        }
        more.hidden = offset + data.items.length >= data.total;
        more.disabled = false;
        if (!data.total && !search.value && data.can_write) {
          const welcome = el('div', '', 'kl-welcome');
          welcome.append(el('h2', t('还没有讲义')),
            el('p', t('撰写正文时，可从知识池反复嵌入同一张卡片。')), create);
          section.replaceChildren(welcome);
        } else if (!data.total) {
          rows.append(el('p', t(search.value ? '没有匹配的讲义' : '还没有讲义'), 'kl-empty'));
        }
      }
      const schedule = event => {
        clearTimeout(timer);
        generation++;
        more.hidden = true;
        if (event.isComposing) return;
        timer = setTimeout(() => load(0).catch(fail), 180);
      };
      search.oninput = search.oncompositionend = schedule;
      signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
      await load(0);
    }

    async function pickCard(input) {
      const start = input.selectionStart;
      const end = input.selectionEnd;
      const { d, form, body } = dialog(t('嵌入卡片'));
      picker = d;
      const query = el('input', '', 'kl-search');
      query.type = 'search';
      query.placeholder = String(t('搜索编号或卡片标题'));
      query.setAttribute('aria-label', query.placeholder);
      const results = el('div', '', 'kl-picker-list');
      results.append(el('p', t('正在读取卡片…'), 'kl-empty'));
      body.append(query, results);
      form.onsubmit = event => { event.preventDefault(); };
      query.onkeydown = event => {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === 'Enter' || event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const first = results.querySelector('.kl-picker-row');
          if (event.key === 'Enter') first?.click();
          else if (event.key === 'ArrowUp') results.lastElementChild?.focus();
          else first?.focus();
        }
      };
      results.onkeydown = event => {
        if (event.isComposing || event.keyCode === 229 || !event.target.matches('button')) return;
        const target = {
          ArrowUp: event.target.previousElementSibling || query,
          ArrowDown: event.target.nextElementSibling,
          Home: results.firstElementChild,
          End: results.lastElementChild,
        }[event.key];
        if (target) {
          event.preventDefault();
          target.focus();
        }
      };
      d.showModal();
      query.focus();
      let index;
      try {
        index = await getIndex(signal);
        if (!index) throw new Error(String(t('没有匹配的卡片')));
      } catch (error) {
        if (!signal.aborted && d.open) results.replaceChildren(el('p', error.message),
          action('重试', () => { d.close(); return pickCard(input); }));
        return;
      }
      if (!index || !d.open) return;
      function search() {
        const term = query.value.trim().toLowerCase();
        const hits = index.filter(item => [item.code, item.title, item.english_name].join(' ').toLowerCase().includes(term));
        results.replaceChildren();
        let cursor = 0;
        const more = action('加载更多', () => {
          const before = results.querySelectorAll('.kl-picker-row').length;
          append();
          results.children[before]?.focus();
        });
        function append() {
          more.remove();
          for (const item of hits.slice(cursor, cursor + 40)) {
            const row = btn('', () => {
              const label = [item.code, item.title].filter(Boolean).join(' · ').replace(/[\r\n\]]/g, ' ');
              const marker = '![[' + item.id + '|' + label + ']]';
              const prefix = start && !input.value.slice(0, start).endsWith('\n') ? '\n\n' : '';
              input.setRangeText(prefix + marker + '\n\n', start, end, 'end');
              input.dispatchEvent(new Event('input'));
              d.close();
              input.focus();
            }, 'kl-picker-row');
            row.append(el('small', item.code || t(kinds[item.kind]?.label || item.kind)), mathEl('span', item.title));
            results.append(row);
          }
          cursor += 40;
          if (hits.length > cursor) results.append(more);
        }
        append();
        if (!hits.length) results.append(el('p', t('没有匹配的卡片'), 'kl-empty'));
      }
      query.oninput = event => { if (!event.isComposing) search(); };
      query.oncompositionend = search;
      search();
    }

    function edit(lecture = {}) {
      draft = { dirty: false, saving: false };
      const bar = el('div', '', 'kl-bar');
      const title = el('input', '', 'kl-title');
      title.value = lecture.title || '';
      title.maxLength = 250;
      title.placeholder = String(t('讲义标题'));
      title.setAttribute('aria-label', title.placeholder);
      const input = el('textarea', '', 'kl-source');
      input.setAttribute('aria-label', String(t('讲义正文')));
      input.placeholder = String(t('正文支持 Markdown 和 LaTeX'));
      input.spellcheck = false;
      input.maxLength = 500000;
      input.value = lecture.body || '';
      const preview = el('div', '', 'kl-scroll');
      preview.hidden = true;
      const embed = action('嵌入卡片', () => pickCard(input));
      const toggle = action('预览讲义', async () => {
        if (preview.hidden) {
          const source = input.value;
          toggle.disabled = true;
          try {
            const data = await api('kb/lecture-preview', { body: source }, signal);
            if (signal.aborted || source !== input.value) return;
            manuscript(preview, { title: title.value, body: source }, data, true);
          } finally { toggle.disabled = false; }
        }
        preview.hidden = !preview.hidden;
        title.hidden = input.hidden = embed.hidden = !preview.hidden;
        toggle.textContent = String(t(preview.hidden ? '预览讲义' : '继续撰写'));
        if (preview.hidden) input.focus();
      });
      const cancel = action('取消', () => openLecture(lecture.id), 'kl-link');
      const save = action('保存讲义', () => persist(false), 'kl-primary');
      const remove = action('删除讲义', () => persist(true), 'kl-link kl-delete');
      if (lecture.id) bar.append(remove);
      bar.append(el('span', '', 'kl-fill'), embed, toggle, cancel, save);
      const status = el('div', '', 'kl-editor-status');
      const flag = el('span');
      flag.setAttribute('role', 'status');
      const count = el('span');
      const shortcut = el('kbd', /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ S' : 'Ctrl + S');
      shortcut.setAttribute('aria-label', String(t('保存快捷键')) + ' ' + shortcut.textContent);
      status.append(flag, count, shortcut);
      function updateStatus() {
        flag.textContent = draft.saving ? t('保存中…') : draft.dirty ? t('未保存') : '';
        count.textContent = String(t('共 {0} 字', input.value.length.toLocaleString()));
      }
      panel.replaceChildren(bar, title, input, preview, status);
      updateStatus();
      title.oninput = input.oninput = () => { draft.dirty = true; updateStatus(); };
      panel.onkeydown = event => {
        if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          save.click();
        }
      };
      async function persist(deleting) {
        if (draft.saving) return;
        if (deleting && !confirm(String(t('删除这篇讲义？')))) return;
        if (!deleting && !title.value.trim()) {
          if (!preview.hidden) toggle.click();
          queueMicrotask(() => title.focus());
          notify(t('请输入讲义标题')); return;
        }
        draft.saving = true;
        updateStatus();
        const controls = [title, input, embed, toggle, cancel, save, remove];
        controls.forEach(control => { control.disabled = true; });
        try {
          const payload = { id: lecture.id, revision: lecture.revision || 0 };
          if (!deleting) Object.assign(payload, { title: title.value, body: input.value });
          const key = JSON.stringify([deleting, payload]);
          if (draft.key !== key) Object.assign(draft, { key, request: crypto.randomUUID() });
          const result = await api(deleting ? 'kb/lecture-delete' : 'kb/lecture-save',
            { ...payload, request_id: draft.request }, signal);
          draft.dirty = false;
          draft.saving = false;
          if (!signal.aborted) openLecture(deleting ? null : result.id);
        } finally {
          draft.saving = false;
          updateStatus();
          controls.forEach(control => { control.disabled = false; });
        }
      }
      (lecture.id ? input : title).focus();
    }

    async function start() {
      if (!state.id) return list();
      panel.append(el('p', t('正在读取讲义…'), 'kl-empty'));
      const data = await api('kb/lecture-detail', { id: state.id }, signal);
      if (!signal.aborted) read(data);
    }
    return {
      ready: start().catch(error => {
        if (!signal.aborted) panel.replaceChildren(el('p', error.message, 'kl-empty'),
          action('返回讲义列表', () => openLecture()));
      }),
      canLeave,
      get editing() { return !!draft; },
      dispose() { controller.abort(); picker?.close(); },
    };
  }
  window.ShirosLectures = { mount };
})();
