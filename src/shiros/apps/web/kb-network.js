/* Full-library and local knowledge graphs. The canvas receives one edge per adjacent pair;
   the inspector retains the direction and meaning of every relation. */
(() => {
  'use strict';
  const I = window.ShirosI18n;
  const tr = (value, ...args) => String(I.message(value, ...args));
  I.register({
    '知识图谱': 'Knowledge graph',
    '全局图谱': 'Global graph',
    '讲义全图': 'Entire lecture', '叙述顺序': 'Reading order', '卡片关系': 'Card relations',
    '阅读讲义': 'Read lecture', '回到正文': 'Go to passage', '引用顺序': 'Citation order',
    '讲义图谱': 'Lecture graph', '卡片已不可用': 'Card unavailable',
    '全库定位': 'In full graph', '播放路线': 'Play route', '暂停路线': 'Pause route',
    '局部图谱': 'Local graph',
    '项目全景': 'Project graph',
    '搜索节点': 'Find a node',
    '图谱设置': 'Graph settings',
    '关系类型': 'Relation type',
    '显示标签': 'Show labels',
    '显示箭头': 'Show arrows',
    '显示孤立卡片': 'Show unlinked cards',
    '邻域深度': 'Local depth',
    '项目颜色': 'Project colors',
    '条目内链': 'Internal link',
    '全部项目': 'All projects',
    '全部关系': 'All relations',
    '{0} 个节点 · {1} 条连线': '{0} nodes · {1} connections',
    '未分组': 'Unassigned',
    '阅读卡片': 'Read card',
    '以此为中心': 'Focus here',
    '添加关系': 'Add relation',
    '相邻卡片': 'Linked cards',
    '更多相邻卡片': 'More linked cards',
    '没有匹配的卡片': 'No matching cards',
    '此范围没有卡片': 'No cards in this scope',
    '正在读取图谱…': 'Loading graph…',
    '图谱读取失败': 'Could not load graph',
    '适配画布': 'Fit graph',
    '放大': 'Zoom in',
    '缩小': 'Zoom out',
    '收起卡片详情': 'Close card details',
    '无相邻卡片': 'No linked cards',
    '指向': 'Outgoing',
    '来自': 'Incoming',
    '选一张卡片作为中心': 'Choose a center card',
    '查找卡片': 'Find cards',
    '重试': 'Retry',
  });
  const palette = ['#7866af', '#4c83b3', '#4b9489', '#a57a49', '#9b6895', '#628855',
    '#ab6e64', '#687daa', '#987eae', '#548d9d', '#958a52', '#a76c85', '#708c80', '#898094'
  ];
  const fmt = new Intl.NumberFormat();

  function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = content;
    return node;
  }

  function button(label, action, css = 'kg-button') {
    const elButton = el('button', css, tr(label));
    elButton.type = 'button';
    elButton.onclick = action;
    return elButton;
  }
  const paths = {
    search: 'M14.5 14.5 20 20 M16.5 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0',
    tune: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h6m4 0h8M7 3v6m10 0v6m-8 0v6',
    fit: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4',
    minus: 'M5 12h14',
    plus: 'M5 12h14m-7-7v14',
    close: 'm6 6 12 12M18 6 6 18',
    book: 'M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14',
    focus: 'M12 2v3m0 14v3m10-10h-3m-14 0H2m15 0a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
  };

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }

  function iconButton(label, name, action) {
    const b = button(label, action, 'kg-icon');
    b.replaceChildren(icon(name));
    b.title = tr(label);
    b.setAttribute('aria-label', b.title);
    return b;
  }

  function selectOption(select, value, label) {
    const o = el('option', '', label);
    o.value = value;
    select.append(o);
  }

  function labeled(label, control) {
    control.setAttribute('aria-label', tr(label));
    const row = el('label', 'kg-field');
    row.append(el('span', '', tr(label)), control);
    return row;
  }

  function mount(host, options) {
    const {
      state,
      openEntry,
      addRelation,
      sync,
      kindLabels,
      relLabels,
      api,
      cleanTitle
    } = options;
    const controller = new AbortController();
    const signal = controller.signal;
    let renderer, nodes = [],
      edges = [],
      scoped = [],
      drawn = [],
      projects = [];
    let byId = new Map(),
      neighborIndex = new Map(),
      colors = new Map();
    let currentResults = [],
      highlighted = -1,
      neighborLimit = 12;
    let searchForCenter = false,
      shownConnections = [],
      settingsOpen = false;
    let sequence = [];
    let narrative = [];
    const graph = el('section', 'kg-workspace');
    const header = el('header', 'kg-header');
    const headTitle = el('h2', 'kg-title', tr('知识图谱'));
    const count = el('span', 'kg-count', tr('正在读取图谱…'));
    const modeControl = el('div', 'kg-segments');
    modeControl.setAttribute('role', 'group');
    modeControl.setAttribute('aria-label', tr('知识图谱'));
    const globalBtn = button('全局图谱', () => changeMode(false), 'kg-segment');
    const localBtn = button('局部图谱', () => changeMode(true), 'kg-segment');
    modeControl.append(globalBtn, localBtn);
    header.append(headTitle, count, modeControl);

    const body = el('div', 'kg-body'),
      plane = el('div', 'kg-plane');
    const canvas = el('canvas', 'kg-canvas');
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', tr('知识图谱'));
    const toolbar = el('div', 'kg-toolbar'),
      finder = el('div', 'kg-finder');
    const searchBox = el('div', 'kg-search-box');
    const search = el('input', 'kg-search');
    search.type = 'search';
    search.autocomplete = 'off';
    search.placeholder = tr('搜索节点');
    search.setAttribute('aria-label', tr('搜索节点'));
    search.setAttribute('role', 'combobox');
    search.setAttribute('aria-autocomplete', 'list');
    search.setAttribute('aria-expanded', 'false');
    const hits = el('div', 'kg-hits');
    hits.hidden = true;
    hits.id = 'kg-node-hits';
    hits.setAttribute('role', 'listbox');
    search.setAttribute('aria-controls', hits.id);
    searchBox.append(icon('search'), search);
    finder.append(searchBox, hits);
    const project = el('select', 'kg-project');
    project.setAttribute('aria-label', tr('全部项目'));
    const settingsBtn = iconButton('图谱设置', 'tune', () => toggleSettings(!settingsOpen));
    settingsBtn.setAttribute('aria-expanded', 'false');
    toolbar.append(finder, project, settingsBtn);
    const kgPickers = [];
    const enhanceKgSelect = (select, opts) => {
      if (typeof window.ShirosReviewModePicker?.enhance !== 'function') return null;
      const p = window.ShirosReviewModePicker.enhance(select, {
        menuClass: 'toolbar-picker-menu',
        maxHeight: 340,
        ...opts,
      });
      kgPickers.push(p);
      return p;
    };
    const projectPicker = enhanceKgSelect(project, {
      minWidth: 220,
      fitContent: true,
      maxWidth: 340,
      triggerClass: 'kb-picker-trigger kb-picker-glass',
    });
    const settings = el('section', 'kg-settings');
    settings.hidden = true;
    settings.setAttribute('aria-label', tr('图谱设置'));
    const settingsHeader = el('div', 'kg-settings-header');
    settingsHeader.append(el('strong', '', tr('图谱设置')), iconButton('关闭', 'close', () => {
      toggleSettings(false);
      settingsBtn.focus();
    }));
    const typeSelect = el('select', 'kg-select');
    selectOption(typeSelect, '', tr('全部关系'));
    const depth = el('select', 'kg-select');
    for (const n of [1, 2, 3]) selectOption(depth, String(n), String(n));
    depth.value = String(state.depth || 1);
    const depthRow = labeled('邻域深度', depth);
    const legend = el('div', 'kg-legend');
    settings.append(settingsHeader, labeled('关系类型', typeSelect), depthRow);
    const typePicker = enhanceKgSelect(typeSelect, {
      minWidth: 150,
      align: 'end',
      triggerClass: 'kb-picker-trigger',
    });
    const depthPicker = enhanceKgSelect(depth, {
      minWidth: 96,
      align: 'end',
      triggerClass: 'kb-picker-trigger',
    });

    function addToggle(label, key, initial, refresh) {
      const toggle = el('input');
      toggle.type = 'checkbox';
      if (typeof state[key] !== 'boolean') state[key] = initial;
      toggle.checked = state[key];
      toggle.onchange = () => {
        state[key] = toggle.checked;
        refresh();
        sync(byId.get(state.id));
      };
      settings.append(labeled(label, toggle));
    }
    addToggle('显示标签', 'showLabels', true, () => renderer?.setOptions({
      showLabels: state.showLabels
    }));
    addToggle('显示箭头', 'showArrows', false, () => renderer?.setOptions({
      showArrows: state.showArrows
    }));
    addToggle('显示孤立卡片', 'showOrphans', true, () => draw());
    settings.append(legend);
    const zoomBar = el('div', 'kg-zoom');
    const zoomOut = iconButton('缩小', 'minus', () => renderer?.zoomBy(1 / 1.28));
    const fit = iconButton('适配画布', 'fit', () => renderer?.fit());
    const zoomIn = iconButton('放大', 'plus', () => renderer?.zoomBy(1.28));
    const zoomValue = el('output', 'kg-zoom-value', '100%');
    zoomBar.append(zoomOut, zoomValue, zoomIn, fit);
    const notice = el('div', 'kg-notice', tr('正在读取图谱…'));
    const tip = el('div', 'kg-tooltip');
    tip.hidden = true;
    const details = el('aside', 'kg-details');
    details.hidden = true;
    plane.append(canvas, toolbar, settings, zoomBar, notice, tip);
    body.append(plane, details);
    graph.append(header, body);
    const routeBar = el('div', 'kl-route');
    const routeList = el('div', 'kl-route-list');
    const routeButton = button('叙述顺序', () => changeEdges(true), 'kg-segment');
    const relationsButton = button('卡片关系', () => changeEdges(false), 'kg-segment');
    const contextButton = button('全库定位', () => options.switchGraph(true, false), 'kg-segment');
    const play = button('播放路线', playRoute, 'kg-button');
    let playback;
    const typeRow = typeSelect.closest('label');
    if (state.lectureId) {
      const segments = el('div', 'kg-segments');
      segments.append(routeButton, relationsButton, contextButton);
      routeList.setAttribute('aria-label', tr('引用顺序'));
      routeBar.append(button('阅读讲义', () => options.openLecture(state.lectureId), 'kg-button'),
        segments, play, routeList);
      header.after(routeBar);
    }

    function changeEdges(route) {
      if (state.context) return options.switchGraph(false, route);
      stopRoute();
      state.route = route;
      typeSelect.value = state.relationType = '';
      typePicker?.sync();
      state.mode = 'global';
      state.homeId = null;
      draw();
      sync(byId.get(state.id));
    }

    function stopRoute() {
      clearTimeout(playback);
      playback = null;
      play.textContent = tr('播放路线');
    }

    function playRoute() {
      if (playback) return stopRoute();
      let current = (state.occurrence ?? -1) + 1;
      if (current >= sequence.length) current = 0;
      play.textContent = tr('暂停路线');
      function advance() {
        while (current < sequence.length && routeList.children[current].disabled) current++;
        if (current >= sequence.length) return stopRoute();
        const step = routeList.children[current++];
        step.click();
        step.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        playback = setTimeout(advance, 1600);
      }
      advance();
    }

    function buildRoute(data) {
      headTitle.textContent = data.title;
      headTitle.title = data.title;
      sequence = data.entry_ids;
      play.disabled = !sequence.some(id => byId.has(id));
      narrative = [];
      routeList.replaceChildren();
      sequence.forEach((id, index) => {
        const node = byId.get(id);
        const previous = sequence[index - 1];
        if (node && byId.has(previous) && previous !== id) {
          narrative.push({ source: previous, target: id, type: 'narrative' });
        }
        const step = button('', () => {
          state.occurrence = index;
          if (state.projectId || state.mode === 'ego' || !drawn.some(n => n.id === id)) {
            state.projectId = project.value = '';
            projectPicker?.sync();
            state.mode = 'global';
            state.homeId = null;
            state.id = id;
            draw();
          }
          choose(id, true);
        }, 'kl-step');
        step.disabled = !node;
        step.textContent = (index + 1) + ' · ' + (node?.code || node?.label || tr('卡片已不可用'));
        step.title = node?.label || tr('卡片已不可用');
        routeList.append(step);
      });
    }
    host.replaceChildren(graph);

    const relationName = type => {
      if (type === 'narrative') return tr('叙述顺序');
      return tr(type === 'wikilink' ? '条目内链' : relLabels[type] || type);
    };

    function toggleSettings(value) {
      settingsOpen = value;
      settings.hidden = !value;
      settingsBtn.setAttribute('aria-expanded', String(value));
      if (value) hideResults();
    }

    function hideResults() {
      hits.hidden = true;
      search.setAttribute('aria-expanded', 'false');
      search.removeAttribute('aria-activedescendant');
      highlighted = -1;
    }

    function refreshResults() {
      const q = search.value.trim().toLocaleLowerCase();
      const matches = scoped.filter(n => !q || n.lookup.includes(q));
      matches.sort((a, b) => {
        if (q) {
          const rank = n => n.code.toLocaleLowerCase() === q || n.title.toLocaleLowerCase() === q ? 0 :
            n.title.toLocaleLowerCase().startsWith(q) || n.code.toLocaleLowerCase().startsWith(q) ? 1 :
            2;
          const diff = rank(a) - rank(b);
          if (diff) return diff;
        }
        return (neighborIndex.get(b.id)?.size || 0) - (neighborIndex.get(a.id)?.size || 0) || a.title
          .localeCompare(b.title);
      });
      currentResults = matches.slice(0, 30);
      highlighted = -1;
      hits.replaceChildren();
      if (!currentResults.length) hits.append(el('p', 'kg-no-hits', tr('没有匹配的卡片')));
      for (const [i, n] of currentResults.entries()) {
        const row = button('', () => chooseResult(n.id), 'kg-hit');
        row.setAttribute('role', 'option');
        row.id = 'kg-hit-' + i;
        row.tabIndex = -1;
        row.setAttribute('aria-selected', 'false');
        row.append(el('span', 'kg-hit-title', n.label), el('small', '', n.code || n.project_name));
        hits.append(row);
      }
      hits.hidden = false;
      search.setAttribute('aria-expanded', 'true');
      search.removeAttribute('aria-activedescendant');
    }

    function chooseResult(id) {
      search.value = '';
      state.query = '';
      hideResults();
      toggleSettings(false);
      if (searchForCenter || state.mode === 'ego') focusHere(id);
      else choose(id, true);
      searchForCenter = false;
      canvas.focus({
        preventScroll: true
      });
    }
    search.onfocus = () => {
      toggleSettings(false);
      refreshResults();
    };
    search.oninput = () => {
      state.query = search.value;
      refreshResults();
    };
    search.onkeydown = event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        hideResults();
        searchForCenter = false;
        search.placeholder = tr('搜索节点');
        canvas.focus();
        return;
      }
      if (event.key === 'Enter' && currentResults.length && !hits.hidden) {
        event.preventDefault();
        chooseResult(currentResults[Math.max(0, highlighted)].id);
        return;
      }
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      if (hits.hidden) refreshResults();
      if (!currentResults.length) return;
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      if (highlighted < 0 && direction < 0) highlighted = 0;
      highlighted = (highlighted + direction + currentResults.length) % currentResults.length;
      for (const [i, row] of [...hits.children].entries()) row.setAttribute('aria-selected', String(i ===
        highlighted));
      const row = hits.children[highlighted];
      search.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView({
        block: 'nearest'
      });
    };
    graph.addEventListener('focusout', event => {
      if (!finder.contains(event.relatedTarget)) hideResults();
    });
    graph.addEventListener('pointerdown', event => {
      if (!finder.contains(event.target)) hideResults();
      if (!settings.contains(event.target) && !settingsBtn.contains(event.target)) toggleSettings(
      false);
    });
    graph.addEventListener('keydown', event => {
      if (event.key === 'Escape' && settingsOpen) {
        toggleSettings(false);
        settingsBtn.focus();
        return;
      }
      if (event.key === '/' && !['INPUT', 'SELECT', 'TEXTAREA'].includes(event.target.tagName)) {
        event.preventDefault();
        search.focus();
      }
    });

    function syncModes() {
      const local = state.mode === 'ego';
      globalBtn.setAttribute('aria-pressed', String(!local));
      localBtn.setAttribute('aria-pressed', String(local));
      globalBtn.textContent = tr(state.projectId ? '项目全景' : '全局图谱');
      if (state.lectureId) {
        if (!state.projectId && !state.context) globalBtn.textContent = tr('讲义全图');
        routeButton.setAttribute('aria-pressed', String(!!state.route));
        relationsButton.setAttribute('aria-pressed', String(!state.route && !state.context));
        contextButton.setAttribute('aria-pressed', String(!!state.context));
        typeRow.hidden = !!state.route;
      }
      depthRow.hidden = !local;
    }

    function changeMode(local) {
      if (local && !state.id && !state.homeId) {
        searchForCenter = true;
        search.placeholder = tr('选一张卡片作为中心');
        search.focus();
        refreshResults();
        return;
      }
      if (local) {
        focusHere(state.id || state.homeId);
        return;
      }
      state.mode = state.projectId ? 'dag' : 'global';
      state.homeId = null;
      searchForCenter = false;
      search.placeholder = tr('搜索节点');
      draw();
      sync(byId.get(state.id));
    }

    function focusHere(id) {
      state.id = id;
      state.homeId = id;
      state.mode = 'ego';
      neighborLimit = 12;
      search.placeholder = tr('搜索节点');
      draw();
      sync(byId.get(id));
    }

    function choose(id, center = false) {
      state.id = id || null;
      neighborLimit = 12;
      tip.hidden = true;
      renderDetails();
      renderer?.select(state.id, {
        center
      });
      sync(byId.get(id));
    }

    function scopedNodes() {
      if (!state.projectId) return nodes;
      const allowed = new Set([state.projectId]);
      for (const id of allowed)
        for (const p of projects)
          if (p.parent_id === id) allowed.add(p.id);
      return nodes.filter(n => allowed.has(n.project_id));
    }

    function draw() {
      renderer?.dispose();
      renderer = null;
      tip.hidden = true;
      syncModes();
      scoped = scopedNodes();
      const ids = new Set(scoped.map(n => n.id));
      if (state.id && !ids.has(state.id)) state.id = null;
      const availableEdges = (state.route ? narrative : edges).filter(e => ids.has(e.source) && ids.has(e.target) && (!state
        .relationType || state.relationType === e.type));
      neighborIndex = new Map();

      function append(source, target, relation) {
        if (!neighborIndex.has(source)) neighborIndex.set(source, new Map());
        const neighbors = neighborIndex.get(source);
        if (!neighbors.has(target)) neighbors.set(target, []);
        neighbors.get(target).push(relation);
      }
      for (const edge of availableEdges) {
        append(edge.source, edge.target, edge);
        if (edge.target !== edge.source) append(edge.target, edge.source, edge);
      }
      let visible = ids;
      if (state.mode === 'ego') {
        const center = state.homeId && ids.has(state.homeId) ? state.homeId : state.id;
        state.homeId = center;
        visible = new Set(center ? [center] : []);
        let frontier = [...visible];
        for (let i = 0; i < Number(state.depth || 1); i++) {
          const next = [];
          for (const id of frontier)
            for (const adjacent of neighborIndex.get(id)?.keys() || []) {
              if (!visible.has(adjacent)) {
                visible.add(adjacent);
                next.push(adjacent);
              }
            }
          frontier = next;
        }
      }
      drawn = scoped.filter(n => visible.has(n.id) && (state.showOrphans || neighborIndex.has(n.id) || n
        .id === state.homeId || (state.lectureId && n.id === state.id)));
      const drawIds = new Set(drawn.map(n => n.id)),
        connections = new Map();
      for (const e of availableEdges) {
        if (!drawIds.has(e.source) || !drawIds.has(e.target)) continue;
        const key = e.source < e.target ? e.source + '|' + e.target : e.target + '|' + e.source;
        if (!connections.has(key)) connections.set(key, {
          source: e.source,
          target: e.target
        });
        else if (connections.get(key).source !== e.source) connections.get(key).bidirectional = true;
      }
      shownConnections = [...connections.values()];
      if (state.id && !drawIds.has(state.id)) state.id = null;
      renderDetails();
      count.textContent = tr('{0} 个节点 · {1} 条连线', fmt.format(drawn.length), fmt.format(shownConnections
        .length));
      canvas.dataset.nodeCount = String(drawn.length);
      canvas.dataset.connectionCount = String(shownConnections.length);
      notice.hidden = !!drawn.length;
      notice.textContent = tr('此范围没有卡片');
      if (!drawn.length) return;
      renderer = window.ShirosGraphCanvas.mount(canvas, {
        nodes: drawn,
        lecturePath: state.context ? sequence : null,
        edges: shownConnections,
        mode: state.mode === 'ego' ? 'local' : 'global',
        focusId: state.mode === 'ego' ? state.homeId : null,
        selectedId: state.id,
        showLabels: state.showLabels,
        showArrows: state.showArrows,
        onSelect: id => choose(id),
        onOpen: id => openEntry(id),
        onHover: id => {
          const n = byId.get(id);
          tip.hidden = !n;
          if (!n) return;
          tip.textContent = [n.code, n.label].filter(Boolean).join(' · ');
        },
        onZoom: zoom => {
          zoomValue.textContent = Math.round(zoom * 100) + '%';
        },
      });
    }

    function renderDetails() {
      const node = byId.get(state.id);
      if (state.lectureId) {
        if (sequence[state.occurrence] !== state.id) state.occurrence = sequence.indexOf(state.id);
        for (const [i, step] of Array.from(routeList.children).entries()) {
          step.setAttribute('aria-pressed', String(i === state.occurrence));
        }
      }
      details.hidden = !node;
      body.classList.toggle('kg-has-selection', !!node);
      details.replaceChildren();
      if (!node) return;
      const top = el('div', 'kg-detail-top');
      const type = el('span', 'kg-kind', tr(kindLabels[node.kind]?.label || node.kind || ''));
      type.style.setProperty('--node-color', node.color);
      top.append(type, iconButton('收起卡片详情', 'close', () => {
        choose(null);
        canvas.focus();
      }));
      const title = el('h3', 'kg-detail-title');
      options.renderTitle(node.title, title);
      details.append(top, title);
      details.append(el('div', 'kg-detail-meta', [node.code, node.project_name].filter(Boolean).join(
        ' · ')));
      const actions = el('div', 'kg-detail-actions');
      const read = button('阅读卡片', () => openEntry(node.id), 'kg-read');
      read.prepend(icon('book'));
      actions.append(read);
      if (state.lectureId && state.occurrence >= 0) {
        actions.append(button('回到正文', () => options.openLecture(state.lectureId, state.occurrence + 1), 'kg-button'));
      }
      if (state.homeId !== node.id || state.mode !== 'ego') {
        const local = iconButton('以此为中心', 'focus', () => focusHere(node.id));
        actions.append(local);
      }
      if (addRelation) actions.append(iconButton('添加关系', 'plus', () => addRelation(node)));
      details.append(actions);
      const neighbors = neighborIndex.get(node.id) || new Map();
      const titleRow = el('div', 'kg-neighbor-heading');
      titleRow.append(el('strong', '', tr('相邻卡片')), el('span', '', String(neighbors.size)));
      details.append(titleRow);
      const rows = el('div', 'kg-neighbors');
      details.append(rows);
      const neighborList = [...neighbors.entries()].sort((a, b) => byId.get(a[0]).label.localeCompare(byId
        .get(b[0]).label, 'zh-CN', {
          numeric: true
        }));
      if (!neighborList.length) rows.append(el('p', 'kg-no-hits', tr('无相邻卡片')));

      function addNeighbors(offset) {
        for (const [id, rels] of neighborList.slice(offset, neighborLimit)) {
          const n = byId.get(id);
          const row = button('', () => {
            if (state.mode === 'ego' && !drawn.some(n => n.id === id)) focusHere(id);
            else choose(id, true);
          }, 'kg-neighbor');
          const dot = el('i', 'kg-dot');
          dot.style.setProperty('--node-color', n.color);
          const text = el('span', 'kg-neighbor-copy');
          const desc = el('small', '', [...new Set(rels.map(e => tr(e.source === node.id ? '指向' : '来自') +
            ' · ' + relationName(e.type)))].join(' / '));
          text.append(el('span', '', n.label), desc);
          row.append(dot, text);
          rows.append(row);
        }
        if (neighborList.length > neighborLimit) {
          const more = button('更多相邻卡片', () => {
            const old = neighborLimit;
            neighborLimit += 24;
            more.remove();
            addNeighbors(old);
          }, 'kg-more');
          rows.append(more);
        }
      }
      addNeighbors(0);
    }

    function fillFields() {
      const pids = new Set(nodes.map(n => n.project_id));
      const used = new Map(projects.filter(p => pids.has(p.id)).map(p => [p.id, p.name]));
      for (const n of nodes)
        if (!used.has(n.project_id)) used.set(n.project_id, n.project_name || tr('未分组'));
      const ordered = [...used].sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'zh-CN'));
      colors = new Map(ordered.map(([id], i) => [id, palette[i % palette.length]]));
      for (const n of nodes) n.color = colors.get(n.project_id);
      selectOption(project, '', tr('全部项目'));
      const eligible = new Set(pids);
      const parents = new Map(projects.map(p => [p.id, p.parent_id]));
      for (const id of eligible)
        if (parents.get(id)) eligible.add(parents.get(id));
      for (const p of projects.filter(p => eligible.has(p.id))) selectOption(project, p.id, p.name);
      for (const [id, name] of ordered)
        if (id && !parents.has(id)) selectOption(project, id, name);
      if (state.projectId && ![...project.options].some(o => o.value === state.projectId)) state.projectId =
        '';
      project.value = state.projectId || '';
      legend.append(el('strong', '', tr('项目颜色')));
      for (const [id, name] of ordered) {
        const line = el('div', 'kg-legend-row'),
          dot = el('i', 'kg-dot');
        dot.style.setProperty('--node-color', colors.get(id));
        line.append(dot, el('span', '', name));
        legend.append(line);
      }
      for (const type of [...new Set(edges.map(e => e.type))].sort()) selectOption(typeSelect, type,
        relationName(type));
      typeSelect.value = state.relationType || '';
      projectPicker?.sync();
      typePicker?.sync();
      depthPicker?.sync();
    }
    project.onchange = () => {
      state.projectId = project.value;
      state.mode = state.projectId ? 'dag' : 'global';
      state.homeId = null;
      state.id = null;
      search.value = '';
      state.query = '';
      hideResults();
      draw();
      sync(null);
    };
    depth.onchange = () => {
      state.depth = Number(depth.value);
      draw();
      sync(byId.get(state.id));
    };
    typeSelect.onchange = () => {
      state.relationType = typeSelect.value;
      draw();
      sync(byId.get(state.id));
    };
    async function load() {
      notice.replaceChildren(el('span', '', tr('正在读取图谱…')));
      notice.hidden = false;
      canvas.setAttribute('aria-busy', 'true');
      try {
        const lecture = state.lectureId && api('kb/lecture-graph', { id: state.lectureId }, signal);
        const request = lecture && !state.context ? lecture : api('kb/graph', { network: true }, signal);
        const [data, route, projectInfo] = await Promise.all([request, lecture, options.projects?.length ? {
          items: options.projects
        } : api('kb/projects', {}, signal)]);
        if (signal.aborted) return;
        projects = projectInfo.items || [];
        nodes = data.nodes.map(n => ({
          ...n,
          code: n.code || '',
          label: cleanTitle(n.title),
          lookup: [n.title, n.code, n.english_name].filter(Boolean).join(' ').toLocaleLowerCase()
        }));
        byId = new Map(nodes.map(n => [n.id, n]));
        edges = data.edges.map(e => ({
          source: e.source_entry_id,
          target: e.target_entry_id,
          type: e.relation_type
        })).filter(e => byId.has(e.source) && byId.has(e.target));
        if (route) buildRoute(route);
        fillFields();
        draw();
        sync(byId.get(state.id));
      } catch (error) {
        if (signal.aborted) return;
        count.textContent = '';
        notice.hidden = false;
        notice.replaceChildren(el('span', '', tr('图谱读取失败')), el('small', '', error.message), button('重试',
          load));
      } finally {
        if (!signal.aborted) canvas.removeAttribute('aria-busy');
      }
    }
    return {
      ready: load(),
      dispose() {
        stopRoute();
        controller.abort();
        while (kgPickers.length) {
          try { kgPickers.pop().destroy(); } catch { /* ignore */ }
        }
        renderer?.dispose();
      }
    };
  }
  window.ShirosKnowledgeGraph = {
    mount
  };
})();
