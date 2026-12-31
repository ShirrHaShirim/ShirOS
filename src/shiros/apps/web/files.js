/* Imported content can be previewed or downloaded. */
(() => {
  const ui = window.ShirosI18n.message;
  'use strict';
  const $ = s => document.querySelector(s);
  const el = (tag, label = '', cls = '') => { const n = document.createElement(tag); window.ShirosI18n.text(n, label); n.className = cls; return n; };
  const FILE_DRAG = 'application/x-shiros-file';
  const errorMessages = {
    'files.invalid_citation': '该引用无效或原文件已经更新。',
    'files.invalid_conversations': '请选择 ChatGPT 导出的 conversations.json 或包含它的 ZIP。',
    'files.folder_exists': '同一位置已有同名文件夹。',
    'files.folder_not_found': '文件夹不存在或已被删除。',
    'files.invalid_folder_name': '文件夹名称无效。',
    'files.invalid_folder_move': '不能移动到自身或其子文件夹。',
    'files.not_found': '文件不存在或已被删除。',
    'files.operation_failed': '文件操作失败，请稍后重试。',
    'files.too_large': '单个文件最大 50 MB。',
  };
  async function request(path, data = {}, signal) {
    const r = await window.ShirosMotion.request('/ui-api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shiros-Token': sessionStorage.getItem('shiros-token') || '' }, body: JSON.stringify(data), signal });
    if (!r.ok) {
      let code = '';
      try { code = (await r.json()).error || ''; } catch (_) {}
      const message = errorMessages[code];
      const error = new Error(message ? ui(message) : ui("操作失败：") + (code || r.status));
      error.code = code;
      throw error;
    }
    return r;
  }
  function download(blob, name) { const url = URL.createObjectURL(blob), a = el('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000); }
  const notify = (message, anchor = $('#files-view'), severity = 'error') => window.ShirosFeedback.show(message, anchor, severity);
  async function run(fn, anchor) { try { await fn(); } catch (e) { notify(e.message || ui("操作失败，请重试。"), anchor); } }

  window.ShirosI18n.register({
    '正文检索':'Search contents', '检索':'Search', '索引状态':'Index status',
    '输入问题、原文关键词或引用编号':'Enter a question, keywords or a citation',
    '已索引':'Indexed', '片段':'Passages', '排队中':'Queued', '页码':'Page',
    '部分页待识别':'Some pages require OCR', '待识别':'Needs OCR', '解析失败':'Extraction failed',
    '隐私排除':'Private', '无正文':'No text', '超出上限':'Too large',
    '仅展示有关键词匹配的结果':'Showing keyword matches only',
    '未找到足够相关的正文。':'No sufficiently relevant passages were found.',
    '支持 PDF、DOCX、MD、TXT 和 CSV。下方最多显示 100 个需关注的文件。':
      'PDF, DOCX, MD, TXT and CSV are supported. Up to 100 files needing attention are shown below.',
    '查看上下文':'Show context', '复制引用':'Copy citation', '已复制':'Copied',
    '筛选与排序': 'Filters and sorting',
    '文件类型': 'File type',
    '排序依据': 'Sort by',
    '切换排序方向': 'Toggle sort direction',
    '全部类型': 'All types',
    '图片': 'Images',
    '文档': 'Documents',
    '音频': 'Audio',
    '视频': 'Video',
    '压缩包': 'Archives',
    '其他': 'Other',
    '默认排序': 'Default order',
    '按时间': 'By time',
    '按名称': 'By name',
    '按大小': 'By size',
    '清除筛选': 'Clear filters',
    '升序（点击切换降序）': 'Ascending (click for descending)',
    '降序（点击切换升序）': 'Descending (click for ascending)',
    '升序': 'Ascending',
    '降序': 'Descending',
    '没有符合筛选条件的文件': 'No files match the current filter',
    '尝试切换文件类型或清除筛选条件。': 'Try another file type or clear the active filters.',
    '{0} 个匹配文件 · {1} 个文件夹': '{0} matching files · {1} folders',
    '{0} 个文件': '{0} files',
    '名称': 'Name',
    '大小': 'Size',
    '修改时间': 'Modified',
    '版本': 'Version',
    '文件夹': 'Folders',
  });

  let offset = 0, total = 0, revision = 0, searchTimer, uploading = false, layout = 'list';
  let currentFolder = null, folderPath = [], searchQuery = '';
  let fileType = 'all', sortBy = null, sortDir = null;
  let displayedLocation = '';
  let dialogSeq = 0;
  const VALID_FILE_TYPES = new Set(['all', 'image', 'document', 'audio', 'video', 'archive', 'other']);
  const VALID_SORT_BY = new Set(['name', 'time', 'size']);
  const VALID_SORT_DIR = new Set(['asc', 'desc']);
  const defaultSortDir = by => by === 'name' ? 'asc' : 'desc';
  let typePicker, sortPicker;

  function syncFilterControls() {
    const typeEl = $('#files-type-filter'), sortEl = $('#files-sort-by'), dirBtn = $('#files-sort-dir'), clearBtn = $('#files-filter-clear');
    if (typeEl) typeEl.value = fileType;
    if (sortEl) sortEl.value = sortBy || '';
    typePicker?.sync();
    sortPicker?.sync();
    typePicker?.element.classList.toggle('is-filtered', fileType !== 'all');
    if (dirBtn) {
      const effectiveDir = sortBy ? (sortDir || defaultSortDir(sortBy)) : 'desc';
      if (dirBtn.dataset.dir !== effectiveDir) {
        dirBtn.dataset.dir = effectiveDir;
        const ascending = effectiveDir === 'asc';
        const tip = ui(ascending ? '升序（点击切换降序）' : '降序（点击切换升序）');
        window.ShirosI18n.text(dirBtn.querySelector('span'), ui(ascending ? '升序' : '降序'));
        window.ShirosI18n.attribute(dirBtn, 'title', tip);
        window.ShirosI18n.attribute(dirBtn, 'aria-label', tip);
      }
    }
    if (clearBtn) clearBtn.hidden = fileType === 'all' && !sortBy;
  }

  window.ShirosFileFilters = {
    get() {
      return { sort_by: sortBy, sort_dir: sortDir, file_type: fileType };
    },
    set(next = {}) {
      if (!next || typeof next !== 'object') return;
      if ('file_type' in next) {
        fileType = VALID_FILE_TYPES.has(next.file_type) ? next.file_type : 'all';
      }
      if ('sort_by' in next) {
        sortBy = VALID_SORT_BY.has(next.sort_by) ? next.sort_by : null;
        if (!sortBy) {
          sortDir = null;
        } else if ('sort_dir' in next) {
          sortDir = VALID_SORT_DIR.has(next.sort_dir) ? next.sort_dir : defaultSortDir(sortBy);
        } else {
          sortDir = defaultSortDir(sortBy);
        }
      } else if ('sort_dir' in next) {
        sortDir = sortBy && VALID_SORT_DIR.has(next.sort_dir) ? next.sort_dir : (sortBy ? defaultSortDir(sortBy) : null);
      }
      syncFilterControls();
    },
  };

  try { layout = localStorage.getItem('shiros-files-layout') === 'grid' ? 'grid' : 'list'; } catch (_) {}
  function setLayout(value) {
    const list = $('#files-list'), changed = list.dataset.layout !== value;
    layout = list.dataset.layout = value;
    for (const key of ['list', 'grid']) $('#files-view-' + key).setAttribute('aria-pressed', String(key === value));
    if (changed) setupThumbnails(list);
    try { localStorage.setItem('shiros-files-layout', value); } catch (_) {}
  }
  const sizeLabel = b => b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`;

  const EXT_GROUPS = {
    image: /^(png|jpe?g|gif|webp|svg|bmp|ico|tiff?|avif|heic|heif)$/i,
    document: /^(pdf|docx?|docm|xlsx?|xlsm|pptx?|pptm|odt|ods|odp|rtf|txt|md|markdown|mdown|csv|tsv|tex|bib|epub|json|ya?ml|toml|xml|html?|ini|log|lean|py|[cm]?js|ts|css)$/i,
    audio: /^(mp3|flac|wav|m4a|ogg|opus|aac|aiff?|alac|wma|mid|midi)$/i,
    video: /^(mp4|m4v|mkv|mov|avi|webm|wmv|mpg|mpeg|mts|m2ts)$/i,
    archive: /^(zip|7z|rar|gz|tar|tgz|bz2|tbz2|xz|txz|zst)$/i,
  };
  const THUMB_EXT = /^(png|jpe?g|gif|webp|bmp|tiff?)$/i;
  const MEDIA_ICONS = {
    folder: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
    image: ['M3.5 5.5h17a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 17V7a1.5 1.5 0 0 1 1.5-1.5Z', 'm4 16 4.5-4.5 3.5 3.5 2.5-2.5L20 17', 'M8.5 9.5a1.25 1.25 0 1 0 0 .01'],
    document: ['M6 3.5h8l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z', 'M14 3.5V8h4', 'M8.5 12h7', 'M8.5 15.5h5'],
    audio: ['M9 17.5V6.5l10-2v11', 'M9 17.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z', 'M19 15.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z'],
    video: ['M3.5 5.5h17a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 2 17V7a1.5 1.5 0 0 1 1.5-1.5Z', 'm10 9.5 5 2.5-5 2.5Z'],
    archive: ['M4 6.5h16v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-12Z', 'M3 4h18v2.5H3Z', 'M10 10.5h4'],
    other: ['M6 3.5h8l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z', 'M14 3.5V8h4'],
  };
  function fileExt(name) {
    const idx = name.lastIndexOf('.');
    return idx > 0 && idx < name.length - 1 ? name.slice(idx + 1).toLowerCase() : '';
  }
  function fileKind(ext) {
    for (const [kind, re] of Object.entries(EXT_GROUPS)) {
      if (re.test(ext)) return kind;
    }
    return 'other';
  }
  function mediaIcon(kind) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'file-media-icon');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of (MEDIA_ICONS[kind] || MEDIA_ICONS.other)) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      svg.append(path);
    }
    return svg;
  }
  function folderMark() {
    const frame = el('div', '', 'file-media file-media-folder');
    frame.setAttribute('aria-hidden', 'true');
    const fallback = el('div', '', 'file-media-fallback');
    fallback.append(mediaIcon('folder'));
    frame.append(fallback);
    return frame;
  }
  function fileMedia(item, onOpen) {
    const ext = fileExt(item.filename);
    const kind = fileKind(ext);
    const frame = onOpen ? el('button', '', `file-media file-media-${kind}`) : el('div', '', `file-media file-media-${kind}`);
    if (onOpen) {
      frame.type = 'button';
      window.ShirosI18n.attribute(frame, 'aria-label', ui("打开 {0}", item.filename));
      frame.onclick = onOpen;
    } else {
      frame.setAttribute('aria-hidden', 'true');
    }
    const fallback = el('div', '', 'file-media-fallback');
    fallback.append(mediaIcon(kind), el('span', ext ? ext.slice(0, 6).toUpperCase() : 'FILE', 'file-ext-badge'));
    frame.append(fallback);
    if (THUMB_EXT.test(ext)) {
      frame.dataset.thumbId = item.id;
      frame.dataset.thumbRev = String(item.revision || 1);
    }
    return frame;
  }

  const THUMB_CONCURRENCY = 2;
  const THUMB_MAX_RETRIES = 2;
  const unsupportedThumbs = new Set();
  const thumbUrls = new Set();
  let thumbGen = 0;
  let thumbController = null;
  let thumbObserver = null;
  let thumbQueue = [];
  let thumbActive = 0;

  function resetThumbnails(clearDom = false) {
    thumbGen++;
    thumbController?.abort();
    thumbController = null;
    thumbObserver?.disconnect();
    thumbObserver = null;
    thumbQueue = [];
    thumbActive = 0;
    for (const url of thumbUrls) URL.revokeObjectURL(url);
    thumbUrls.clear();
    if (clearDom) {
      const listEl = $('#files-list');
      if (listEl) {
        for (const media of listEl.querySelectorAll('.file-media[data-thumb-id]')) {
          media.classList.remove('has-thumb');
          delete media.dataset.thumbState;
          for (const img of media.querySelectorAll('img.file-thumb-img')) img.remove();
        }
      }
    }
  }

  function abortableDelay(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
      const onAbort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
      const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  async function loadThumbnail(media, gen, signal, attempt = 0) {
    const id = media.dataset.thumbId;
    const rev = Number.parseInt(media.dataset.thumbRev || '1', 10) || 1;
    const key = `${id}:${rev}`;
    if (!id || unsupportedThumbs.has(key) || gen !== thumbGen || signal.aborted || !media.isConnected) {
      if (unsupportedThumbs.has(key)) media.dataset.thumbState = 'fallback';
      return;
    }
    const response = await fetch('/ui-api/files/thumbnail', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shiros-Token': sessionStorage.getItem('shiros-token') || '',
      },
      body: JSON.stringify({ id, revision: rev }),
      signal,
    });
    if (gen !== thumbGen || signal.aborted || !media.isConnected) return;
    if (response.status === 415 || response.status === 404) {
      unsupportedThumbs.add(key);
      media.dataset.thumbState = 'fallback';
      return;
    }
    if (response.status === 503 && attempt < THUMB_MAX_RETRIES) {
      const retryAfter = Number.parseFloat(response.headers.get('Retry-After') || '');
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(3000, Math.max(400, retryAfter * 1000))
        : 650 * (attempt + 1);
      await abortableDelay(waitMs, signal);
      return loadThumbnail(media, gen, signal, attempt + 1);
    }
    if (!response.ok) {
      media.dataset.thumbState = 'fallback';
      return;
    }
    const blob = await response.blob();
    if (gen !== thumbGen || signal.aborted || !media.isConnected) return;
    const url = URL.createObjectURL(blob);
    thumbUrls.add(url);
    const img = document.createElement('img');
    img.className = 'file-thumb-img';
    img.alt = '';
    img.decoding = 'async';
    img.addEventListener('load', () => {
      if (gen !== thumbGen || !media.isConnected) {
        URL.revokeObjectURL(url);
        thumbUrls.delete(url);
        img.remove();
        return;
      }
      media.classList.add('has-thumb');
      media.dataset.thumbState = 'loaded';
    }, { once: true });
    img.addEventListener('error', () => {
      URL.revokeObjectURL(url);
      thumbUrls.delete(url);
      img.remove();
      if (gen === thumbGen && !signal.aborted) media.dataset.thumbState = 'fallback';
    }, { once: true });
    media.append(img);
    img.src = url;
  }

  function pumpThumbnails(gen, signal) {
    while (thumbActive < THUMB_CONCURRENCY && thumbQueue.length && gen === thumbGen && !signal.aborted) {
      const media = thumbQueue.shift();
      if (!media?.isConnected || media.dataset.thumbState === 'loaded' || media.dataset.thumbState === 'fallback') continue;
      thumbActive++;
      loadThumbnail(media, gen, signal)
        .catch(() => { if (gen === thumbGen && !signal.aborted && media.isConnected) media.dataset.thumbState = 'fallback'; })
        .finally(() => {
          if (gen === thumbGen) {
            thumbActive = Math.max(0, thumbActive - 1);
            pumpThumbnails(gen, signal);
          }
        });
    }
  }

  function setupThumbnails(container) {
    resetThumbnails(true);
    if ($('#files-view').classList.contains('hidden') || container.dataset.fileType !== fileType) return;
    if (layout === 'grid' && fileType !== 'image') return;
    const targets = [...container.querySelectorAll('.file-media[data-thumb-id]')];
    if (!targets.length) return;
    const gen = thumbGen;
    thumbController = new AbortController();
    const { signal } = thumbController;
    thumbObserver = new IntersectionObserver(entries => {
      if (gen !== thumbGen || signal.aborted) return;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const media = entry.target;
        thumbObserver?.unobserve(media);
        if (media.dataset.thumbState) continue;
        const key = `${media.dataset.thumbId}:${media.dataset.thumbRev || '1'}`;
        if (unsupportedThumbs.has(key)) {
          media.dataset.thumbState = 'fallback';
          continue;
        }
        media.dataset.thumbState = 'queued';
        thumbQueue.push(media);
      }
      pumpThumbnails(gen, signal);
    }, { root: container, rootMargin: '120px 0px' });
    for (const media of targets) thumbObserver.observe(media);
  }
  window.addEventListener('pagehide', () => resetThumbnails(true));
  document.addEventListener('shiros-files-close', () => resetThumbnails(true));
  const filesViewEl = $('#files-view');
  if (filesViewEl && typeof MutationObserver === 'function') {
    let wasHidden = filesViewEl.classList.contains('hidden');
    new MutationObserver(() => {
      const isHidden = filesViewEl.classList.contains('hidden');
      if (isHidden === wasHidden) return;
      wasHidden = isHidden;
      if (isHidden) {
        resetThumbnails(true);
      } else {
        const listEl = $('#files-list');
        if (listEl && !thumbObserver && listEl.querySelector('.file-media[data-thumb-id]')) {
          setupThumbnails(listEl);
        }
      }
    }).observe(filesViewEl, { attributes: true, attributeFilter: ['class'] });
  }
  const pathLabel = path => path?.length ? path.map(part => part.name).join(' / ') : ui("文件库");

  function dialogShell(title, body, actions, trigger) {
    trigger = trigger?.fileRow || trigger;
    const dialog = el('dialog', '', 'file-dialog'), heading = el('h2', title), bar = el('div', '', 'dialog-actions');
    heading.id = 'file-dialog-title-' + (++dialogSeq);
    dialog.setAttribute('aria-labelledby', heading.id);
    bar.append(...actions);
    dialog.append(heading, body, bar);
    document.body.append(dialog);
    dialog.addEventListener('close', () => { dialog.remove(); if (trigger?.isConnected) trigger.focus(); }, { once: true });
    dialog.showModal();
    return dialog;
  }

  function nameDialog({ title, value = '', submitLabel, onSubmit, trigger }) {
    const body = el('div', '', 'file-dialog-body');
    const field = el('label', ui("文件夹名称"), 'file-field');
    const input = el('input', '', 'file-text-input'); input.type = 'text'; input.maxLength = 120; input.value = value; input.autocomplete = 'off';
    field.append(input);
    const hint = el('p', '', 'file-dialog-hint'); window.ShirosI18n.text(hint, ui("名称不能包含 / \\ : * ? \" < > |。"));
    body.append(field, hint);
    const cancel = el('button', ui("取消"), 'secondary-button'), confirm = el('button', submitLabel, 'primary-button');
    cancel.type = confirm.type = 'button';
    let dialog;
    cancel.onclick = () => dialog.close();
    const submit = async () => {
      if (confirm.disabled || !dialog.open) return;
      const name = input.value.trim();
      if (!name) { notify(ui("文件夹名称不能为空。"), dialog); input.focus(); return; }
      input.readOnly = confirm.disabled = cancel.disabled = true;
      try { await onSubmit(name); dialog.close(); }
      catch (e) { notify(e.message, dialog); input.readOnly = confirm.disabled = cancel.disabled = false; input.focus(); }
    };
    confirm.onclick = submit;
    input.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      if (!e.repeat) submit();
    });
    dialog = dialogShell(title, body, [cancel, confirm], trigger);
    dialog.addEventListener('cancel', e => { if (confirm.disabled) e.preventDefault(); });
    input.focus(); input.select();
  }

  function createFolder(trigger) {
    nameDialog({ title: ui("新建文件夹"), submitLabel: ui("创建"), trigger, onSubmit: async name => {
      const result = await (await request('files/folder-create', { name, folder_id: currentFolder })).json();
      if ($('#files-search').value) { $('#files-search').value = ''; }
      offset = 0;
      notify(ui("已创建文件夹「{0}」。", result.name), $('#files-view'), 'success');
      await refresh();
    } });
  }

  function renameFolder(folder, trigger) {
    nameDialog({ title: ui("重命名文件夹"), value: folder.name, submitLabel: ui("保存"), trigger, onSubmit: async name => {
      await request('files/folder-rename', { id: folder.id, name });
      notify(ui("已重命名为「{0}」。", name), $('#files-view'), 'success');
      await refresh();
    } });
  }

  function confirmFolderDelete(folder, trigger) {
    const body = el('div', '', 'file-dialog-body');
    body.append(el('p', ui("删除文件夹「{0}」？其中的文件和子文件夹会移到上一级，文件内容不会被删除。", folder.name), 'file-dialog-copy'));
    const cancel = el('button', ui("取消"), 'secondary-button'), submit = el('button', ui("删除文件夹"), 'danger-button');
    cancel.type = submit.type = 'button';
    let dialog;
    cancel.onclick = () => dialog.close();
    submit.onclick = async () => {
      submit.disabled = cancel.disabled = true;
      try {
        const result = await (await request('files/folder-delete', { id: folder.id })).json();
        dialog.close();
        notify(ui("已删除文件夹，{0} 个文件与 {1} 个子文件夹已移到上一级。", result.files_moved, result.folders_moved), $('#files-view'), 'success');
        await refresh();
      } catch (e) { notify(e.message, dialog); submit.disabled = cancel.disabled = false; }
    };
    dialog = dialogShell(ui("删除文件夹"), body, [cancel, submit], trigger);
    cancel.focus();
  }

  function confirmDelete(item, trigger) {
    const body = el('div', '', 'file-dialog-body');
    body.append(el('p', ui("删除「{0}」？此操作无法撤销。", item.filename), 'file-dialog-copy'));
    const cancel = el('button', ui("取消"), 'secondary-button'), submit = el('button', ui("删除文件"), 'danger-button');
    cancel.type = submit.type = 'button';
    let dialog;
    cancel.onclick = () => dialog.close();
    submit.onclick = async () => {
      submit.disabled = cancel.disabled = true;
      try { await request('files/delete', { id: item.id }); dialog.close(); await refresh(); }
      catch (e) { notify(e.message, dialog); submit.disabled = cancel.disabled = false; }
    };
    dialog = dialogShell(ui("删除文件"), body, [cancel, submit], trigger);
    cancel.focus();
  }

  async function moveDialog(kind, item, trigger) {
    let data;
    try { data = await (await request('files/folder-tree', {})).json(); }
    catch (e) { notify(e.message, trigger || $('#files-view')); return; }
    let folders = data.folders || [];
    if (kind === 'folder') {
      const excluded = new Set([item.id]);
      let changed = true;
      while (changed) { changed = false; for (const folder of folders) { if (folder.parent_id && excluded.has(folder.parent_id) && !excluded.has(folder.id)) { excluded.add(folder.id); changed = true; } } }
      folders = folders.filter(folder => !excluded.has(folder.id));
    }
    const body = el('div', '', 'file-dialog-body');
    const field = el('label', ui("移动到"), 'file-field');
    const select = el('select', '', 'file-folder-select');
    const root = el('option', ui("文件库（根目录）")); root.value = ''; select.append(root);
    for (const folder of folders) { const option = el('option', folder.path); option.value = folder.id; select.append(option); }
    select.value = item.folder_id || '';
    field.append(select);
    body.append(field);
    const cancel = el('button', ui("取消"), 'secondary-button'), submit = el('button', ui("移动"), 'primary-button');
    cancel.type = submit.type = 'button';
    let dialog;
    cancel.onclick = () => dialog.close();
    submit.onclick = async () => {
      submit.disabled = cancel.disabled = true;
      try {
        await request(kind === 'folder' ? 'files/folder-move' : 'files/file-move', { id: item.id, target_folder_id: select.value || null });
        dialog.close();
        notify(ui("已移动。"), $('#files-view'), 'success');
        await refresh();
      } catch (e) { notify(e.message, dialog); submit.disabled = cancel.disabled = false; }
    };
    dialog = dialogShell(kind === 'folder' ? ui("移动文件夹") : ui("移动文件"), body, [cancel, submit], trigger);
    select.focus();
  }

  function hasFileDrag(event) { return Array.from(event.dataTransfer?.types || []).includes(FILE_DRAG); }

  let contextMenu = null;
  function closeContextMenu(restoreFocus = false) {
    if (!contextMenu) return;
    const { menu, row, trigger } = contextMenu;
    menu.remove(); row.classList.remove('context-active'); contextMenu = null;
    trigger?.setAttribute('aria-expanded', 'false');
    if (restoreFocus && row.isConnected) (trigger || row).focus({ preventScroll: true });
  }

  function bindContextMenu(row, actions, name, details = []) {
    row.tabIndex = 0;
    for (const button of actions.children) { button.setAttribute('role', 'menuitem'); button.fileRow = row; }
    function open(event, trigger = null) {
      event.preventDefault(); event.stopPropagation(); closeContextMenu();
      row.focus({ preventScroll: true }); row.classList.add('context-active');
      const menu = el('div', '', 'file-context-menu');
      menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', name);
      const heading = el('div', name, 'file-context-title');
      if (details.length) heading.append(el('small', window.ShirosI18n.join(details), 'file-context-meta'));
      menu.append(heading, actions);
      document.body.append(menu); contextMenu = { menu, row, trigger };
      trigger?.setAttribute('aria-expanded', 'true');
      const rect = (trigger || row).getBoundingClientRect();
      const x = trigger ? rect.right - menu.offsetWidth : event.type === 'keydown' ? rect.left + 24 : event.clientX;
      const y = trigger ? rect.bottom : event.type === 'keydown' ? rect.top + 24 : event.clientY;
      menu.style.left = Math.max(8, Math.min(x, innerWidth - menu.offsetWidth - 8)) + 'px';
      menu.style.top = Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8)) + 'px';
      const buttons = [...actions.children]; buttons[0]?.focus();
      menu.addEventListener('click', e => { if (e.target.closest('button')) closeContextMenu(); });
      menu.addEventListener('keydown', e => {
        const index = buttons.indexOf(document.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); closeContextMenu(true); }
        else if (e.key === 'Tab') closeContextMenu(true);
        else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
          e.preventDefault();
          const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (index + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
          buttons[next]?.focus();
        }
      });
    }
    row.addEventListener('contextmenu', open);
    row.addEventListener('keydown', e => {
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) open(e);
      else if (e.target === row && e.key === 'Enter' && !e.isComposing && !e.repeat) {
        const preview = row.querySelector('.folder-open');
        if (preview) { e.preventDefault(); preview.click(); }
        else open(e);
      }
    });
    // A mouse and a narrow viewport are compatible. Actions must be discoverable
    // without guessing a right click, including for files without a preview.
    const trigger = el('button', '⋯', 'file-touch-actions');
    trigger.type = 'button';
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');
    window.ShirosI18n.attribute(trigger, 'aria-label', ui("{0} · {1}", name, ui("更多操作")));
    trigger.onclick = event => open(event, trigger);
    row.append(trigger);
  }
  document.addEventListener('pointerdown', e => { if (contextMenu && !contextMenu.menu.contains(e.target)) closeContextMenu(); });
  window.addEventListener('resize', () => closeContextMenu());
  window.addEventListener('blur', () => closeContextMenu());
  document.addEventListener('scroll', e => { if (contextMenu && !contextMenu.menu.contains(e.target)) closeContextMenu(); }, true);

  const hasNativeFiles = event => Array.from(event.dataTransfer?.types || []).includes('Files');
  function bindImportDrop(node, folderId, label) {
    node.addEventListener('dragover', event => {
      if (!hasNativeFiles(event)) return;
      $('#files-list').classList.remove('native-drop');
      event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'copy'; node.classList.add('drop-target');
    });
    node.addEventListener('dragleave', event => { if (!node.contains(event.relatedTarget)) node.classList.remove('drop-target'); });
    node.addEventListener('drop', event => {
      if (!event.dataTransfer?.files?.length) return;
      $('#files-list').classList.remove('native-drop');
      event.preventDefault(); event.stopPropagation(); node.classList.remove('drop-target');
      run(() => upload(event.dataTransfer.files, 'upload', folderId, label));
    });
  }

  function formatTime(value) {
    const date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) return { text: '', iso: '' };
    return {
      text: window.ShirosI18n.date(value, { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
      iso: date.toISOString(),
    };
  }

  function listHeader() {
    const head = el('div', '', 'files-list-header');
    for (const [key, label] of [['name', '名称'], ['size', '大小'], ['time', '修改时间']]) {
      const button = el('button', ui(label), 'files-col-' + key);
      button.type = 'button';
      button.dataset.sort = key;
      const active = sortBy === key;
      button.setAttribute('aria-pressed', String(active));
      const direction = active ? sortDir || defaultSortDir(key) : defaultSortDir(key);
      button.dataset.dir = direction;
      const tip = active
        ? ui(direction === 'asc' ? '升序（点击切换降序）' : '降序（点击切换升序）')
        : ui(direction === 'asc' ? '升序' : '降序');
      window.ShirosI18n.attribute(button, 'aria-label', ui('{0} · {1}', ui(label), tip));
      window.ShirosI18n.attribute(button, 'title', tip);
      button.onclick = () => {
        if (sortBy === key) {
          $('#files-sort-dir').click();
        } else {
          const select = $('#files-sort-by');
          select.value = key;
          select.dispatchEvent(new Event('change', {bubbles: true}));
        }
      };
      head.append(button);
    }
    head.append(el('span', ui('版本'), 'files-col-rev'));
    return head;
  }

  function folderRow(folder) {
    const row = el('article', '', 'file-row folder-row'), info = el('div', '', 'file-info');
    const primary = el('div', '', 'file-primary');
    row.dataset.folderId = folder.id;
    const title = el('h3', '', 'file-title'), open = el('button', folder.name, 'folder-open');
    open.type = 'button'; open.title = folder.name; open.onclick = () => navigate(folder.id);
    title.append(open);
    primary.append(title);
    const meta = el('div', '', 'file-meta');
    const countText = folder.folder_count
      ? ui("{0} 个文件 · {1} 个文件夹", folder.file_count, folder.folder_count)
      : ui("{0} 个文件", folder.file_count);
    const countNode = el('span', countText, 'file-meta-size');
    window.ShirosI18n.attribute(countNode, 'title', ui("{0} 个文件 · {1} 个文件夹", folder.file_count, folder.folder_count));
    const formatted = formatTime(folder.updated_at);
    const timeNode = formatted.text
      ? el('time', formatted.text, 'file-meta-time')
      : el('span', '—', 'file-meta-time file-meta-empty');
    if (formatted.iso) timeNode.dateTime = formatted.iso;
    const revNode = el('span', '—', 'file-meta-rev file-meta-empty');
    meta.append(countNode, timeNode, revNode);
    info.append(primary, meta);
    const actions = el('div', '', 'file-actions');
    const rename = el('button', ui("重命名"), 'secondary-button'), move = el('button', ui("移动"), 'secondary-button'), remove = el('button', ui("删除"), 'file-delete-button');
    rename.type = move.type = remove.type = 'button';
    window.ShirosI18n.attribute(rename, 'aria-label', ui("重命名文件夹 {0}", folder.name));
    window.ShirosI18n.attribute(move, 'aria-label', ui("移动文件夹 {0}", folder.name));
    window.ShirosI18n.attribute(remove, 'aria-label', ui("删除文件夹 {0}", folder.name));
    rename.onclick = () => renameFolder(folder, rename);
    move.onclick = () => run(() => moveDialog('folder', { ...folder, folder_id: folder.parent_id }, move), $('#files-view'));
    remove.onclick = () => confirmFolderDelete(folder, remove);
    actions.append(rename, move, remove);
    bindImportDrop(row, folder.id, folder.name);
    row.append(folderMark(), info);
    bindContextMenu(row, actions, folder.name);
    row.addEventListener('click', event => { if (!event.target.closest('button')) navigate(folder.id); });
    row.addEventListener('dragover', event => { if (!hasFileDrag(event)) return; event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move'; row.classList.add('drop-target'); });
    row.addEventListener('dragleave', event => { if (!row.contains(event.relatedTarget)) row.classList.remove('drop-target'); });
    row.addEventListener('drop', event => {
      if (!hasFileDrag(event)) return;
      event.preventDefault(); event.stopPropagation(); row.classList.remove('drop-target');
      const id = event.dataTransfer.getData(FILE_DRAG); if (!id) return;
      run(async () => { await request('files/file-move', { id, target_folder_id: folder.id }); notify(ui("已移动。"), $('#files-view'), 'success'); await refresh(); });
    });
    return row;
  }

  function createTextDocument(trigger) {
    const body = el('div', '', 'file-dialog-body');
    const nameField = el('label', ui("文件名（支持 .md / .lean / .tex / .txt 等）"), 'file-field');
    const nameInput = el('input', '', 'file-text-input');
    nameInput.type = 'text'; nameInput.maxLength = 240; nameInput.value = 'notes.md'; nameInput.autocomplete = 'off';
    nameField.append(nameInput);

    const tplField = el('label', ui("快捷模板"), 'file-field');
    const tplSelect = el('select', '', 'file-folder-select');
    const templates = [
      ['blank', '空白文档', 'notes.md', ''],
      ['math_note', '数学学术笔记 (.md)', 'theorem-note.md', '# 标题 (English Title)\n\n## 引言与符号约定\n\n## 定义 (Definition)\n\n## 定理 (Theorem)\n\n## 证明 (Proof)\n\n## 例子与反例\n\n## 参考文献\n'],
      ['lean_proof', 'Lean 4 形式化文件 (.lean)', 'Proof.lean', '-- Lean 4 Formalization\ntheorem demo (P : Prop) (h : P) : P := h\n'],
      ['work_spec', '工作方案 / 调研笔记 (.md)', 'work-spec.md', '# 方案标题\n\n## 背景与目标\n\n## 核心设计\n\n## 待确认与风险\n'],
    ];
    for (const [k, lbl] of templates) { const o = el('option', lbl); o.value = k; tplSelect.append(o); }
    tplField.append(tplSelect);

    const contentField = el('label', ui("正文内容"), 'file-field');
    const area = document.createElement('textarea');
    area.className = 'file-editor-textarea';
    area.style.minHeight = '220px';
    area.spellcheck = false;
    contentField.append(area);

    tplSelect.onchange = () => {
      const found = templates.find(t => t[0] === tplSelect.value);
      if (found) { nameInput.value = found[2]; area.value = found[3]; }
    };
    body.append(tplField, nameField, contentField);

    const cancel = el('button', ui("取消"), 'secondary-button'), confirm = el('button', ui("创建文档"), 'primary-button');
    cancel.type = confirm.type = 'button';
    let dialog;
    cancel.onclick = () => dialog.close();
    confirm.onclick = async () => {
      const filename = nameInput.value.trim();
      if (!filename) { notify(ui("请输入文件名。"), dialog); nameInput.focus(); return; }
      confirm.disabled = cancel.disabled = true;
      try {
        const created = await (await request('files/create-text', {
          filename,
          content: area.value,
          folder_id: currentFolder,
        })).json();
        dialog.close();
        notify(ui("已创建文档「{0}」。", created.filename), $('#files-view'), 'success');
        await refresh();
      } catch (e) { notify(e.message, dialog); confirm.disabled = cancel.disabled = false; }
    };
    dialog = dialogShell(ui("新建文档"), body, [cancel, confirm], trigger);
    dialog.style.width = 'min(640px, calc(100vw - 32px))';
    nameInput.focus();
  }

  async function openChatbotPermissions(trigger) {
    const clientNames = {
      chatgpt: 'ChatGPT', 'gemini-desktop': 'Gemini', 'claude-desktop': 'Claude Desktop',
      codex: 'Codex', antigravity: 'Antigravity', 'deepseek-harness': 'DeepSeek Harness',
      deepseek: 'DeepSeek', opencode: 'OpenCode', work: 'ChatGPT Work', zcode: 'ZCode',
    };
    const body = el('div', '', 'file-dialog-body');
    body.append(el('p', ui("授权 ChatGPT、Gemini 等已接入的 Chatbot 在文件库中新建/修改文件（write_file / edit_file / manage_files）、读写学术库以及调用内置 Lean 4 形式验证。所有修改均自动保留不可变版本历史。"), 'file-dialog-hint'));
    const listWrap = el('div', '', 'file-version-list');
    listWrap.textContent = String(ui("正在读取…"));
    body.append(listWrap);
    const close = el('button', ui("完成"), 'primary-button');
    close.type = 'button';
    const dialog = dialogShell(ui("Chatbot 写入与验证权限"), body, [close], trigger);
    dialog.style.width = 'min(680px, calc(100vw - 32px))';
    close.onclick = () => dialog.close();

    async function load() {
      const data = await (await request('client-connections', {})).json();
      listWrap.replaceChildren();
      const caps = [
        ['file_write', '文件读写'],
        ['kb_write', '学术读写'],
        ['lean_verify', 'Lean 验证'],
      ];
      for (const item of data.items || []) {
        const row = el('div', '', 'chatbot-cap-row');
        const left = el('div');
        const label = clientNames[item.client] || item.client;
        const stText = item.status === 'connected' ? '已连接' : item.status === 'disconnected' ? '离线' : '未观测';
        left.append(el('strong', `${label}  `), el('small', `${item.role} · ${stText}`, 'file-dialog-hint'));
        const toggles = el('div', '', 'chatbot-cap-toggles');
        for (const [capKey, capLabel] of caps) {
          const toggle = el('button', capLabel, 'cap-toggle-chip');
          toggle.type = 'button';
          toggle.setAttribute('aria-pressed', String(Boolean(item[capKey])));
          toggle.onclick = async () => {
            const next = toggle.getAttribute('aria-pressed') !== 'true';
            toggle.disabled = true;
            try {
              const res = await (await request('client-permissions', {
                client: item.client, capability: capKey, enabled: next,
              })).json();
              toggle.setAttribute('aria-pressed', String(Boolean(res.client?.[capKey])));
              notify(ui("已更新 {0} 的权限。", label), dialog, 'success');
            } catch (e) { notify(e.message, dialog); }
            finally { toggle.disabled = false; }
          };
          toggles.append(toggle);
        }
        row.append(left, toggles);
        listWrap.append(row);
      }
      if (!data.items?.length) listWrap.append(el('p', ui("尚无已注册的 MCP 客户端。"), 'file-dialog-hint'));
    }
    load().catch(e => { listWrap.textContent = e.message; });
  }

  function rowFor(item, siblings = []) {
    const clientLabels = {
      chatgpt: 'ChatGPT', 'gemini-desktop': 'Gemini', 'claude-desktop': 'Claude',
      codex: 'Codex', antigravity: 'Antigravity', opencode: 'OpenCode',
      'deepseek-harness': 'DeepSeek', zcode: 'ZCode',
    };
    const row = el('article', '', 'file-row'), info = el('div', '', 'file-info'), primary = el('div', '', 'file-primary'), title = el('h3', item.filename);
    window.ShirosI18n.attribute(title, 'title', item.filename);
    primary.append(title);
    const hasWriter = Boolean(item.last_writer && item.last_writer !== 'local');
    if (hasWriter || searchQuery) {
      const subline = el('div', '', 'file-subline');
      if (hasWriter) {
        subline.append(el('span', clientLabels[item.last_writer] || item.last_writer, 'file-writer-badge'));
      }
      if (searchQuery) {
        const location = el('div', '', 'file-location');
        location.append(el('span', ui("位于：")));
        const path = item.folder_path || [], link = el('button', pathLabel(path), 'file-path-button');
        link.type = 'button';
        link.title = String(pathLabel(path));
        link.onclick = () => { currentFolder = path.length ? path[path.length - 1].id : null; $('#files-search').value = ''; offset = 0; run(refresh); };
        location.append(link);
        subline.append(location);
      }
      primary.append(subline);
    }
    const formatted = formatTime(item.updated_at);
    const time = el('time', '', 'file-meta-time');
    time.append(el('span', formatted.text || ui("时间未知"), 'file-list-date'));
    if (formatted.iso) {
      time.dateTime = formatted.iso;
      const cardDate = window.ShirosI18n.date(item.updated_at, { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'short', day: 'numeric' });
      time.append(el('span', cardDate, 'file-card-date'));
      window.ShirosI18n.attribute(time, 'title', formatted.text);
    }
    const meta = el('div', '', 'file-meta');
    meta.append(el('span', sizeLabel(item.size), 'file-meta-size'), time);
    if (item.revision) {
      meta.append(el('span', `v${item.revision}`, 'file-rev-badge file-meta-rev'));
    } else {
      meta.append(el('span', '—', 'file-meta-rev file-meta-empty'));
    }
    info.append(primary, meta);
    const actions = el('div', '', 'file-actions'), get = el('button', ui("下载"), 'secondary-button'), versionsBtn = el('button', ui("版本历史"), 'secondary-button'), move = el('button', ui("移动"), 'secondary-button'), del = el('button', ui("删除"), 'file-delete-button');
    get.type = versionsBtn.type = move.type = del.type = 'button';
    window.ShirosI18n.attribute(get, 'aria-label', ui("下载 {0}", item.filename));
    window.ShirosI18n.attribute(move, 'aria-label', ui("移动 {0}", item.filename));
    window.ShirosI18n.attribute(del, 'aria-label', ui("删除 {0}", item.filename));
    get.onclick = () => run(async () => { get.disabled = true; try { download(await (await request('files/read', { id: item.id })).blob(), item.filename); } finally { get.disabled = false; } });
    versionsBtn.onclick = () => run(() => window.ShirosFilePreview.open(item, request, { mode: 'versions', siblings }));
    move.onclick = () => run(() => moveDialog('file', item, move), $('#files-view'));
    del.onclick = () => confirmDelete(item, del);
    actions.append(get, versionsBtn, move, del);
    if (/\.lean$/i.test(item.filename)) {
      const verifyBtn = el('button', ui("Lean 验证"), 'secondary-button');
      verifyBtn.type = 'button';
      verifyBtn.onclick = () => run(() => window.ShirosFilePreview.open(item, request, { verifyLean: true, siblings }));
      actions.prepend(verifyBtn);
    }
    let openPreview = null;
    if (window.ShirosFilePreview?.supports(item.filename)) {
      openPreview = () => run(() => window.ShirosFilePreview.open(item, request, { siblings }));
      const open = el('button', ui("打开"), 'secondary-button');
      open.type = 'button';
      window.ShirosI18n.attribute(open, 'aria-label', ui("打开 {0}", item.filename));
      open.onclick = openPreview;
      actions.prepend(open);
      const openTitle = el('button', item.filename, 'folder-open');
      openTitle.type = 'button';
      openTitle.title = item.filename;
      window.ShirosI18n.attribute(openTitle, 'aria-label', ui("打开 {0}", item.filename));
      openTitle.onclick = openPreview;
      title.replaceChildren(openTitle);
    }
    if (item.external_key?.startsWith('capture:') || item.external_key?.startsWith('conversation-export:')) { const links = el('button', ui("关联记忆"), 'secondary-button'); links.onclick = () => run(() => window.ShirosCapture.showFileLinks(item.id)); actions.prepend(links); }
    row.draggable = true;
    row.addEventListener('dragstart', event => { event.dataTransfer.setData(FILE_DRAG, item.id); event.dataTransfer.effectAllowed = 'move'; row.classList.add('dragging'); });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    row.append(fileMedia(item, openPreview), info);
    const details = [sizeLabel(item.size), formatted.text];
    if (item.revision) details.push(`v${item.revision}`);
    if (hasWriter) details.push(clientLabels[item.last_writer] || item.last_writer);
    if (searchQuery) details.push(pathLabel(item.folder_path));
    bindContextMenu(row, actions, item.filename, details.filter(Boolean));
    return row;
  }

  function bindFolderCrumbDrop(button, folderId, folderName) {
    bindImportDrop(button, folderId, folderName);
    button.addEventListener('dragover', event => { if (!hasFileDrag(event)) return; event.preventDefault(); button.classList.add('drop-target'); });
    button.addEventListener('dragleave', () => button.classList.remove('drop-target'));
    button.addEventListener('drop', event => {
      if (!hasFileDrag(event)) return;
      event.preventDefault(); button.classList.remove('drop-target');
      const id = event.dataTransfer.getData(FILE_DRAG); if (!id) return;
      run(async () => { await request('files/file-move', { id, target_folder_id: folderId }); notify(ui("已移动。"), $('#files-view'), 'success'); await refresh(); });
    });
  }

  function renderBreadcrumb() {
    const nav = $('#files-breadcrumb'); if (!nav) return;
    nav.hidden = Boolean(window.ShirosNavigation) || (!searchQuery && !folderPath.length);
    const fragment = document.createDocumentFragment();
    const parts = searchQuery ? [{ id: null, name: ui("文件库") }, { name: ui("搜索：{0}", searchQuery) }] : [{ id: null, name: ui("文件库") }, ...folderPath];
    parts.forEach((part, index) => {
      if (index) fragment.append(el('span', '›', 'files-crumb-sep'));
      if (index === parts.length - 1) { const current = el('strong', part.name, 'files-crumb-current'); current.setAttribute('aria-current', 'page'); fragment.append(current); return; }
      const button = el('button', part.name, 'files-crumb-button'); button.type = 'button';
      button.onclick = () => { if (searchQuery) { $('#files-search').value = ''; currentFolder = null; offset = 0; run(refresh); } else navigate(part.id); };
      bindFolderCrumbDrop(button, part.id, part.name);
      fragment.append(button);
    });
    nav.replaceChildren(fragment);

    if (!$('#files-view')?.classList.contains('hidden')) {
      const targetFolder = currentFolder;
      const targetQuery = searchQuery;
      const topCrumbs = parts.map((part, idx) => {
        const isSearch = idx === 1 && targetQuery;
        return {
          label: idx === 0 ? "文件库" : isSearch ? "搜索：{0}" : part.name,
          args: isSearch ? [targetQuery] : [],
          raw: idx > 0 && !isSearch,
          onClick: idx < parts.length - 1 ? () => navigate(part.id) : null,
          onBind: isSearch ? null : (node) => bindFolderCrumbDrop(node, part.id, part.name),
        };
      });
      window.ShirosNavigation?.setCrumbs(topCrumbs, {
        key: `view:files:${targetFolder ?? 'root'}:${targetQuery}`,
        restore: async () => {
          currentFolder = targetFolder;
          $('#files-search').value = targetQuery;
          offset = 0;
          await window.ShirosNavigation.showView('files', { restore: true });
        },
      });
    }
  }

  function navigate(folderId) {
    currentFolder = folderId; offset = 0;
    const search = $('#files-search'); if (search.value) search.value = '';
    run(refresh);
  }

  function clearFilters() {
    fileType = 'all';
    sortBy = null;
    sortDir = null;
    offset = 0;
    syncFilterControls();
    run(refresh);
  }

  async function refresh() {
    clearTimeout(searchTimer);
    closeContextMenu();
    syncFilterControls();
    const current = ++revision, query = $('#files-search').value.trim();
    $('#files-search-clear').hidden = !$('#files-search').value;
    searchQuery = query;
    let data;
    const payload = { query, offset, limit: 50, file_type: fileType };
    if ($('#files-list').dataset.fileType !== fileType) resetThumbnails(true);
    if (sortBy) {
      payload.sort_by = sortBy;
      payload.sort_dir = sortDir || defaultSortDir(sortBy);
    }
    if (currentFolder !== null) payload.folder_id = currentFolder;
    try { data = await (await request('files/list', payload)).json(); }
    catch (e) {
      if (current !== revision) return;
      if (e.code === 'files.folder_not_found' && currentFolder !== null) { currentFolder = null; offset = 0; return refresh(); }
      resetThumbnails();
      const error = el('div', '', 'files-empty'), retry = el('button', ui("重试"), 'secondary-button');
      retry.type = 'button';
      retry.onclick = () => run(refresh);
      error.append(el('p', e.message), retry);
      $('#files-list').replaceChildren(error);
      $('#files-total').textContent = '';
      $('#files-page').parentElement.hidden = true;
      return;
    }
    if (current !== revision) return;
    folderPath = Array.isArray(data.breadcrumb) ? data.breadcrumb : [];
    total = data.total || 0;
    if (offset >= total && offset > 0) { offset = Math.max(0, Math.floor((total - 1) / 50) * 50); return refresh(); }
    renderBreadcrumb();
    const folders = data.folders || [], items = data.items || [], fragment = document.createDocumentFragment();
    const hasFilter = fileType !== 'all';
    if (!items.length && !folders.length) {
      const empty = el('div', '', 'files-empty');
      empty.append(
        el('span', '▤', 'files-empty-symbol'),
        el('h2', query ? ui("没有匹配的文件") : hasFilter ? ui("没有符合筛选条件的文件") : currentFolder ? ui("此文件夹为空") : ui("文件库为空")),
        el('p', query ? ui("尝试其他文件名，或清除搜索条件。") : hasFilter ? ui("尝试切换文件类型或清除筛选条件。") : currentFolder ? ui("可以导入文件，或新建子文件夹。") : ui("导入文档、图片、音频或其他文件，保留原件。")),
      );
      const emptyActions = el('div', '', 'files-empty-actions');
      if (query) {
        const clear = el('button', ui("清除搜索"), 'secondary-button'); clear.type = 'button'; clear.onclick = clearSearch; emptyActions.append(clear);
      }
      if (hasFilter) {
        const clearF = el('button', ui("清除筛选"), 'secondary-button'); clearF.type = 'button'; clearF.onclick = clearFilters; emptyActions.append(clearF);
      }
      if (!query && !hasFilter) {
        const importButton = el('button', ui("导入文件"), 'primary-button'), newFolder = el('button', ui("新建文件夹"), 'secondary-button');
        importButton.type = newFolder.type = 'button';
        importButton.onclick = () => $('#files-upload').click();
        newFolder.onclick = () => createFolder(newFolder);
        emptyActions.append(importButton, newFolder);
      }
      empty.append(emptyActions); fragment.append(empty);
    } else {
      fragment.append(listHeader());
      if (folders.length) {
        const folderGroup = el('div', '', 'files-folder-group');
        folderGroup.setAttribute('role', 'group');
        window.ShirosI18n.attribute(folderGroup, 'aria-label', ui('文件夹'));
        if (fileType === 'image' && items.length) {
          const toggle = el('button', ui('{0} ({1})', ui('文件夹'), folders.length), 'files-folder-toggle');
          toggle.type = 'button';
          toggle.setAttribute('aria-expanded', 'false');
          toggle.onclick = () => toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
          folderGroup.append(toggle);
        }
        folders.forEach(folder => folderGroup.append(folderRow(folder)));
        fragment.append(folderGroup);
      }
      items.forEach(item => fragment.append(rowFor(item, items)));
    }
    const listEl = $('#files-list');
    listEl.dataset.fileType = fileType;
    const focusedColumn = listEl.querySelector('.files-list-header button:focus')?.dataset.sort;
    listEl.replaceChildren(fragment);
    if (focusedColumn) listEl.querySelector('.files-col-' + focusedColumn)?.focus({preventScroll: true});
    const location = JSON.stringify([currentFolder, query, offset, fileType, sortBy, sortDir]);
    if (location !== displayedLocation) listEl.scrollTop = 0;
    displayedLocation = location;
    setupThumbnails(listEl);
    if (!$('#files-view').classList.contains('hidden')) {
      const filters = window.ShirosFileFilters?.get() || {};
      window.ShirosResume?.record(currentFolder && !query ? {
        kind:'folder', id:currentFolder, offset,
        sort_by:filters.sort_by || null, sort_dir:filters.sort_dir || null, file_type:filters.file_type || 'all',
      } : null, listEl);
    }
    window.ShirosI18n.text(
      $('#files-total'),
      query
        ? ui("{0} 个匹配文件", total)
        : hasFilter
          ? (folders.length ? ui("{0} 个匹配文件 · {1} 个文件夹", total, folders.length) : ui("{0} 个匹配文件", total))
          : ui("{0} 个文件 · {1} 个文件夹", total, folders.length),
    );
    window.ShirosI18n.text($('#files-page'), ui("{0} / {1}", Math.floor(offset / 50) + 1, Math.max(1, Math.ceil(total / 50))));
    $('#files-prev').disabled = offset === 0;
    $('#files-next').disabled = offset + 50 >= total;
    $('#files-page').parentElement.hidden = total <= 50;
  }

  async function upload(fileList, action, targetFolder = currentFolder, targetLabel = pathLabel(folderPath)) {
    const files = [...fileList]; if (!files.length || uploading) return;
    closeContextMenu();
    const entries = files.map(file => ({ file, state: 'pending', error: '' }));
    const body = el('div', '', 'file-dialog-body');
    body.append(el('p', ui("导入到：{0}", targetLabel), 'file-dialog-copy'));
    const summary = el('p', '', 'file-batch-summary'); summary.setAttribute('role', 'status');
    const progress = el('progress', '', 'file-batch-progress'); progress.max = entries.length; progress.value = 0;
    window.ShirosI18n.attribute(progress, 'aria-label', ui("导入进度"));
    const queue = el('div', '', 'file-batch-list'); queue.setAttribute('aria-label', String(ui("导入文件列表")));
    for (const entry of entries) {
      const row = el('div', '', 'file-batch-row'), info = el('div', '', 'file-batch-info');
      const name = el('strong', entry.file.name); name.title = entry.file.name;
      entry.status = el('span', ui("等待导入"), 'file-batch-status');
      info.append(name, el('small', sizeLabel(entry.file.size))); row.append(info, entry.status);
      entry.row = row; queue.append(row);
    }
    body.append(summary, progress, queue);
    const stop = el('button', ui("停止导入"), 'secondary-button');
    const retry = el('button', ui("重试未完成项"), 'primary-button');
    const close = el('button', ui("完成"), 'primary-button');
    for (const button of [stop, retry, close]) button.type = 'button';
    retry.hidden = close.hidden = true;
    let stopped = false, conversations = 0;
    const dialog = dialogShell(ui("批量导入文件"), body, [stop, retry, close], document.activeElement);
    dialog.classList.add('file-batch-dialog');
    close.onclick = () => dialog.close();
    const requestStop = () => { stopped = true; stop.disabled = true; window.ShirosI18n.text(stop, ui("正在停止…")); };
    stop.onclick = requestStop;
    dialog.addEventListener('cancel', event => { if (uploading) { event.preventDefault(); requestStop(); } });
    function update() {
      const done = entries.filter(entry => entry.state === 'done').length;
      const failed = entries.filter(entry => entry.state === 'failed').length;
      const pending = entries.length - done - failed;
      progress.value = done + failed;
      window.ShirosI18n.text(summary, ui("已导入 {0} / {1} · 失败 {2} · 待导入 {3}", done, entries.length, failed, pending));
    }
    async function processQueue() {
      if (uploading) return;
      uploading = true; stopped = false;
      stop.hidden = false; stop.disabled = false; retry.hidden = close.hidden = true;
      window.ShirosI18n.text(stop, ui("停止导入"));
      $('#files-import').disabled = $('#files-conversation-import').disabled = true;
      update();
      try {
        for (const entry of entries) {
          if (entry.state === 'done' || stopped) continue;
          entry.state = 'pending'; entry.row.dataset.state = 'uploading';
          window.ShirosI18n.text(entry.status, ui("正在导入…"));
          try {
            if (entry.file.size > 50 * 1024 * 1024) throw new Error(ui("单个文件最大 50 MB。"));
            const data = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result).split(',')[1]);
              reader.onerror = () => reject(new Error(ui("无法读取文件，请重试。")));
              reader.readAsDataURL(entry.file);
            });
            const result = await (await request('files/' + action, { filename: entry.file.name, data, folder_id: targetFolder })).json();
            entry.state = 'done'; entry.error = ''; conversations += result.conversations || 0;
            window.ShirosI18n.text(entry.status, ui("已导入"));
          } catch (error) {
            entry.state = 'failed'; entry.error = error.message || String(ui("操作失败，请重试。"));
            window.ShirosI18n.text(entry.status, entry.error);
          }
          entry.row.dataset.state = entry.state; update();
        }
      } finally {
        uploading = false; stop.hidden = true;
        $('#files-import').disabled = $('#files-conversation-import').disabled = false;
        retry.hidden = entries.every(entry => entry.state === 'done'); close.hidden = false;
        if (action === 'conversation-import' && conversations) window.ShirosI18n.text(summary, ui("已保存原件，并导入 {0} 段对话的文本节点。", conversations));
        offset = 0;
        try { await refresh(); } catch (error) { notify(error.message, dialog); }
        close.focus();
      }
    }
    retry.onclick = () => run(processQueue, dialog);
    await processQueue();
  }

  setLayout(layout);
  const typeFilterEl = $('#files-type-filter');
  if (typeFilterEl) {
    typePicker = window.ShirosReviewModePicker?.enhance?.(typeFilterEl, {
      minWidth: 160, maxHeight: 350, align: 'start',
      triggerClass: 'files-type-picker', menuClass: 'toolbar-picker-menu',
    });
    typeFilterEl.onchange = () => {
      fileType = VALID_FILE_TYPES.has(typeFilterEl.value) ? typeFilterEl.value : 'all';
      offset = 0;
      syncFilterControls();
      run(refresh);
    };
  }
  const sortByEl = $('#files-sort-by');
  if (sortByEl) {
    sortPicker = window.ShirosReviewModePicker?.enhance?.(sortByEl, {
      minWidth: 150, maxHeight: 260, align: 'start',
      triggerClass: 'files-sort-picker', menuClass: 'toolbar-picker-menu',
    });
    sortByEl.onchange = () => {
      const val = sortByEl.value;
      sortBy = VALID_SORT_BY.has(val) ? val : null;
      sortDir = sortBy ? defaultSortDir(sortBy) : null;
      offset = 0;
      syncFilterControls();
      run(refresh);
    };
  }
  syncFilterControls();
  document.addEventListener('shiros-locale-changed', syncFilterControls);
  document.addEventListener('shiros-files-close', () => {
    typePicker?.close();
    sortPicker?.close();
  });
  const sortDirBtn = $('#files-sort-dir');
  if (sortDirBtn) {
    sortDirBtn.onclick = () => {
      if (!sortBy) {
        sortBy = 'time';
        sortDir = 'asc';
      } else {
        sortDir = (sortDir || defaultSortDir(sortBy)) === 'asc' ? 'desc' : 'asc';
      }
      offset = 0;
      syncFilterControls();
      run(refresh);
    };
  }
  const filterClearBtn = $('#files-filter-clear');
  if (filterClearBtn) filterClearBtn.onclick = clearFilters;
  const toolsToggle = $('#files-tools-toggle'), toolsPanel = $('#files-tools-panel');
  function setToolsOpen(open) {
    toolsPanel.hidden = !open;
    toolsToggle.setAttribute('aria-expanded', String(open));
  }
  toolsToggle.onclick = () => setToolsOpen(toolsPanel.hidden);
  document.addEventListener('pointerdown', event => { if (!event.target.closest('.files-tools')) setToolsOpen(false); });
  document.addEventListener('focusin', event => { if (!event.target.closest('.files-tools')) setToolsOpen(false); });
  toolsToggle.parentElement.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !toolsPanel.hidden) { setToolsOpen(false); toolsToggle.focus(); }
  });
  toolsPanel.addEventListener('click', () => setToolsOpen(false));
  $('#files-view-list').onclick = () => setLayout('list');
  $('#files-view-grid').onclick = () => setLayout('grid');
  $('#files-import').onclick = () => $('#files-upload').click();
  $('#files-new-folder').onclick = event => createFolder(event.currentTarget);
  const newDocBtn = $('#files-new-doc');
  if (newDocBtn) newDocBtn.onclick = event => createTextDocument(event.currentTarget);
  const chatbotAccessBtn = $('#files-chatbot-access');
  if (chatbotAccessBtn) chatbotAccessBtn.onclick = () => run(() => openChatbotPermissions(toolsToggle));
  document.addEventListener('shiros-files-changed', () => { if (!$('#files-view')?.classList.contains('hidden')) run(refresh); });
  window.ShirosI18n.text($('#files-conversation-import'), ui("导入全部对话"));
  $('#files-conversation-import').onclick = () => window.ShirosCapture.importAll();
  document.addEventListener('shiros-files-open', event => {
    const item = event.detail?.jumpFile;
    if (!item) return;
    currentFolder = item.folder_id;
    folderPath = [];
    $('#files-search').value = searchQuery = '';
    offset = 0;
    const preview = window.ShirosFilePreview;
    const settings = preview.supports(item.filename) ? {} : {mode:'versions'};
    run(() => preview.open(item, request, settings));
  });
  document.addEventListener('shiros-files-open', event => {
    if (event.detail?.folderId) {
      currentFolder = event.detail.folderId;
      offset = event.detail.offset || 0;
      $('#files-search').value = searchQuery = '';
      if (event.detail.fileFilters) window.ShirosFileFilters.set(event.detail.fileFilters);
    }
    if (event.detail?.root) {
      currentFolder = null;
      folderPath = [];
      $('#files-search').value = searchQuery = '';
      offset = 0;
      resetThumbnails();
      $('#files-list').replaceChildren();
    }
    if (!event.detail?.restore) renderBreadcrumb();
    const pending = run(refresh);
    event.waitUntil?.(pending);
  });
  $('#files-upload').onchange = event => { const files = [...event.target.files]; event.target.value = ''; run(() => upload(files, 'upload')); };
  $('#conversation-upload').onchange = event => { const files = [...event.target.files]; event.target.value = ''; run(() => upload(files, 'conversation-import')); };
  window.ShirosI18n.text($('#files-passages'), ui("正文检索"));
  $('#files-passages').onclick = function () {
    const body = el('div', '', 'file-dialog-body');
    const form = el('form', '', 'file-rag-form');
    const input = el('input', '', 'file-text-input');
    input.type = 'search';
    input.maxLength = 250;
    input.placeholder = ui("输入问题、原文关键词或引用编号");
    input.setAttribute('aria-label', ui("正文检索"));
    input.value = $('#files-search').value;
    const submit = el('button', ui("检索"), 'primary-button');
    const status = el('p', '', 'file-dialog-hint');
    status.setAttribute('role', 'status');
    const results = el('div', '', 'file-rag-results');
    const close = el('button', ui("关闭"), 'secondary-button');
    const overview = el('button', ui("索引状态"), 'secondary-button');
    form.append(input, submit);
    body.append(form, status, results);
    const dialog = dialogShell(ui("正文检索"), body, [overview, close], this);
    dialog.classList.add('file-rag');
    close.onclick = () => dialog.close();
    let controller;
    dialog.addEventListener('close', () => controller?.abort());
    const labels = { partial: '部分页待识别', needs_ocr: '待识别', error: '解析失败',
      excluded: '隐私排除', empty: '无正文', oversize: '超出上限' };
    async function load(query) {
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      results.replaceChildren();
      status.textContent = ui("正在检索…");
      try {
        const data = await (await request('files/passages', { query }, signal)).json();
        if (signal.aborted) return;
        const s = data.status;
        status.textContent = [
          ui("已索引") + ' ' + s.ready, ui("片段") + ' ' + s.passages,
          ui("排队中") + ' ' + s.pending,
          ...Object.keys(labels).filter(k => s[k]).map(k => ui(labels[k]) + ' ' + s[k])
        ].join(' · ');
        if (data.issues) {
          results.append(el('p', ui("支持 PDF、DOCX、MD、TXT 和 CSV。下方最多显示 100 个需关注的文件。"), 'file-dialog-copy'));
          for (const item of data.issues) {
            const pages = item.missing_pages.length ? ' · ' + ui("页码") + ' ' + item.missing_pages.join(', ') : '';
            results.append(el('p', ui(labels[item.state]) + ' · ' + item.filename + pages, 'file-dialog-copy'));
          }
          return;
        }
        if (data.semantic === false || data.reranked === false) {
          status.textContent += ' · ' + ui("仅展示有关键词匹配的结果");
        }
        if (!data.results.length) results.append(el('p', ui("未找到足够相关的正文。"), 'file-dialog-copy'));
        for (const hit of data.results) {
          const card = el('article');
          const heading = el('h3');
          heading.textContent = hit.filename;
          const meta = ['v' + hit.revision, hit.page && ui("页码") + ' ' + hit.page,
            hit.section, hit.lo + '–' + hit.hi].filter(Boolean).join(' · ');
          const excerpt = el('p');
          excerpt.textContent = hit.passage;
          const detail = el('details');
          const context = el('p');
          const pos = hit.lo - hit.parent_lo;
          const mark = el('mark');
          mark.textContent = hit.passage;
          const chars = Array.from(hit.context);
          context.append(chars.slice(0, pos).join(''), mark, chars.slice(pos + Array.from(hit.passage).length).join(''));
          detail.append(el('summary', ui("查看上下文")), context);
          detail.ontoggle = () => { excerpt.hidden = detail.open; };
          const cite = el('button', ui("复制引用"), 'secondary-button');
          cite.onclick = async () => {
            try {
              await navigator.clipboard.writeText(hit.citation);
              cite.textContent = ui("已复制");
            } catch { cite.replaceWith(document.createTextNode(hit.citation)); }
          };
          card.append(heading, el('div', meta, 'file-dialog-hint'), excerpt, detail, cite);
          results.append(card);
        }
      } catch (error) {
        if (!signal.aborted) status.textContent = error.message;
      }
    }
    form.onsubmit = event => { event.preventDefault(); load(input.value.trim()); };
    overview.onclick = () => { input.value = ''; load(''); };
    input.focus();
    load(input.value.trim());
  };

  const searchInput = $('#files-search');
  function clearSearch() {
    searchInput.value = '';
    searchInput.focus();
    offset = 0;
    run(refresh);
  }
  $('#files-search-clear').onclick = clearSearch;
  searchInput.oninput = event => {
    $('#files-search-clear').hidden = !searchInput.value;
    clearTimeout(searchTimer); ++revision; offset = 0;
    if (event.isComposing) return;
    searchTimer = setTimeout(() => run(refresh), 220);
  };
  searchInput.addEventListener('compositionend', event => searchInput.oninput(event));
  searchInput.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229 || event.repeat) return;
    if (event.key === 'Escape' && searchInput.value) { event.preventDefault(); clearSearch(); }
    if (event.key === 'Enter') { event.preventDefault(); offset = 0; run(refresh); }
  });
  $('#files-prev').onclick = () => { offset = Math.max(0, offset - 50); run(refresh); };
  $('#files-next').onclick = () => { offset += 50; run(refresh); };
  const list = $('#files-list');
  list.addEventListener('dragover', event => { if (Array.from(event.dataTransfer?.types || []).includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; list.classList.add('native-drop'); } });
  list.addEventListener('drop', event => { if (event.dataTransfer?.files?.length) { event.preventDefault(); list.classList.remove('native-drop'); run(() => upload(event.dataTransfer.files, 'upload')); } });
  list.addEventListener('dragleave', event => { if (!list.contains(event.relatedTarget)) list.classList.remove('native-drop'); });
  document.addEventListener('dragend', () => list.classList.remove('native-drop'));
})();
