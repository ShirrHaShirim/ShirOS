// Presentation only. Parsing, certificate construction and replay run in math-worker.
const samples = [
  ['两个加号', 'sum2(x, x)', 'sum(x, x)'],
  ['作用与代入', 'sub(r(x), sum2(u(x), sum(O, u(x))))', 'sum(x, x)'],
  ['交换次序', 'sub(r(x), u(x))', 'sub(u(x), r(x))'],
  ['重复两叶', 'sub(sum(x, x), u(x))', 'sum(u(x), u(x))'],
];
const axes = { '+1': '+₁', '+2': '+₂' };
const literals = {
  unitL1: 'O +₁ P → P', unitR1: 'P +₁ O → P',
  unitL2: 'O +₂ P → P', unitR2: 'P +₂ O → P',
  rectangle: '(A +₁ B) +₂ (C +₁ D) → (A +₂ C) +₁ (B +₂ D)',
  ru: 'ruP → P', tu: 'tuP → P', rr: 'rrP → rtP', tr: 'trP → ttP',
};
function ruleText(rule) {
  if (Object.hasOwn(literals, rule)) return literals[rule];
  const [kind, c] = rule.split('.');
  if (kind === 'contract') return 'L' + c + ' ∘₁ L' + c + ' → L' + c;
  if (kind === 'zero') return c + 'O → O';
  if (kind === 'rectangle')
    return '(L' + c + ' ∘₁ L' + c + ') ∘₃ (P +₁ Q) → ' + c + 'P +₁ ' + c + 'Q';
  return rule;
}
function el(tag, cls, text) {
  const element = document.createElement(tag);
  if (cls) element.className = 'sl-math-' + cls;
  if (text !== undefined) element.textContent = text;
  return element;
}
function button(text, click, cls = 'button') {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', click);
  return b;
}
function note(text) { return el('p', 'note', text); }
function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + '\n'], {type:'application/json'}));
  const link = el('a');
  link.href = url;
  link.download = name;
  try { link.click(); } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
}

// Only the worker's accepted AST reaches the renderer. Keep input brackets and
// display each replacement once, even if the inserted tree contains x again.
function formula(t) {
  if (typeof t === 'string') return t;
  const [op, p, q] = t;
  if (op === 'sub') return '(' + formula(p) + ')[' + formula(q) + ']';
  if (op === 'word') return p ? p + '(' + formula(q) + ')' : formula(q);
  if (axes[op]) return '(' + formula(p) + ' ' + axes[op] + ' ' + formula(q) + ')';
  return op + '(' + formula(p) + ')';
}
function expand(t) {
  if (typeof t === 'string') return t;
  const [op, p, q] = t;
  if (op === 'sub') {
    const left = expand(p), right = expand(q);
    const replace = node => {
      if (node === 'x') return right;
      if (node === 'O') return 'O';
      return [node[0], ...node.slice(1).map(replace)];
    };
    return replace(left);
  }
  if (op === 'word') return [...p].reduceRight((child, c) => [c, child], expand(q));
  return axes[op] ? [op, expand(p), expand(q)] : [op, expand(p)];
}
function graphic(t, name) {
  const points = [], edges = [];
  let active = 0, leaves = 0, depth = 0;
  function visit(term, level) {
    const leaf = typeof term === 'string';
    const children = leaf ? [] : term.slice(1).map(child => visit(child, level + 1));
    const label = leaf ? term : axes[term[0]] || term[0];
    if (label === 'x') active++;
    depth = Math.max(depth, level);
    const x = leaf ? (++leaves - .5) * 43 : (children[0].x + children.at(-1).x) / 2;
    const point = { x, y: level * 37 + 18, label };
    points.push(point);
    for (const child of children) edges.push([point, child]);
    return point;
  }
  visit(t, 0);
  // A large formula remains available as text at normal font size.
  if (leaves > 5 || depth > 5) return { active };
  const svg = (tag, attrs, text) => {
    const item = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) item.setAttribute(k, v);
    if (text !== undefined) item.textContent = text;
    return item;
  };
  const w = leaves * 43, h = (depth + 1) * 37;
  const diagram = svg('svg', { viewBox:'0 0 ' + w + ' ' + h, width:w, height:h,
    role:'img', 'aria-label':name + '的展开树，' + active + ' 处 x' });
  for (const [a, b] of edges)
    diagram.append(svg('path', { d:'M' + a.x + ' ' + a.y + 'L' + b.x + ' ' + b.y }));
  for (const {x, y, label} of points) {
    diagram.append(svg('circle', { cx:x, cy:y, r:13.6, 'data-kind':label }));
    diagram.append(svg('text', { x, y, dy:'.34em', 'text-anchor':'middle' }, label));
  }
  return { active, diagram };
}
function figure(name, t) {
  const result = el('figure', 'figure'), cap = el('figcaption', 'row');
  const tree = expand(t), input = formula(t), output = formula(tree);
  const { active, diagram } = graphic(tree, name);
  cap.append(el('strong', '', name), el('span', 'muted', active + ' 处 x'));
  result.append(cap);
  if (input !== output) result.append(el('code', 'given', input), el('span', 'muted', '展开后'));
  result.append(el('code', 'tree', output));
  if (diagram) result.append(diagram);
  return result;
}
function recordView(cert) {
  const box = el('div', 'records');
  if (!cert.records.length) {
    box.append(note('两边都是空表，没有活动叶。'));
    return box;
  }
  const table = el('table', 'table'), head = el('thead'), row = el('tr'), body = el('tbody');
  table.setAttribute('aria-label','按正规字逐一核对左右重数');
  for (const text of ['正规字','左式','右式','左减右']) {
    const th = el('th','',text); th.scope = 'col'; row.append(th);
  }
  head.append(row);
  for (const {word, left, right} of cert.records) {
    const tr = el('tr');
    if (left !== right) tr.dataset.diff = 'true';
    const th = el('th','', word || '1（空字）');
    th.scope = 'row';
    tr.append(th, el('td','',left), el('td','',right), el('td','',left - right));
    body.append(tr);
  }
  table.append(head,body); box.append(table);
  return box;
}

export function mathPanel(studio, create) {
  const dialog = el('dialog','dialog'), head = el('header','head'), title = el('h2','title','两棵树的加乘');
  const controls = el('div','actions'), menu = el('details','export'), summary = el('summary','','导出');
  const options = el('div','menu'), close = button('关闭', dismiss);
  const main = el('div','body'), edit = el('section','edit'), output = el('section','output');
  const examples = el('div','examples'), field = el('label','label'), input = el('textarea','input');
  const run = button('生成并核验', runOrStop, 'primary'), go = el('div','go');
  const help = el('details','help'), status = el('p','status'), hint = el('div','hint');
  const trees = el('div','trees'), report = el('div','report'), stepView = el('section','step');
  const nav = el('div','nav'), chooser = el('select','picker');
  const prev = button('上一步', () => view(index - 1)), next = button('下一步', () => view(index + 1));
  const detail = el('div','detail'), pre = el('pre','source');
  const foot = el('div','foot'), copy = button('复制为新稿',newDraft,'primary');
  const jump = button('从首行看', () => { pre.scrollTop = 0; pre.focus({preventScroll:true}); }, 'link');
  let worker = null, result = null, index = 0, disposed = false, started = false;
  dialog.setAttribute('aria-label', title.textContent);
  title.tabIndex = -1;
  input.rows = 4;
  input.spellcheck = false;
  input.autocapitalize = 'off';
  input.autocomplete = 'off';
  input.placeholder = 'left = sum(x, u(x))\nright = sum2(x, u(x))';
  input.setAttribute('aria-label','左右两式或试算页导出的 JSON');
  input.setAttribute('aria-keyshortcuts','Control+Enter Meta+Enter');
  run.title = '生成并核验两式　Ctrl + Enter';
  status.setAttribute('role','status');
  status.setAttribute('aria-atomic','true');
  chooser.setAttribute('aria-label','选择原表或某一步的稿件');
  pre.setAttribute('aria-label','本稿完整源码');
  pre.tabIndex = 0;
  examples.setAttribute('role','group');
  examples.setAttribute('aria-label','选择一个算例并核验');
  for (const [n,[label]] of samples.entries())
    examples.append(button(label, () => choose(n), 'sample'));
  field.append(el('span','','写出两式'), input);
  go.append(el('span','muted','Ctrl + Enter'), run);
  help.append(el('summary','','输入格式与取类前提'),
    note('写两行 left = … 和 right = …，或直接粘贴试算页导出的 JSON。用 x 作活动叶，大写 O 作固定叶。'),
    el('code','syntax','sum(P, Q)  = P +₁ Q\nsum2(P, Q) = P +₂ Q\nsub(P, Q)  = P[Q]'),
    note('如 sum(x, u(x))。P[Q] 把 P 中每一处 x 同时换成同一棵 Q，刚放入的 Q 不再改动。'),
    note('在 SM5 的边界等式下取两轴单位、矩形及作用的指定比较，再添 ru → 1、tu → 1、rr → rt、tr → tt 的实例。1 是空字，保留一格。O 给空表。'));
  hint.append(note('r、t、u 是作用标记。这里 r(P) 写成 Lr ∘₃ P，仍在 b 上。直接取源 sP 会改变边界。'));
  edit.append(examples,field,go,help,hint,trees);
  nav.append(prev,chooser,next);
  foot.append(jump,copy);
  stepView.append(nav,detail,pre,foot);
  output.append(status,report,stepView);
  main.append(edit,output);
  for (const [key,label,name] of [
    ['problem','两式问题 .json','SM5.problem.json'],
    ['certificate','折线证书 .json','SM5.certificate.json'],
  ]) options.append(button(label, () => {
    if (!result) return;
    menu.open = false;
    download(name,result[key]);
    summary.focus();
  }, 'download'));
  menu.append(summary,options);
  const tableRoot=el('section','table-root');
  tableRoot.hidden=true;
  const axisRoot=el('section','axis-root');
  axisRoot.hidden=true;
  let showingTable=false, tabulator=null, showingAxis=false, axisReader=null, switchTicket=0;
  const cycleRoot=el('section','cycle-root');
  cycleRoot.hidden=true;
  let showingCycle=false, cycleReader=null;
  const cycleButton=button('看整圈',async ()=>{
    const ticket=++switchTicket;
    if(showingCycle){switchTool(false);return}
    if(!cycleReader){
      cycleButton.disabled=true;
      try{
        const {cyclePanel}=await import('./cycle-panel.mjs');
        if(ticket!==switchTicket||disposed||!dialog.open)return;
        cycleReader=cyclePanel(cycleRoot,{
          openDraft(source){
            dismiss();
            try{create('整圈 · 接合与换序',source)}
            catch(error){open();tell('无法复制原稿。'+error.message,'error')}
          }
        });
      }catch(error){
        switchTool(false);tell('无法载入整圈。'+error.message,'error');return;
      }finally{cycleButton.disabled=false}
    }
    switchTool(false,false,true);
  });
  const axesButton=button('看多轴树',async ()=>{
    const ticket=++switchTicket;
    if(showingAxis){switchTool(false);return}
    if(!axisReader){
      axesButton.disabled=true;
      try{
        const {axisPanel}=await import('./axis-panel.mjs');
        if(ticket!==switchTicket||disposed||!dialog.open)return;
        axisReader=axisPanel(axisRoot,{
          openDraft(source){
            dismiss();
            try{create('多轴 · 两棵树的比较',source)}
            catch(error){open();tell('无法复制原稿。'+error.message,'error')}
          }
        });
      }catch(error){
        switchTool(false);tell('无法载入多轴树。'+error.message,'error');return;
      }finally{axesButton.disabled=false}
    }
    switchTool(false,true);
  });
  const switcher=button('看合支表',async () => {
    const ticket=++switchTicket;
    if (showingTable) { switchTool(false); return; }
    if (!tabulator) {
      switcher.disabled=true;
      try {
        const {tablePanel}=await import('./table-panel.mjs');
        if (ticket!==switchTicket || disposed || !dialog.open) return;
        tabulator=tablePanel(tableRoot,{
          openDraft(source) {
            dismiss();
            try { create('加乘 · 由一张合支表复算',source); }
            catch (error) { switchTool(false); open(); tell('无法复制原稿。'+error.message,'error'); }
          }
        });
      } catch(error) {
        switchTool(false);tell('无法载入合支表。'+error.message,'error');return;
      } finally { switcher.disabled=false; }
    }
    switchTool(true);
  });
  function switchTool(table,axis=false,cycle=false){
    if(!cycle)cycleReader?.suspend();
    showingCycle=cycle;
    cycleRoot.hidden=!cycle;
    cycleButton.textContent=cycle?'看两棵树':'看整圈';
    showingTable=table;showingAxis=axis;
    axesButton.textContent=axis?'看两棵树':'看多轴树';
    axisRoot.hidden=!axis;
    dialog.dataset.tool=cycle?'cycle':axis?'axes':table?'table':'trees';
    switcher.textContent=table?'看两棵树':'看合支表';
    title.textContent=cycle?'整圈的加乘与换序':axis?'多轴树的加乘':table?'一张表的加乘':'两棵树的加乘';
    dialog.setAttribute('aria-label',title.textContent);
    menu.open=false;
    menu.hidden=table||axis||cycle||!result;
    main.hidden=table||axis||cycle;
    tableRoot.hidden=!table;
    title.focus({preventScroll:true});
  }
  dialog.dataset.tool='trees';
  controls.append(switcher,axesButton,cycleButton,menu,close);
  head.append(title,controls);
  dialog.append(head, main, tableRoot,axisRoot,cycleRoot);
  studio.append(dialog);

  function tell(message, state = 'idle') {
    status.dataset.state = state;
    status.textContent = message;
  }
  function stop() {
    const old = worker;
    worker = null;
    old?.terminate();
    run.textContent = '生成并核验';
    run.title = '生成并核验两式　Ctrl + Enter';
    output.setAttribute('aria-busy','false');
  }
  function clear() {
    result = null;
    menu.open = false;
    menu.hidden = stepView.hidden = trees.hidden = report.hidden = true;
    for (const element of [report,trees,pre,chooser,detail]) element.replaceChildren();
  }
  function cancel() {
    stop(); clear();
    tell('已取消。两式仍可编辑。');
  }
  function failed(message) {
    stop(); clear();
    tell(message,'error');
  }
  function choose(n) {
    const [,left,right] = samples[n];
    input.value = 'left = ' + left + '\nright = ' + right;
    [...examples.children].forEach((b,i) => b.setAttribute('aria-pressed',String(n === i)));
    generate();
  }
  function generate() {
    stop(); clear();
    const original = input.value;
    if (!original.trim()) { failed('请写两行式子，或粘贴试算页导出的 JSON。'); return; }
    tell('正在生成原稿并逐步核验…','busy');
    output.setAttribute('aria-busy','true');
    run.textContent = '取消运行';
    run.title = '取消本次运行';
    try {
      const job = new Worker(new URL('./math-worker.mjs',import.meta.url),{type:'module'});
      worker = job;
      const current = () => !disposed && worker === job && dialog.open && original === input.value;
      job.onmessage = ({data}) => {
        if (!current()) return;
        stop();
        if (!data?.ok) { failed(data?.error || '核验未完成。'); return; }
        try { show(data); }
        catch (error) { failed('无法显示这份结果。' + error.message); }
      };
      job.onerror = e => {
        if (current()) { e.preventDefault(); failed('加乘检查器加载或运行失败，请重试。'); }
      };
      job.onmessageerror = () => { if (current()) failed('未能读取检查结果。'); };
      job.postMessage({input:original});
    } catch (error) { failed('无法启动加乘检查器。' + error.message); }
  }
  function runOrStop() { if (worker) cancel(); else generate(); }

  function show(data) {
    const {certificate:cert,problem,documents,judgments,sources} = data;
    if (!cert || !Array.isArray(cert.steps) || !Array.isArray(sources) ||
        sources.length !== cert.steps.length + 1 || sources.some(s => typeof s !== 'string'))
      throw Error('原稿与折线步数不相符。');
    result = data;
    trees.replaceChildren(figure('左式',problem.left),figure('右式',problem.right));
    const counts = el('div','outcome');
    const path = !cert.connected ? '不存在' : cert.steps.length + ' 步' + (cert.steps.length ? '可达' : '即达');
    for (const [label, text] of [['原表同余',cert.congruent ? '成立' : '不成立'],['比较折线',path]]) {
      const pair = el('div');
      pair.append(el('span','muted',label),el('strong','',text));
      counts.append(pair);
    }
    const explain = !cert.connected ?
      '正规字的重数有差别。依 SM5.13，指定比较不能连起两端。原稿核对两端的形成与原表同余。' :
      cert.congruent ? '逐叶代入后两端已在原表同余，无须增添比较。' :
        '两端在添入指定比较后相连。每步的 arrow 是新增的局部假设，核验包括这支比较的两端和向外搬运。';
    report.replaceChildren(counts, note(explain), recordView(cert));
    const items = document.createDocumentFragment();
    items.append(new Option('原表 · 两端的形成与同余', '0'));
    cert.steps.forEach((s, i) => {
      items.append(new Option('第 ' + (i+1) + ' 步 · ' + (s.dir === 1 ? '正读' : '逆读') + ' ' + s.rule, String(i+1)));
    });
    chooser.replaceChildren(items);
    tell('已核验 ' + documents + ' 份原稿，共 ' + judgments + ' 个判断。','ok');
    menu.hidden = showingTable || showingAxis || showingCycle;
    report.hidden = stepView.hidden = trees.hidden = false;
    view(0);
  }
  function view(n) {
    if (!result || !Number.isInteger(n) || n < 0 || n >= result.sources.length) return;
    index = n;
    const source = result.sources[n], step = result.certificate.steps[n-1];
    prev.disabled = n === 0;
    next.disabled = n === result.sources.length - 1;
    chooser.value = String(n);
    detail.replaceChildren();
    if (step) {
      const position = step.at ? '从根走 ' + step.at + '（L 左，R 右）' : '在树根';
      const direction = step.dir === 1 ? '正读，沿箭头走。' : '逆读，折线从靶走向源。未添加反向箭。';
      detail.append(el('code','rule',ruleText(step.rule)),note(position + '。' + direction));
    } else {
      detail.append(note('第 0 稿只给形成所需的局部等式。末行 compare 比较原表中的两棵树。'));
    }
    // Locate the pertinent declaration by syntax, never by a generated line number.
    const focus = (step ? /^let\s+eta\d+\s*=\s*arrow\([^\n]*$/m : /^compare\([^\n]*$/m).exec(source);
    pre.replaceChildren();
    if (focus) {
      const mark = el('mark','mark',focus[0]);
      pre.append(source.slice(0,focus.index),mark,source.slice(focus.index + focus[0].length));
      pre.scrollTop = 0;
      pre.scrollTop = mark.getBoundingClientRect().top - pre.getBoundingClientRect().top - pre.clientHeight * .42;
    } else {
      pre.textContent = source;
      pre.scrollTop = 0;
    }
    pre.scrollLeft = 0;
    copy.title = '把' + (step ? '第 ' + n + ' 步' : '原表') + '复制到独立新稿';
  }
  function newDraft() {
    if (!result) return;
    const name = '加乘 · ' + (index ? '比较第 ' + index + ' 步' : '两端的原表');
    const source = result.sources[index];
    dismiss();
    try { create(name,source); }
    catch (error) { open(); tell('新稿未能打开。' + error.message,'error'); }
  }
  function dismiss() {
    switchTicket++;
    cycleReader?.suspend();
    if (worker) cancel();
    menu.open = false;
    if (dialog.open) dialog.close();
  }
  function open() {
    if (disposed || dialog.open) return;
    switchTool(false);
    dialog.showModal();
    title.focus({preventScroll:true});
    if (!started) { started = true; choose(0); }
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    dismiss();
    clear();
    axisReader?.dispose();
    cycleReader?.dispose();
    dialog.remove();
  }
  chooser.addEventListener('change',() => view(Number(chooser.value)));
  input.addEventListener('input',() => {
    stop(); clear();
    for (const b of examples.children) b.setAttribute('aria-pressed','false');
    tell('两式已改，生成原稿后可逐步查看。');
  });
  dialog.addEventListener('keydown',event => {
    if (event.isComposing) return;
    if (event.key === 'Escape' && menu.open) {
      event.preventDefault(); event.stopPropagation(); menu.open = false; summary.focus();
    } else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault(); event.stopPropagation();
      if (!event.repeat) {
        if (showingCycle) cycleReader?.compute();
        else if (showingAxis) axisReader?.compute();
        else if (showingTable) tableRoot.querySelector('.st-controls button')?.click();
        else runOrStop();
      }
    }
  });
  dialog.addEventListener('cancel',event => { event.preventDefault(); dismiss(); });
  dialog.addEventListener('close',() => { if (!dialog.open && worker) cancel(); });
  let outside = false;
  function offPaper(e) {
    if (e.target !== dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  }
  dialog.addEventListener('pointerdown',e => {
    outside = offPaper(e);
    if (!menu.contains(e.target)) menu.open = false;
  });
  dialog.addEventListener('click',e => {
    if (outside && offPaper(e)) dismiss();
    outside = false;
  });
  menu.addEventListener('focusout',e => {
    if (e.relatedTarget && !menu.contains(e.relatedTarget)) menu.open = false;
  });
  clear();
  return { open, dispose };
}
