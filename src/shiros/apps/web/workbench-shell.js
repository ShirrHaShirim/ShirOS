/* Workspace navigation uses the same entry points as the sidebar and domain pages. */
(() => {
  'use strict';
  const I = window.ShirosI18n;
  I.register({
    'ShirCode 任务': 'ShirCode tasks', '全站检索': 'Search all',
    '快速跳转': 'Quick jump', '工作区侧栏': 'Workspace sidebar',
    '搜索工作区和页面': 'Search workspaces and pages',
    '搜索工作区和页面…': 'Search workspaces and pages…',
    '搜索页面和库内内容': 'Search pages and library content',
    '搜索页面和库内内容…': 'Search ShirOS…',
    '页面': 'Pages', '库内内容': 'Library content', '搜索范围': 'Search scope',
    '继续工作': 'Continue', '工作区': 'Workspaces', '页面与子库': 'Pages & libraries',
    '选择': 'Select', '打开': 'Open', '关闭': 'Close',
    '全部': 'All', '普通记忆': 'Memories', '学术卡片': 'Academic cards', '文件': 'Files',
    '音乐作品': 'Music works', '录音': 'Recordings', '其他艺术作品': 'Other artworks',
    '搜索结果': 'Search results', '没有匹配的结果': 'No matches',
    '输入关键词搜索': 'Enter a search term', '正在搜索…': 'Searching…', '搜索未完成': 'Search failed',
    '全部记忆': 'All memories', '导入记忆': 'Import memories',
    '知识图谱': 'Knowledge graph', '项目与讲义': 'Projects & Monograph',
    '音乐': 'Music', '文学': 'Literature', '电影': 'Film', '绘画': 'Painting',
    '摄影': 'Photography', '雕塑': 'Sculpture', '建筑': 'Architecture',
    '戏剧': 'Theatre', '人物与组织': 'People & organisations',
  });
  I.refresh();
  const dialog = document.querySelector('#quick-jump');
  const opener = document.querySelector('#quick-jump-open');
  const searchBar = dialog.querySelector('.jump-search');
  const input = document.querySelector('#jump-query');
  const closeBtn = document.querySelector('#jump-close');
  const results = document.querySelector('#jump-results');
  const empty = document.querySelector('#jump-empty');
  const nav = document.querySelector('.sidebar .nav');
  const type = document.querySelector('#jump-type');
  const label = source => I.render(I.message(source));
  const available = node => node && !node.disabled && !node.hidden && !node.classList.contains('hidden');
  let destinations = [], matches = [], activeIndex = 0;

  // Move the scope control into the search header and upgrade it with the sitewide picker.
  I.attribute(type, 'aria-label', I.message('搜索范围'));
  const oldFilterRow = type.closest('.jump-filter');
  const scopeSlot = document.createElement('div');
  scopeSlot.className = 'jump-scope-slot';
  scopeSlot.append(type);
  searchBar.insertBefore(scopeSlot, closeBtn);
  if (oldFilterRow) oldFilterRow.remove();

  let scopePicker = null;
  if (typeof window.ShirosReviewModePicker?.enhance === 'function') {
    scopePicker = window.ShirosReviewModePicker.enhance(type, {
      minWidth: 180,
      maxHeight: 360,
      align: 'end',
      triggerClass: 'jump-scope-picker',
      menuClass: 'toolbar-picker-menu',
    });
  }

  function syncScopeState() {
    const filtered = type.value !== 'all';
    scopeSlot.dataset.filtered = String(filtered);
    if (scopePicker?.element) scopePicker.element.dataset.filtered = String(filtered);
  }
  syncScopeState();

  // Subtle keyboard hint footer below results.
  const footer = document.createElement('footer');
  footer.className = 'jump-footer';
  footer.setAttribute('aria-hidden', 'true');
  function buildHint(keys, textKey) {
    const span = document.createElement('span');
    span.className = 'jump-hint';
    const kbd = document.createElement('kbd');
    kbd.textContent = keys;
    const copy = document.createElement('span');
    I.text(copy, I.message(textKey));
    span.append(kbd, copy);
    return span;
  }
  const footerHints = document.createElement('div');
  footerHints.className = 'jump-footer-hints';
  footerHints.append(
    buildHint('↑↓', '选择'),
    buildHint('Enter', '打开'),
    buildHint('Esc', '关闭'),
  );
  footer.append(footerHints);
  dialog.append(footer);

  if (/Mac|iPhone|iPad/.test(navigator.platform)) opener.querySelector('kbd').textContent = '⌘ K';
  document.querySelector('.sidebar .brand').addEventListener('click', event => {
    event.preventDefault();
    const home = nav.querySelector('[data-view="conversation"]');
    if (home.matches('[aria-current="page"]') && window.ShirosConversation?.toggleHistory) {
      window.ShirosConversation.toggleHistory();
    } else home.click();
  });

  nav.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
    const items = Array.from(nav.querySelectorAll('button[data-view]')).filter(b => !b.hidden && !b.disabled && b.offsetParent);
    const i = items.indexOf(event.target);
    if (i < 0) return;
    const next = {Home:0, End:items.length-1, ArrowDown:(i+1)%items.length, ArrowUp:(i+items.length-1)%items.length};
    if (!Object.hasOwn(next,event.key)) return;
    event.preventDefault();
    items[next[event.key]].focus();
  });

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICON_PATHS = {
    resume: ['M3 12a9 9 0 1 0 3-6.7L3 8', 'M3 3v5h5', 'M12 7v5l3 2'],
    memory: ['M4 5h6a3 3 0 0 1 2 1 3 3 0 0 1 2-1h6v14h-6a3 3 0 0 0-2 1 3 3 0 0 0-2-1H4z', 'M12 6v14'],
    card: ['M12 3 3 7.5 12 12l9-4.5z', 'M3 12l9 4.5 9-4.5', 'M3 16.5 12 21l9-4.5'],
    file: ['M6 3.5h8l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z', 'M14 3.5V8h4'],
    work: ['M9 18V5l12-2v13', 'M9 9l12-2', 'M9 18c0 2-6 3-6 0s6-3 6 0m12-2c0 2-6 3-6 0s6-3 6 0'],
    recording: ['M12 12m-8.5 0a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0', 'M12 12m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0'],
    art: ['M3.5 4h17a1.5 1.5 0 0 1 1.5 1.5v13a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 18.5v-13A1.5 1.5 0 0 1 3.5 4Z', 'm4 17 5-5 3 3 4-5 4 5'],
  };
  function makeIcon(kind) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'workspace-icon');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of (ICON_PATHS[kind] || ICON_PATHS.file)) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      svg.append(path);
    }
    return svg;
  }

  function collect() {
    const resume = [], roots = [], pages = [];
    if (window.ShirosResume?.available()) {
      const resumeLabel = window.ShirosResume.label?.()
        || document.getElementById('resume-open')?.getAttribute('aria-label')
        || '';
      const resumeGroup = window.ShirosResume.kindLabel?.() || '';
      if (resumeLabel) {
        resume.push({
          name: resumeLabel,
          group: resumeGroup,
          section: 'resume',
          icon: makeIcon('resume'),
          keywords: '继续上次工作 resume continue ' + resumeLabel + ' ' + resumeGroup,
          run: window.ShirosResume.open,
        });
      }
    }
    for (const button of nav.querySelectorAll('[data-view]')) {
      if (!available(button)) continue;
      const key = button.dataset.view;
      const name = button.querySelector('span:nth-child(2)').textContent.trim();
      const icon = button.querySelector('svg');
      roots.push({ name, section: 'workspace', icon, keywords: key, run: () => button.click() });
      const page = (title, keywords, run) => pages.push({ name: title, section: 'page', group: name, icon, keywords, run });
      if (key === 'conversation') {
        if (window.ShirCode) page('ShirCode', 'code coding 编程 编写程序', () => window.ShirCode.open());
        page(label('API 与模型'), 'api settings 模型 连接 设置 ShirCode', () => window.ShirosAPISettings.open());
        if (document.getElementById('ai-tasks')) {
          page(label('ShirCode 任务'), 'tasks projects 后台 项目 任务 研究', () => {
            button.click();
            if (!document.getElementById('conversation-view').classList.contains('hidden'))
              document.getElementById('ai-tasks')?.click();
          });
        }
        page(label('全站检索'), 'search 跨库 搜索', () => {
          button.click();
          if (!document.getElementById('conversation-view').classList.contains('hidden'))
            document.getElementById('ai-search').click();
        });
      } else if (key === 'memory') {
        for (const [id, title] of [['expand-memory', '全部记忆'], ['go-import', '导入记忆']]) {
          const control = document.getElementById(id);
          if (available(control)) page(label(title), title + ' ' + id, () => control.click());
        }
      } else if (key === 'kb') {
        for (const [tab, title] of [['entries', '知识池'], ['lectures', '讲义'], ['projects', '项目'], ['graph', '知识图谱'], ['shirlean', 'ShirLean'], ['lean', 'Lean 4'], ['python', 'Python']]) {
          page(label(title), title + ' ' + tab, () => document.dispatchEvent(new CustomEvent(
            'shiros-navigate', { detail: { view: 'kb', target: { tab, root: true } } },
          )));
        }
      } else if (key === 'personal') {
        for (const control of document.querySelectorAll('#personal-navigation [data-personal-mode]')) {
          if (available(control) && control.dataset.personalMode !== 'personal')
            page(control.textContent.trim(), control.dataset.personalMode, () => control.click());
        }
      } else if (key === 'art') {
        const domains = [['music', '音乐'], ['literature', '文学'], ['film', '电影'],
          ['painting', '绘画'], ['photography', '摄影'], ['sculpture', '雕塑'],
          ['architecture', '建筑'], ['stage', '戏剧'],
          ['people', '人物与组织'], ['wishlist', 'Wishlist']];
        for (const [id, title] of domains) {
          page(label(title), title + ' ' + id, () => {
            const detail = id === 'music' ? { view: 'music', target: {} } : { view: 'art', target: { panel: id } };
            document.dispatchEvent(new CustomEvent('shiros-navigate', { detail }));
          });
        }
      }
    }
    return resume.concat(roots, pages);
  }

  const typeNames = {
    memory: '普通记忆', card: '学术卡片', file: '文件', work: '音乐作品',
    recording: '录音', art: '其他艺术作品',
  };
  const artNames = {
    literature: '文学', film: '电影', painting: '绘画', photography: '摄影',
    sculpture: '雕塑', architecture: '建筑', stage: '戏剧',
  };
  let queryRevision = 0, timer, controller, pages = [], content = [], options = [];
  let userNavigated = false, resetFrame = 0;

  function select(index, scroll = false) {
    options[activeIndex]?.setAttribute('aria-selected', 'false');
    activeIndex = index;
    const selected = options[index];
    if (!selected) { input.removeAttribute('aria-activedescendant'); return; }
    selected.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', selected.id);
    if (scroll) selected.scrollIntoView({ block: 'nearest' });
  }

  function resetScrollToTop(version) {
    cancelAnimationFrame(resetFrame);
    results.scrollTop = 0;
    resetFrame = requestAnimationFrame(() => {
      resetFrame = 0;
      if (!dialog.open || version !== queryRevision || userNavigated) return;
      results.scrollTop = 0;
      if (options.length) select(0);
    });
  }

  function openContent(item) {
    if (item.kind === 'memory') {
      document.dispatchEvent(new CustomEvent('shiros-open-memory', { detail: { id: item.id } }));
      return;
    }
    let view, target;
    if (item.kind === 'file') {
      view = 'files';
      target = {
        jumpFile: {
          id: item.id, filename: item.title, revision: item.revision,
          size: item.size, folder_id: item.folder_id,
        },
      };
    } else if (item.kind === 'card') {
      view = 'kb'; target = { tab: 'entries', entryId: item.id };
    } else if (item.kind === 'art') {
      view = 'art'; target = { panel: item.domain, workId: item.id };
    } else {
      view = 'music'; target = { library: item.kind, id: item.id };
    }
    document.dispatchEvent(new CustomEvent('shiros-navigate', { detail: { view, target } }));
  }

  function buildGroups(query) {
    if (!query) {
      const resumeItems = pages.filter(item => item.section === 'resume');
      const rootItems = pages.filter(item => item.section === 'workspace');
      const subItems = pages.filter(item => item.section === 'page');
      return [
        ['继续工作', resumeItems, 'resume'],
        ['工作区', rootItems, 'workspace'],
        ['页面与子库', subItems, 'page'],
      ];
    }
    return [
      ['页面', pages, 'page'],
      ['库内内容', content, 'content'],
    ];
  }

  // Fit full rows on first paint, including the height of variable group headings.
  // A manually scrolled list stays put when background results arrive.
  function fitResults() {
    if (!dialog.open || !options.length) return;
    const scroll = results.scrollTop;
    results.style.removeProperty('max-height');
    const box = results.getBoundingClientRect();
    if (results.scrollHeight <= results.clientHeight) return;
    const bottom = box.height - 6;
    let last = 0;
    for (const row of options) {
      const edge = row.getBoundingClientRect().bottom - box.top + results.scrollTop;
      if (edge > bottom) break;
      last = edge;
    }
    if (last > 0) results.style.maxHeight = Math.ceil(last + 1) + 'px';
    results.scrollTop = scroll;
  }
  window.addEventListener('resize', fitResults);

  function draw(status = '', { preserveState = false } = {}) {
    const prevScrollTop = preserveState ? results.scrollTop : 0;
    const prior = preserveState ? matches[activeIndex] : null;
    matches = []; options = [];
    const query = input.value.trim();
    const fragment = document.createDocumentFragment();
    for (const [title, items, groupKind] of buildGroups(query)) {
      if (!items.length) continue;
      const group = document.createElement('div');
      group.className = 'jump-group jump-group-' + groupKind;
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', label(title));
      const heading = document.createElement('div');
      heading.className = 'jump-heading';
      heading.setAttribute('aria-hidden', 'true');
      heading.textContent = label(title);
      group.append(heading);
      for (const item of items) {
        const row = document.createElement('div');
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', 'false');
        row.id = 'jump-option-' + options.length;
        if (item.section === 'resume') row.classList.add('jump-option-resume');
        if (item.icon) {
          const iconWrap = document.createElement('span');
          iconWrap.className = 'jump-icon';
          iconWrap.setAttribute('aria-hidden', 'true');
          iconWrap.append(item.icon.cloneNode(true));
          row.append(iconWrap);
        }
        const copy = document.createElement('span');
        copy.className = 'jump-copy';
        const name = document.createElement('span');
        name.className = 'jump-name';
        name.textContent = item.name;
        copy.append(name);
        if (item.subtitle) {
          const sub = document.createElement('span');
          sub.className = 'jump-subtitle';
          sub.textContent = item.subtitle;
          copy.append(sub);
          row.title = item.subtitle;
        }
        row.append(copy);
        if (item.group) {
          const meta = document.createElement('small');
          meta.className = 'jump-badge';
          meta.textContent = item.group;
          row.append(meta);
        }
        row.addEventListener('click', () => choose(item));
        group.append(row); matches.push(item); options.push(row);
      }
      fragment.append(group);
    }
    results.replaceChildren(fragment);
    const inlineStatus = Boolean(status && matches.length > 0);
    const message = status || (!matches.length ? (query ? '没有匹配的结果' : '输入关键词搜索') : '');
    empty.hidden = !message;
    empty.classList.toggle('is-inline', inlineStatus);
    empty.textContent = message ? label(message) : '';
    if (options.length) fitResults();
    else results.style.removeProperty('max-height');
    if (preserveState) {
      results.scrollTop = prevScrollTop;
      const nextIndex = prior ? matches.indexOf(prior) : -1;
      if (nextIndex >= 0) select(nextIndex);
      else if (userNavigated) select(Math.min(activeIndex, Math.max(0, matches.length - 1)));
      else select(0);
    } else {
      select(0);
      resetScrollToTop(queryRevision);
    }
  }

  function cancelSearch() {
    ++queryRevision;
    clearTimeout(timer);
    cancelAnimationFrame(resetFrame);
    resetFrame = 0;
    controller?.abort();
  }

  function filter() {
    cancelSearch();
    syncScopeState();
    userNavigated = false;
    activeIndex = 0;
    const version = queryRevision;
    const query = input.value.trim();
    const words = query.toLocaleLowerCase().split(/\s+/);
    pages = ['all', 'page'].includes(type.value) ? destinations.filter(item => {
      const haystack = [item.name, item.group, item.keywords].join(' ').toLocaleLowerCase();
      return words.every(word => haystack.includes(word));
    }) : [];
    matches = []; content = [];
    const search = query && type.value !== 'page';
    draw(search ? '正在搜索…' : '');
    if (!search) return;
    timer = setTimeout(async () => {
      controller = new AbortController();
      try {
        const response = await fetch('/ui-api/quick-jump', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Shiros-Token': sessionStorage.getItem('shiros-token') || '',
          },
          body: JSON.stringify({ query, kind: type.value }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('search.failed');
        const { items } = await response.json();
        if (version !== queryRevision || !dialog.open) return;
        content = items.map(item => {
          const kind = label(artNames[item.domain] || typeNames[item.kind]);
          return {
            name: item.title,
            group: kind,
            subtitle: item.subtitle,
            icon: makeIcon(item.kind),
            run: () => openContent(item),
          };
        });
        draw('', { preserveState: true });
      } catch (error) {
        if (version === queryRevision && error.name !== 'AbortError') draw('搜索未完成', { preserveState: true });
      }
    }, 200);
  }

  function choose(item) {
    if (!item) return;
    dialog.close();
    item.run();
  }

  function open() {
    if (dialog.open || document.querySelector('dialog[open]') ||
        !document.querySelector('#locked-screen').classList.contains('hidden')) return;
    if (document.querySelector('.sidebar.open')) document.querySelector('.nav-scrim').click();
    destinations = collect();
    input.value = '';
    type.value = 'all';
    for (const opt of type.options) {
      if (['work', 'recording', 'art'].includes(opt.value)) opt.hidden = !nav.querySelector('[data-view="art"]');
    }
    scopePicker?.sync();
    syncScopeState();
    dialog.showModal();
    filter();
    input.focus();
  }

  opener.addEventListener('click', open);
  closeBtn.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => {
    cancelSearch();
    results.scrollTop = 0;
    scopePicker?.close();
  });
  for (const ev of ['wheel', 'pointerdown', 'touchstart']) {
    results.addEventListener(ev, () => {
      userNavigated = true;
      cancelAnimationFrame(resetFrame);
      resetFrame = 0;
    }, { passive: true });
  }
  type.addEventListener('change', () => {
    scopePicker?.sync();
    syncScopeState();
    filter();
    input.focus();
  });
  input.addEventListener('compositionstart', cancelSearch);
  input.addEventListener('compositionend', filter);
  input.addEventListener('input', event => { if (!event.isComposing) filter(); });
  input.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      choose(matches[activeIndex]);
    } else if (matches.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      userNavigated = true;
      cancelAnimationFrame(resetFrame);
      resetFrame = 0;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      select((activeIndex + delta + matches.length) % matches.length, true);
    }
  });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
        !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
    if (document.querySelector('.shell').inert) return;
    if (document.querySelector('dialog[open]') && !dialog.open) return;
    event.preventDefault();
    if (!event.repeat) { if (dialog.open) dialog.close(); else open(); }
  });
  document.addEventListener('shiros-locale-changed', () => {
    scopePicker?.sync();
    if (dialog.open) { destinations = collect(); filter(); }
  });
})();
