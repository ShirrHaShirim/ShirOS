/* Built-in Lean 4 Formal Verification Workbench:
   Live syntax-highlighted code overlay, Unicode backslash input (\to -> →, \forall -> ∀, ...),
   symbol strip, error-marked gutter, 1-click KB entry loader, axiom audit,
   KB entry write-back, and tabbed Infoview. Pure DOM — zero innerHTML. */
(() => {
  'use strict';
  const I = window.ShirosI18n;
  const ui = I.message;

  I.register({
    '诊断与公理': 'Diagnostics & Axioms',
    '运行历史': 'Run History',
    '模板库': 'Templates',
    '写回学术条目': 'Save to Academic Entry',
    '已写回学术条目': 'Saved Lean code back to Academic entry',
    '从学术载入': 'Load Academic Entry',
    '选择学术条目': 'Select Academic Entry',
    '选择 Lean 工具链版本': 'Select Lean toolchain version',
    '刷新 Lean 环境': 'Refresh Lean environments',
    '默认工具链': 'Default toolchain',
    '写回知识条目': 'Save to Academic Entry',
    '已写回知识条目': 'Saved Lean code back to Academic entry',
    '从知识库载入': 'Load Academic Entry',
    '选择知识库条目': 'Select Academic Entry',
    '仅看含 Lean 源码条目': 'Only entries with Lean code',
    '载入条目': 'Load entry',
    '载入模板': 'Use template',
    '独立草稿': 'Scratch buffer',
    '绑定条目': 'Linked KB entry',
    '绑定文件': 'Linked file',
    '解绑': 'Detach',
    '输入 \\to、\\forall、\\la 后按 Tab 转换为符号。选中多行按 Tab 缩进，Shift + Tab 反缩进。先按 Esc 再按 Tab 离开编辑器': 'Type \\to, \\forall, \\la + Tab for symbols. Tab/Shift+Tab indent lines. Escape then Tab exits.',
    '\\to → · \\forall ∀ · Tab 转符号 · Esc 后 Tab 离开': '\\to → · \\forall ∀ · Tab converts · Esc then Tab exits',
    '默认环境': 'Default environment',
    '工具链未就绪': 'Toolchain unavailable',
    '选择 Lean 工程环境': 'Select Lean workspace',
    '独立文件使用默认 Lean；不包含 Mathlib 等工程依赖。': 'Standalone files use the default Lean, without project dependencies such as Mathlib.',
    '工程按 lean-toolchain 使用指定版本；依赖须先完成 Lake 构建，运行验证不会自动构建工程。': 'Projects use the version pinned by lean-toolchain. Build dependencies with Lake first; verification does not build the project.',
    '载入文件只载入源码，不会自动切换工程环境。': 'Loading a file loads source only; it does not switch the workspace.',
  });

  function workspaceStatus(info, workspace = 'standalone', toolchain = '') {
    if (workspace === 'standalone' && toolchain) {
      const tc = (info?.toolchains || []).find(t => t.id === toolchain || t.version === toolchain);
      const ver = tc?.version || String(toolchain).match(/v?([0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?)/i)?.[1];
      if (tc) {
        return {
          available: Boolean(tc.available),
          label: `Lean ${tc.version}`,
          title: `${tc.id} (standalone)`,
          built: true,
          has_mathlib: false,
        };
      }
      return {
        available: false,
        label: `${ui('工具链未就绪')} · ${ver || toolchain}`,
        title: `${ui('工具链未就绪')} · ${toolchain}`,
        built: false,
        has_mathlib: false,
      };
    }
    const detail = info?.workspace_details?.[workspace]
      || (workspace === 'standalone' ? info : null);
    const version = String(detail?.toolchain || '').match(/version\s+([0-9.]+)/i)?.[1];
    const required = detail?.required_toolchain || '';
    return {
      available: Boolean(detail?.available),
      label: version ? `Lean ${version}` : `${ui('工具链未就绪')}${required ? ' · ' + required : ''}`,
      title: detail?.message || detail?.toolchain || required || ui('工具链未就绪'),
      built: detail?.built !== false,
      has_mathlib: Boolean(detail?.has_mathlib),
    };
  }

  const UNICODE_ABBREV = {
    to: '→', r: '→', rightarrow: '→', maps: '↦', mapsto: '↦',
    l: '←', leftarrow: '←', lr: '↔', iff: '↔', Leftrightarrow: '⇔', Rightarrow: '⇒',
    forall: '∀', all: '∀', exists: '∃', ex: '∃',
    lam: 'λ', fun: 'λ',
    la: '⟨', '<': '⟨', langle: '⟨', ra: '⟩', '>': '⟩', rangle: '⟩',
    in: '∈', notin: '∉', sub: '⊆', subseteq: '⊆', ssub: '⊂', subset: '⊂',
    sup: '⊇', supseteq: '⊇', cap: '∩', inter: '∩', cup: '∪', union: '∪', empty: '∅', emptyset: '∅',
    ne: '≠', neq: '≠', le: '≤', ge: '≥', approx: '≈', equiv: '≡', cong: '≅', iso: '≅', sim: '∼',
    and: '∧', wedge: '∧', or: '∨', vee: '∨', not: '¬', neg: '¬', top: '⊤', bot: '⊥',
    vdash: '⊢', models: '⊨',
    circ: '∘', o: '∘', comp: '∘', times: '×', x: '×', cdot: '·', '.': '·',
    oplus: '⊕', otimes: '⊗', pm: '±', infty: '∞', sum: '∑', prod: '∏',
    N: 'ℕ', nat: 'ℕ', Z: 'ℤ', int: 'ℤ', Q: 'ℚ', rat: 'ℚ', R: 'ℝ', real: 'ℝ', C: 'ℂ', complex: 'ℂ',
    alpha: 'α', a: 'α', beta: 'β', b: 'β', gamma: 'γ', g: 'γ', delta: 'δ', d: 'δ',
    eps: 'ε', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ',
    lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ',
    phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
    '_0': '₀', '_1': '₁', '_2': '₂', '_3': '₃', '_4': '₄', '_5': '₅', '_6': '₆', '_7': '₇', '_8': '₈', '_9': '₉',
    '^0': '⁰', '^1': '¹', '^2': '²', '^3': '³', '^4': '⁴', '^5': '⁵', '^6': '⁶', '^7': '⁷', '^8': '⁸', '^9': '⁹',
    '^-1': '⁻¹', qed: '∎',
  };

  const QUICK_SYMBOLS = [
    ['→', '\\to'], ['∀', '\\forall'], ['∃', '\\exists'], ['↔', '\\iff'],
    ['⟨', '\\la'], ['⟩', '\\ra'], ['λ', '\\lam'], ['∘', '\\circ'],
    ['×', '\\times'], ['∈', '\\in'], ['⊆', '\\sub'], ['≠', '\\ne'],
    ['≤', '\\le'], ['∧', '\\and'], ['∨', '\\or'], ['¬', '\\not'],
    ['⊢', '\\vdash'], ['≅', '\\cong'], ['ℕ', '\\N'], ['ℤ', '\\Z'], ['ℝ', '\\R'],
  ];

  const STANDARD_AXIOMS = new Set(['propext', 'Classical.choice', 'Quot.sound', 'sorryAx']);

  function matchBackslashToken(text, cursor) {
    const before = text.slice(Math.max(0, cursor - 20), cursor);
    const m = before.match(/\\([A-Za-z0-9_^<>.-]{1,16})$/);
    if (!m) return null;
    const key = m[1];
    const exact = UNICODE_ABBREV[key] || null;
    const suggestions = Object.entries(UNICODE_ABBREV)
      .filter(([k]) => k.startsWith(key))
      .slice(0, 6);
    if (!exact && !suggestions.length) return null;
    return { start: cursor - m[0].length, end: cursor, key, exact, suggestions };
  }

  function insertAtCursor(editor, str, replaceStart = null, replaceEnd = null) {
    const start = replaceStart ?? editor.selectionStart;
    const end = replaceEnd ?? editor.selectionEnd;
    const original = editor.value;
    const expected = original.slice(0, start) + str + original.slice(end);
    if (expected === original) return true;
    const direction = editor.selectionDirection;
    editor.focus({preventScroll:true});
    editor.setSelectionRange(start, end, direction);
    // One native edit per action keeps Ctrl+Z / Ctrl+Y and the input event in sync.
    document.execCommand?.(str ? 'insertText' : 'delete', false, str);
    if (editor.value === expected) return true;
    // Never silently overwrite a document on a browser without this editing API.
    if (editor.value !== original) document.execCommand?.('undo');
    window.ShirosFeedback?.show('编辑器未能完成插入，请重试。', editor.parentElement, 'error');
    return false;
  }

  function indentSelection(editor, outdent) {
    const source = editor.value, start = editor.selectionStart, end = editor.selectionEnd;
    const direction = editor.selectionDirection;
    const first = source.slice(0, start).lastIndexOf('\n') + 1;
    // A selection ending at column zero excludes the next line.
    const endsAtBreak = end > start && source[end - 1] === '\n';
    const next = source.indexOf('\n', endsAtBreak ? end - 1 : end);
    const last = next < 0 ? source.length : next;
    const old = source.slice(first, last);
    const replacement = old.split('\n').map(line =>
      outdent ? line.replace(/^(?: {1,2}|\t)/, '') : '  ' + line
    ).join('\n');
    if (old === replacement || !insertAtCursor(editor, replacement, first, last)) return;
    if (start === end) {
      const pos = Math.max(first, start + replacement.length - old.length);
      editor.setSelectionRange(pos, pos);
    } else {
      editor.setSelectionRange(first, first + replacement.length + Number(endsAtBreak), direction);
    }
  }

  const activePickers = [];
  function disposePickers() {
    while (activePickers.length) {
      try { activePickers.pop().destroy(); } catch { /* ignore */ }
    }
  }

  const starterProjects = [
    {title:'空白文件', note:'从一个空白的 Lean 文件开始。', filename:'Main.lean', code:''},
    {title:'自定义公理体系', note:'声明对象、关系和公理，再推导一个依赖这些前提的定理。',
      filename:'Theory.lean', code:[
        'namespace Theory', '', 'axiom Point : Type', 'axiom rel : Point → Point → Prop',
        'axiom relSymm : ∀ x y, rel x y → rel y x', '',
        'theorem reverseRel {a b : Point} (h : rel a b) : rel b a := by',
        '  exact relSymm a b h', '', 'end Theory', '',
      ].join('\n')},
    {title:'逐步查看证明', note:'把光标放在 rw 或 exact 所在行，点查目标，比较改写前后的假设与结论。',
      filename:'Goals.lean', code:[
        '-- 点查目标，再选择查看行前目标。', '',
        'theorem transport (α : Type) (x y : α) (P : α → Prop)',
        '    (h : x = y) (hx : P x) : P y := by',
        '  rw [← h]', '  exact hx', '',
      ].join('\n')},
    {title:'定义与记号', note:'建立自己的数据结构、运算和中缀语法。',
      filename:'Syntax.lean', code:[
        'structure Counter where', '  value : Nat', '',
        'def combine (x y : Counter) : Counter := ⟨x.value + y.value⟩',
        'infixl:65 " ⊕ₙ " => combine', '',
        'theorem combineZero (x : Counter) : x ⊕ₙ ⟨0⟩ = x := by',
        '  cases x', '  rfl', '', '#eval (combine ⟨2⟩ ⟨3⟩).value', '',
      ].join('\n')},
    {title:'命令行程序', note:'编写 main，传入参数，查看实际输出和退出码。',
      filename:'Main.lean', code:[
        'def main (args : List String) : IO Unit := do',
        '  let name := args.headD "Lean"', '  IO.println s!"Hello, {name}!"', '',
      ].join('\n')},
    {title:'多文件工程', note:'在 Library.lean 定义函数，在 Main.lean 导入、证明并调用。',
      filename:'Demo.lean.json', entry:'Main',
      sources:{
        Library:'namespace Library\n\ndef twice (n : Nat) : Nat := n + n\n\nend Library\n',
        Main:'import Library\n\ntheorem exampleValue : Library.twice 21 = 42 := rfl\n\ndef main : IO Unit := do\n  IO.println (Library.twice 21)\n',
      }},
  ];

  const projectFormat = 'shiros.lean/1';
  const validModule = s => /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(s) &&
    !/^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(s);
  const byteLength = s => new TextEncoder().encode(s).byteLength;
  function checkProject({sources, entry, format}) {
    if (format !== projectFormat || !sources || typeof sources !== 'object' || Array.isArray(sources))
      throw Error('请选择 ShirOS 导出的 .lean.json 工程。');
    const names = Object.keys(sources);
    if (!names.includes(entry) || !names.every(validModule) || names.length > 24 ||
        new Set(names.map(s => s.toLowerCase())).size !== names.length ||
        !names.every(n => typeof sources[n] === 'string'))
      throw Error('请检查入口、模块名和源码。工程支持 1 至 24 个模块，名称不可重复。');
    if (byteLength(Object.values(sources).join('')) > 512 * 1024)
      throw Error('Lean 工程源码总量上限为 512 KiB。');
  }

  function markOpened(state, revision = null) {
    state.studio = null;
    state.research = null;
    state.dirty = false;
    state.kbRevision = revision;
    state.kbSource = state.kb_entry_id ? state.code : null;
    state.sourceId = (state.sourceId || 0) + 1;
    state.studioRuns = state.studioRuns || [];
    state.studioArgs = '';
  }
  function allowReplace(state) {
    if (state.verifying || state.saving) return false;
    return !state.dirty || confirm('当前源码尚未保存。放弃这些改动并继续？');
  }
  async function readSource(api, id) {
    const first = await api('files/read-version', {id, limit:65});
    if (typeof first.text !== 'string') throw Error('无法按文本读取此文件。');
    let page = first, source = page.text;
    while (page.truncated) {
      if (first.total_chars > 2_500_000 || !(page.next_offset > page.offset))
        throw Error('请检查文件大小或重新载入。');
      page = await api('files/read-version', {id, limit:65, offset:page.next_offset, revision:first.revision});
      if (page.revision !== first.revision || typeof page.text !== 'string') throw Error('文件版本已变化，请重新载入。');
      source += page.text;
    }
    if (first.total_chars != null && Array.from(source).length !== first.total_chars)
      throw Error('源码未完整读入，已保留当前编辑内容。');
    return {...first, text:source};
  }

  function download(name, text) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], {type:'text/plain;charset=utf-8'}));
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  }

  function render(container, ctx) {
    disposePickers();
    const {
      api, notify, dialog, field, fillOptions, el, btn,
      leanInfo, leanState, leanLabels, onEntryUpdated, onWorkspaceChanged, onRefreshLean,
    } = ctx;

    if (!leanState.sourceId) markOpened(leanState);
    leanState.disposeResearch?.();
    const studio = leanState.studio;
    container.classList.add('lean-studio');
    const busy = () => leanState.verifying || leanState.saving;
    function replaceSource({filename, code, sources, entry, toolchain, id=null, revision=null, result=null, dirty=false}) {
      if (sources) checkProject({sources, entry, format:projectFormat});
      if (!allowReplace(leanState)) return;
      Object.assign(leanState, {title:filename, code:sources ? sources[entry] : code,
        kb_entry_id:null, kb_entry_title:'', file_id:id, file_revision:revision, lastResult:result, infoTab:'diag'});
      markOpened(leanState);
      if (sources) {
        leanState.studio = {sources:{...sources}, entry, active:entry};
        leanState.workspace = 'standalone';
      }
      if (toolchain != null) leanState.toolchain = toolchain;
      leanState.dirty = dirty;
      render(container, ctx);
    }
    function openDocument(text, filename, id=null, revision=null) {
      if (/\.lean\.json$/i.test(filename)) {
        let data;
        try { data = JSON.parse(text); } catch { throw Error('工程文件格式不正确。'); }
        checkProject(data);
        const {sources, entry, toolchain} = data;
        if (toolchain && typeof toolchain !== 'string') throw Error('无法识别工具链。');
        replaceSource({filename, sources, entry, toolchain:toolchain || '', id, revision});
      } else {
        if (!/\.lean$/i.test(filename) || byteLength(text) > 512 * 1024)
          throw Error('仅支持不超过 512 KiB 的 .lean 文件。');
        replaceSource({filename, code:text, id, revision});
      }
    }
    function snapshot() {
      const ext = studio ? '.lean.json' : '.lean';
      const filename = (leanState.title || 'Main').trim();
      const value = {filename:filename.toLowerCase().endsWith(ext) ? filename : filename + ext, content:leanState.code};
      if (studio) {
        const data = {format:projectFormat, sources:studio.sources, entry:studio.entry, toolchain:leanState.toolchain || ''};
        checkProject(data);
        value.content = JSON.stringify(data, null, 2);
      }
      return value;
    }
    let activeInfoTab = leanState.infoTab || 'diag';

    // Top slim Lean toolbar
    const toolbar = el('div', '', 'lean-toolbar');
    const titleGroup = el('div', '', 'lean-toolbar-left');
    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'lean-title-input';
    titleInput.value = leanState.title || 'Proof.lean';
    titleInput.placeholder = 'Proof.lean';
    titleInput.setAttribute('aria-label', studio ? '工程文件名' : 'Lean 文件名');
    titleInput.maxLength = 240;
    const changeFlag = el('span', '', 'ls-changed');
    function dirty(value) {
      leanState.dirty = value;
      changeFlag.textContent = value ? '未保存' : leanState.file_revision ? 'v' + leanState.file_revision : '';
      changeFlag.hidden = !changeFlag.textContent;
    }
    dirty(leanState.dirty);
    titleInput.oninput = () => { leanState.title = titleInput.value; dirty(true); };

    const wsSel = document.createElement('select');
    wsSel.className = 'kb-inline-select';
    wsSel.setAttribute('aria-label', ui('选择 Lean 工程环境'));
    const workspaces = studio ? ['standalone'] : [...new Set([...(leanInfo?.workspaces || ['standalone']), leanState.workspace])];
    fillOptions(wsSel, workspaces.map(w => [w,
      `${w === 'standalone' ? ui('默认环境') : w} · ${workspaceStatus(leanInfo, w).label}`,
    ]), leanState.workspace);
    const tcSel = document.createElement('select');
    tcSel.className = 'kb-inline-select lean-tc-select';
    tcSel.setAttribute('aria-label', String(ui('选择 Lean 工具链版本')));
    const installedToolchains = leanInfo?.toolchains || [];
    if (installedToolchains.length > 1) {
      fillOptions(
        tcSel,
        [
          ['', `${ui('默认工具链')} (${workspaceStatus(leanInfo, 'standalone').label})`],
          ...installedToolchains.map(t => [t.id, `${t.label}${t.is_default ? ' · 默认' : ''}`]),
        ],
        leanState.toolchain || '',
      );
    }
    tcSel.onchange = () => {
      leanState.toolchain = tcSel.value;
      if (studio) dirty(true);
      leanState.lastResult = null;
      rebuildDiagMap(null);
      syncEditorViews();
      renderInfoBody();
      syncWorkspace();
    };

    const refreshEnvBtn = onRefreshLean
      ? btn('↻', async () => {
          refreshEnvBtn.disabled = true;
          try { await onRefreshLean(); } finally { refreshEnvBtn.disabled = false; }
        }, 'kb-icon-btn')
      : null;
    if (refreshEnvBtn) {
      refreshEnvBtn.title = String(ui('刷新 Lean 环境'));
      refreshEnvBtn.setAttribute('aria-label', String(ui('刷新 Lean 环境')));
    }

    const workspaceNote = el('p', '', 'kb-muted-note lean-workspace-note');
    let wsPicker = null;
    let tcPicker = null;
    function syncWorkspace() {
      if (![...wsSel.options].some(option => option.value === leanState.workspace)) {
        const option = document.createElement('option');
        option.value = leanState.workspace;
        option.textContent = `${leanState.workspace} · ${workspaceStatus(leanInfo, leanState.workspace).label}`;
        wsSel.append(option);
      }
      wsSel.value = leanState.workspace;
      const showTc = leanState.workspace === 'standalone' && installedToolchains.length > 1;
      tcSel.hidden = !showTc || Boolean(tcPicker);
      if (tcPicker) tcPicker.element.hidden = !showTc;
      if (showTc) tcSel.value = leanState.toolchain || '';
      const activeTc = leanState.workspace === 'standalone' ? (leanState.toolchain || '') : '';
      const current = workspaceStatus(leanInfo, leanState.workspace, activeTc);
      if (leanState.workspace === 'standalone') {
        workspaceNote.textContent = activeTc
          ? `独立文件 · 使用已切换工具链 ${current.label}（不包含 Mathlib 等工程依赖）。`
          : String(ui('独立文件使用默认 Lean；不包含 Mathlib 等工程依赖。'));
      } else {
        workspaceNote.textContent = String(ui('工程按 lean-toolchain 使用指定版本；依赖须先完成 Lake 构建，运行验证不会自动构建工程。'));
        if (current.available && current.built === false) {
          workspaceNote.textContent += '（当前工程目录尚未检测到 .lake/build 构建缓存）';
        }
      }
      if (!current.available) workspaceNote.textContent += ` ${current.title}`;
      const mayRun = current.available && leanInfo?.can_verify !== false;
      runBtn.disabled = busy() || !mayRun;
      programBtn.disabled = busy() || !mayRun || leanState.workspace !== 'standalone';
      programBtn.title = leanState.workspace === 'standalone' ? '在本机运行 main · Ctrl + Shift + Enter' : '运行程序需要切到默认环境';
      if (leanInfo?.can_verify === false) workspaceNote.textContent = '当前身份无 Lean 运行权限。';
      if (studio && mayRun) workspaceNote.textContent = '独立工程 · 以 import 引用模块。仅使用已安装的 Lean 标准库。';
      if (mayRun) workspaceNote.title = workspaceNote.textContent;
      stopBtn.hidden = !leanState.runId;
      saveFileBtn.disabled = busy();
      if (refreshEnvBtn) refreshEnvBtn.disabled = busy();
      for (const b of [...toolbar.querySelectorAll('button'), ...moduleBar.querySelectorAll('button')]) {
        if (![stopBtn, programBtn, runBtn].includes(b)) b.disabled = busy();
      }
      wsSel.disabled = leanState.verifying;
      tcSel.disabled = leanState.verifying;
      wsPicker?.sync();
      tcPicker?.sync();
      onWorkspaceChanged?.(leanState.workspace, activeTc);
    }
    wsSel.onchange = () => {
      leanState.workspace = wsSel.value;
      leanState.lastResult = null;
      rebuildDiagMap(null);
      syncEditorViews();
      renderInfoBody();
      syncWorkspace();
    };
    const environment = el('div', '', 'ls-env');
    environment.append(wsSel);
    titleGroup.append(titleInput, changeFlag);
    if (typeof window.ShirosReviewModePicker?.enhance === 'function') {
      wsPicker = window.ShirosReviewModePicker.enhance(wsSel, {
        minWidth: 190, maxHeight: 320, triggerClass: 'kb-picker-trigger', menuClass: 'toolbar-picker-menu',
      });
      activePickers.push(wsPicker);
    }
    if (installedToolchains.length > 1) {
      environment.append(tcSel);
      if (typeof window.ShirosReviewModePicker?.enhance === 'function') {
        tcPicker = window.ShirosReviewModePicker.enhance(tcSel, {
          minWidth: 180, maxHeight: 320, triggerClass: 'kb-picker-trigger', menuClass: 'toolbar-picker-menu',
        });
        activePickers.push(tcPicker);
      }
    }
    if (refreshEnvBtn) environment.append(refreshEnvBtn);
    environment.append(workspaceNote);

    const actionsGroup = el('div', '', 'lean-toolbar-right');
    const fresh = btn('新建', () => {
      const {d, body, footer} = dialog('新建 Lean');
      body.classList.add('ls-start');
      for (const item of starterProjects) {
        const b = btn('', () => {
          if (busy()) return;
          replaceSource({...item, dirty:!!item.code || !!item.sources});
          d.close();
        }, 'ls-starter');
        b.append(el('strong', item.title), el('span', item.note));
        body.append(b);
      }
      footer.append(btn('取消', () => d.close()));
      d.showModal();
    });
    actionsGroup.append(fresh);
    if (leanState.kb_entry_id) {
      const saveBackBtn = btn(ui('写回知识条目'), async () => {
        const detail = await api('kb/entry-detail', { id: leanState.kb_entry_id });
        if (leanState.kbRevision != null && detail.entry.revision !== leanState.kbRevision)
          throw Error('知识条目已有新修订，请先将当前内容另存到文件库再重新载入。');
        const code = leanState.code, id = leanState.kb_entry_id;
        const result = await api('kb/entry-save', {
          request_id: crypto.randomUUID(),
          id: leanState.kb_entry_id,
          revision: detail.entry.revision,
          lean_code: code,
          change_note: 'Updated Lean 4 proof from Workbench',
        });
        if (leanState.kb_entry_id !== id) return;
        leanState.kbSource = code;
        leanState.kbRevision = result.revision ?? result.entry?.revision ?? detail.entry.revision + 1;
        if (leanState.code === code) dirty(false);
        notify(ui('已写回知识条目'), 'success');
        if (onEntryUpdated) await onEntryUpdated(leanState.kb_entry_id);
      }, 'secondary-button');
      actionsGroup.append(saveBackBtn);
    }

    const loadKbBtn = btn(ui('从学术载入'), async () => {
      const allItems = ctx.getEntries ? await ctx.getEntries() : ctx.kbEntries;
      if (!allItems || !container.isConnected) return;
      if (!allItems.length) {
        notify('学术库中暂无条目。', 'info');
        return;
      }
      const hasLean = e => Boolean(e.has_lean_code) || (e.lean_status && e.lean_status !== 'none');
      const sorted = [...allItems].sort((a, b) => {
        const la = hasLean(a) ? 0 : 1;
        const lb = hasLean(b) ? 0 : 1;
        if (la !== lb) return la - lb;
        return String(a.code || a.title || '').localeCompare(String(b.code || b.title || ''), 'zh-CN');
      });
      const anyWithLean = sorted.some(hasLean);

      const { d, form, body, footer } = dialog(ui('选择学术条目'));
      const filterRow = el('label', '', 'lean-kb-filter-row');
      const onlyChk = document.createElement('input');
      onlyChk.type = 'checkbox';
      onlyChk.checked = anyWithLean;
      filterRow.append(onlyChk, el('span', ui('仅看含 Lean 源码条目')));
      body.append(filterRow);

      const sel = field(body, '知识条目', 'select');
      const populate = () => {
        const list = onlyChk.checked ? sorted.filter(hasLean) : sorted;
        const defaultId = leanState.kb_entry_id && list.some(e => e.id === leanState.kb_entry_id)
          ? leanState.kb_entry_id
          : (list[0]?.id || '');
        fillOptions(sel, list.map(e => {
          const badge = e.lean_status && e.lean_status !== 'none' ? ` · ${leanLabels[e.lean_status] || e.lean_status}` : '';
          return [e.id, `${e.code ? `[${e.code}] ` : ''}${e.title}${badge}`];
        }), defaultId);
      };
      onlyChk.onchange = populate;
      populate();

      const ok = el('button', ui('载入条目'), 'primary-button');
      ok.type = 'submit';
      footer.append(btn(ui('取消'), () => d.close()), ok);
      form.onsubmit = async ev => {
        ev.preventDefault();
        if (!sel.value) return;
        const detail = await api('kb/entry-detail', { id: sel.value });
        if (!allowReplace(leanState)) return;
        const entry = detail.entry;
        const safeName = (entry.code || entry.title || 'Proof')
          .replace(/[^A-Za-z0-9._-]+/g, '_')
          .replace(/^_+|_+$/g, '') || 'Proof';
        leanState.code = entry.lean_code || `-- ${entry.code ? entry.code + ' ' : ''}${entry.title}\n`;
        leanState.title = safeName.toLowerCase().endsWith('.lean') ? safeName : `${safeName}.lean`;
        leanState.kb_entry_id = entry.id;
        leanState.kb_entry_title = entry.title || '';
        leanState.workspace = detail.project?.lean_workspace || 'standalone';
        leanState.file_id = null;
        leanState.file_revision = null;
        leanState.lastResult = null;
        markOpened(leanState, entry.revision);
        leanState.infoTab = 'diag';
        d.close();
        render(container, ctx);
      };
      d.showModal();
    });

    const loadFileBtn = btn('打开', async () => {
      const {d, form, body, footer} = dialog('打开 Lean 源码或工程');
      const query = field(body, '在文件库中查找', 'search');
      query.placeholder = '输入文件名';
      const sel = field(body, '文件库', 'select');
      const local = field(body, '从本机导入 .lean 或 .lean.json', 'file');
      local.accept = '.lean,.json';
      local.multiple = true;
      body.append(el('p','可同时选择多个 .lean 文件组成工程，入口优先选择 Main.lean。导入时不会执行源码。','kb-muted-note'));
      const note = el('p', '', 'kb-muted-note');
      note.setAttribute('role', 'status');
      body.append(note);
      let items = [], seq = 0, delay;
      async function search() {
        const request = ++seq;
        try {
          const found = await api('kb/search-link-targets', {target_kind:'file', query:query.value.trim() || '.lean', limit:30});
          if (request !== seq) return;
          items = (found.items || []).filter(i => /\.lean(?:\.json)?$/i.test(i.title));
          fillOptions(sel, items.map(f => [f.id, f.title]), items[0]?.id || '');
          note.textContent = items.length ? '' : '没有找到匹配的源文件，可以从本机导入。';
        } catch (e) { note.textContent = e.message; }
      }
      query.oninput = () => {
        ++seq;
        sel.replaceChildren();
        clearTimeout(delay);
        delay = setTimeout(search, 280);
      };
      local.onchange = () => { sel.disabled = query.disabled = !!local.files.length; };
      const ok = el('button', '打开', 'primary-button');
      ok.type = 'submit';
      footer.append(btn('取消', () => d.close()), ok);
      form.onsubmit = async ev => {
        ev.preventDefault();
        ok.disabled = true;
        try {
          if (local.files.length) {
            const files = [...local.files];
            if (files.length > 24 || files.reduce((sum, f) => sum + f.size, 0) > 2500000)
              throw Error('最多载入 24 个模块，源码总量不能超过 512 KiB。');
            const texts = await Promise.all(files.map(async f => new TextDecoder('utf-8', {fatal:true}).decode(await f.arrayBuffer())));
            if (!d.open) return;
            if (files.length === 1) openDocument(texts[0], files[0].name);
            else {
              const names = files.map(f => f.name.replace(/\.lean$/i, ''));
              if (!files.every(f => /\.lean$/i.test(f.name)) || new Set(names).size !== names.length)
                throw Error('请选择不同文件名的 .lean 文件。');
              const sources = Object.fromEntries(names.map((name,i) => [name,texts[i]]));
              replaceSource({filename:'Project.lean.json', sources, entry:names.includes('Main')?'Main':names[0], dirty:true});
            }
          } else {
            const id = sel.value;
            if (!id) throw Error('请选择一个文件。');
            const read = await readSource(api, id);
            if (!d.open) return;
            openDocument(read.text, read.filename || items.find(i => i.id === id)?.title, id, read.revision);
          }
          d.close();
        } catch (e) { note.textContent = e.message; }
        finally { ok.disabled = false; }
      };
      d.addEventListener('close', () => { ++seq; clearTimeout(delay); }, {once:true});
      d.showModal();
      await search();
    });

    async function save() {
      if (busy()) return;
      const file = snapshot(), sourceId = leanState.sourceId;
      const updating = !!(leanState.file_id && leanState.file_revision);
      if (updating) Object.assign(file, {id:leanState.file_id, expected_revision:leanState.file_revision});
      leanState.saving = true;
      syncWorkspace();
      try {
        const res = await api(updating ? 'files/save-text' : 'files/create-text', {...file, summary:'Lean 工作台'});
        if (leanState.sourceId !== sourceId) return;
        leanState.file_id = res.id || file.id;
        leanState.file_revision = res.revision;
        const current = snapshot();
        if (file.filename === current.filename && file.content === current.content) {
          titleInput.value = leanState.title = res.filename || file.filename;
          dirty(false);
        }
        notify('已保存到文件库 · ' + res.filename + ' · v' + res.revision, 'success');
      } finally {
        leanState.saving = false;
        syncWorkspace();
      }
    }

    const saveFileBtn = btn('保存', save);
    saveFileBtn.title = '保存到文件库 · Ctrl + S';
    const exportBtn = btn('导出', () => {
      const {filename, content} = snapshot();
      download(filename, content);
    });
    exportBtn.title = studio ? '导出可重新载入的 .lean.json 工程' : '下载 .lean 源文件';
    const runBtn = btn('验证', () => executeVerify(), 'primary-button');
    runBtn.setAttribute('aria-label','▶ 运行验证 (Ctrl+Enter)');
    runBtn.title = '编译并审计公理 · Ctrl + Enter';
    const programBtn = btn('运行 main', runProgramDialog, 'secondary-button');
    const stopBtn = btn('停止', async () => {
      if (leanState.runId) await api('lean/studio-stop', {run_id:leanState.runId});
    });
    actionsGroup.append(loadFileBtn, loadKbBtn, saveFileBtn, exportBtn, runBtn, programBtn, stopBtn);
    if (window.ShirCode) actionsGroup.prepend(btn('ShirCode', () => {
      const diagnostics=(leanState.lastResult?.diagnostics||[]).slice(0,20).map(d=>
        [d.module, d.line && '行 '+d.line, d.message].filter(Boolean).join(' · ')).join('\n');
      window.ShirCode.open({language:'lean', editor, title:studio ? studio.active+'.lean' : leanState.title,
        diagnostics, busy, toolchain:leanState.toolchain,
        project:studio ? {active:studio.active,entry:studio.entry,sources:{...studio.sources}} : null});
    }, 'secondary-button sc-trigger'));
    toolbar.append(titleGroup, actionsGroup);

    const moduleBar = el('div', '', 'ls-modules');
    function switchModule(name, line) {
      if (busy() || !studio || !Object.hasOwn(studio.sources, name)) return;
      studio.active = name;
      leanState.code = studio.sources[name];
      render(container, ctx);
      if (line) {
        const target = container.querySelector('.lean-code-editor');
        focusLine(target, line);
      }
    }
    if (studio) {
      for (const name of Object.keys(studio.sources)) {
        const tab = btn(name + '.lean' + (name === studio.entry ? ' · 入口' : ''), () => switchModule(name), 'ls-module');
        tab.setAttribute('aria-pressed', String(studio.active === name));
        moduleBar.append(tab);
      }
      moduleBar.append(btn('＋ 模块', () => {
        const {d, form, body, footer} = dialog('添加模块');
        const name = field(body, '模块名');
        name.placeholder = 'Geometry';
        const note = el('p','例如 Geometry，对应文件 Geometry.lean。在其他模块开头写 import Geometry 即可使用。','kb-muted-note');
        body.append(note);
        const ok = el('button','添加','primary-button');
        ok.type = 'submit';
        footer.append(btn('取消', () => d.close()), ok);
        form.onsubmit = e => {
          e.preventDefault();
          const key = name.value.trim().replace(/\.lean$/i,'');
          if (Object.keys(studio.sources).length >= 24) { note.textContent = '最多添加 24 个模块。'; return; }
          if (!validModule(key) || Object.keys(studio.sources).some(n => n.toLowerCase() === key.toLowerCase())) {
            note.textContent = '名称以英文字母开头，支持数字、下划线，最多 64 个字符。请避免重复名称与系统保留名。';
            return;
          }
          studio.sources[key] = 'namespace ' + key + '\n\n\nend ' + key + '\n';
          dirty(true);
          leanState.lastResult = null;
          d.close();
          switchModule(key);
        };
        d.showModal();
      },'ls-module'));
      if (studio.active !== studio.entry) moduleBar.append(btn('设为入口', () => {
        studio.entry = studio.active;
        dirty(true);
        leanState.lastResult = null;
        render(container,ctx);
      },'ls-module'));
      moduleBar.append(btn('下载此文件', () => download(studio.active+'.lean',leanState.code), 'ls-module'));
      if (studio.active !== studio.entry) moduleBar.append(btn('移除模块', () => {
        if (!confirm('从当前工程移除 ' + studio.active + '.lean？保存后生效。')) return;
        delete studio.sources[studio.active];
        dirty(true);
        leanState.lastResult = null;
        switchModule(studio.entry);
      },'ls-module'));
    }

    // Main split workspace
    const split = el('div', '', 'lean-split');

    // Left: Editor pane with Symbol Strip + Error-marked Gutter + Syntax-Highlighted Overlay
    const edBox = el('div', '', 'lean-editor-box');

    const symBar = el('div', '', 'lean-symbol-bar');
    for (const [sym, abbrev] of QUICK_SYMBOLS) {
      const sb = document.createElement('button');
      sb.type = 'button';
      sb.className = 'lean-sym-btn';
      sb.textContent = sym;
      sb.title = `${sym}  (${abbrev})`;
      sb.onclick = () => {
        insertAtCursor(editor, sym);
      };
      symBar.append(sb);
    }

    const codeWrap = el('div', '', 'lean-code-wrap');
    const gutter = el('div', '', 'lean-line-numbers');
    const codeStack = el('div', '', 'lean-code-stack');
    const highlightPre = document.createElement('pre');
    highlightPre.className = 'lean-highlight-backdrop';
    highlightPre.setAttribute('aria-hidden', 'true');
    const highlightCode = document.createElement('code');
    highlightPre.append(highlightCode);

    const editor = document.createElement('textarea');
    editor.className = 'lean-code-editor';
    editor.setAttribute('aria-label','Lean 源码');
    editor.spellcheck = false;
    editor.setAttribute('wrap', 'off');
    editor.setAttribute('autocapitalize', 'off');
    editor.setAttribute('autocomplete', 'off');
    editor.value = leanState.code;

    const statusBar = el('div', '', 'lean-editor-status');
    const targetWrap = el('span', '', 'lean-target-wrap');
    const targetLabel = leanState.kb_entry_id
      ? `${ui('绑定条目')}${leanState.kb_entry_title ? ' · ' + leanState.kb_entry_title : ''}`
      : leanState.file_id ? ui('绑定文件') : ui('独立草稿');
    targetWrap.append(el('span', targetLabel, 'lean-target-tag'));
    if (leanState.kb_entry_id || leanState.file_id) {
      const detachBtn = el('button', ui('解绑'), 'lean-detach-btn');
      detachBtn.type = 'button';
      detachBtn.onclick = () => {
        leanState.kb_entry_id = null;
        leanState.kb_entry_title = '';
        leanState.file_id = null;
        leanState.file_revision = null;
        render(container, ctx);
      };
      targetWrap.append(detachBtn);
    }
    const shortUnicodeHint = ui('\\to → · \\forall ∀ · Tab 转符号 · Esc 后 Tab 离开');
    const fullUnicodeHint = ui('输入 \\to、\\forall、\\la 后按 Tab 转换为符号。选中多行按 Tab 缩进，Shift + Tab 反缩进。先按 Esc 再按 Tab 离开编辑器');
    const hintSlot = el('span', shortUnicodeHint, 'lean-unicode-hint');
    hintSlot.title = String(fullUnicodeHint);
    let escapeTab = false;
    let composing = false;
    const cursorSlot = el('span', 'Ln 1, Col 1', 'lean-cursor-pos');
    statusBar.append(targetWrap, hintSlot, cursorSlot);

    let diagByLine = new Map();
    function rebuildDiagMap(res) {
      diagByLine = new Map();
      for (const d of res?.diagnostics || []) {
        if (studio && d.module && studio.active !== d.module) continue;
        const line = Number(d.line) || 0;
        if (!line) continue;
        const prev = diagByLine.get(line);
        if (!prev || d.severity === 'error') diagByLine.set(line, d.severity);
      }
    }

    function syncHighlight() {
      const val = editor.value || '';
      const padded = val.endsWith('\n') ? `${val} ` : `${val}\n`;
      if (window.ShirosKBRender?.highlightLeanCode) {
        window.ShirosKBRender.highlightLeanCode(padded, highlightCode);
      } else {
        highlightCode.textContent = padded;
      }
      highlightPre.scrollTop = editor.scrollTop;
      highlightPre.scrollLeft = editor.scrollLeft;
    }

    function syncGutter() {
      const count = Math.max(1, editor.value.split('\n').length);
      const frag = document.createDocumentFragment();
      for (let i = 1; i <= count; i++) {
        const row = document.createElement('div');
        row.className = 'lean-gutter-line';
        const sev = diagByLine.get(i);
        if (sev) row.dataset.severity = sev;
        row.textContent = String(i);
        frag.append(row);
      }
      gutter.replaceChildren(frag);
      gutter.scrollTop = editor.scrollTop;
    }

    function syncEditorViews() {
      syncHighlight();
      syncGutter();
    }

    function updateCursorMeta() {
      research?.moved();
      const pos = editor.selectionStart || 0;
      const before = editor.value.slice(0, pos);
      const lines = before.split('\n');
      cursorSlot.textContent = `Ln ${lines.length}, Col ${lines[lines.length - 1].length + 1}`;
      const match = editor.selectionStart === editor.selectionEnd && matchBackslashToken(editor.value, pos);
      if (escapeTab) {
        hintSlot.textContent = '按 Tab 或 Shift + Tab 离开编辑器';
        hintSlot.dataset.active = 'true';
      } else if (match) {
        const preview = match.suggestions.map(([k, v]) => `\\${k}→${v}`).join('  ');
        hintSlot.textContent = match.exact
          ? `按 Tab 插入 ${match.exact}  (${preview})`
          : preview;
        hintSlot.dataset.active = 'true';
      } else {
        hintSlot.textContent = String(shortUnicodeHint);
        hintSlot.dataset.active = 'false';
      }
    }

    editor.oninput = () => {
      leanState.code = editor.value;
      if (studio) studio.sources[studio.active] = leanState.code;
      dirty(true);
      if (leanState.lastResult) {
        leanState.lastResult = null;
        rebuildDiagMap(null);
        if (activeInfoTab === 'diag') renderInfoBody();
      }
      if (research) research.edited();
      else if (activeInfoTab === 'outline') renderInfoBody();
      syncEditorViews();
      updateCursorMeta();
    };
    editor.onclick = editor.onselect = editor.onkeyup = updateCursorMeta;
    editor.addEventListener('compositionstart', () => { composing = true; escapeTab = false; });
    editor.addEventListener('compositionend', () => { composing = false; updateCursorMeta(); });
    editor.onblur = () => { escapeTab = composing = false; updateCursorMeta(); };
    editor.onscroll = () => {
      gutter.scrollTop = editor.scrollTop;
      highlightPre.scrollTop = editor.scrollTop;
      highlightPre.scrollLeft = editor.scrollLeft;
    };
    editor.onkeydown = ev => {
      if (composing || ev.isComposing || ev.keyCode === 229) return;
      if (research?.keydown(ev)) return;
      const plain = !ev.altKey && !ev.ctrlKey && !ev.metaKey;
      if (ev.key === 'Escape' && plain) {
        ev.preventDefault();
        ev.stopPropagation();
        escapeTab = true;
        updateCursorMeta();
        return;
      }
      if (escapeTab && ev.key === 'Tab' && plain) {
        escapeTab = false;
        return; // Default browser focus navigation, including Shift+Tab.
      }
      if (ev.key !== 'Shift') escapeTab = false;
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
        ev.preventDefault();
        save().catch(e => notify(e.message));
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
        ev.preventDefault();
        if (ev.shiftKey) { if (!programBtn.disabled) runProgramDialog(); }
        else executeVerify();
        return;
      }
      if (ev.key !== 'Tab' || !plain) return;
      ev.preventDefault();
      if (ev.shiftKey || editor.selectionStart !== editor.selectionEnd) {
        indentSelection(editor, ev.shiftKey);
      } else {
        const match = matchBackslashToken(editor.value, editor.selectionStart);
        if (match?.exact) insertAtCursor(editor, match.exact, match.start, match.end);
        else insertAtCursor(editor, '  ');
      }
      updateCursorMeta();
    };

    codeStack.append(highlightPre, editor);
    codeWrap.append(gutter, codeStack);
    edBox.append(symBar, codeWrap, statusBar);

    // Right: Tabbed Infoview (Diagnostics & Axioms | History | Templates)
    const outBox = el('div', '', 'lean-output-box');
    const infoTabs = el('div', '', 'lean-info-tabs');
    infoTabs.setAttribute('role', 'tablist');
    const outBody = el('div', '', 'lean-output-body');
    outBox.append(infoTabs, outBody);

    function focusLine(target, lineNo) {
      const lines = target.value.split('\n');
      let pos = 0;
      for (let i = 0; i < Math.min(lines.length, Math.max(0, lineNo - 1)); i++) pos += lines[i].length + 1;
      target.focus();
      target.setSelectionRange(pos, pos + (lines[lineNo - 1]?.length || 0));
      const approxY = Math.max(0, (lineNo - 4) * (parseFloat(getComputedStyle(target).lineHeight) || 22));
      target.scrollTop = approxY;
      target.dispatchEvent(new Event('scroll'));
      target.dispatchEvent(new Event('click'));
    }

    const research = window.ShirosLeanResearch?.create({
      ctx, editor, out:outBody, busy, insert:insertDialog,
      show() {
        leanState.infoTab = activeInfoTab = 'outline';
        renderInfoTabs();
        renderInfoBody();
      },
      jump(file, line) {
        if (studio && studio.active !== file) switchModule(file, line);
        else focusLine(editor, line);
      },
    });
    leanState.disposeResearch = research?.stop;
    if (research) {
      editor.setAttribute('aria-keyshortcuts', 'F12 Control+Shift+O Control+Shift+G');
      const goals = btn('查目标', research.goals, 'ls-module');
      goals.title = '查看策略执行前的上下文和目标 · Ctrl + Shift + G';
      symBar.prepend(goals);
    }

    function renderInfoTabs() {
      infoTabs.replaceChildren();
      const tabDefs = [
        ['diag', ui('诊断与公理')],
        ['outline', '大纲'],
        ['history', ui('运行历史')],
        ['templates', ui('模板库')],
      ];
      for (const [key, label] of tabDefs) {
        const t = el('button', label, 'lean-info-tab');
        if (key === 'outline' && research)
          t.title = '工程内符号、导入依赖、证明缺口、行前目标和知识卡 · Ctrl + Shift + O';
        t.type = 'button';
        t.setAttribute('role', 'tab');
        t.setAttribute('aria-selected', String(activeInfoTab === key));
        t.onclick = () => {
          activeInfoTab = key;
          leanState.infoTab = key;
          renderInfoTabs();
          renderInfoBody();
        };
        infoTabs.append(t);
      }
    }

    function renderInfoBody() {
      research?.stop();
      outBody.replaceChildren();
      if (activeInfoTab === 'diag') {
        const res = leanState.lastResult;
        if (leanState.verifying) {
          const notice = el('p', leanState.runningMain ? '正在编译并运行入口程序…' : '正在编译并审计公理…', 'ls-progress');
          notice.setAttribute('role', 'status');
          outBody.append(notice);
          return;
        }
        if (!res) {
          const empty = el('div', '', 'ls-empty');
          empty.append(
            el('strong', leanState.dirty ? '当前改动尚未验证' : '从这里开始'),
            el('p', 'Ctrl + Enter 检查源码和公理依赖。#eval 的结果会显示在这里。'),
            el('p', '运行 main 会在本机执行程序。请只打开并运行你信任的源码。'),
            btn('插入声明', insertDialog),
            btn('新建文件或工程', () => fresh.click()),
          );
          outBody.append(empty);
          return;
        }
        const statusText = {
          verified: res.has_custom_axioms ? '编译通过 · 依赖自定义公理' :
            res.audit_missing?.length ? '编译通过 · 审计不完整' : '编译通过',
          ran: '程序执行完成',
          stopped: '运行已停止',
          output_limit: '输出达到上限，已停止',
          sorry: ui('含未完成 sorry 占位'),
          failed: res.action === 'run' ? '编译或执行失败' : ui('验证失败（存在错误）'),
          timeout: ui('验证超时'),
          rejected: ui('沙箱安全拦截'),
          unavailable: ui('Lean 4 工具链未就绪'),
        }[res.status] || res.status;

        const banner = el('div', '', 'lean-status-banner');
        banner.dataset.status = res.status;
        banner.setAttribute('role','status');
        if (res.has_custom_axioms || res.audit_missing?.length) banner.classList.add('ls-caution');
        const actualVersion = String(res.toolchain || '').match(/version\s+([0-9.]+)/i)?.[1];
        const executionMeta = el('small', `${res.duration_ms ?? 0} ms · ${res.workspace || 'standalone'}${actualVersion ? ' · Lean ' + actualVersion : ''}`);
        executionMeta.title = res.toolchain || '';
        banner.append(
          el('strong', statusText),
          executionMeta,
        );
        outBody.append(banner);

        if (res.modules?.length) outBody.append(el('small', '已编译 · ' + res.modules.map(m => m+'.lean').join(' → '), 'ls-build'));
        if (res.action === 'run' && (res.status === 'ran' || res.stdout || res.stderr || res.modules?.includes(res.entry))) {
          const output = el('section', '', 'lean-info-section');
          output.append(el('h4','程序输出' + (res.exit_code != null ? ' · 退出码 ' + res.exit_code : '')));
          if (res.stdout || !res.stderr) output.append(el('pre', res.stdout || '无标准输出', 'ls-output'));
          if (res.stderr) output.append(el('pre', res.stderr, 'ls-output ls-error'));
          outBody.append(output);
        }
        if (res.has_custom_axioms) outBody.append(el('p','结论依赖下列自定义公理。编译通过不代表这些公理相容。','ls-caution'));
        if (res.audit_missing?.length) outBody.append(el('p', '以下声明未能读出依赖 · '+res.audit_missing.join('，'), 'ls-caution'));
        const axEntries = Object.entries(res.axioms || {});
        if (axEntries.length) {
          const sec = el('section', '', 'lean-info-section');
          sec.append(el('h4', ui('公理审计')));
          for (const [thm, axList] of axEntries) {
            const row = el('div', '', 'lean-axiom-row');
            const hasCustom = axList.some(a => !STANDARD_AXIOMS.has(a));
            const hasSorryAx = axList.includes('sorryAx');
            const tone = hasSorryAx || hasCustom ? 'warn' : 'ok';
            const badge = el('span', !axList.length ? String(ui('不含任何公理')) : axList.join(', '), `kb-status-tag kb-tone-${tone}`);
            row.append(el('code', thm), badge);
            sec.append(row);
          }
          outBody.append(sec);
        }

        const diagSec = el('section', '', 'lean-info-section');
        diagSec.append(el('h4', `${ui('诊断信息')} (${(res.diagnostics || []).length})`));
        if (!res.diagnostics?.length) {
          diagSec.append(el('p', ui('无诊断问题。'), 'kb-muted-note'));
        } else {
          for (const d of res.diagnostics) {
            const item = el('button', '', 'lean-diag-item');
            item.type = 'button';
            item.dataset.severity = d.severity;
            item.append(
              el('strong', (d.module ? d.module + '.lean · ' : '') + ({information:'输出', error:'错误', warning:'警告'}[d.severity] || d.severity) +
                ' · ' + d.line + ':' + (Number(d.column || 0) + 1)),
              el('pre', d.message),
            );
            item.onclick = () => {
              if (studio && d.module && studio.active !== d.module) switchModule(d.module, d.line);
              else focusLine(editor, d.line);
            };
            diagSec.append(item);
          }
        }
        outBody.append(diagSec);
      } else if (activeInfoTab === 'outline') {
        if (research) return research.draw();
        const nav = el('div','','ls-outline');
        nav.append(btn('插入声明', insertDialog));
        const lines = editor.value.split('\n');
        let count = 0;
        lines.forEach((line,i) => {
          const m = line.match(/^\s*(?:(?:private|protected|noncomputable|partial)\s+)*(namespace|section|structure|inductive|class|axiom|theorem|lemma|def|abbrev|instance|opaque|example|notation|macro|syntax)\b\s*([^\s(:{]+)?/);
          if (!m) return;
          count++;
          const b = btn('', () => focusLine(editor, i+1), 'ls-symbol');
          b.append(el('small',m[1]),el('code',m[2] || '…'),el('small',String(i+1)));
          nav.append(b);
        });
        if (!count) nav.append(el('p','本文件还没有可定位的声明。','kb-muted-note'));
        outBody.append(nav);
      } else if (activeInfoTab === 'history') {
        for (const item of leanState.studioRuns || []) {
          const row = btn('', () => {
            replaceSource({...item, dirty:true});
          }, 'lean-history-row');
          row.append(el('strong',item.filename),el('small', (item.result.action === 'run' ? 'main' : '工程验证') + ' · ' + item.result.status + ' · 本次会话 ' + item.time));
          outBody.append(row);
        }
        if (!leanState.runs?.length && !leanState.studioRuns?.length) {
          outBody.append(el('p', '暂无验证历史。', 'kb-muted-note'));
          return;
        }
        const list = el('div', '', 'lean-history-list');
        for (const run of leanState.runs || []) {
          const row = el('button', '', 'lean-history-row');
          row.type = 'button';
          const top = el('div', '', 'lean-history-top');
          const dot = el('i', '', `kb-dot kb-dot-${run.status}`);
          top.append(dot, el('strong', run.title || 'Untitled.lean'), el('small', `${run.duration_ms} ms`));
          const sub = el('div', '', 'lean-history-sub');
          sub.append(
            el('span', leanLabels[run.status] || run.status),
            el('span', `${run.client} · ${new Date(run.created_at).toLocaleString()}`),
          );
          row.append(top, sub);
          row.onclick = async () => {
            const full = await api('lean/runs', { id: run.id });
            if (!allowReplace(leanState)) return;
            Object.assign(leanState, {
              code:full.code, title:full.title, file_id:null, file_revision:null, kb_entry_id:null, kb_entry_title:'',
              workspace:full.workspace || 'standalone', lastResult:full, infoTab:'diag',
              toolchain:installedToolchains.find(tc => full.toolchain?.includes('version '+tc.version+','))?.id || '',
            });
            markOpened(leanState);
            dirty(true);
            render(container,ctx);
          };
          list.append(row);
        }
        outBody.append(list);
      } else {
        const list = el('div', '', 'lean-tpl-list');
        for (const tpl of leanInfo?.templates || []) {
          const card = el('article', '', 'lean-tpl-card');
          const head = el('div', '', 'lean-tpl-head');
          head.append(el('strong', tpl.title), el('span', tpl.category, 'kb-meta-tag'));
          const pre = document.createElement('pre');
          const code = document.createElement('code');
          const previewText = tpl.code.split('\n').slice(0, 7).join('\n');
          if (window.ShirosKBRender?.highlightLeanCode) {
            window.ShirosKBRender.highlightLeanCode(previewText, code);
          } else {
            code.textContent = previewText;
          }
          pre.append(code);
          const loadBtn = btn(ui('载入模板'), () => {
            if (!allowReplace(leanState)) return;
            Object.assign(leanState, {
              code:tpl.code, title:tpl.key+'.lean', file_id:null, file_revision:null, kb_entry_id:null, kb_entry_title:'',
              workspace:'standalone', lastResult:null, infoTab:'diag',
            });
            markOpened(leanState);
            dirty(true);
            render(container,ctx);
          }, 'secondary-button');
          card.append(head, pre, loadBtn);
          list.append(card);
        }
        outBody.append(list);
      }
    }

    function insertDialog() {
      if (busy()) return;
      const {d, form, body, footer} = dialog('插入声明');
      const kind = field(body,'声明','select');
      const examples = {
        axiom:['公理','relSymm','∀ x y : Nat, x = y → y = x',''],
        def:['定义','twice','Nat → Nat','fun x => x + x'],
        theorem:['定理','demo','∀ x : Nat, x = x','by\n  intro x\n  rfl'],
        inductive:['归纳类型','Direction','Type','| left\n| right'],
        structure:['结构','Point','','x : Nat\ny : Nat'],
        '#eval':['求值','','','(List.range 5).reverse'],
        '#check':['查看类型','','','Nat.add'],
      };
      fillOptions(kind, Object.entries(examples).map(([k,a]) => [k,a[0]+' · '+k]),'axiom');
      const ident = field(body,'名称');
      const type = field(body,'类型或命题','textarea');
      const value = field(body,'内容','textarea');
      const note = el('p','', 'kb-muted-note');
      const preview = el('pre','','ls-output');
      body.append(note,preview);
      function buildDeclaration() {
        const k = kind.value, name = ident.value.trim(), ty = type.value.trim(), content = value.value.trim();
        if (k.startsWith('#')) return k + ' ' + content;
        let decl = k+' '+name+(ty?' : '+ty:'');
        if (k === 'structure' || k === 'inductive') return decl+' where\n  '+content.replaceAll('\n','\n  ');
        return k === 'axiom' ? decl : decl+' := '+content;
      }
      function syncForm() {
        const k = kind.value;
        [,ident.value,type.value,value.value] = examples[k];
        ident.parentElement.hidden = type.parentElement.hidden = k.startsWith('#');
        value.parentElement.hidden = k === 'axiom';
        note.textContent = k === 'axiom' ? '公理作为假设引入。验证时可查看定理实际依赖哪些公理。' : '将在光标所在位置插入，可继续编辑。';
        preview.textContent = buildDeclaration();
      }
      kind.onchange = syncForm;
      for (const input of [ident,type,value]) input.oninput = () => { preview.textContent = buildDeclaration(); };
      syncForm();
      const ok = el('button','插入源码','primary-button');
      ok.type = 'submit';
      footer.append(btn('取消', () => d.close()),ok);
      form.onsubmit = e => {
        e.preventDefault();
        if ((!kind.value.startsWith('#') && !ident.value.trim()) ||
            (kind.value === 'axiom' && !type.value.trim()) || (kind.value !== 'axiom' && !value.value.trim())) {
          note.textContent = '请先补齐声明内容。';
          return;
        }
        const before = editor.value.slice(0,editor.selectionStart);
        d.close();
        insertAtCursor(editor, (before && !before.endsWith('\n')?'\n':'') + buildDeclaration()+'\n');
        editor.focus();
      };
      d.showModal();
    }

    function runProgramDialog() {
      if (programBtn.disabled || busy()) return;
      const {d, form, body, footer} = dialog('在本机运行 Lean 程序');
      const name = studio ? studio.entry + '.lean' : leanState.title;
      body.append(el('strong','入口 · ' + name),el('p',
        '将使用当前用户权限在临时目录编译并执行 main。Lean 可以在编译时执行代码。仅运行你信任的源码和模块。',
        'ls-caution'));
      const args = field(body,'命令行参数（每行一个，可留空）','textarea');
      args.value = leanState.studioArgs || '';
      args.placeholder = 'Shir';
      const timeout = field(body,'超时（秒）','number');
      timeout.min = 1; timeout.max = 120; timeout.value = '30'; timeout.required = true;
      const note = el('p','','kb-muted-note');
      body.append(note);
      const ok = el('button','确认在本机运行','primary-button');
      ok.type = 'submit';
      footer.append(btn('取消', () => d.close()),ok);
      form.onsubmit = e => {
        e.preventDefault();
        const argv = args.value ? args.value.split(/\r?\n/) : [];
        if (argv.length > 32 || argv.some(s => s.length > 1024)) {
          note.textContent = '最多 32 个参数，每个不超过 1024 字符。';
          return;
        }
        leanState.studioArgs = args.value;
        d.close();
        executeVerify({arguments:argv, timeout_seconds:Number(timeout.value)});
      };
      d.showModal();
    }

    async function executeVerify(run = null) {
      if (busy() || runBtn.disabled || (run && programBtn.disabled)) return;
      if (!leanState.code.trim()) return notify('请先输入 Lean 源码。');
      const activeTc = leanState.workspace === 'standalone' ? (leanState.toolchain || '') : '';
      const projectAction = !!studio || !!run;
      const runId = projectAction ? crypto.randomUUID() : null;
      let before;
      try { before = snapshot(); } catch (e) { notify(e.message); return; }
      const token = leanState.sourceId;
      const ws = leanState.workspace;
      const original = leanState.code;
      leanState.lastResult = null;
      leanState.verifying = true;
      leanState.runningMain = !!run;
      leanState.runId = runId;
      leanState.infoTab = activeInfoTab = 'diag';
      syncWorkspace();
      rebuildDiagMap(null);
      syncGutter();
      renderInfoTabs();
      renderInfoBody();
      try {
        let res;
        if (projectAction) {
          const sources = studio ? {...studio.sources} : {Main:original};
          const entry = studio?.entry || 'Main';
          res = await api('lean/studio',{
            action:run?'run':'check', sources, entry, toolchain:activeTc, run_id:runId,
            confirm_local_execution:!!run, ...run,
          });
          res.entry = entry;
          leanState.studioRuns.unshift({
            filename:before.filename, sources:studio ? sources : undefined, code:original, entry,
            toolchain:activeTc, result:res, time:new Date().toLocaleTimeString(),
          });
          leanState.studioRuns.length = Math.min(leanState.studioRuns.length, 8);
        } else {
          const payload = {
            code:original, title:leanState.title || 'Scratch.lean', workspace:ws,
            kb_entry_id:leanState.kbSource === original ? leanState.kb_entry_id : null,
            file_id:leanState.dirty ? null : leanState.file_id, check_axioms:true, save_record:true,
          };
          if (activeTc) payload.toolchain = activeTc;
          res = await api('lean/verify', payload);
          if (payload.kb_entry_id && onEntryUpdated) onEntryUpdated(payload.kb_entry_id).catch(() => {});
          try {
            const latestRuns = await api('lean/runs', {limit:25});
            leanState.runs = latestRuns.items || [];
          } catch { notify('验证已结束，历史列表刷新失败。'); }
        }
        if (leanState.sourceId === token && leanState.workspace === ws && leanState.code === original &&
            activeTc === (ws === 'standalone' ? (leanState.toolchain || '') : '')) {
          leanState.lastResult = res;
        } else notify('源码或环境已变化，本次结果已放入历史。', 'info');
      } catch (e) {
        notify(String(e.message).includes('cyclic_import') ? '当前模块之间存在循环引用，请检查 import。' : e.message);
      } finally {
        leanState.verifying = false;
        leanState.runningMain = false;
        leanState.runId = null;
        if (toolbar.isConnected) {
          syncWorkspace();
          rebuildDiagMap(leanState.lastResult);
          syncEditorViews();
          renderInfoTabs();
          renderInfoBody();
        } else if (leanState.rerender) leanState.rerender();
      }
    }
    leanState.rerender = () => {
      if (toolbar.isConnected) render(container,ctx);
    };
    const insertBtn = btn('＋ 声明',insertDialog,'ls-insert');
    symBar.prepend(insertBtn);
    if (studio) editor.setAttribute('aria-label',studio.active+'.lean 源码');

    rebuildDiagMap(leanState.lastResult);
    syncEditorViews();
    updateCursorMeta();
    renderInfoTabs();
    renderInfoBody();
    syncWorkspace();

    split.append(edBox, outBox);
    container.replaceChildren(toolbar, environment, ...(studio ? [moduleBar] : []), split);
  }

  window.ShirosKBLean = { render, markOpened, allowReplace, workspaceStatus, disposePickers, UNICODE_ABBREV, QUICK_SYMBOLS };
})();
