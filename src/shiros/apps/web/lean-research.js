/* Lean's compiler is the sole authority for goals and axiom dependencies.
   The source index below is intentionally lexical and scoped to the open draft. */
(() => {
  'use strict';

  const identifier = /[\p{L}\p{M}\p{N}_'.!?]/u;
  const declaration = /^(?:@\[[^\]]*\]\s*)*(?:(?:private|protected|local|public|noncomputable|partial|unsafe|meta|scoped)\s+)*(namespace|section|structure|inductive|class|axiom|theorem|lemma|def|abbrev|instance|opaque|example|notation|macro|syntax|constant|infix[lr]?|prefix|postfix)(?=\s|$|:)\s*(«[^»\n]+»|[\p{L}_][\p{L}\p{M}\p{N}_'.!?]*)?/u;
  const gap = /(?<![\p{L}\p{M}\p{N}_'.])(?:sorry|admit|\?_)(?![\p{L}\p{M}\p{N}_'.!?])/gu;

  // Skip comments (including nested /- ... -/), strings and character literals.
  // Keep newlines intact so every destination maps to its original source line.
  function strip(text) {
    const out = [];
    let depth = 0, quoted = false, escaped = false, raw = null;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i], next = text[i + 1];
      if (ch === '\n') { out.push(ch); continue; }
      if (depth) {
        if (ch === '/' && next === '-') { depth++; i++; }
        else if (ch === '-' && next === '/') { depth--; i++; }
      } else if (raw !== null) {
        if (ch === '"' && text.startsWith(raw, i + 1)) { i += raw.length; raw = null; }
      } else if (quoted) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') quoted = false;
      } else if (ch === '/' && next === '-') {
        depth = 1; i++; out.push(' ');
      } else if (ch === '-' && next === '-') {
        const end = text.indexOf('\n', i);
        if (end === -1) break;
        i = end - 1;
      } else if (ch === '«') {
        const end = text.indexOf('»', i + 1);
        if (end === -1) break;
        out.push(text.slice(i, end + 1)); i = end;
      } else if (ch === 'r' && next === '#') {
        let at = i + 1;
        while (text[at] === '#') at++;
        if (text[at] === '"') {
          raw = text.slice(i + 1, at); i = at; out.push(' ');
        } else out.push(ch);
      } else if (ch === '"') {
        quoted = true; out.push(' ');
      } else if (ch === "'" && text[i + 2] === "'" && next !== '\n') {
        i += 2; out.push(' ');
      } else out.push(ch);
    }
    return out.join('');
  }

  function index(sources) {
    const symbols = [], modules = [], gaps = [];
    for (const [file, source] of Object.entries(sources)) {
      const lines = strip(source).split('\n');
      const names = [], imports = [], imported = new Set();
      for (let i = 0; i < lines.length; i++) {
        const text = lines[i].trim(), line = i + 1;
        if (!text) continue;
        const dependency = text.match(/^(?:(?:public|meta)\s+)*import\s+(.+)$/);
        if (dependency) {
          for (const name of dependency[1].split(/\s+/)) {
            if (imported.has(name)) continue;
            imported.add(name);
            imports.push({file, line, name, local:Object.hasOwn(sources, name)});
          }
          continue;
        }
        for (const found of text.replace(/«[^»]*»/g, ' ').matchAll(gap)) {
          gaps.push({file, line, kind:found[0], name:text.slice(0, 120)});
        }
        if (/^end(?:\s|$)/.test(text)) { names.pop(); continue; }
        const found = text.match(declaration);
        if (!found) continue;
        const kind = found[1], name = kind === 'example' ? '' : (found[2] || '');
        // Keep deeply nested or incomplete drafts linear in source length.
        const prefix = names.at(-1) || '';
        const qualified = name.startsWith('_root_.') ? name.slice(7) :
          prefix && name ? prefix + '.' + name : name;
        symbols.push({file, line, kind, name, qualified});
        if (kind === 'namespace') names.push(qualified.length > 512 ? '…' : qualified);
        if (kind === 'section') names.push(prefix);
      }
      modules.push({file, imports});
    }
    return {symbols, modules, gaps};
  }

  function termAt(editor) {
    const source = editor.value;
    let start = editor.selectionStart, end = editor.selectionEnd;
    if (start !== end) return source.slice(start, end).trim().slice(0, 400);
    while (start && identifier.test(source[start - 1])) start--;
    while (end < source.length && identifier.test(source[end])) end++;
    return source.slice(start, end).replace(/^\.+|\.+$/g, '').slice(0, 400);
  }

  function create({ctx, editor, out, busy, show, jump, insert}) {
    const {leanState:state, leanInfo, api, btn, el, notify} = ctx;
    const studio = state.studio, active = studio?.active || 'Main';
    const current = () => studio?.sources || {Main:editor.value};
    const prefs = state.research ||= {view:'symbols', term:'', trail:[]};
    const filename = file => studio ? file + '.lean' : state.title || 'Main.lean';
    let catalog, root, focused, area, count, search, timer, lookup, latest;
    const get = () => catalog ||= index(current());
    const line = () => editor.value.slice(0, editor.selectionStart).split('\n').length;
    function action(label, callback, cls='lr-action') {
      const button = btn(label, callback, cls);
      button.type = 'button';
      return button;
    }
    function hint(text) { return el('p', text, 'lr-note'); }
    function goto(file, position) {
      if (busy() || !editor.isConnected) return;
      prefs.trail.push({file:active, line:line()});
      if (prefs.trail.length > 32) prefs.trail.shift();
      if (file === active && root?.isConnected) draw();
      jump(file, position);
    }
    function row(item, title=item.qualified || item.name || '…') {
      const b = action('', () => goto(item.file, item.line), 'ls-symbol lr-symbol');
      b.append(el('small', item.kind), el('code', title));
      const ref = el('span', filename(item.file) + ' · ' + item.line, 'lr-ref');
      b.append(ref);
      return b;
    }
    function stop() {
      clearTimeout(timer);
      lookup?.abort();
      lookup = null;
      latest?.abort();
      latest = null;
    }

    function renderModules() {
      const list = get().modules;
      count.textContent = list.length + ' 个文件';
      area.append(hint('点模块名打开源码。工程外引用可定位到首个 import 所在行。'));
      for (const {file, imports} of list) {
        const block = el('section', '', 'lr-module');
        block.append(action(filename(file) + (file === studio?.entry ? ' · 入口' : ''),
          () => goto(file, 1), 'lr-module-head'));
        const local = imports.filter(x => x.local);
        const external = imports.filter(x => !x.local);
        for (const dep of local) {
          const r = el('div', '', 'lr-edge');
          r.append(action('→ ' + dep.name + '.lean', () => goto(dep.name, 1)),
            action('第 ' + dep.line + ' 行', () => goto(file, dep.line), 'lr-line'));
          block.append(r);
        }
        const users = list.filter(m => m.imports.some(dep => dep.name === file));
        if (users.length) {
          const back = el('div', '', 'lr-edge');
          back.append(el('small', '被导入'));
          for (const user of users) back.append(action(user.file, () => goto(user.file,
            user.imports.find(x => x.name === file).line)));
          block.append(back);
        }
        if (external.length) {
          const deps = el('details');
          deps.append(el('summary', '工程外引用 · ' + external.length));
          // These imports are not part of the editable source set.
          deps.ontoggle = () => {
            if (!deps.open || deps.childElementCount > 1) return;
            let offset = 0;
            const more = action('继续显示', () => append());
            function append() {
              more.remove();
              for (const dep of external.slice(offset, offset + 80))
                deps.append(action(dep.name + ' · ' + dep.line, () => goto(file, dep.line)));
              offset += 80;
              if (offset < external.length) deps.append(more);
            }
            append();
          };
          block.append(deps);
        }
        if (!imports.length && !users.length) block.append(hint('本工程内没有相关导入。'));
        area.append(block);
      }
    }
    function renderGaps() {
      const {gaps} = get(), res = state.lastResult;
      count.textContent = gaps.length + ' 个占位';
      area.append(hint('文本扫描只标记 sorry、admit 和 ?_。证明状态以 Lean 的验证结果为准。'));
      const audit = el('section', '', 'lr-module');
      audit.append(el('strong', 'Lean 审计'));
      if (!res) audit.append(hint('当前草稿尚无验证结果。按 Ctrl + Enter 验证。'));
      else {
        if (res.has_sorry || res.status === 'sorry') audit.append(hint('编译器报告未完成的证明。'));
        if (!['verified', 'ran', 'sorry'].includes(res.status) || res.audit_missing?.length ||
            res.audit_status === 'incomplete') audit.append(hint('本次审计未完成，请查看诊断。'));
        const ax = Object.entries(res.axioms || {});
        audit.append(hint('取得 ' + ax.length + ' 条声明的公理依赖记录。'));
        for (const [claim, deps] of ax) {
          if (!deps.length) continue;
          const r = el('div', '', 'lr-audit');
          r.append(el('code', claim), el('small', deps.join('、')));
          audit.append(r);
        }
      }
      area.append(audit);
      renderRows(gaps);
    }
    function renderRows(items) {
      let offset = 0;
      const more = action('继续显示', () => next());
      const next = () => {
        more.remove();
        const batch = items.slice(offset, offset + 80);
        for (const item of batch) area.append(row(item));
        offset += batch.length;
        if (offset < items.length) area.append(more);
      };
      next();
    }
    function renderSymbols() {
      area.replaceChildren();
      const term = prefs.term.toLowerCase().trim();
      const items = get().symbols.filter(item => !term ||
        [item.qualified, item.name, item.kind, item.file].some(s => s.toLowerCase().includes(term)));
      count.textContent = items.length + ' 项';
      if (items.length) renderRows(items);
      else area.append(hint(term ? '当前源码中没有匹配的声明。' : '当前源码中还没有可定位的声明。'));
    }

    function renderCards() {
      const form = el('form', '', 'lr-search'), field = el('input');
      field.type = 'search'; field.maxLength = 400; field.placeholder = '标题、编号或正文';
      field.setAttribute('aria-label', '查询学术知识卡');
      field.value = prefs.cardQuery ?? termAt(editor);
      const submit = el('button', '查找', 'lr-action');
      submit.type = 'submit';
      form.append(field, submit);
      const results = el('div', '', 'lr-results');
      const note = hint('在本地知识库中查询，打开卡片后可回到 Lean 继续编辑。');
      results.append(note);
      area.append(form, results);
      field.addEventListener('input', () => {
        prefs.cardQuery = field.value;
        lookup?.abort(); count.textContent = '';
        results.replaceChildren(note);
      });
      async function find(offset=0) {
        const query = field.value.trim();
        if (!query) { field.focus(); return; }
        lookup?.abort();
        const request = lookup = new AbortController();
        const valid = () => !request.signal.aborted && results.isConnected;
        count.textContent = '查询中…';
        results.replaceChildren();
        try {
          const response = await api('kb/catalog-page', {
            query, offset, sort:'title', rank_matches:true, limit:12,
          }, request.signal);
          if (!valid()) return;
          const total = response.total || 0;
          count.textContent = total + ' 张';
          if (!response.items?.length) results.append(hint('没有匹配的知识卡。'));
          for (const card of response.items || []) {
            const node = el('article', '', 'lr-module');
            const title = el('strong');
            if (window.ShirosKBRender?.renderMathText) window.ShirosKBRender.renderMathText(card.title, title);
            else title.textContent = card.title;
            const meta = [card.code, card.project_name, card.has_lean_code ? '含 Lean 源码' : '']
              .filter(Boolean).join(' · ');
            node.append(title);
            if (meta) node.append(hint(meta));
            const actions = el('div', '', 'lr-edge');
            const read = action('摘录', async () => {
              const box = node.querySelector('.lr-excerpt');
              if (box) { box.remove(); read.textContent = '摘录'; return; }
              read.disabled = true;
              try {
                const {entry} = await api('kb/entry-detail', {id:card.id}, request.signal);
                if (!valid() || !node.isConnected) return;
                const txt = entry.summary || entry.body || '这张卡片暂无摘要或正文。';
                const excerpt = el('p', '', 'lr-excerpt');
                excerpt.textContent = txt.slice(0, 900) + (txt.length > 900 ? '…' : '');
                node.append(excerpt);
                read.textContent = '收起';
              } catch (e) {
                if (valid()) notify(e.message);
              } finally { read.disabled = false; }
            });
            actions.append(read);
            if (window.ShirosNavigation?.showView) actions.append(action('打开卡片', () =>
              window.ShirosNavigation.showView('kb', {tab:'entries',entryId:card.id})));
            node.append(actions); results.append(node);
          }
          const pages = el('div', '', 'lr-edge');
          if (offset) pages.append(action('上一页', () => find(Math.max(0, offset-12))));
          if (offset + 12 < total) pages.append(action('下一页', () => find(offset + 12)));
          results.append(pages);
        } catch (e) {
          if (valid()) { count.textContent = ''; results.append(hint(e.message)); }
        }
      }
      form.onsubmit = e => { e.preventDefault(); find(); };
      focused = field;
    }

    function renderGoal() {
      const start = line(), source = editor.value, run = action('查看行前目标', inspect);
      focused = run;
      count.textContent = '第 ' + start + ' 行';
      const selected = source.split('\n')[start-1] || '';
      const label = el('code', '', 'lr-current');
      label.textContent = selected.trim().slice(0, 200) || '空行';
      const result = el('div', '', 'lr-goal');
      result.setAttribute('role', 'status');
      const instructions = hint('将光标放在 by 证明中单独一行的策略上。点查看后，Lean 会在临时副本中插入 trace_state 并编译。编译会处理 #eval 等指令，请只检查可信源码。');
      area.append(label, run, instructions, result);
      run.disabled = !!busy() || leanInfo?.can_verify === false || !source.trim();
      if (leanInfo?.can_verify === false) instructions.textContent = '当前身份无 Lean 验证权限。';
      async function inspect() {
        if (busy() || !editor.isConnected || editor.value !== source || line() !== start) return;
        latest?.abort();
        const request = latest = new AbortController();
        const id = crypto.randomUUID();
        const workspace = state.workspace, selectedTc = state.toolchain || '';
        const live = () => !request.signal.aborted && result.isConnected && editor.value === source &&
          state.workspace === workspace && selectedTc === (state.toolchain || '') && line() === start;
        const lines = source.split('\n');
        const indent = selected.match(/^\s*/)[0];
        lines.splice(start - 1, 0, indent + 'trace_state');
        const code = lines.join('\n');
        const standalone = workspace === 'standalone';
        const payload = standalone ? {
          action:'check', sources:{...current(), [active]:code}, entry:studio?.entry || 'Main',
          toolchain:selectedTc, run_id:id,
        } : {code, workspace, save_record:false, check_axioms:false};
        const endpoint = standalone ? 'lean/studio' : 'lean/verify';
        if (standalone) request.signal.addEventListener('abort', () => {
          api('lean/studio-stop', {run_id:id}).catch(() => {});
        }, {once:true});
        run.disabled = true;
        result.replaceChildren(hint('正在编译临时副本…'));
        if (standalone) result.append(action('停止', () => {
          request.abort(); run.disabled = false;
          result.replaceChildren(hint('已取消查询。'));
        }));
        try {
          const response = await api(endpoint, payload, request.signal);
          if (!live()) return;
          const diagnostics = response.diagnostics || [];
          const trace = diagnostics.filter(d => d.severity === 'information' &&
            d.kind === 'trace' && d.line === start && (!studio || d.module === active));
          result.replaceChildren();
          if (trace.length) {
            result.append(el('strong', '局部上下文与目标'));
            for (const item of trace) {
              const pre = el('pre', '', 'lr-trace');
              pre.textContent = item.message;
              result.append(pre);
            }
            if (!['verified','sorry'].includes(response.status))
              result.append(hint('临时副本未通过编译。当前目标仅供定位，原文件状态未改变。'));
            if (standalone && window.ShirCode?.open) {
              const open = action('用 ShirCode 检查这一步', () => {
                if (busy() || !live()) return;
                window.ShirCode.open({
                  language:'lean', editor, title:filename(active), busy, toolchain:selectedTc,
                  project:studio ? {active, entry:studio.entry, sources:{...current()}} : null,
                  instruction:'请检查第 ' + start + ' 行的证明策略。保留定理陈述和已有前提，不引入新公理或占位。',
                  diagnostics:'Lean 第 ' + start + ' 行前的目标\n' + trace.map(t => t.message).join('\n'),
                });
              });
              result.append(open, hint('在 ShirCode 勾选「附上最近的诊断」可带入这一步的目标。'));
            }
          } else {
            result.append(hint('Lean 没有返回该行的目标。请检查策略缩进和前面的声明。'));
            const error = diagnostics.find(d => d.severity === 'error');
            if (error) result.append(el('pre', error.message, 'lr-trace'));
          }
        } catch (e) {
          if (live()) result.replaceChildren(hint('检查失败 · ' + e.message));
        } finally {
          if (latest === request) latest = null;
          run.disabled = false;
        }
      }
    }

    function draw() {
      stop();
      focused = search = null;
      root = el('div', '', 'ls-outline lr-panel');
      const tabs = el('div', '', 'lr-controls');
      tabs.setAttribute('role', 'group');
      tabs.setAttribute('aria-label', 'Lean 导航');
      for (const [key, text] of [
        ['symbols', '符号'], ['modules', '依赖'], ['gaps','缺口'], ['goal','目标'], ['cards','知识卡'],
      ]) {
        const button = action(text, () => {
          prefs.view = key;
          if (key === 'cards' && editor.selectionStart !== editor.selectionEnd) prefs.cardQuery = termAt(editor);
          draw(); (focused || root.querySelector('[aria-pressed=true]')).focus();
        }, 'lr-tab');
        button.setAttribute('aria-pressed', String(prefs.view === key));
        tabs.append(button);
      }
      const meta = el('div', '', 'lr-meta');
      count = el('small');
      count.setAttribute('role', 'status');
      meta.append(count);
      if (prefs.trail.length) meta.append(action('返回上处', () => {
        if (busy()) return;
        const dest = prefs.trail.pop();
        if (dest.file === active) draw();
        if (Object.hasOwn(current(), dest.file)) jump(dest.file, dest.line);
      }));
      area = el('div', '', 'lr-results');
      root.append(tabs, meta, area);
      out.replaceChildren(root);
      out.scrollTop = 0;
      if (prefs.view === 'cards') return renderCards();
      if (prefs.view === 'goal') return renderGoal();
      if (prefs.view === 'modules') return renderModules();
      if (prefs.view === 'gaps') return renderGaps();
      const bar = el('div', '', 'lr-search');
      search = focused = el('input');
      search.type = 'search'; search.placeholder = '查找声明、模块名或类型';
      search.setAttribute('aria-label', '查找工程符号');
      search.maxLength = 400; search.value = prefs.term;
      search.oninput = () => { prefs.term = search.value; renderSymbols(); };
      search.onkeydown = e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') { e.preventDefault(); area.querySelector('button')?.click(); }
        else if (e.key === 'Escape') { e.preventDefault(); editor.focus(); }
      };
      bar.append(search, action('插入声明', insert));
      root.insertBefore(bar, meta);
      root.insertBefore(hint('F12 定位工程内声明，Ctrl + Shift + O 搜索。'), area);
      renderSymbols();
    }
    function goals() {
      if (busy()) return;
      prefs.view = 'goal';
      show();
      focused?.focus();
    }
    function keydown(e) {
      const modified = (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey;
      if (modified && e.key.toLowerCase() === 'g') {
        e.preventDefault(); e.stopPropagation(); goals();
        return true;
      }
      const symbol = modified && e.key.toLowerCase() === 'o';
      const locate = e.key === 'F12' && !e.ctrlKey && !e.metaKey && !e.shiftKey;
      if (e.altKey || (!symbol && !locate)) return false;
      e.preventDefault(); e.stopPropagation();
      if (busy()) return true;
      const term = termAt(editor);
      if (locate && term) {
        const targets = get().symbols.filter(item => item.name === term || item.qualified === term);
        if (targets.length === 1) {
          const item = targets[0];
          prefs.term = term; prefs.view = 'symbols';
          show();
          goto(item.file, item.line);
          return true;
        }
      }
      prefs.term = term; prefs.view = 'symbols';
      show();
      search?.focus(); search?.select();
      return true;
    }
    function edited() {
      catalog = null;
      if (!root?.isConnected || prefs.view === 'cards') return;
      stop();
      area.replaceChildren(); count.textContent = '';
      timer = setTimeout(() => { if (root.isConnected) draw(); }, 100);
    }
    function moved() {
      if (root?.isConnected && prefs.view === 'goal' && count.textContent !== '第 ' + line() + ' 行') draw();
    }
    return {draw, stop, edited, moved, keydown, goals};
  }
  window.ShirosLeanResearch = {create};
})();
