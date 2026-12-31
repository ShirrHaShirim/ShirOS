/* A single opt-in return destination, keyed by the authenticated desktop owner on the server. */
(() => {
  'use strict';
  const I = window.ShirosI18n;
  I.register({
    '继续上次工作': 'Continue working',
    '继续上次工作 · {0}': 'Continue working · {0}', '清除上次工作位置': 'Clear last location',
    '文件夹': 'Folder', '学术卡片': 'Academic card', '讲义': 'Lectures', '项目连读': 'Read project cards', '录音': 'Recording',
    '上次的位置已不存在。': 'The previous location no longer exists.',
    '上次的位置暂时无法打开。': 'The previous location could not be opened.',
    '已打开讲义，原阅读条目已更改。': 'Opened the monograph. The previous reading entry has changed.',
    '未能保存工作位置。': 'Could not save the work location.',
    '工作位置已在另一个窗口更新。': 'The work location was updated in another window.',
  });
  const labels = {folder:'文件夹', card:'学术卡片', book:'项目连读', lecture:'讲义', recording:'录音'};
  const views = {folder:'files', card:'kb', book:'kb', lecture:'kb', recording:'music'};
  const controls = document.getElementById('resume-controls');
  const button = document.getElementById('resume-open');
  const clearButton = document.getElementById('resume-clear');
  const limit = n => Math.max(0, Math.min(10000000, Math.round(n) || 0));
  let initialized = false, enabled = false, revision = 0, saved = null;
  let navigation = 0;
  let current = null, pane = null, pending, timer, saving, restoring = false;
  let lastRenderKey = '';

  // Strip server-enriched read-only fields (such as title) before any write-back.
  function writableLocation(loc) {
    if (!loc || typeof loc !== 'object') return loc;
    const {title: _readOnlyTitle, ...rest} = loc;
    return rest;
  }

  function cleanTitle(loc) {
    return typeof loc?.title === 'string' ? loc.title.trim() : '';
  }

  function kindLabel(loc = saved) {
    if (!loc?.kind || !labels[loc.kind]) return '';
    return String(I.message(labels[loc.kind]));
  }

  function semanticLabel(loc = saved) {
    if (!loc) return '';
    const targetName = cleanTitle(loc) || kindLabel(loc);
    return targetName ? String(I.message('继续上次工作 · {0}', targetName)) : String(I.message('继续上次工作'));
  }

  function render() {
    controls.hidden = !saved;
    if (saved) {
      const title = cleanTitle(saved);
      const kind = kindLabel(saved);
      const targetName = title || kind;
      const key = `${saved.kind}|${saved.id || ''}|${title}|${I.language || ''}`;
      if (lastRenderKey !== key) {
        lastRenderKey = key;
        button.dataset.kind = saved.kind;
        const fullLabel = semanticLabel(saved);
        button.setAttribute('aria-label', fullLabel);
        button.title = title && kind ? `${fullLabel} (${kind})` : fullLabel;
        const prefix = document.createElement('span');
        prefix.className = 'resume-prefix';
        prefix.textContent = String(I.message('继续上次工作'));
        const sep = document.createElement('span');
        sep.className = 'resume-sep';
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = ' · ';
        const targetEl = document.createElement('span');
        targetEl.className = 'resume-target';
        targetEl.textContent = targetName;
        button.replaceChildren(prefix, sep, targetEl);
        if (title && kind) {
          const badge = document.createElement('span');
          badge.className = 'resume-kind';
          badge.textContent = kind;
          button.append(badge);
        }
      }
    } else {
      lastRenderKey = '';
      delete button.dataset.kind;
    }
    button.disabled = restoring;
  }
  function feedback(message) {
    window.ShirosFeedback.show(I.message(message), document.querySelector('.view:not(.hidden)'));
  }
  async function request(payload) {
    const response = await fetch('/ui-api/preferences/resume', {
      method:'POST', keepalive:true,
      headers:{'Content-Type':'application/json', 'X-Shiros-Token':sessionStorage.getItem('shiros-token') || ''},
      body:JSON.stringify(payload),
    });
    if (!response.ok && response.status !== 409) throw new Error('resume.unavailable');
    const value = await response.json();
    return {...value, conflict:response.status === 409};
  }
  function adopt(result) {
    revision = result.revision;
    saved = result.location;
    render();
  }
  async function writePending() {
    while (pending !== undefined) {
      const location = writableLocation(pending);
      pending = undefined;
      try {
        const result = await request({revision, location});
        adopt(result);
        if (result.conflict) {
          pending = undefined;
          leave();
          feedback('工作位置已在另一个窗口更新。');
        }
      } catch {
        feedback('未能保存工作位置。');
      }
    }
  }
  function flush() {
    clearTimeout(timer);
    if (!enabled || pending === undefined) return saving;
    if (!saving) saving = writePending().finally(() => {
      saving = null;
      if (pending !== undefined) flush();
    });
    return saving;
  }
  function record(location, element) {
    const clean = writableLocation(location);
    const previous = current;
    current = clean;
    pane = element;
    if (!clean || restoring || (initialized && !enabled)) return;
    if (previous && JSON.stringify(previous) === JSON.stringify(clean)) return;
    pending = {...clean, scroll:limit(element?.scrollTop)};
    flush();
  }
  function leave() {
    navigation++;
    current = null;
    pane = null;
  }
  document.addEventListener('scroll', event => {
    if (!enabled || restoring || !current || event.target !== pane || !pane.clientHeight) return;
    pending = {...writableLocation(current), scroll:limit(pane.scrollTop)};
    clearTimeout(timer);
    timer = setTimeout(flush, 180);
  }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  window.addEventListener('pagehide', flush);

  function init(state) {
    if (initialized) return;
    initialized = true;
    enabled = Boolean(state);
    if (state) { adopt(state); flush(); }
  }
  function target(loc) {
    if (loc.kind === 'folder') return {folderId:loc.id, offset:loc.offset, fileFilters:{
      sort_by:loc.sort_by || null, sort_dir:loc.sort_dir || null, file_type:loc.file_type || 'all',
    }};
    if (loc.kind === 'lecture') return {root:true, tab:'lectures', lectureId:loc.id};
    if (loc.kind === 'book') return {root:true, tab:'projects', monographId:loc.id, chapterId:loc.chapter, readingId:loc.reading};
    if (loc.kind === 'recording') return {id:loc.id, recordingSection:loc.section, recordingPanel:loc.panel};
    return {root:true, tab:'entries', entryId:loc.id, filters:{
      project_id:loc.project_id || null, group:loc.entry_kind ? 'kind:' + loc.entry_kind : loc.group || '',
      lean_status:loc.lean_status || '', sort:loc.sort || 'code',
    }};
  }
  function focusDestination(view, loc) {
    const viewEl = document.getElementById(view + '-view');
    if (!viewEl || viewEl.classList.contains('hidden')) return;
    let targetEl = null;
    if (loc.kind === 'card' || loc.kind === 'book' || loc.kind === 'lecture') {
      targetEl = viewEl.querySelector('.kb-article-title') || pane || viewEl.querySelector('.kb-paper-scroll');
    } else if (loc.kind === 'folder') {
      targetEl = viewEl.querySelector('.files-grid button, .files-list button, #files-search, h1, h2') || pane;
    } else if (loc.kind === 'recording') {
      targetEl = viewEl.querySelector('#music-detail h2, .music-detail h2, .music-detail, h1, h2') || pane;
    }
    if (!targetEl) return;
    if (!targetEl.hasAttribute('tabindex') && !['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA'].includes(targetEl.tagName)) {
      targetEl.tabIndex = -1;
    }
    targetEl.focus({preventScroll:true});
  }
  async function open() {
    if (!enabled || restoring) return;
    restoring = true;
    const started = navigation;
    render();
    try {
      await flush();
      adopt(await request(null));
      const loc = saved;
      if (!loc || started !== navigation) return;
      const view = views[loc.kind];
      const opening = window.ShirosNavigation.showView(view, target(loc));
      const visit = navigation;
      const result = await opening;
      if (visit !== navigation || result === false || document.getElementById(view + '-view').classList.contains('hidden')) return;
      if (!current || current.kind !== loc.kind || current.id !== loc.id) {
        // Distinguish a deleted object from an interrupted or failed load. Retain retryable locations.
        const endpoint = {folder:'files/list', card:'kb/entry-detail', book:'kb/project-monograph', lecture:'kb/lecture-detail', recording:'music/detail'}[loc.kind];
        const response = await fetch('/ui-api/' + endpoint, {
          method:'POST', headers:{'Content-Type':'application/json','X-Shiros-Token':sessionStorage.getItem('shiros-token') || ''},
          body:JSON.stringify(loc.kind === 'folder' ? {folder_id:loc.id, limit:1} : {id:loc.id}),
        });
        const failed = response.ok ? {} : await response.json().catch(() => ({}));
        if (visit !== navigation) return;
        if (response.status === 404 || String(failed.error || '').endsWith('not_found')) {
          pending = null;
          await flush();
          await window.ShirosNavigation.showView(view, {root:true});
          feedback('上次的位置已不存在。');
        } else feedback('上次的位置暂时无法打开。');
        return;
      }
      if (loc.kind === 'book' && loc.reading && current.reading !== loc.reading) {
        pending = {...writableLocation(current), scroll:0};
        await flush();
        feedback('已打开讲义，原阅读条目已更改。');
      } else if (pane) pane.scrollTop = loc.scroll || 0;
      focusDestination(view, loc);
    } catch { feedback('上次的位置暂时无法打开。'); }
    finally { restoring = false; render(); }
  }
  I.attribute(clearButton, 'aria-label', I.message('清除上次工作位置'));
  I.attribute(clearButton, 'title', I.message('清除上次工作位置'));
  button.onclick = open;
  clearButton.onclick = async () => {
    leave();
    pending = null;
    await flush();
    if (!saved) document.getElementById('memory-search').focus();
  };
  document.addEventListener('shiros-locale-changed', () => {
    I.attribute(clearButton, 'aria-label', I.message('清除上次工作位置'));
    I.attribute(clearButton, 'title', I.message('清除上次工作位置'));
    render();
  });
  window.ShirosResume = {
    init, record, leave, open,
    available: () => Boolean(saved),
    label: () => semanticLabel(saved),
    kindLabel: () => (cleanTitle(saved) ? kindLabel(saved) : ''),
  };
})();
