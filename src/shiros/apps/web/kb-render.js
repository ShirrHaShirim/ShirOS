/* Academic Markdown, KaTeX LaTeX math, Bourbaki/EGA callout environments,
   clickable [[wikilinks]], Lean 4 syntax highlighting, BibTeX & line diff.
   Pure DOM rendering — zero innerHTML, 100% compliant with strict ShirOS CSP. */
(() => {
  'use strict';

  const MATH_MACROS = {
    '\\R': '\\mathbb{R}',
    '\\C': '\\mathbb{C}',
    '\\Z': '\\mathbb{Z}',
    '\\Q': '\\mathbb{Q}',
    '\\N': '\\mathbb{N}',
    '\\F': '\\mathbb{F}',
    '\\Hom': '\\operatorname{Hom}',
    '\\End': '\\operatorname{End}',
    '\\Aut': '\\operatorname{Aut}',
    '\\Obj': '\\operatorname{Obj}',
    '\\Mor': '\\operatorname{Mor}',
    '\\Ker': '\\operatorname{Ker}',
    '\\id': '\\operatorname{id}',
    '\\im': '\\operatorname{im}',
    '\\coker': '\\operatorname{coker}',
    '\\Spec': '\\operatorname{Spec}',
    '\\colim': '\\operatorname{colim}',
    '\\dom': '\\operatorname{dom}',
    '\\cod': '\\operatorname{cod}',
    '\\sgn': '\\operatorname{sgn}',
    '\\supp': '\\operatorname{supp}',
    '\\tr': '\\operatorname{tr}',
    '\\rk': '\\operatorname{rk}',
    '\\lcm': '\\operatorname{lcm}',
    '\\Ord': '\\mathbf{Ord}',
    '\\Card': '\\mathbf{Card}',
    '\\op': '^{\\mathrm{op}}',
    '\\cat': '\\mathbf{#1}',
    '\\eps': '\\varepsilon',
    '\\iso': '\\cong',
  };

  const ENV_META = {
    definition: { label: '定义', en: 'Definition', tone: 'def' },
    claim: { label: '声张', en: 'Claim', tone: 'thm' },
    convention: { label: '约定', en: 'Convention', tone: 'note' },
    explanation: { label: '说明', en: 'Explanation', tone: 'note' },
    axiom: { label: '公理', en: 'Axiom', tone: 'axiom' },
    theorem: { label: '定理', en: 'Theorem', tone: 'thm' },
    lemma: { label: '引理', en: 'Lemma', tone: 'thm' },
    proposition: { label: '命题', en: 'Proposition', tone: 'thm' },
    corollary: { label: '推论', en: 'Corollary', tone: 'thm' },
    conjecture: { label: '猜想', en: 'Conjecture', tone: 'conj' },
    proof: { label: '证明', en: 'Proof', tone: 'proof' },
    remark: { label: '注记', en: 'Remark', tone: 'note' },
    example: { label: '例', en: 'Example', tone: 'example' },
    counterexample: { label: '反例', en: 'Counterexample', tone: 'warn' },
    note: { label: '注', en: 'Note', tone: 'note' },
    warning: { label: '注意', en: 'Warning', tone: 'warn' },
  };

  const LEAN_KEYWORDS = new Set([
    'theorem', 'lemma', 'def', 'definition', 'structure', 'class', 'instance',
    'inductive', 'coinductive', 'axiom', 'constant', 'abbrev', 'opaque',
    'namespace', 'section', 'end', 'open', 'variable', 'universe', 'import',
    'export', 'private', 'protected', 'local', 'scoped', 'noncomputable',
    'partial', 'unsafe', 'where', 'with', 'extends', 'deriving', 'by', 'fun',
    'match', 'if', 'then', 'else', 'let', 'have', 'show', 'from', 'in', 'do',
    'return', 'for', 'while', 'unless', 'try', 'catch', 'finally', 'mutual',
    'attribute', 'example', 'set_option', 'macro', 'syntax', 'notation',
    'infixl', 'infixr', 'prefix', 'postfix', 'Prop', 'Type', 'Sort',
  ]);

  const LEAN_TACTICS = new Set([
    'intro', 'intros', 'exact', 'apply', 'rfl', 'rw', 'simp', 'simp_all',
    'calc', 'cases', 'induction', 'constructor', 'rcases', 'obtain', 'refine',
    'use', 'exists', 'left', 'right', 'split', 'contradiction', 'trivial',
    'assumption', 'clear', 'revert', 'generalize', 'specialize', 'ext',
    'funext', 'congr', 'ring', 'linarith', 'omega', 'decide', 'norm_num',
    'aesop', 'tauto', 'exfalso', 'by_contra', 'by_cases', 'push_neg',
  ]);

  function renderMath(tex, container, displayMode = false) {
    const clean = String(tex || '').trim();
    if (!clean) return;
    if (window.katex && typeof window.katex.render === 'function') {
      try {
        window.katex.render(clean, container, {
          displayMode,
          throwOnError: false,
          strict: 'ignore',
          output: 'html',
          macros: { ...MATH_MACROS },
        });
        return;
      } catch (_err) {
        // Fallback below
      }
    }
    const code = document.createElement('code');
    code.className = 'kb-math-fallback';
    code.textContent = displayMode ? `$$${clean}$$` : `$${clean}$`;
    container.append(code);
  }

  function renderMathText(text, parent) {
    const s = String(text ?? '');
    if (!s) return;
    if (!s.includes('$') && !s.includes('\\(')) {
      parent.append(document.createTextNode(s));
      return;
    }
    let i = 0;
    const n = s.length;
    let buf = '';
    const flush = () => {
      if (buf) { parent.append(document.createTextNode(buf)); buf = ''; }
    };
    while (i < n) {
      if (s[i] === '\\' && s[i + 1] === '(') {
        const end = s.indexOf('\\)', i + 2);
        if (end !== -1) {
          flush();
          const span = document.createElement('span');
          span.className = 'kb-math-inline';
          renderMath(s.slice(i + 2, end), span, false);
          parent.append(span);
          i = end + 2;
          continue;
        }
      }
      if (s[i] === '$' && s[i + 1] !== '$' && s[i + 1] !== ' ' && i + 1 < n) {
        let end = i + 1;
        while (end < n) {
          if (s[end] === '\\') { end += 2; continue; }
          if (s[end] === '$') break;
          end++;
        }
        if (end < n && end > i + 1 && s[end - 1] !== ' ') {
          const expr = s.slice(i + 1, end);
          if (!/^\d[\d,.\s]*$/.test(expr) || /[\\^_{}=+\-*/<>a-zA-Z]/.test(expr)) {
            flush();
            const span = document.createElement('span');
            span.className = 'kb-math-inline';
            renderMath(expr, span, false);
            parent.append(span);
            i = end + 1;
            continue;
          }
        }
      }
      buf += s[i];
      i++;
    }
    flush();
  }

  function highlightLeanLine(line, parent, state = { blockDepth: 0 }) {
    let i = 0;
    const n = line.length;
    const push = (text, cls) => {
      if (!text) return;
      if (!cls) { parent.append(document.createTextNode(text)); return; }
      const sp = document.createElement('span');
      sp.className = cls;
      sp.textContent = text;
      parent.append(sp);
    };
    while (i < n) {
      if (state.blockDepth > 0) {
        const start = i;
        while (i < n && state.blockDepth > 0) {
          if (line[i] === '/' && line[i + 1] === '-') { state.blockDepth++; i += 2; }
          else if (line[i] === '-' && line[i + 1] === '/') { state.blockDepth--; i += 2; }
          else i++;
        }
        push(line.slice(start, i), 'lean-tok-comment');
        continue;
      }
      if (line[i] === '/' && line[i + 1] === '-') {
        const start = i;
        state.blockDepth = 1;
        i += 2;
        while (i < n && state.blockDepth > 0) {
          if (line[i] === '/' && line[i + 1] === '-') { state.blockDepth++; i += 2; }
          else if (line[i] === '-' && line[i + 1] === '/') { state.blockDepth--; i += 2; }
          else i++;
        }
        push(line.slice(start, i), 'lean-tok-comment');
        continue;
      }
      if (line[i] === '-' && line[i + 1] === '-') {
        push(line.slice(i), 'lean-tok-comment');
        return;
      }
      if (line[i] === '"') {
        let j = i + 1;
        while (j < n && (line[j] !== '"' || line[j - 1] === '\\')) j++;
        push(line.slice(i, Math.min(n, j + 1)), 'lean-tok-string');
        i = j + 1;
        continue;
      }
      if (line[i] === '#') {
        const m = line.slice(i).match(/^#[a-zA-Z_][a-zA-Z0-9_]*/);
        if (m) {
          push(m[0], 'lean-tok-cmd');
          i += m[0].length;
          continue;
        }
      }
      if (/[A-Za-z_]/.test(line[i])) {
        let j = i + 1;
        while (j < n && /[A-Za-z0-9_'.]/.test(line[j])) j++;
        const word = line.slice(i, j);
        if (word === 'sorry' || word === 'admit') push(word, 'lean-tok-sorry');
        else if (LEAN_KEYWORDS.has(word)) push(word, 'lean-tok-kw');
        else if (LEAN_TACTICS.has(word)) push(word, 'lean-tok-tactic');
        else if (/^[A-Z]/.test(word)) push(word, 'lean-tok-type');
        else push(word, '');
        i = j;
        continue;
      }
      if (/[0-9]/.test(line[i])) {
        let j = i + 1;
        while (j < n && /[0-9._]/.test(line[j])) j++;
        push(line.slice(i, j), 'lean-tok-num');
        i = j;
        continue;
      }
      if (/[∀∃→←↔⟨⟩λ∘×∈∉⊆⊂∩∪≠≤≥≡≅∧∨¬⊢⊨ℕℤℚℝℂ↦⇒⇔·]/.test(line[i])) {
        push(line[i], 'lean-tok-op');
        i++;
        continue;
      }
      let j = i + 1;
      while (j < n && !/[A-Za-z0-9_#"/\-∀∃→←↔⟨⟩λ∘×∈∉⊆⊂∩∪≠≤≥≡≅∧∨¬⊢⊨ℕℤℚℝℂ↦⇒⇔·]/.test(line[j])) j++;
      push(line.slice(i, j), '');
      i = j;
    }
  }

  function highlightLeanCode(codeText, target) {
    const frag = document.createDocumentFragment();
    const lines = String(codeText || '').split('\n');
    const state = { blockDepth: 0 };
    lines.forEach((line, idx) => {
      highlightLeanLine(line, frag, state);
      if (idx < lines.length - 1) frag.append(document.createTextNode('\n'));
    });
    target.replaceChildren(frag);
  }

  const PYTHON_KEYWORDS = new Set([
    'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break',
    'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for',
    'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not',
    'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield', 'match', 'case',
  ]);

  const PYTHON_BUILTINS = new Set([
    'abs', 'all', 'any', 'bin', 'bool', 'bytes', 'callable', 'chr', 'complex',
    'dict', 'dir', 'divmod', 'enumerate', 'eval', 'filter', 'float', 'format',
    'frozenset', 'getattr', 'hasattr', 'hash', 'hex', 'id', 'int', 'isinstance',
    'issubclass', 'iter', 'len', 'list', 'map', 'max', 'min', 'next', 'object',
    'oct', 'open', 'ord', 'pow', 'print', 'range', 'repr', 'reversed', 'round',
    'set', 'slice', 'sorted', 'str', 'sum', 'super', 'tuple', 'type', 'zip',
    'display_latex', 'show_latex', 'display_table', 'save_figure',
  ]);

  function highlightPythonLine(line, parent, state = { triple: null }) {
    let i = 0;
    const n = line.length;
    const push = (text, cls) => {
      if (!text) return;
      if (!cls) { parent.append(document.createTextNode(text)); return; }
      const sp = document.createElement('span');
      sp.className = cls;
      sp.textContent = text;
      parent.append(sp);
    };
    while (i < n) {
      if (state.triple) {
        const end = line.indexOf(state.triple, i);
        if (end === -1) {
          push(line.slice(i), 'lean-tok-string');
          return;
        }
        push(line.slice(i, end + 3), 'lean-tok-string');
        i = end + 3;
        state.triple = null;
        continue;
      }
      if (line[i] === '#') {
        push(line.slice(i), 'lean-tok-comment');
        return;
      }
      if (line[i] === '@') {
        const m = line.slice(i).match(/^@[A-Za-z_][A-Za-z0-9_.]*/);
        if (m) { push(m[0], 'lean-tok-cmd'); i += m[0].length; continue; }
      }
      const prefMatch = line.slice(i).match(/^([rRbBfFuU]{0,2})('''|"""|'|\")/);
      if (prefMatch) {
        const q = prefMatch[2];
        const start = i;
        i += prefMatch[0].length;
        if (q.length === 3) {
          const end = line.indexOf(q, i);
          if (end === -1) {
            state.triple = q;
            push(line.slice(start), 'lean-tok-string');
            return;
          }
          i = end + 3;
          push(line.slice(start, i), 'lean-tok-string');
        } else {
          while (i < n && (line[i] !== q || line[i - 1] === '\\')) i++;
          i = Math.min(n, i + 1);
          push(line.slice(start, i), 'lean-tok-string');
        }
        continue;
      }
      if (/[A-Za-z_]/.test(line[i])) {
        let j = i + 1;
        while (j < n && /[A-Za-z0-9_]/.test(line[j])) j++;
        const word = line.slice(i, j);
        if (PYTHON_KEYWORDS.has(word)) push(word, 'lean-tok-kw');
        else if (PYTHON_BUILTINS.has(word)) push(word, 'lean-tok-tactic');
        else if (/^[A-Z]/.test(word)) push(word, 'lean-tok-type');
        else push(word, '');
        i = j;
        continue;
      }
      if (/[0-9]/.test(line[i])) {
        let j = i + 1;
        while (j < n && /[0-9._eEjJxXoObB+-]/.test(line[j])) {
          if ((line[j] === '+' || line[j] === '-') && !/[eE]/.test(line[j - 1])) break;
          j++;
        }
        push(line.slice(i, j), 'lean-tok-num');
        i = j;
        continue;
      }
      let j = i + 1;
      while (j < n && !/[A-Za-z0-9_#@'"]/.test(line[j])) j++;
      push(line.slice(i, j), '');
      i = j;
    }
  }

  function highlightPythonCode(codeText, target) {
    const frag = document.createDocumentFragment();
    const lines = String(codeText || '').split('\n');
    const state = { triple: null };
    lines.forEach((line, idx) => {
      highlightPythonLine(line, frag, state);
      if (idx < lines.length - 1) frag.append(document.createTextNode('\n'));
    });
    target.replaceChildren(frag);
  }

  function renderCodeBlock(lang, codeText, target, options = {}) {
    const wrap = document.createElement('div');
    wrap.className = 'kb-code-block';
    const bar = document.createElement('div');
    bar.className = 'kb-code-bar';
    const label = document.createElement('span');
    label.textContent = (lang || 'text').toUpperCase();
    const barActions = document.createElement('div');
    barActions.className = 'kb-code-bar-actions';

    let inlineOut = null;
    if ((lang === 'python' || lang === 'py') && options.onRunPython) {
      const runBtn = document.createElement('button');
      runBtn.type = 'button';
      runBtn.className = 'kb-code-copy kb-code-run';
      runBtn.textContent = '▶ 运行';
      runBtn.onclick = async () => {
        if (!inlineOut) {
          inlineOut = document.createElement('div');
          inlineOut.className = 'kb-code-inline-out';
          wrap.append(inlineOut);
        }
        runBtn.disabled = true;
        runBtn.textContent = '运行中…';
        try {
          await options.onRunPython(codeText, inlineOut);
        } finally {
          runBtn.disabled = false;
          runBtn.textContent = '▶ 运行';
        }
      };
      barActions.append(runBtn);
    }
    if ((lang === 'python' || lang === 'py') && options.onOpenPython) {
      const openPy = document.createElement('button');
      openPy.type = 'button';
      openPy.className = 'kb-code-copy';
      openPy.textContent = '实验台打开';
      openPy.onclick = () => options.onOpenPython(codeText);
      barActions.append(openPy);
    }
    if ((lang === 'lean' || lang === 'lean4') && options.onOpenLean) {
      const openLean = document.createElement('button');
      openLean.type = 'button';
      openLean.className = 'kb-code-copy';
      openLean.textContent = 'Lean 工作台';
      openLean.onclick = () => options.onOpenLean(codeText);
      barActions.append(openLean);
    }

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'kb-code-copy';
    copyBtn.textContent = '复制';
    copyBtn.onclick = () => {
      navigator.clipboard?.writeText(codeText).then(() => {
        copyBtn.textContent = '已复制';
        setTimeout(() => { copyBtn.textContent = '复制'; }, 1400);
      }).catch(() => {});
    };
    barActions.append(copyBtn);
    bar.append(label, barActions);

    const pre = document.createElement('pre');
    const code = document.createElement('code');
    if (lang === 'lean' || lang === 'lean4') {
      highlightLeanCode(codeText, code);
    } else if (lang === 'python' || lang === 'py') {
      highlightPythonCode(codeText, code);
    } else {
      code.textContent = codeText;
    }
    pre.append(code);
    wrap.append(bar, pre);
    target.append(wrap);
  }

  function safeHttpUrl(url) {
    const s = String(url || '').trim();
    return /^https?:\/\/[^\s<>]+$/i.test(s) ? s : null;
  }

  function renderInline(text, parent, options = {}) {
    const s = String(text || '');
    let i = 0;
    const n = s.length;
    let buf = '';
    const flush = () => {
      if (buf) { parent.append(document.createTextNode(buf)); buf = ''; }
    };

    while (i < n) {
      // Escaped dollar or backslash
      if (s[i] === '\\' && i + 1 < n) {
        const next = s[i + 1];
        if (next === '(') {
          const end = s.indexOf('\\)', i + 2);
          if (end !== -1) {
            flush();
            const span = document.createElement('span');
            span.className = 'kb-math-inline';
            renderMath(s.slice(i + 2, end), span, false);
            parent.append(span);
            i = end + 2;
            continue;
          }
        }
        if (next === '$' || next === '*' || next === '[' || next === ']' || next === '`') {
          buf += next;
          i += 2;
          continue;
        }
      }

      // Inline display math $$...$$ inside paragraph
      if (s[i] === '$' && s[i + 1] === '$') {
        const end = s.indexOf('$$', i + 2);
        if (end !== -1 && end > i + 2) {
          flush();
          const box = document.createElement('div');
          box.className = 'kb-math-display';
          renderMath(s.slice(i + 2, end), box, true);
          parent.append(box);
          i = end + 2;
          continue;
        }
      }

      // Inline math $...$
      if (s[i] === '$' && s[i + 1] !== '$' && s[i + 1] !== ' ' && i + 1 < n) {
        let end = i + 1;
        while (end < n) {
          if (s[end] === '\\') { end += 2; continue; }
          if (s[end] === '$') break;
          end++;
        }
        if (end < n && end > i + 1 && s[end - 1] !== ' ') {
          const expr = s.slice(i + 1, end);
          // Avoid treating "$100 to $200" plain currency spans as math
          if (!/^\d[\d,.\s]*$/.test(expr) || /[\\^_{}=+\-*/<>a-zA-Z]/.test(expr)) {
            flush();
            const span = document.createElement('span');
            span.className = 'kb-math-inline';
            renderMath(expr, span, false);
            parent.append(span);
            i = end + 1;
            continue;
          }
        }
      }

      // Inline code `...`
      if (s[i] === '`') {
        const end = s.indexOf('`', i + 1);
        if (end !== -1) {
          flush();
          const code = document.createElement('code');
          code.className = 'kb-inline-code';
          code.textContent = s.slice(i + 1, end);
          parent.append(code);
          i = end + 1;
          continue;
        }
      }

      // Wikilink [[target]] or [[target|label]]
      if (s[i] === '[' && s[i + 1] === '[') {
        const end = s.indexOf(']]', i + 2);
        if (end !== -1 && end > i + 2) {
          flush();
          const raw = s.slice(i + 2, end).trim();
          const pipe = raw.indexOf('|');
          const targetKey = (pipe >= 0 ? raw.slice(0, pipe) : raw).trim();
          const display = (pipe >= 0 ? raw.slice(pipe + 1) : raw).trim();
          const resolved = options.resolveWikiLink?.(targetKey) || null;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = resolved ? 'kb-wikilink' : 'kb-wikilink kb-wikilink-missing';
          const labelText = resolved ? (display || resolved.title) : display;
          renderMathText(labelText, btn);
          btn.title = resolved
            ? `${resolved.code ? resolved.code + ' · ' : ''}${String(resolved.title || '').replace(/\$/g, '')}`
            : `查找条目「${targetKey}」`;
          if (options.onWikiLinkClick) {
            btn.onclick = () => options.onWikiLinkClick(targetKey, resolved);
          }
          parent.append(btn);
          i = end + 2;
          continue;
        }
      }

      // Markdown link [label](url)
      if (s[i] === '[') {
        const closeBracket = s.indexOf(']', i + 1);
        if (closeBracket !== -1 && s[closeBracket + 1] === '(') {
          const closeParen = s.indexOf(')', closeBracket + 2);
          if (closeParen !== -1) {
            const label = s.slice(i + 1, closeBracket);
            const href = safeHttpUrl(s.slice(closeBracket + 2, closeParen));
            if (href) {
              flush();
              const a = document.createElement('a');
              a.href = href;
              a.target = '_blank';
              a.rel = 'noopener noreferrer';
              a.className = 'kb-ext-link';
              renderInline(label, a, options);
              parent.append(a);
              i = closeParen + 1;
              continue;
            }
          }
        }
      }

      // Bold **...**
      if (s[i] === '*' && s[i + 1] === '*') {
        const end = s.indexOf('**', i + 2);
        if (end !== -1 && end > i + 2) {
          flush();
          const strong = document.createElement('strong');
          renderInline(s.slice(i + 2, end), strong, options);
          parent.append(strong);
          i = end + 2;
          continue;
        }
      }

      // Strikethrough ~~...~~
      if (s[i] === '~' && s[i + 1] === '~') {
        const end = s.indexOf('~~', i + 2);
        if (end !== -1 && end > i + 2) {
          flush();
          const del = document.createElement('del');
          renderInline(s.slice(i + 2, end), del, options);
          parent.append(del);
          i = end + 2;
          continue;
        }
      }

      // Italic *...*
      if (s[i] === '*' && s[i + 1] !== '*' && s[i + 1] !== ' ') {
        const end = s.indexOf('*', i + 1);
        if (end !== -1 && end > i + 1 && s[end - 1] !== ' ') {
          flush();
          const em = document.createElement('em');
          renderInline(s.slice(i + 1, end), em, options);
          parent.append(em);
          i = end + 1;
          continue;
        }
      }

      buf += s[i];
      i++;
    }
    flush();
  }

  function isTableDivider(line) {
    return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
  }

  function splitTableRow(line) {
    const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return trimmed.split('|').map(c => c.trim());
  }

  function renderMarkdown(source, container, options = {}) {
    container.replaceChildren();
    const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
    const headings = options._headings || [];
    const environments = options._environments || [];
    const idPrefix = options.idPrefix || 'kb';
    const childOpts = { ...options, _headings: headings, _environments: environments, idPrefix };
    const embedAt = index => options.embeds?.get((options.lineOffset || 0) + index);
    let idx = 0;

    while (idx < lines.length) {
      const line = lines[idx];

      if (embedAt(idx)) {
        container.append(embedAt(idx));
        idx++;
        continue;
      }
      // Blank line
      if (!line.trim()) { idx++; continue; }
      // A passage may begin inside a callout whose opening belongs to the preceding passage.
      if (options.excerpt && line.trim() === ':::') { idx++; continue; }

      // Fenced code block ```lang
      const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      if (fenceMatch) {
        const fenceChar = fenceMatch[1][0];
        const fenceLen = fenceMatch[1].length;
        const lang = fenceMatch[2].trim().split(/\s+/)[0].toLowerCase();
        const buf = [];
        idx++;
        while (idx < lines.length) {
          const close = lines[idx].match(/^ {0,3}(`{3,}|~{3,})\s*$/);
          if (close && close[1][0] === fenceChar && close[1].length >= fenceLen) {
            idx++;
            break;
          }
          buf.push(lines[idx]);
          idx++;
        }
        if (lang === 'math' || lang === 'latex') {
          const box = document.createElement('div');
          box.className = 'kb-math-display';
          renderMath(buf.join('\n'), box, true);
          container.append(box);
        } else {
          renderCodeBlock(lang, buf.join('\n'), container, options);
        }
        continue;
      }

      // Academic callout environment :::kind [optional title]
      const envMatch = line.match(/^ {0,3}:::([a-zA-Z_-]+)(?:\s+(.*))?$/);
      if (envMatch && ENV_META[envMatch[1].toLowerCase()]) {
        const envKey = envMatch[1].toLowerCase();
        const envTitle = (envMatch[2] || '').trim().replace(/^\[|\]$/g, '');
        const meta = ENV_META[envKey];
        const inner = [];
        idx++;
        const innerStart = idx;
        while (idx < lines.length && !/^ {0,3}:::\s*$/.test(lines[idx])) {
          inner.push(lines[idx]);
          idx++;
        }
        if (idx < lines.length) idx++;
        const box = document.createElement('section');
        box.className = `kb-env kb-env-${meta.tone}`;
        if (envKey !== 'proof' && envKey !== 'remark' && envKey !== 'note') {
          const eid = `${idPrefix}-env-${environments.length + 1}`;
          box.id = eid;
          environments.push({
            id: eid,
            kind: envKey,
            label: meta.label,
            title: envTitle || meta.en,
            tone: meta.tone,
          });
        }
        const head = document.createElement('div');
        head.className = 'kb-env-head';
        const badge = document.createElement('span');
        badge.className = `kb-env-badge kb-env-badge-${meta.tone}`;
        badge.textContent = meta.label;
        head.append(badge);
        if (envTitle) {
          const tSpan = document.createElement('span');
          tSpan.className = 'kb-env-title';
          renderInline(envTitle, tSpan, childOpts);
          head.append(tSpan);
        } else {
          const enSpan = document.createElement('span');
          enSpan.className = 'kb-env-en';
          enSpan.textContent = meta.en;
          head.append(enSpan);
        }
        const bodyDiv = document.createElement('div');
        bodyDiv.className = 'kb-env-body';
        renderMarkdown(inner.join('\n'), bodyDiv, { ...childOpts,
          lineOffset: (options.lineOffset || 0) + innerStart,
        });
        box.append(head, bodyDiv);
        if (envKey === 'proof') {
          const qed = document.createElement('div');
          qed.className = 'kb-qed';
          qed.textContent = '∎';
          box.append(qed);
        }
        container.append(box);
        continue;
      }

      // Display math block $$...$$ or \[...\]
      if (/^ {0,3}\$\$/.test(line) || /^ {0,3}\\\[\s*$/.test(line)) {
        const isBracket = /^ {0,3}\\\[\s*$/.test(line);
        const trimmed = line.trim();
        if (!isBracket && trimmed.length > 4 && trimmed.endsWith('$$')) {
          const box = document.createElement('div');
          box.className = 'kb-math-display';
          renderMath(trimmed.slice(2, -2), box, true);
          container.append(box);
          idx++;
          continue;
        }
        const mathLines = [];
        if (!isBracket && trimmed.length > 2) mathLines.push(trimmed.slice(2));
        idx++;
        while (idx < lines.length) {
          const cur = lines[idx].trim();
          if (isBracket && cur === '\\]') { idx++; break; }
          if (!isBracket && cur.endsWith('$$')) {
            if (cur.length > 2) mathLines.push(cur.slice(0, -2));
            idx++;
            break;
          }
          mathLines.push(lines[idx]);
          idx++;
        }
        const box = document.createElement('div');
        box.className = 'kb-math-display';
        renderMath(mathLines.join('\n'), box, true);
        container.append(box);
        continue;
      }

      // Horizontal rule
      if (/^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
        container.append(document.createElement('hr'));
        idx++;
        continue;
      }

      // Heading
      const hMatch = line.match(/^ {0,3}(#{1,4})\s+(.+?)\s*#*$/);
      if (hMatch) {
        const level = hMatch[1].length;
        const rawText = hMatch[2].trim();
        const hid = `${idPrefix}-h-${headings.length + 1}`;
        headings.push({ level, text: rawText, id: hid });
        const hEl = document.createElement('h' + Math.min(4, level + 1));
        hEl.id = hid;
        renderInline(rawText, hEl, childOpts);
        container.append(hEl);
        idx++;
        continue;
      }

      // GFM Table
      if (line.includes('|') && idx + 1 < lines.length && isTableDivider(lines[idx + 1])) {
        const headers = splitTableRow(line);
        const divider = splitTableRow(lines[idx + 1]);
        const aligns = divider.map(cell =>
          cell.startsWith(':') && cell.endsWith(':') ? 'center'
            : cell.endsWith(':') ? 'right' : 'left'
        );
        idx += 2;
        const rows = [];
        while (idx < lines.length && lines[idx].trim() && lines[idx].includes('|')) {
          rows.push(splitTableRow(lines[idx]));
          idx++;
        }
        const wrap = document.createElement('div');
        wrap.className = 'kb-table-wrap';
        const table = document.createElement('table');
        table.className = 'kb-table';
        const thead = document.createElement('thead');
        const trH = document.createElement('tr');
        headers.forEach((cell, ci) => {
          const th = document.createElement('th');
          if (aligns[ci] && aligns[ci] !== 'left') th.dataset.align = aligns[ci];
          renderInline(cell, th, options);
          trH.append(th);
        });
        thead.append(trH);
        const tbody = document.createElement('tbody');
        for (const r of rows) {
          const tr = document.createElement('tr');
          headers.forEach((_, ci) => {
            const td = document.createElement('td');
            if (aligns[ci] && aligns[ci] !== 'left') td.dataset.align = aligns[ci];
            renderInline(r[ci] || '', td, options);
            tr.append(td);
          });
          tbody.append(tr);
        }
        table.append(thead, tbody);
        wrap.append(table);
        container.append(wrap);
        continue;
      }

      // Blockquote
      if (/^ {0,3}>\s?/.test(line)) {
        const qLines = [];
        while (idx < lines.length && /^ {0,3}>\s?/.test(lines[idx])) {
          qLines.push(lines[idx].replace(/^ {0,3}>\s?/, ''));
          idx++;
        }
        const bq = document.createElement('blockquote');
        renderMarkdown(qLines.join('\n'), bq, { ...options, embeds: null });
        container.append(bq);
        continue;
      }

      // Lists (including task lists - [ ] / - [x])
      const listMatch = line.match(/^ {0,3}([-+*]|\d+[.)])\s+(.*)$/);
      if (listMatch) {
        const ordered = /^\d/.test(listMatch[1]);
        const listEl = document.createElement(ordered ? 'ol' : 'ul');
        let hasTasks = false;
        while (idx < lines.length) {
          const lm = lines[idx].match(/^ {0,3}([-+*]|\d+[.)])\s+(.*)$/);
          if (!lm || (/^\d/.test(lm[1]) !== ordered)) break;
          const li = document.createElement('li');
          const taskMatch = !ordered && lm[2].match(/^\[([ xX])\]\s+(.*)$/);
          if (taskMatch) {
            hasTasks = true;
            li.className = 'kb-task-item';
            const mark = document.createElement('span');
            mark.className = 'kb-task-box';
            const checked = taskMatch[1].toLowerCase() === 'x';
            mark.dataset.checked = String(checked);
            mark.textContent = checked ? '✓' : '';
            const span = document.createElement('span');
            renderInline(taskMatch[2], span, options);
            li.append(mark, span);
          } else {
            renderInline(lm[2], li, options);
          }
          listEl.append(li);
          idx++;
        }
        if (hasTasks) listEl.classList.add('kb-task-list');
        container.append(listEl);
        continue;
      }

      // Paragraph (accumulate until blank line or block starter)
      const para = [];
      while (idx < lines.length) {
        const cur = lines[idx];
        if (!cur.trim() || embedAt(idx)) break;
        if (options.excerpt && cur.trim() === ':::') break;
        if (para.length > 0 && (
          /^ {0,3}(`{3,}|~{3,}|#{1,4}\s|>\s?|\$\$|\\\[|:::[a-zA-Z]|[-+*]\s|\d+[.)]\s|([-*_])(?:\s*\1){2,}\s*$)/.test(cur)
        )) break;
        para.push(cur);
        idx++;
      }
      const p = document.createElement('p');
      renderInline(para.join(' '), p, options);
      container.append(p);
    }

    return { headings, environments };
  }

  function buildBibtex(entry) {
    const m = entry.metadata || {};
    const key = (m.citation_key || (entry.english_name || entry.title || 'ref')
      .replace(/[^a-zA-Z0-9]+/g, '').slice(0, 20) + (m.year || '')).toLowerCase() || 'shiros_ref';
    const type = m.venue && /proc|conf|symp/i.test(m.venue) ? 'inproceedings'
      : m.arxiv_id && !m.venue ? 'misc' : 'article';
    const fields = [];
    fields.push(`  title     = {${entry.english_name || entry.title}}`);
    if (m.authors) fields.push(`  author    = {${m.authors}}`);
    if (m.year) fields.push(`  year      = {${m.year}}`);
    if (m.venue) fields.push(`  journal   = {${m.venue}}`);
    if (m.arxiv_id) {
      fields.push(`  eprint    = {${m.arxiv_id}}`);
      fields.push('  archivePrefix = {arXiv}');
    }
    if (m.doi) fields.push(`  doi       = {${m.doi}}`);
    return `@${type}{${key},\n${fields.join(',\n')}\n}`;
  }

  function computeLineDiff(oldText, newText) {
    const a = String(oldText || '').split('\n');
    const b = String(newText || '').split('\n');
    // Bounded Myers/LCS for clean readable diffs up to 400 lines; fallback linear beyond
    if (a.length * b.length > 160000) {
      const out = [];
      const max = Math.max(a.length, b.length);
      for (let i = 0; i < max; i++) {
        if (a[i] === b[i]) out.push({ type: 'same', text: a[i] ?? '' });
        else {
          if (i < a.length) out.push({ type: 'del', text: a[i] });
          if (i < b.length) out.push({ type: 'add', text: b[i] });
        }
      }
      return out;
    }
    const m = a.length, n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const out = [];
    let i = 0, j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) { out.push({ type: 'same', text: a[i] }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ type: 'del', text: a[i] }); i++; }
      else { out.push({ type: 'add', text: b[j] }); j++; }
    }
    while (i < m) { out.push({ type: 'del', text: a[i++] }); }
    while (j < n) { out.push({ type: 'add', text: b[j++] }); }
    return out;
  }

  window.ShirosKBRender = {
    renderMath,
    renderMathText,
    renderInline,
    renderMarkdown,
    highlightLeanLine,
    highlightLeanCode,
    highlightPythonLine,
    highlightPythonCode,
    buildBibtex,
    computeLineDiff,
    ENV_META,
  };
})();
