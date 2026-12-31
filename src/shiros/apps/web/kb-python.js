/* Built-in Academic Python Research Lab:
   Multi-environment switcher, syntax-highlighted Python editor overlay, error-marked gutter,
   SymPy/LaTeX KaTeX output, structured tables, CSP-safe Blob Matplotlib figures,
   File Library (.py) sync, history & mathematical research templates. Pure DOM — zero innerHTML. */
(() => {
  'use strict';
  const I = window.ShirosI18n;
  const ui = I.message;

  I.register({
    'Python 实验台': 'Python Lab',
    '输出与图表': 'Output & Plots',
    '研究模板': 'Templates',
    '选择 Python 运行环境': 'Select Python environment',
    '刷新环境': 'Refresh envs',
    '从文件库载入 .py': 'Load .py from Files',
    '保存到文件库': 'Save to Files',
    '▶ 运行代码 (Ctrl+Enter)': '▶ Run (Ctrl+Enter)',
    '正在运行…': 'Running…',
    '执行成功': 'Completed',
    '运行错误': 'Runtime Error',
    '执行超时': 'Timed Out',
    'Python 环境未就绪': 'Python environment unavailable',
    '标准输出': 'Standard Output',
    '错误追踪': 'Traceback',
    '公式与表格': 'Formulas & Tables',
    '生成图表': 'Generated Figures',
    '下载 PNG': 'Download PNG',
    '清空输出': 'Clear output',
    '暂无运行历史。': 'No run history yet.',
    '无标准输出。': 'No stdout output.',
    '按 Ctrl+Enter 或点击“运行代码”，支持标准输出、SymPy / display_latex() 公式、display_table() 表格与 Matplotlib 图表自动捕获。': 'Press Ctrl+Enter or click Run. Captures stdout, SymPy / display_latex() formulas, display_table() tables, and Matplotlib figures automatically.',
    'Python 研究实验台就绪': 'Python Research Lab Ready',
    '末行自动求值 · display_latex() · Matplotlib': 'Auto-eval last expr · display_latex() · Matplotlib',
    '脚本名称': 'Script name',
    '新建': 'New',
    '打开': 'Open',
    '保存': 'Save',
    '另存为': 'Save as',
    '保存副本': 'Save a copy',
    '未保存': 'Unsaved',
    '正在保存…': 'Saving…',
    '空白脚本': 'Blank script',
    '已保存 · v{0}': 'Saved · v{0}',
    '已保存 {0} · v{1}': 'Saved {0} · v{1}',
    '放弃当前脚本未保存的修改？': 'Discard unsaved changes to the current script?',
    '请先停止运行，或等待当前操作完成。': 'Stop the script or wait for the current operation to finish.',
    '文件已在别处更新。当前修改仍在编辑器中，可另存为副本。': 'The file has changed. Save a copy to keep your edits.',
    '无法完整读取当前版本，已保留原脚本。': 'Could not read the complete revision. The current script is unchanged.',
    '请选择 .py 文件': 'Select a .py file',
    '搜索文件名': 'Search filenames',
    '没有匹配的脚本': 'No matching scripts',
    '设置运行参数': 'Run options',
    '运行参数': 'Options',
    '标准输入': 'Standard input',
    '每行一次输入，供 input() 或 sys.stdin 读取。输入内容不另存入历史，代码和输出可能包含它。': 'Each line is read by input() or sys.stdin. Input is not saved separately, but code and output may contain it.',
    '超时（秒）': 'Timeout (seconds)',
    '保留代码与运行结果': 'Keep code and results in history',
    '本机执行，仅运行可信代码。每次均启动新进程。': 'Runs locally in a new process each time. Only run trusted code.',
    '应用': 'Apply',
    '停止': 'Stop',
    '正在停止…': 'Stopping…',
    '已停止': 'Stopped',
    '运行': 'Run',
    '运行片段': 'Run fragment',
    '独立运行选区或当前 # %% 单元': 'Run the selection or current # %% cell in a fresh process',
    '行 {0}–{1} · 独立运行': 'Lines {0}–{1} · separate process',
    '代码、环境或输入已变更，结果已过期。': 'Code, environment or input changed. Results are stale.',
    '单元记录': 'Cells',
    '单元 {0}': 'Cell {0}',
    '单元 {0} · {1}': 'Cell {0} · {1}',
    '从开头到单元 {0}': 'Start to cell {0}',
    '运行到此': 'Run through',
    '从头重新运行到当前单元末尾': 'Rerun from the beginning through the current cell',
    '将在新进程中重新执行第 1 至 {0} 行，包括前面的所有操作。继续？': 'A new process will rerun lines 1–{0}, including all earlier actions. Continue?',
    '切换单元': 'Jump to cell',
    '在当前行前插入单元分隔符': 'Insert a cell marker before the current line',
    '选区': 'Selection',
    '本次报告': 'Export run',
    '导出记录': 'Export all',
    '计算报告': 'Computation report',
    '报告包含运行时的源码和输出。请留意输出中的敏感内容。': 'Includes executed source and output. Review outputs for sensitive content.',
    '在单独的新进程中运行。': 'Executed in a fresh process.',
    '查看输出': 'View output',
    '定位单元': 'Go to cell',
    '结果已过期': 'Out of date',
    '当前脚本最近 {0} 次运行。切换脚本时清空。': 'Last {0} runs in this script. Cleared on script change.',
    '用 # %% 给单元命名，Shift + Enter 单独运行，Ctrl + Shift + Enter 从头运行到此。': 'Name cells with # %%. Shift + Enter runs one cell. Ctrl + Shift + Enter reruns from the start through this cell.',
    '未保留本次记录。': 'This run was not saved.',
    '运行源码': 'Executed code',
    '清除单元记录': 'Clear cell records',
    '行 {0}–{1}': 'Lines {0}–{1}',
    '单元 {0}–{1} · 合并输出': 'Cells {0}–{1} · combined output',
    '运行已完成，未能刷新历史。': 'Run complete. Could not refresh history.',
    '上次运行使用了标准输入，重新运行前请填写。': 'This run used stdin. Enter it again before running.',
    '已达到输出上限，内容有截断。': 'Output was truncated at the display limit.',
    '当前账号没有执行权限。': 'You do not have permission to run code.',
    '代码超过 256 KiB，请选中片段运行。': 'Code exceeds 256 KiB. Select a smaller fragment.',
    '请先输入代码。': 'Enter some code first.',
    '输入 Python 代码，或从右侧模板开始': 'Write Python here or choose a template',
    '执行结果会显示在这里': 'Your results will appear here',
    '整篇运行': 'Run script',
    '缩进 / 取消缩进': 'Indent / outdent',
    '切换注释': 'Toggle comment',
    '行 {0}，列 {1}': 'Ln {0}, Col {1}',
    '复制': 'Copy',
    '已复制': 'Copied',
    '查看环境': 'Environment',
    '可用库': 'Available packages',
    '按 Ctrl + S 保存代码': 'Press Ctrl + S to save',
    '退出码 {0}': 'Exit code {0}',
    '已设置输入': 'Input supplied',
    '不记历史': 'No history',
    '执行中': 'Running',
    '显示前 30 个结果，可输入文件名缩小范围。': 'Showing the first 30 results. Search by filename to narrow the list.',
  });

  const QUICK_SNIPPETS = [
    ['sympy', 'import sympy as sp\n'],
    ['numpy', 'import numpy as np\n'],
    ['mpmath', 'import mpmath as mp\n'],
    ['matplotlib', 'import matplotlib.pyplot as plt\n'],
    ['scipy', 'import scipy as sc\n'],
    ['display_latex()', 'display_latex(expr, title="")\n'],
    ['display_table()', "display_table(['Col1', 'Col2'], [['a', 'b']], title='')\n"],
  ];

  const activeBlobUrls = new Set();

  function revokeBlobs() {
    for (const url of activeBlobUrls) URL.revokeObjectURL(url);
    activeBlobUrls.clear();
  }

  function base64ToBlobUrl(b64, mime = 'image/png') {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    activeBlobUrls.add(url);
    return url;
  }

  function envStatus(info, envId = '') {
    const envs = info?.environments || [];
    const targetId = envId || info?.default_env || envs[0]?.id || '';
    const detail = envs.find(e => e.id === targetId) || null;
    if (!detail) {
      return {
        id: targetId,
        available: false,
        label: String(ui('Python 环境未就绪')),
        shortLabel: 'Python 未就绪',
        packages: [],
        description: '',
      };
    }
    return {
      id: detail.id,
      available: Boolean(detail.available),
      label: detail.available
        ? `${detail.label} · Python ${detail.version}`
        : `${detail.label} · ${ui('Python 环境未就绪')}`,
      shortLabel: detail.available ? `Py ${detail.version}` : 'Py 未就绪',
      packages: detail.packages || [],
      description: detail.description || '',
      version: detail.version || '',
    };
  }

  function replaceRange(editor, start, end, text) {
    const expected = editor.value.slice(0, start) + text + editor.value.slice(end);
    editor.focus();
    editor.setSelectionRange(start, end);
    // Use the native undo stack. WebView2 can report success while inserting
    // before a multiline selection immediately after deleting indentation.
    document.execCommand?.('insertText', false, text);
    if (editor.value !== expected) {
      editor.value = expected;
      editor.setSelectionRange(start + text.length, start + text.length);
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function dirty(s) {
    return s.savedCode !== undefined && (s.savedCode !== s.code || s.savedTitle !== s.title);
  }
  function allowReplace(s) {
    if (s.running || s.saving) {
      window.ShirosFeedback?.show(String(ui('请先停止运行，或等待当前操作完成。')));
      return false;
    }
    return !dirty(s) || window.confirm(String(ui('放弃当前脚本未保存的修改？')));
  }
  function markOpened(s) {
    s.code = (s.code || '').replace(/\r\n?/g, '\n');
    s.savedCode = s.file_id ? s.code : '';
    s.savedTitle = s.title;
    s.stdin = '';
    s.resultSource = null;
    s.fragment = null;
    s.position = null;
    s.cellRuns = [];
    s.activeRun = null;
    s.inputVersion = 0;
  }
  let openScript;
  window.addEventListener('beforeunload', ev => {
    if (!openScript || !dirty(openScript)) return;
    ev.preventDefault();
    ev.returnValue = '';
  });

  async function readScript(api, id) {
    const chunks = [];
    let revision, filename, offset = 0;
    while (true) {
      const page = await api('files/read-version', { id, revision, offset, limit: 65 });
      if (!revision) {
        revision = page.revision;
        filename = page.filename;
      }
      const length = typeof page.text === 'string' ? Array.from(page.text).length : 0;
      if (!revision || page.revision !== revision || page.offset !== offset ||
          page.format !== 'text' || typeof page.text !== 'string' || page.total_chars > 2_000_000 ||
          (page.truncated ? !length || page.next_offset !== offset + length :
            page.total_chars !== offset + length)) {
        throw Error(String(ui('无法完整读取当前版本，已保留原脚本。')));
      }
      chunks.push(page.text);
      if (!page.truncated) return {code: chunks.join(''), revision, filename};
      offset = page.next_offset;
    }
  }

  // Marker offsets refer to UTF-16 indices in the textarea. Keep the code and
  // its line numbers intact, including a nonempty preamble before the first marker.
  function parseCells(source) {
    const cells = [];
    let quote = '', lineNo = 0, start = 0;
    if (source.includes('%%')) for (const line of source.split('\n')) {
      lineNo++;
      const marker = !quote && line.match(/^[ \t]*#[ \t]*%%(.*)$/);
      if (marker) {
        if (!cells.length && source.slice(0, start).trim()) {
          cells.push({start:0, body:0, line:1, name:''});
        }
        cells.push({start, body:Math.min(start + line.length + 1, source.length), line:lineNo,
          name:marker[1].trim().slice(0, 100)});
      } else {
        // Skip marker-like lines inside quoted Python text, including docstrings.
        let continued = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (quote) {
            if (ch === '\\') { continued = ++i === line.length; continue; }
            if (line.startsWith(quote, i)) { i += quote.length - 1; quote = ''; }
          } else if (ch === '#') break;
          else if (ch === '"' || ch === "'") {
            quote = line.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
            i += quote.length - 1;
          }
        }
        if (quote.length === 1 && !continued) quote = '';
      }
      start += line.length + 1;
    }
    if (!cells.length) cells.push({start:0, body:0, line:1, name:''});
    for (let i = 0; i < cells.length; i++) {
      cells[i].end = cells[i + 1]?.start ?? source.length;
      cells[i].number = i + 1;
    }
    return cells;
  }

  function runLabel(part) {
    if (!part) return ui('整篇运行');
    if (part.kind === 'through') return ui('从开头到单元 {0}', part.number);
    if (part.kind === 'selection') return ui('选区');
    return part.name ? ui('单元 {0} · {1}', part.number, part.name) : ui('单元 {0}', part.number);
  }

  const activePickers = [];
  function disposePickers() {
    viewportObserver?.disconnect();
    while (activePickers.length) {
      try { activePickers.pop().destroy(); } catch { /* ignore */ }
    }
  }

  function render(container, ctx) {
    revokeBlobs();
    disposePickers();
    const {
      api, notify, dialog, field, fillOptions, el, btn,
      pyInfo, pyState, onEnvChanged, onRefreshInfo,
    } = ctx;

    openScript = pyState;
    if (pyState.savedCode === undefined) markOpened(pyState);
    if (!pyState.env) pyState.env = pyInfo?.default_env || '';
    pyState.timeout ??= 20;
    pyState.saveHistory ??= true;
    container.classList.add('py-studio');
    let activeInfoTab = pyState.infoTab || 'output';

    const toolbar = el('div', '', 'lean-toolbar py-toolbar');
    const titleGroup = el('div', '', 'lean-toolbar-left');
    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'lean-title-input';
    titleInput.value = pyState.title;
    titleInput.placeholder = 'experiment.py';
    titleInput.maxLength = 247;
    titleInput.setAttribute('aria-label', String(ui('脚本名称')));
    titleInput.oninput = () => { pyState.title = titleInput.value; updateFileStatus(); };
    const saveStatus = el('span', '', 'py-save-status');
    saveStatus.setAttribute('role', 'status');
    titleGroup.append(titleInput, saveStatus);
    const envSel = document.createElement('select');
    envSel.className = 'kb-inline-select';
    envSel.setAttribute('aria-label', String(ui('选择 Python 运行环境')));
    const envList = [...(pyInfo?.environments || [])];
    if (pyState.env && !envList.some(e => e.id === pyState.env)) {
      envList.unshift({id: pyState.env, label: pyState.env, available: false});
    }
    fillOptions(
      envSel,
      envList.length
        ? envList.map(e => [
            e.id,
            `${e.label} · ${e.available ? `Python ${e.version}` : ui('Python 环境未就绪')}`,
          ])
        : [['', String(ui('Python 环境未就绪'))]],
      pyState.env || pyInfo?.default_env || '',
    );

    const refreshEnvBtn = btn('↻', async () => {
      refreshEnvBtn.disabled = true;
      try {
        if (onRefreshInfo) await onRefreshInfo();
      } finally {
        refreshEnvBtn.disabled = false;
      }
    }, 'kb-icon-btn');
    refreshEnvBtn.title = String(ui('刷新环境'));
    refreshEnvBtn.setAttribute('aria-label', String(ui('刷新环境')));

    const envMetaStrip = el('div', '', 'py-env-strip');
    const envGroup = el('div', '', 'py-env-group');
    envGroup.append(envSel, refreshEnvBtn);
    let envPicker = null;
    if (typeof window.ShirosReviewModePicker?.enhance === 'function') {
      envPicker = window.ShirosReviewModePicker.enhance(envSel, {
        minWidth: 200, maxHeight: 320, triggerClass: 'kb-picker-trigger', menuClass: 'toolbar-picker-menu',
      });
      activePickers.push(envPicker);
    }

    function replaceScript(code, title, file = null, run = null) {
      if (!allowReplace(pyState)) return false;
      Object.assign(pyState, {
        code, title, file_id: file?.id || null, file_revision: file?.revision || null,
        infoTab: 'output', lastResult: run,
      });
      if (run?.env) pyState.env = run.env;
      markOpened(pyState);
      if (run) {
        pyState.resultSource = pyState.code;
        pyState.activeRun = {result:run, code:pyState.code, title, inputVersion:run.used_stdin ? -1 : 0};
      }
      render(container, ctx);
      container.querySelector('.lean-code-editor').focus();
      return true;
    }

    const actionsGroup = el('div', '', 'lean-toolbar-right');
    const newBtn = btn(ui('新建'), () => replaceScript('', 'experiment.py'));
    const loadFileBtn = btn(ui('打开'), () => {
      const { d, form, body, footer } = dialog(ui('从文件库载入 .py'));
      d.classList.add('py-dialog');
      const search = field(body, ui('搜索文件名'));
      const sel = field(body, ui('请选择 .py 文件'), 'select');
      const message = el('p', '', 'kb-muted-note');
      body.append(message);
      const ok = el('button', ui('打开'), 'primary-button');
      ok.type = 'submit';
      footer.append(btn(ui('取消'), () => d.close()), ok);
      let requestId = 0, timer;
      async function update() {
        const key = ++requestId;
        ok.disabled = true;
        try {
          const found = await api('kb/search-link-targets', {
            target_kind: 'file', query: search.value.trim() || '.py', limit: 30,
          });
          if (key !== requestId || !d.open) return;
          const items = (found.items || []).filter(f => /\.py$/i.test(f.title));
          fillOptions(sel, items.map(f => [f.id, f.title + (f.meta ? ' · ' + f.meta : '')]));
          message.textContent = items.length ? (found.items.length === 30
            ? ui('显示前 30 个结果，可输入文件名缩小范围。') : '') : ui('没有匹配的脚本');
          ok.disabled = !items.length;
        } catch (err) {
          if (key === requestId) message.textContent = err.message;
        }
      }
      search.oninput = () => {
        ++requestId;
        ok.disabled = true;
        clearTimeout(timer);
        timer = setTimeout(update, 220);
      };
      d.addEventListener('close', () => clearTimeout(timer));
      form.onsubmit = async ev => {
        ev.preventDefault();
        if (ok.disabled || !sel.value) return;
        const id = sel.value;
        ok.disabled = search.disabled = sel.disabled = true;
        try {
          const read = await readScript(api, id);
          if (d.open && container.isConnected &&
              replaceScript(read.code, read.filename || 'experiment.py', {id, revision: read.revision})) d.close();
        } catch (err) {
          message.textContent = err.message;
        } finally {
          ok.disabled = search.disabled = sel.disabled = false;
        }
      };
      d.showModal();
      update();
    });
    loadFileBtn.title = String(ui('从文件库载入 .py'));

    function saveAs() {
      const {d, form, body, footer} = dialog(ui('另存为'));
      d.classList.add('py-dialog');
      const name = (pyState.title.trim() || 'experiment.py').replace(/\.py$/i, '');
      const input = field(body, ui('脚本名称'), 'text', name + '-copy.py');
      input.required = true;
      input.maxLength = 250;
      const submit = el('button', ui('保存副本'), 'primary-button');
      submit.type = 'submit';
      footer.append(btn(ui('取消'), () => d.close()), submit);
      form.onsubmit = ev => {
        ev.preventDefault();
        const filename = input.value.trim();
        if (!filename) return;
        d.close();
        saveFile(filename);
      };
      d.showModal();
      input.select();
    }

    async function saveFile(copyName = '') {
      if (pyState.saving) return;
      const bound = !copyName && pyState.file_id && pyState.file_revision;
      const oldTitle = pyState.title;
      let filename = copyName || oldTitle.trim() || 'experiment.py';
      if (!/\.py$/i.test(filename)) filename += '.py';
      const code = pyState.code;
      pyState.saving = true;
      updateFileStatus();
      try {
        const payload = { filename, content: code, summary: 'ShirOS Python' };
        if (bound) Object.assign(payload, {id: pyState.file_id, expected_revision: pyState.file_revision});
        const res = await api(bound ? 'files/save-text' : 'files/create-text', payload);
        pyState.file_id = res.id;
        pyState.file_revision = res.revision;
        pyState.savedTitle = res.filename;
        pyState.savedCode = code;
        if (pyState.title === oldTitle) pyState.title = res.filename;
        notify(String(ui('已保存 {0} · v{1}', res.filename, res.revision)), 'success');
      } catch (err) {
        notify(err.message.includes('revision_conflict')
          ? String(ui('文件已在别处更新。当前修改仍在编辑器中，可另存为副本。')) : err.message);
      } finally {
        pyState.saving = false;
        pyState.onSaveFinished?.();
      }
    }
    const saveFileBtn = btn(ui('保存'), () => saveFile());
    saveFileBtn.title = String(ui('按 Ctrl + S 保存代码'));
    const copyFileBtn = btn(ui('另存为'), saveAs);
    const runBtn = btn(ui('运行'), () => executeRun(), 'primary-button');
    runBtn.title = String(ui('▶ 运行代码 (Ctrl+Enter)'));
    const stopBtn = btn(ui('停止'), async () => {
      if (!pyState.running) return;
      stopBtn.disabled = true;
      const run = pyState.runId;
      try {
        const ack = await api('python/stop', {run_id: run});
        if (ack.stopped && run === pyState.runId) stopBtn.textContent = ui('正在停止…');
        else stopBtn.disabled = false;
      } catch (err) {
        stopBtn.disabled = false;
        notify(err.message);
      }
    }, 'secondary-button py-stop');
    actionsGroup.append(newBtn, loadFileBtn, saveFileBtn, copyFileBtn, stopBtn, runBtn);
    if (window.ShirCode) actionsGroup.prepend(btn('ShirCode', () => {
      const err = !errLine ? null : pyState.lastResult?.error;
      window.ShirCode.open({language:'python', editor, title:pyState.title, busy:()=>pyState.running || pyState.saving,
        diagnostics:err ? [err.type, '行 '+errLine, err.message].filter(Boolean).join(' · ') : ''});
    }, 'secondary-button sc-trigger'));
    toolbar.append(titleGroup, actionsGroup);

    function updateFileStatus() {
      const changed = dirty(pyState);
      const label = pyState.saving ? ui('正在保存…') : changed ? ui('未保存')
        : pyState.file_id ? ui('已保存 · v{0}', pyState.file_revision) : ui('空白脚本');
      if (saveStatus.textContent !== String(label)) saveStatus.textContent = label;
      saveStatus.dataset.dirty = String(changed);
      saveFileBtn.disabled = pyState.saving || (!changed && Boolean(pyState.file_id));
      copyFileBtn.disabled = Boolean(pyState.saving);
      targetTag.textContent = pyState.file_id ? ui('绑定文件') : ui('独立草稿');
      detachBtn.hidden = !pyState.file_id;
      detachBtn.disabled = Boolean(pyState.saving);
    }
    pyState.onSaveFinished = () => {
      titleInput.value = pyState.title;
      updateFileStatus();
    };

    const infoBtn = btn(ui('查看环境'), () => {
      const env = envStatus(pyInfo, pyState.env);
      const { d, form, body, footer } = dialog(env.label);
      d.classList.add('py-dialog');
      body.append(el('p', env.description), el('strong', ui('可用库')));
      const pkgs = el('div', '', 'py-pkg-pills');
      for (const pkg of env.packages) pkgs.append(el('span', pkg, 'py-pkg-pill'));
      if (!env.packages.length) pkgs.append(el('span', env.available ? 'stdlib' : env.label));
      body.append(pkgs);
      footer.append(btn(ui('关闭'), () => d.close()));
      form.onsubmit = ev => { ev.preventDefault(); d.close(); };
      d.showModal();
    }, 'kb-text-btn');
    const optionsBtn = btn(ui('运行参数'), () => {
      const { d, form, body, footer } = dialog(ui('设置运行参数'));
      d.classList.add('py-dialog', 'py-options');
      const input = field(body, ui('标准输入'), 'textarea', pyState.stdin);
      input.spellcheck = false;
      input.maxLength = 64000;
      body.append(el('small', ui('每行一次输入，供 input() 或 sys.stdin 读取。输入内容不另存入历史，代码和输出可能包含它。')));
      const timeout = field(body, ui('超时（秒）'), 'number', pyState.timeout);
      timeout.min = 1;
      timeout.max = 120;
      timeout.required = true;
      const keep = el('input');
      keep.type = 'checkbox';
      keep.checked = pyState.saveHistory;
      const label = el('label', '', 'py-remember');
      label.append(keep, el('span', ui('保留代码与运行结果')));
      body.append(label, el('small', ui('本机执行，仅运行可信代码。每次均启动新进程。')));
      const ok = el('button', ui('应用'), 'primary-button');
      ok.type = 'submit';
      footer.append(btn(ui('取消'), () => d.close()), ok);
      form.onsubmit = ev => {
        ev.preventDefault();
        if (pyState.stdin !== input.value) pyState.inputVersion++;
        pyState.stdin = input.value;
        pyState.saveHistory = keep.checked;
        pyState.timeout = Number(timeout.value);
        syncEnvStrip();
        syncResultState();
        if (activeInfoTab === 'cells') renderInfoBody();
        d.close();
      };
      d.showModal();
    }, 'kb-text-btn');
    const optionSummary = el('span', '', 'py-option-summary');
    const runFragment = btn(ui('运行片段'), () => executeRun(true), 'kb-text-btn');
    runFragment.title = String(ui('独立运行选区或当前 # %% 单元')) + ' · Shift + Enter';
    envGroup.append(infoBtn);
    const envActions = el('div', '', 'py-env-group');
    envActions.append(optionSummary, optionsBtn, runFragment);
    envMetaStrip.append(envGroup, envActions);
    function syncEnvStrip() {
      const cur = envStatus(pyInfo, pyState.env);
      optionSummary.textContent = [
        pyState.timeout + ' s',
        pyState.stdin ? ui('已设置输入') : '',
        pyState.saveHistory ? '' : ui('不记历史'),
      ].filter(Boolean).join(' · ');
      const ready = !pyState.running && cur.available && pyInfo?.can_run !== false;
      runBtn.disabled = runFragment.disabled = through.disabled = !ready;
      envSel.disabled = optionsBtn.disabled = refreshEnvBtn.disabled = Boolean(pyState.running);
      stopBtn.hidden = !pyState.running;
      stopBtn.disabled = false;
      stopBtn.textContent = ui('停止');
      runBtn.textContent = pyState.running ? ui('正在运行…') : ui('运行');
      envPicker?.sync();
      onEnvChanged?.(pyState.env);
    }
    envSel.onchange = () => {
      pyState.env = envSel.value;
      syncEnvStrip();
      syncResultState();
      if (activeInfoTab === 'cells' || (!pyState.lastResult && activeInfoTab === 'output')) renderInfoBody();
    };
    // Main split workspace
    const split = el('div', '', 'lean-split py-split');

    // Left: Editor pane
    const edBox = el('div', '', 'lean-editor-box');
    const snipBar = el('div', '', 'lean-symbol-bar py-snip-bar');
    const insertCell = btn('# %%', () => {
      const start = editor.value.slice(0, editor.selectionStart).lastIndexOf('\n') + 1;
      replaceRange(editor, start, start, '# %%\n');
    }, 'lean-sym-btn py-snip-btn');
    insertCell.title = String(ui('在当前行前插入单元分隔符'));
    snipBar.append(insertCell);
    for (const [label, snippet] of QUICK_SNIPPETS) {
      const sb = document.createElement('button');
      sb.type = 'button';
      sb.className = 'lean-sym-btn py-snip-btn';
      sb.textContent = label;
      sb.title = snippet.trim();
      sb.onclick = () => replaceRange(editor, editor.selectionStart, editor.selectionEnd, snippet);
      snipBar.append(sb);
    }

    const codeWrap = el('div', '', 'lean-code-wrap');
    const gutter = el('div', '', 'lean-line-numbers');
    const gutterRows = el('div');
    gutter.setAttribute('aria-hidden', 'true');
    gutter.append(gutterRows);
    const codeStack = el('div', '', 'lean-code-stack');
    const highlightPre = document.createElement('pre');
    highlightPre.className = 'lean-highlight-backdrop';
    highlightPre.setAttribute('aria-hidden', 'true');
    const highlightCode = document.createElement('code');
    highlightPre.append(highlightCode);

    const editor = document.createElement('textarea');
    editor.className = 'lean-code-editor';
    editor.spellcheck = false;
    editor.setAttribute('wrap', 'off');
    editor.setAttribute('autocapitalize', 'off');
    editor.setAttribute('autocomplete', 'off');
    editor.value = pyState.code;
    editor.setAttribute('aria-label', 'Python');
    editor.placeholder = String(ui('输入 Python 代码，或从右侧模板开始'));
    let cells = parseCells(editor.value);
    const cellTools = el('div', '', 'py-cell-toolbar');
    const cellNav = el('select', '', 'kb-inline-select py-cell-nav');
    cellNav.setAttribute('aria-label', String(ui('切换单元')));
    cellNav.title = ui('切换单元') + ' · Alt + PageUp / PageDown';
    cellNav.onchange = () => jumpCell(Number(cellNav.value) - 1);
    const through = btn(ui('运行到此'), () => executeRun('through'), 'kb-text-btn py-through');
    through.title = ui('从头重新运行到当前单元末尾') + ' · Ctrl + Shift + Enter';
    cellTools.append(cellNav, through);

    function currentCell() {
      const at = editor.selectionStart;
      let lo = 0, hi = cells.length;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cells[mid].start <= at) lo = mid;
        else hi = mid;
      }
      return cells[lo];
    }

    function jumpCell(index) {
      const c = cells[index];
      if (!c) return;
      const pos = c.body === c.end ? c.start : c.body;
      editor.focus();
      editor.setSelectionRange(pos, pos);
      editor.scrollTop = Math.max(0, c.line - 3) * (parseFloat(getComputedStyle(editor).lineHeight) || 21);
      editor.scrollLeft = 0;
      updateCursorMeta();
      syncGutter();
    }

    let navFirst = -1, navLast = -1;
    function syncCells(edited = false) {
      if (edited) { cells = parseCells(editor.value); navFirst = -1; }
      cellTools.hidden = cells.length === 1 && !cells[0].body;
      if (cellTools.hidden) return;
      const c = currentCell();
      // Large generated scripts can contain thousands of markers.
      if (navFirst < 0 || c.number <= navFirst || c.number >= navLast) {
        navFirst = Math.max(0, c.number - 81);
        navLast = Math.min(cells.length + 1, c.number + 81);
        const slice = cells.slice(navFirst, navLast - 1);
        if (navFirst) slice.unshift(cells[0]);
        if (navLast <= cells.length) slice.push(cells.at(-1));
        fillOptions(cellNav, slice.map(item =>
          [String(item.number), runLabel(item) + '   ·   L' + item.line]), String(c.number));
      } else cellNav.value = String(c.number);
    }
    const statusBar = el('div', '', 'lean-editor-status');
    const targetWrap = el('span', '', 'lean-target-wrap');
    const targetTag = el('span', '', 'lean-target-tag');
    const detachBtn = btn(ui('解绑'), () => {
      pyState.file_id = pyState.file_revision = null;
      pyState.savedCode = '';
      pyState.savedTitle = pyState.title;
      updateFileStatus();
    }, 'lean-detach-btn');
    targetWrap.append(targetTag, detachBtn);
    const hintSlot = el('span', 'Ctrl + Enter · Shift + Enter · Ctrl + S', 'lean-unicode-hint');
    hintSlot.title = String(ui('独立运行选区或当前 # %% 单元'));
    const cursorSlot = el('span', '', 'lean-cursor-pos');
    statusBar.append(targetWrap, hintSlot, cursorSlot);
    const stale = el('div', ui('代码、环境或输入已变更，结果已过期。'), 'py-stale');
    const diagnostic = el('button', '', 'lean-diag-item');
    const decor = document.createElement('div');
    decor.className = 'py-error-line';
    decor.hidden = true;
    let gutterCount = 0, lastError = 0, gutterPos = 0;
    let errLine = 0;
    function syncHighlight() {
      const val = editor.value;
      // Thousands of spans per keystroke make large scripts unusable. Keep
      // plain monospace rendering for them, with a line-number gutter.
      if (val.length < 64_000 && window.ShirosKBRender?.highlightPythonCode) {
        window.ShirosKBRender.highlightPythonCode(val, highlightCode);
      } else {
        highlightCode.textContent = val;
      }
      if (val.endsWith('\n')) highlightCode.append(document.createTextNode(' '));
      highlightPre.scrollTop = editor.scrollTop;
      highlightPre.scrollLeft = editor.scrollLeft;
    }

    function syncGutter() {
      const count = Math.max(1, editor.value.split('\n').length);
      const lineHeight = parseFloat(getComputedStyle(editor).lineHeight) || 21;
      const first = Math.max(0, Math.floor(editor.scrollTop / lineHeight) - 2);
      const end = Math.min(count, first + Math.ceil(editor.clientHeight / lineHeight) + 8);
      if (gutterCount !== end || first !== gutterPos || lastError !== errLine) {
        const frag = document.createDocumentFragment();
        for (let i = first + 1; i <= end; i++) {
          const row = el('div', String(i), 'lean-gutter-line');
          if (errLine === i) row.dataset.severity = 'error';
          frag.append(row);
        }
        gutterRows.replaceChildren(frag);
        gutterPos = first;
        gutterCount = end;
        lastError = errLine;
      }
      gutterRows.style.transform = 'translateY(' + (first * lineHeight - editor.scrollTop) + 'px)';
      decor.style.top = (12 + (errLine - 1) * lineHeight - editor.scrollTop) + 'px';
      decor.hidden = !errLine;
    }

    function syncResultState() {
      const res = pyState.lastResult;
      const changed = res && (pyState.activeRun ? outOfDate(pyState.activeRun)
        : pyState.resultSource !== pyState.code || res.env !== pyState.env);
      stale.hidden = !changed;
      const line = Number(res?.error?.line) || 0;
      errLine = changed || pyState.running || res?.status === 'unavailable' || !line
        ? 0 : line + (pyState.fragment?.lineOffset || 0);
      diagnostic.disabled = !errLine;
      syncGutter();
    }

    function updateCursorMeta() {
      const pos = editor.selectionStart || 0;
      const lines = editor.value.slice(0, pos).split('\n');
      cursorSlot.textContent = ui('行 {0}，列 {1}', lines.length, Array.from(lines.at(-1)).length + 1);
      pyState.position = [pos, editor.selectionEnd, editor.scrollTop, editor.scrollLeft];
      syncCells();
    }

    function jumpToError() {
      if (!errLine) return;
      const lines = editor.value.split('\n');
      const line = lines[errLine - 1] || '';
      const first = lines.slice(0, errLine - 1).join('\n').length + (errLine > 1 ? 1 : 0);
      const col = Number(pyState.lastResult?.error?.column || 0);
      const charOffset = errLine === (pyState.fragment?.lineOffset || 0) + 1
        ? pyState.fragment?.columnOffset || 0 : 0;
      const offset = col ? charOffset + Array.from(line.slice(charOffset)).slice(0, col - 1).join('').length : 0;
      editor.focus();
      editor.setSelectionRange(first + offset, first + (col ? offset : line.length));
      editor.scrollTop = Math.max(0, (errLine - 4) * (parseFloat(getComputedStyle(editor).lineHeight) || 21));
      syncGutter();
      updateCursorMeta();
    }

    editor.oninput = () => {
      pyState.code = editor.value;
      updateFileStatus();
      syncHighlight();
      syncCells(true);
      syncResultState();
      updateCursorMeta();
      if (activeInfoTab === 'cells') updateRunStates();
    };
    editor.onclick = editor.onselect = editor.onkeyup = updateCursorMeta;
    editor.onscroll = () => {
      syncGutter();
      highlightPre.scrollTop = editor.scrollTop;
      highlightPre.scrollLeft = editor.scrollLeft;
      updateCursorMeta();
    };
    function editLines(action) {
      const source = editor.value;
      const from = editor.selectionStart, to = editor.selectionEnd;
      const first = source.slice(0, from).lastIndexOf('\n') + 1;
      const searchFrom = to > from && source[to - 1] === '\n' ? to - 1 : to;
      const next = source.indexOf('\n', searchFrom);
      const end = next === -1 ? source.length : next;
      const lines = source.slice(first, end).split('\n');
      const uncomment = lines.every(line => !line.trim() || /^\s*#/.test(line));
      const newLines = lines.map(line => {
        if (action === 'comment') {
          if (uncomment) return line.replace(/^(\s*)# ?/, '$1');
          return line.trim() ? line.replace(/^(\s*)/, '$1# ') : line;
        }
        return action === 'indent' ? '    ' + line : line.replace(/^(?: {1,4}|\t)/, '');
      });
      const updated = newLines.join('\n');
      if (updated === source.slice(first, end)) return;
      replaceRange(editor, first, end, updated);
      if (from !== to) editor.setSelectionRange(first, first + updated.length);
      else {
        const pos = Math.max(first, from + updated.length - end + first);
        editor.setSelectionRange(pos, pos);
      }
    }

    let exitOnTab = false;
    editor.addEventListener('blur', () => { exitOnTab = false; });
    editor.onkeydown = ev => {
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Escape') { exitOnTab = true; return; }
      if (exitOnTab && ev.key === 'Tab') { exitOnTab = false; return; }
      if (ev.key !== 'Shift') exitOnTab = false;
      const cmd = ev.ctrlKey || ev.metaKey;
      if ((cmd || ev.shiftKey) && ev.key === 'Enter') {
        ev.preventDefault();
        if (!ev.repeat) executeRun(cmd && ev.shiftKey ? 'through' : !cmd);
      } else if (ev.altKey && (ev.key === 'PageDown' || ev.key === 'PageUp')) {
        ev.preventDefault();
        jumpCell(currentCell().number - 1 + (ev.key === 'PageDown' ? 1 : -1));
      } else if (cmd && ev.key === '/') {
        ev.preventDefault();
        editLines('comment');
      } else if (ev.key === 'Tab' && !cmd && !ev.altKey) {
        ev.preventDefault();
        if (editor.selectionStart !== editor.selectionEnd || ev.shiftKey) {
          editLines(ev.shiftKey ? 'outdent' : 'indent');
        } else {
          const col = editor.value.slice(0, editor.selectionStart).split('\n').at(-1).length;
          replaceRange(editor, editor.selectionStart, editor.selectionEnd, ' '.repeat(4 - col % 4));
        }
      } else if (ev.key === 'Enter' && !ev.altKey) {
        const before = editor.value.slice(0, editor.selectionStart).split('\n').at(-1);
        const indent = before.match(/^[ \t]*/)[0] + (/:\s*(#.*)?$/.test(before) ? '    ' : '');
        if (indent) {
          ev.preventDefault();
          replaceRange(editor, editor.selectionStart, editor.selectionEnd, '\n' + indent);
        }
      }
    };

    container.onkeydown = ev => {
      if (ev.isComposing || !(ev.ctrlKey || ev.metaKey) || ev.key.toLowerCase() !== 's') return;
      ev.preventDefault();
      if (ev.repeat || pyState.saving) return;
      if (ev.shiftKey) saveAs();
      else if (!saveFileBtn.disabled) saveFile();
    };
    codeStack.append(decor, highlightPre, editor);
    codeWrap.append(gutter, codeStack);
    edBox.append(snipBar, cellTools, codeWrap, statusBar);

    // Right: Output / History / Templates
    const outBox = el('div', '', 'lean-output-box');
    const infoTabs = el('div', '', 'lean-info-tabs');
    infoTabs.setAttribute('role', 'tablist');
    const outBody = el('div', '', 'lean-output-body');
    outBox.append(infoTabs, outBody);

    function renderInfoTabs() {
      infoTabs.replaceChildren();
      const tabDefs = [
        ['output', ui('输出与图表')],
        ['cells', ui('单元记录')],
        ['history', `${ui('运行历史')} (${(pyState.runs || []).length})`],
        ['templates', ui('研究模板')],
      ];
      for (const [key, label] of tabDefs) {
        const t = el('button', label, 'lean-info-tab');
        t.type = 'button';
        t.setAttribute('role', 'tab');
        t.setAttribute('aria-selected', String(activeInfoTab === key));
        t.onclick = () => {
          activeInfoTab = key;
          pyState.infoTab = key;
          renderInfoTabs();
          renderInfoBody();
        };
        infoTabs.append(t);
      }
      if (pyState.lastResult && !pyState.running && activeInfoTab === 'output') {
        const clearBtn = el('button', ui('清空输出'), 'kb-ghost-btn py-clear-btn');
        clearBtn.type = 'button';
        clearBtn.onclick = () => {
          pyState.lastResult = pyState.activeRun = null;
          pyState.resultSource = pyState.fragment = null;
          syncResultState();
          renderInfoTabs();
          renderInfoBody();
        };
        infoTabs.append(clearBtn);
      }
    }

    function renderRichItem(item) {
      const card = el('div', '', 'py-rich-card');
      if (item.title) card.append(el('div', item.title, 'py-rich-title'));
      if (item.kind === 'latex') {
        const mathHost = el('div', '', 'kb-math-display py-latex-box');
        if (window.ShirosKBRender?.renderMath) {
          window.ShirosKBRender.renderMath(item.latex, mathHost, true);
        } else {
          mathHost.textContent = item.latex;
        }
        card.append(mathHost);
      } else if (item.kind === 'table') {
        const wrap = el('div', '', 'py-table-wrap');
        const table = document.createElement('table');
        table.className = 'py-result-table';
        if (item.headers?.length) {
          const thead = document.createElement('thead');
          const tr = document.createElement('tr');
          for (const h of item.headers) tr.append(el('th', h));
          thead.append(tr);
          table.append(thead);
        }
        const tbody = document.createElement('tbody');
        for (const r of item.rows || []) {
          const tr = document.createElement('tr');
          for (const cell of r) tr.append(el('td', cell));
          tbody.append(tr);
        }
        table.append(tbody);
        wrap.append(table);
        card.append(wrap);
      }
      return card;
    }

    function figureGallery(images, offline = false) {
      const gallery = el('div', '', 'py-figure-gallery');
      for (const plot of images) {
        // Only the PNG payload produced by the local Python runner may become a URL.
        if (typeof plot.data_b64 !== 'string' || !plot.data_b64.startsWith('iVBORw0KGgo') ||
            !/^[A-Za-z0-9+/]+={0,2}$/.test(plot.data_b64) || plot.data_b64.length % 4) continue;
        const img = el('img');
        img.alt = plot.title || plot.filename || 'Figure';
        const fig = el('figure', '', 'py-figure-card');
        const cap = el('figcaption', '', 'py-figure-cap');
        cap.append(el('span', img.alt));
        if (offline) img.src = 'data:image/png;base64,' + plot.data_b64;
        else {
          img.src = base64ToBlobUrl(plot.data_b64);
          const dl = el('a', ui('下载 PNG'), 'kb-text-btn');
          dl.href = img.src;
          dl.download = (plot.filename || 'figure.png').replace(/\.png$/i, '') + '.png';
          cap.append(dl);
        }
        fig.append(img, cap);
        gallery.append(fig);
      }
      return gallery;
    }

    function downloadButton(records, label) {
      const button = btn(label, () => {
        // Work from immutable run snapshots. Never interpolate executable HTML,
        // unpublished stdin, credentials or the current (possibly edited) buffer.
        const doc = document.implementation.createHTMLDocument(String(ui('计算报告')));
        const utf8 = el('meta');
        utf8.setAttribute('charset', 'utf-8');
        const policy = el('meta');
        policy.httpEquiv = 'Content-Security-Policy';
        policy.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";
        doc.head.prepend(utf8, policy);
        const style = el('style',
          'body{margin:auto;padding:2rem;max-width:900px;font:16px/1.6 system-ui;color:#223044;overflow-wrap:anywhere}' +
          'header,p,figcaption{color:#53647a}section{border-top:1px solid #c7d2de;margin-top:2em}' +
          'h2,h3{break-after:avoid}h3{font-size:1rem}pre{white-space:pre-wrap;padding:1em;background:#f4f6f8}' +
          'figure{margin:1em 0;break-inside:avoid}img{max-width:100%}table{border-collapse:collapse}' +
          'td,th{border:1px solid #c7d2de;padding:.3em .7em}.py-table-wrap{overflow:auto}' +
          '.py-rich-title{font-weight:600;margin:1em 0 .5em}.py-latex-box{overflow:auto}.warn{color:#a74317}');
        doc.head.append(style);
        doc.body.append(el('header', 'ShirOS · Python'), el('h1', ui('计算报告')),
          el('p', ui('报告包含运行时的源码和输出。请留意输出中的敏感内容。')));
        for (const record of records) {
          const result = record.result;
          const part = record.fragment;
          const section = el('section');
          const moment = record.at || result.created_at;
          section.append(el('h2', record.title + ' · ' + runLabel(part)),
            el('p', [moment && new Date(moment).toLocaleString(), result.env,
              result.python_version && 'Python ' + result.python_version, result.status,
              result.duration_ms != null && result.duration_ms + ' ms',
              result.used_stdin && ui('已设置输入'),
              part && ui('行 {0}–{1}', part.lineOffset + 1, part.lastLine)].filter(Boolean).join(' · ')),
            el('p', ui('在单独的新进程中运行。')));
          if (part?.kind === 'through') section.append(el('p', ui('单元 {0}–{1} · 合并输出', 1, part.number)));
          if (outOfDate(record)) section.append(el('p', ui('代码、环境或输入已变更，结果已过期。'), 'warn'));
          if (result.truncated?.length) section.append(el('p', ui('已达到输出上限，内容有截断。'), 'warn'));
          section.append(el('h3', ui('运行源码')), el('pre', record.code));
          if (result.code_sha256) section.append(el('small', 'SHA-256 · ' + result.code_sha256));
          if (result.stdout) section.append(el('h3', ui('标准输出')), el('pre', result.stdout));
          if (result.error) section.append(el('pre', [result.error.type, result.error.message].filter(Boolean).join(' · '), 'warn'));
          if (result.stderr) section.append(el('h3', ui('错误追踪')), el('pre', result.stderr));
          for (const item of result.rich_outputs || []) {
            if (item.kind === 'table') section.append(renderRichItem(item));
            if (item.kind === 'latex') {
              if (item.title) section.append(el('h3', item.title));
              const formula = el('div', '', 'py-latex-box');
              try {
                window.katex.render(item.latex, formula, {output:'mathml', displayMode:true, trust:false, maxSize:20});
              } catch { formula.textContent = item.latex; }
              section.append(formula);
            }
          }
          if (result.images?.length) section.append(figureGallery(result.images, true));
          doc.body.append(section);
        }
        const blob = new Blob(['<!doctype html>\n', doc.documentElement.outerHTML], {type:'text/html;charset=utf-8'});
        const link = el('a');
        link.href = URL.createObjectURL(blob);
        const name = records[0].title.replace(/\.py$/i, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
        link.download = (name || 'experiment') + '-report.html';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      }, 'kb-text-btn py-report');
      button.title = String(ui('报告包含运行时的源码和输出。请留意输出中的敏感内容。'));
      return button;
    }

    function renderInfoBody() {
      revokeBlobs();
      outBody.replaceChildren();
      if (activeInfoTab === 'output') {
        const res = pyState.lastResult;
        if (pyState.running) {
          const progress = el('div', '', 'py-running');
          progress.setAttribute('role', 'status');
          progress.append(el('strong', ui('执行中')), el('span', pyState.runningEnv + ' · ' + pyState.timeout + ' s'));
          outBody.append(progress);
          return;
        }
        if (!res) {
          const empty = el('div', '', 'py-empty');
          const ready = envStatus(pyInfo, pyState.env).available;
          empty.append(el('strong', pyInfo.can_run === false ? ui('当前账号没有执行权限。')
            : !ready ? ui('Python 环境未就绪') : ui('执行结果会显示在这里')));
          for (const [description, keys] of [
            ['整篇运行', 'Ctrl + Enter'], ['运行片段', 'Shift + Enter'],
            ['运行到此', 'Ctrl + Shift + Enter'], ['切换单元', 'Alt + PgUp / PgDn'],
            ['保存', 'Ctrl + S'], ['缩进 / 取消缩进', 'Tab / Shift + Tab'], ['切换注释', 'Ctrl + /'],
          ]) {
            const line = el('div', '', 'py-shortcut');
            line.append(el('span', ui(description)), el('kbd', keys));
            empty.append(line);
          }
          empty.append(el('p', ui('本机执行，仅运行可信代码。每次均启动新进程。')));
          outBody.append(empty);
          return;
        }
        const statusMap = {
          ok: ['verified', ui('执行成功')],
          error: ['failed', ui('运行错误')],
          timeout: ['timeout', ui('执行超时')],
          stopped: ['timeout', ui('已停止')],
          unavailable: ['failed', ui('Python 环境未就绪')],
        };
        const [bannerState, statusLabel] = statusMap[res.status] || ['failed', res.status];
        const banner = el('div', '', 'lean-status-banner');
        banner.dataset.status = bannerState;
        banner.append(
          el('strong', statusLabel),
          el('small', `${res.duration_ms ?? 0} ms · ${res.env || 'academic'}${res.python_version ? ' · Python ' + res.python_version : ''}`),
        );
        outBody.append(banner, stale);
        if (pyState.activeRun) {
          const scope = el('div', '', 'py-run-actions');
          const part = pyState.fragment;
          const label = part ? runLabel(part) + ' · ' + ui('行 {0}–{1}', part.lineOffset + 1, part.lastLine)
            : ui('整篇运行');
          scope.append(el('small', label), downloadButton([pyState.activeRun], ui('本次报告')));
          outBody.append(scope);
          if (part?.kind === 'through') outBody.append(el('small',
            ui('单元 {0}–{1} · 合并输出', 1, part.number), 'kb-muted-note'));
        }
        if (res.used_stdin && !pyState.stdin) outBody.append(el('p', ui('上次运行使用了标准输入，重新运行前请填写。'), 'kb-muted-note'));
        if (res.truncated?.length) outBody.append(el('p', ui('已达到输出上限，内容有截断。'), 'kb-muted-note'));
        if (res.error) {
          diagnostic.type = 'button';
          diagnostic.dataset.severity = 'error';
          const line = Number(res.error.line);
          const col = Number(res.error.column);
          const place = line && res.status !== 'unavailable' ? ' · Ln ' + (line + (pyState.fragment?.lineOffset || 0))
            + (col ? ', Col ' + (col + (line === 1 ? pyState.fragment?.displayColumn || 0 : 0)) : '') : '';
          diagnostic.replaceChildren(
            el('strong', (res.error.type || 'Error') + place),
            el('pre', res.error.message || res.stderr || 'Runtime error'),
          );
          diagnostic.onclick = jumpToError;
          outBody.append(diagnostic);
        } else if (res.status === 'error' && res.exit_code != null) {
          outBody.append(el('p', ui('退出码 {0}', res.exit_code), 'kb-muted-note'));
        }
        syncResultState();
        if (res.rich_outputs?.length) {
          const sec = el('section', '', 'lean-info-section');
          sec.append(el('h4', `${ui('公式与表格')} (${res.rich_outputs.length})`));
          for (const item of res.rich_outputs) sec.append(renderRichItem(item));
          outBody.append(sec);
        }

        if (res.images?.length) {
          const sec = el('section', '', 'lean-info-section');
          sec.append(el('h4', `${ui('生成图表')} (${res.images.length})`));
          sec.append(figureGallery(res.images));
          outBody.append(sec);
        }

        if (res.stdout) {
          const sec = el('section', '', 'lean-info-section');
          const heading = el('div', '', 'py-output-heading');
          const copy = btn(ui('复制'), async () => {
            await navigator.clipboard.writeText(res.stdout);
            copy.textContent = ui('已复制');
          }, 'kb-text-btn');
          heading.append(el('h4', ui('标准输出')), copy);
          sec.append(heading);
          const pre = document.createElement('pre');
          pre.className = 'py-console-out';
          pre.textContent = res.stdout;
          sec.append(pre);
          outBody.append(sec);
        }

        if (res.stderr) {
          const sec = el('section', '', 'lean-info-section');
          sec.append(el('h4', ui('错误追踪')));
          const pre = document.createElement('pre');
          pre.className = 'py-console-out is-err';
          pre.textContent = res.stderr;
          sec.append(pre);
          outBody.append(sec);
        }

        if (!res.stdout && !res.stderr && !res.rich_outputs?.length && !res.images?.length && !res.error) {
          outBody.append(el('p', ui('无标准输出。'), 'kb-muted-note'));
        }
      } else if (activeInfoTab === 'cells') {
        showCellRuns();
      } else if (activeInfoTab === 'history') {
        if (!pyState.runs?.length) {
          outBody.append(el('p', ui('暂无运行历史。'), 'kb-muted-note'));
          return;
        }
        const list = el('div', '', 'lean-history-list');
        for (const run of pyState.runs) {
          const row = el('button', '', 'lean-history-row');
          row.type = 'button';
          const top = el('div', '', 'lean-history-top');
          const dotClass = run.status === 'ok' ? 'kb-dot-verified' : 'kb-dot-failed';
          top.append(el('i', '', `kb-dot ${dotClass}`), el('strong', run.title || 'experiment.py'), el('small', `${run.duration_ms ?? 0} ms`));
          const sub = el('div', '', 'lean-history-sub');
          const extras = [];
          if (run.env) extras.push(run.env);
          if (run.image_count) extras.push(`${run.image_count} 图表`);
          if (run.rich_count) extras.push(`${run.rich_count} 公式/表`);
          sub.append(el('span', extras.join(' · ')), el('span', run.created_at ? new Date(run.created_at).toLocaleString() : ''));
          row.append(top, sub);
          row.onclick = async () => {
            row.disabled = true;
            try {
              const full = await api('python/runs', { id: run.id });
              if (row.isConnected) replaceScript(full.code || '', full.title || 'experiment.py', null, full);
            } catch (err) {
              notify(err.message);
            } finally {
              row.disabled = false;
            }
          };
          list.append(row);
        }
        outBody.append(list);
      } else {
        const list = el('div', '', 'lean-tpl-list');
        for (const tpl of pyInfo?.templates || []) {
          const card = el('article', '', 'lean-tpl-card');
          const head = el('div', '', 'lean-tpl-head');
          head.append(el('strong', tpl.title), el('span', tpl.category, 'kb-meta-tag'));
          const pre = document.createElement('pre');
          const code = document.createElement('code');
          const previewText = tpl.code.split('\n').slice(0, 7).join('\n');
          if (window.ShirosKBRender?.highlightPythonCode) {
            window.ShirosKBRender.highlightPythonCode(previewText, code);
          } else {
            code.textContent = previewText;
          }
          pre.append(code);
          const loadBtn = btn(ui('载入模板'), () => replaceScript(tpl.code, tpl.key + '.py'));
          card.append(head, pre, loadBtn);
          list.append(card);
        }
        outBody.append(list);
      }
    }

    function outOfDate(record) {
      if (record.result.env !== pyState.env || record.inputVersion !== pyState.inputVersion) return true;
      const part = record.fragment;
      if (!part) return pyState.code !== record.code;
      if (part.kind === 'selection') {
        if (pyState.code.slice(part.begin, part.end) !== record.code) return true;
        const lines = pyState.code.slice(0, part.begin).split('\n');
        return lines.length - 1 !== part.lineOffset || lines.at(-1).length !== part.columnOffset;
      }
      const current = cells[part.number - 1];
      if (!current || current.name !== part.name) return true;
      const start = part.kind === 'through' ? 0 : current.body;
      return pyState.code.slice(start, current.end) !== record.code ||
        (part.kind === 'cell' && current.line - (current.start === current.body ? 1 : 0) !== part.lineOffset);
    }

    function selectRun(record) {
      pyState.lastResult = record.result;
      pyState.activeRun = record;
      pyState.resultSource = record.code;
      pyState.fragment = record.fragment;
    }

    function updateRunStates() {
      for (const card of outBody.querySelectorAll('.py-run-card')) {
        const record = pyState.cellRuns[Number(card.dataset.index)];
        const expired = outOfDate(record);
        card.querySelector('.py-stale').hidden = !expired;
        const jump = card.querySelector('.py-jump-cell');
        if (jump) jump.disabled = expired;
      }
    }

    function showCellRuns() {
      const records = pyState.cellRuns;
      outBody.append(el('p', ui('用 # %% 给单元命名，Shift + Enter 单独运行，Ctrl + Shift + Enter 从头运行到此。'), 'kb-muted-note'));
      if (pyState.lastResult?.saved === false) outBody.append(el('p', ui('未保留本次记录。'), 'kb-muted-note'));
      if (!records.length) {
        outBody.append(el('p', ui('暂无运行历史。'), 'kb-muted-note'));
        return;
      }
      const actions = el('div', '', 'py-run-actions');
      actions.append(el('small', ui('当前脚本最近 {0} 次运行。切换脚本时清空。', records.length)),
        downloadButton(records.slice().reverse(), ui('导出记录')),
        btn(ui('清除单元记录'), () => {
          pyState.cellRuns = [];
          renderInfoBody();
        }, 'kb-text-btn'));
      outBody.append(actions);
      for (const [index, record] of records.entries()) {
        const res = record.result;
        const card = el('details', '', 'py-run-card');
        card.dataset.index = String(index);
        const head = el('summary');
        const label = el('strong', runLabel(record.fragment));
        const dot = el('i', '', 'kb-dot ' + (res.status === 'ok' ? 'kb-dot-verified' : 'kb-dot-failed'));
        const summary = [res.env, res.status, res.duration_ms != null && res.duration_ms + ' ms',
          new Date(record.at).toLocaleTimeString()].filter(Boolean).join(' · ');
        head.append(dot, label, el('span', ui('结果已过期'), 'py-stale'), el('small', summary));
        card.append(head);
        outBody.append(card);
        const expand = () => {
          if (!card.open || card.childElementCount > 1) return;
          const row = el('div', '', 'py-run-actions');
          const view = btn(ui('查看输出'), () => {
            selectRun(record);
            pyState.refreshView(true);
          }, 'kb-text-btn');
          view.disabled = Boolean(pyState.running);
          row.append(view);
          const part = record.fragment;
          if (part && part.kind !== 'selection') {
            const jump = btn(ui('定位单元'), () => jumpCell(part.number - 1), 'kb-text-btn py-jump-cell');
            jump.disabled = outOfDate(record);
            row.append(jump);
          }
          row.append(downloadButton([record], ui('本次报告')));
          card.append(row);
          if (part?.kind === 'through') {
            card.append(el('small', ui('单元 {0}–{1} · 合并输出', 1, part.number), 'kb-muted-note'));
          }
          const source = el('details', '', 'py-run-source');
          source.append(el('summary', ui('运行源码')), el('pre', record.code, 'py-console-out'));
          card.append(source);
          if (res.truncated?.length) card.append(el('small', ui('已达到输出上限，内容有截断。'), 'kb-muted-note'));
          if (res.error) card.append(el('pre', [res.error.type, res.error.message].filter(Boolean).join(' · '), 'py-console-out is-err'));
          for (const rich of res.rich_outputs || []) card.append(renderRichItem(rich));
          if (res.images?.length) card.append(figureGallery(res.images));
          if (res.stdout) card.append(el('pre', res.stdout, 'py-console-out'));
          if (res.stderr) card.append(el('pre', res.stderr, 'py-console-out is-err'));
        };
        card.ontoggle = expand;
        if (index === 0) { card.open = true; expand(); }
      }
      updateRunStates();
    }

    function fragmentForSelection(through) {
      const src = editor.value;
      const cell = currentCell();
      const selected = !through && editor.selectionStart !== editor.selectionEnd;
      const a = through ? 0 : selected ? editor.selectionStart : cell.body;
      const b = selected ? editor.selectionEnd : cell.end;
      const prefix = src.slice(0, a).split('\n');
      return {
        kind: through ? 'through' : selected ? 'selection' : 'cell',
        number: cell.number, name: cell.name, begin: a, end: b, code: src.slice(a, b),
        lineOffset: prefix.length - 1,
        columnOffset: prefix.at(-1).length,
        displayColumn: Array.from(prefix.at(-1)).length,
        lastLine: src.slice(0, b).replace(/\n$/, '').split('\n').length,
      };
    }

    pyState.refreshView = (showOutput = false) => {
      if (!toolbar.isConnected) return;
      if (showOutput) activeInfoTab = pyState.infoTab = 'output';
      syncEnvStrip();
      syncResultState();
      renderInfoTabs();
      renderInfoBody();
    };

    async function executeRun(partial = false) {
      if (pyState.running || !envStatus(pyInfo, pyState.env).available || pyInfo?.can_run === false) return;
      const source = editor.value;
      const fragment = partial ? fragmentForSelection(partial === 'through') : null;
      const code = fragment ? fragment.code : source;
      if (!code.trim()) return notify(String(ui('请先输入代码。')));
      if (new TextEncoder().encode(code).length > 256 * 1024) {
        return notify(String(ui('代码超过 256 KiB，请选中片段运行。')));
      }
      if (partial === 'through' && !window.confirm(String(ui(
        '将在新进程中重新执行第 1 至 {0} 行，包括前面的所有操作。继续？', fragment.lastLine)))) return;
      const inputVersion = pyState.inputVersion;
      const params = {
        code, title: pyState.title || 'experiment.py',
        env: pyState.env, timeout_seconds: pyState.timeout, stdin: pyState.stdin || '',
        save_record: pyState.saveHistory, run_id: crypto.randomUUID(),
      };
      pyState.running = true;
      pyState.runId = params.run_id;
      pyState.runningEnv = params.env;
      pyState.refreshView(true);
      try {
        const res = await api('python/run', params);
        const entry = {result:res, title:params.title, code, fragment, inputVersion,
          at:res.created_at || new Date().toISOString()};
        if (params.save_record) {
          // Keep only a bounded in-memory index while this script is open. Large
          // plots can otherwise dominate the renderer even after revoking URLs.
          pyState.cellRuns.unshift(entry);
          let bytes = 0;
          pyState.cellRuns = pyState.cellRuns.slice(0, 12).filter((record, index) => {
            bytes += record.code.length + JSON.stringify(record.result).length;
            return !index || bytes <= 16 * 1024 * 1024;
          });
        }
        selectRun(entry);
      } catch (err) {
        notify(err.message);
        return;
      } finally {
        pyState.running = false;
        pyState.runId = null;
        pyState.refreshView(true);
      }
      if (params.save_record) {
        const last = pyState.lastResult;
        try {
          const latest = await api('python/runs', { limit: 25 });
          if (pyState.lastResult !== last || pyState.running) return;
          pyState.runs = latest.items || [];
          pyState.refreshTabs?.();
        } catch {
          notify(String(ui('运行已完成，未能刷新历史。')), 'info');
        }
      }
    }

    pyState.refreshTabs = () => {
      if (!toolbar.isConnected) return;
      renderInfoTabs();
      if (activeInfoTab === 'history') renderInfoBody();
    };
    split.append(edBox, outBox);
    container.replaceChildren(toolbar, envMetaStrip, split);
    syncHighlight();
    if (pyState.position) {
      editor.setSelectionRange(pyState.position[0], pyState.position[1]);
      editor.scrollTop = pyState.position[2];
      editor.scrollLeft = pyState.position[3];
    }
    updateCursorMeta();
    updateFileStatus();
    pyState.refreshView();
    viewportObserver?.disconnect();
    viewportObserver = new ResizeObserver(syncGutter);
    viewportObserver.observe(editor);
  }

  let viewportObserver;
  window.ShirosKBPython = {
    render, envStatus, revokeBlobs, disposePickers, base64ToBlobUrl, allowReplace, markOpened,
  };
})();
