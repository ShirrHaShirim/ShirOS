import {DIGIT_COLUMNS, DIGIT_LIMITS, proveDigits, replayDigits, readDigits} from './digit-proof.mjs';

const names = 'SEPQCH';
const kinds = ['U','L','R','J'];
const emit = {E:'U',P:'L',Q:'R',H:'J'};
const meaning = {
  S:'尚未读任何一列', E:'i = 0 且 d = 1', P:'i = 0 且 d ≠ 1',
  Q:'i > 0 且 d = i + 1', C:'d 的已读位全是零，i 的已读位全是一',
  H:'i > 0，d 的低位已与 i + 1 不同'
};
const words = [[],['10'],['00','10'],['01','10'],['01'],['11','10']];
const presets = [
  ['六态 · 四类分开', ['单位','左端','右端','内部']],
  ['五态 · L = J', ['单位','其余','右端','其余']],
  ['四态 · R = J', ['单位','左端','其余','其余']],
  ['三态 · 只辨单位', ['单位','其余','其余','其余']],
  ['二态 · 只看 i 是否为零', ['零','零','非零','非零']],
  ['一态 · 输出相同', ['同','同','同','同']]
];
const classes = key => key ? 'sl-digit-'+key : '';
function el(tag,key,...children) {
  const x = document.createElement(tag);
  if (key) x.className = classes(key);
  x.append(...children);
  return x;
}
const box = (key,...items) => el('div',key,...items);
const note = text => el('p','note',text);
const heading = text => el('h4','heading',text);
const word = bits => bits.length ? bits.join(' ') : '∅';
function label(x,text) { x.setAttribute('aria-label',text); return x; }
function button(title,run,key='button') {
  const b = el('button',key,title);
  b.type = 'button';
  b.addEventListener('click',run);
  return b;
}
function input(name,value,numeric=false) {
  const x = label(el('input','input'),name);
  x.type = 'text';
  x.value = value;
  // Leave one extra character so a long paste produces an error instead of a different valid problem.
  x.maxLength = numeric ? 37 : DIGIT_LIMITS.label+1;
  if (numeric) x.inputMode = 'numeric';
  x.spellcheck = false;
  x.autocomplete = 'off';
  return x;
}
function select(name,items) {
  const x = label(el('select','select'),name);
  items.forEach((title,j) => {
    const option = el('option','',title);
    option.value = String(j);
    x.append(option);
  });
  return x;
}
function table(title,headers,rows,key) {
  const t = label(el('table',key),title);
  const head = el('thead','',el('tr','',...headers.map(x => el('th','',x))));
  const body = el('tbody');
  for (const row of rows) body.append(el('tr','',...row.map(x => el('td','',x))));
  t.append(head,body);
  return t;
}
function stateAt(machine,bits) {
  return bits.reduce((s,b) => machine.next[s][DIGIT_COLUMNS.indexOf(b)],machine.start);
}
function stateNames(machine) {
  const sets = machine.next.map(() => []);
  words.forEach((bits,j) => sets[stateAt(machine,bits)].push(names[j]));
  return sets;
}

// The picture always shows the six original states. The table alongside it
// is the quotient for the labels chosen above, with the same column order.
let serial = 0;
function stateGraph() {
  const id = 'sl-digit-arrow-'+(++serial);
  function svg(tag,attrs,text) {
    const x = document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [key,v] of Object.entries(attrs)) x.setAttribute(key,v);
    if (text !== undefined) x.textContent = text;
    return x;
  }
  const paper = svg('svg',{viewBox:'0 0 354 310',class:classes('diagram'),role:'img'});
  const defs = svg('defs',{});
  for (const on of ['off','on']) {
    const arrow = svg('marker',{id:id+on,viewBox:'0 0 8 8',refX:7.6,refY:4,
      markerWidth:7,markerHeight:7,markerUnits:'userSpaceOnUse',orient:'auto'});
    arrow.append(svg('path',{d:'M0 0 L8 4 L0 8 Z',class:classes('tip'),'data-active':on}));
    defs.append(arrow);
  }
  paper.append(defs);
  const edges = [
    ['SP','00','M62 98 L158 81',110,89],
    ['SE','10','M43 82 C59 -10 295 -10 309 82',177,13],
    ['SC','01','M47 120 L67 229',57,173],
    ['SH','11','M61 109 L160 155',109,131],
    ['EP','10','M292 98 L196 81',244,89],
    ['EE','00','M322 87 C353 39 352 155 325 112',340,101],
    ['EH','01','M293 109 L194 155',245,131],
    ['EQ','11','M307 120 L287 229',297,173],
    ['PP','00 10','M164 65 C132 24 222 24 190 65',177,36],
    ['PH','01 11','M177 97 L177 144',177,121],
    ['QQ','00 11','M274 264 C244 308 347 301 298 260',296,294],
    ['QH','10 01','M269 236 L192 175',234,205],
    ['CH','00 11','M85 236 L162 175',120,205],
    ['CQ','10','M89 248 L265 248',177,248],
    ['CC','01','M56 260 C7 301 110 308 80 264',56,294],
    ['HH','任意','M164 177 C132 221 222 221 190 177',177,210]
  ].map(([pair,tokens,d,x,y]) => {
    const path = svg('path',{d});
    const g = svg('g',{class:classes('edge')});
    const columns = tokens === '任意' ? DIGIT_COLUMNS : tokens.split(' ');
    g.dataset.from = pair[0];
    g.dataset.to = pair[1];
    g.dataset.columns = columns.join(' ');
    g.append(svg('title',{},'从 '+pair[0]+' 读 '+columns.join(' 或 ')+' 到 '+pair[1]),
      path,svg('text',{x,y:y+4},tokens.replace(' ','/')));
    paper.append(g);
    return {pair,g,path};
  });
  const nodes = [['S',44,101],['E',310,101],['P',177,78],['Q',284,248],['C',70,248],['H',177,163]]
    .map(([name,x,y]) => {
      const g = svg('g',{class:classes('node')});
      g.append(svg('title',{},name+' 表示'+meaning[name]),svg('circle',{cx:x,cy:y,r:16.5}),svg('text',{x,y:y+5},name));
      paper.append(g);
      return {name,g};
    });
  function show(from,to,bits,tones) {
    for (const {pair,g,path} of edges) {
      const on = pair === from+to ? 'on' : 'off';
      g.dataset.active = on;
      path.setAttribute('marker-end','url(#'+id+on+')');
    }
    for (const {name,g} of nodes) {
      g.dataset.active = name === to ? 'on' : name === from ? 'source' : 'off';
      g.dataset.tone = tones[emit[name]] ?? '';
    }
    label(paper,'六态原图。当前从 '+from+' 读 '+bits+' 到 '+to+'。下方转移表按所选标签合并。');
  }
  return {paper,show};
}

function evidence(proof,origin) {
  const {outputs,minimum:n,lower:{prefixes,pairs}} = proof;
  const pieces = box('evidence');
  const upper = el('strong','',n+' 态足够');
  const lower = el('strong','',n+' 态必要');
  pieces.append(box('reasons',
    box('reason',upper,note('闭合表有 '+proof.cover.length+' 行。初态在表中，每行的四个后继也都在表中。所有 d > i 的末态都已核对。')),
    box('reason',lower,note(n === 1 ? '任何机器都要有一个初态。四类同值时，一个状态就能读出全部输入。' :
      '取 '+n+' 个前缀。每一对都能接上同一续串，使两端合法且输出不同。这样的前缀必须到达不同状态。'))));
  const rawName = bits => origin.names[stateAt(origin.machine,bits)];
  if (pairs.length) {
    const options = pairs.map(({a,b}) => rawName(prefixes[a])+' 与 '+rawName(prefixes[b]));
    const choose = select('选择两个前缀',options);
    const witness = box('witness');
    const draw = () => {
      const {a,b,suffix,left,right} = pairs[Number(choose.value)];
      const endpoint = (j,v) => box('endpoint',
        el('strong','',rawName(prefixes[j])),
        el('span','word',word(prefixes[j])),
        el('span','tail','＋ '+word(suffix)),
        el('span','position','→ ('+v.d+', '+v.i+')'),
        el('bdi','value',v.value));
      witness.replaceChildren(endpoint(a,left),endpoint(b,right));
    };
    choose.addEventListener('change',draw);
    draw();
    pieces.append(box('pair',
      box('row',heading('同一续串，两个结果'),choose,el('span','minor','共 '+pairs.length+' 对')),
      witness,note('前缀在左，续串接在高位。∅ 是空前缀，箭头右边依次写出 (d, i) 和输出。')));
  }
  const index = new Map(proof.cover.map(([s,r],j) => [s+r,j]));
  const rows = proof.cover.map(([s,ref],j) => {
    const six = origin.names.indexOf(ref[0]);
    const targets = DIGIT_COLUMNS.map((bits,c) => {
      const name = origin.names[origin.machine.next[six][c]];
      const sign = bits === '10' ? '>' : bits === '01' ? '<' : ref[1];
      return String(index.get(proof.machine.next[s][c]+name+sign));
    });
    return [String(j),s+'·'+ref,...targets,ref[1]==='>'?outputs[emit[ref[0]]]:'未规定'];
  });
  const cover = table('可达状态与大小关系',['序','当前',...DIGIT_COLUMNS,'应输出'],rows,'cover');
  pieces.append(el('details','details',el('summary','','查看 '+proof.cover.length+' 行闭合表'),
    note('当前一栏依次写合并表的行号、原态和 d 与 i 的大小关系。四个后继都指向本表的序号。暂时不合法的前缀仍要继续读。'),cover));
  return pieces;
}

function certificate() {
  const area = label(el('textarea','json'),'可编辑的 JSON 证书');
  area.wrap = 'soft';
  area.rows = 8;
  area.spellcheck = false;
  area.autocomplete = 'off';
  const status = el('p','verdict');
  status.setAttribute('role','status');
  const copyNotice = el('span','minor');
  copyNotice.setAttribute('role','status');
  let dirty = false, reference = null, revision = 0;
  function say(type,text) {
    status.dataset.state = type;
    status.textContent = text;
  }
  function refresh() {
    if (!reference) return;
    const {format,minimum,...rest} = reference;
    area.value = JSON.stringify({format,minimum,...rest},null,2);
    area.scrollTop = 0;
    dirty = false;
    revision++;
    copyNotice.textContent = '';
    verify();
  }
  function verify() {
    if (!reference) return;
    try {
      const r = replayDigits(area.value,reference.outputs,reference.machine);
      if (!r.equivalent) {
        const {d,i} = r.counterexample;
        say('error','找到反例。d = '+d+'，i = '+i+'。');
        return;
      }
      say('ok','回放通过。当前标签下最少 '+r.minimum+' 态，已核对 '+r.covered+' 行闭合表。');
    } catch (err) {
      say('error','回放未通过。'+err.message);
    }
  }
  async function copy() {
    const version = revision;
    try {
      await navigator.clipboard.writeText(area.value);
      if (revision === version) copyNotice.textContent = '已复制当前文本';
    } catch {
      if (revision !== version) return;
      area.focus();
      area.select();
      copyNotice.textContent = '文本已选中，请用系统复制命令。';
    }
  }
  area.addEventListener('input',() => {
    dirty = true;
    revision++;
    copyNotice.textContent = '';
    say('pending','文本已改，等待回放。');
  });
  const replay = button('回放证书',verify,'primary');
  const renew = button('重建证书',refresh);
  const body = box('cert',box('row',heading('编辑与回放'),el('span','minor','JSON · 仅在本机核验')),
    note('回放须与上方标签和机器一致。可试着改动 minimum，再回放。重建会替换编辑框内容。'),
    area,box('row',replay,renew,button('复制文本',copy),copyNotice),status);
  function bind(proof) {
    reference = proof;
    replay.disabled = renew.disabled = !proof;
    if (!proof) say('pending','请先填全四个输出。');
    else if (dirty) say('pending','保留了手动编辑的文本。请按当前标签回放或重建。');
    else refresh();
  }
  return {body,bind};
}

export function digitsPage(host) {
  const root = el('section','page');
  const sample = select('合并示例',presets.map(p => p[0]).concat('自定标签'));
  sample.lastElementChild.disabled = true;
  const fields = kinds.map((key,j) => {
    const desc = ['单位','左端','右端','内部'][j];
    const field = input(key+' 的输出标签',presets[0][1][j]);
    const title = el('span','field-name',el('i','dot'),el('strong','',key),desc);
    return {key,field,wrap:el('label','field',title,field)};
  });
  const count = el('strong','count');
  count.setAttribute('role','status');
  const labelIssue = el('p','issue');
  labelIssue.setAttribute('role','alert');
  const labels = box('labels',...fields.map(x => x.wrap));
  const head = box('head',box('row',el('h3','title','逐位读出格子的位置'),count),sample);
  const givenD = input('长度 d','12',true), givenI = input('位置 i','11',true);
  const zeros = select('高位补零',['不补零','补 1 列','补 2 列','补 3 列']);
  const answer = box('answer');
  answer.setAttribute('role','status');
  const numbers = box('numbers',
    el('label','number','长度 d',givenD),el('label','number','位置 i',givenI),
    el('label','number','高位补零',zeros),answer);
  const numberIssue = el('p','issue');
  numberIssue.setAttribute('role','alert');
  const diagram = stateGraph();
  const graph = box('graph',heading('六态原图'),diagram.paper,
    note('S 为初态。E、P、Q、H 依次读作 U、L、R、J。箭头旁列出可读的位对。'));
  const cells = box('cells');
  const strip = box('strip',box('axis',...['d','i','态'].map(k => el('span','',k))),cells);
  const stepLine = el('strong','step');
  stepLine.setAttribute('role','status');
  const back = label(button('←',() => showStep(step-1),'arrow'),'上一列');
  const next = label(button('→',() => showStep(step+1),'arrow'),'下一列');
  const prefixLine = note('');
  const walk = box('walk',box('row',heading('从低位到高位'),el('span','minor','点选一列查看转移')),
    strip,box('stepbar',back,stepLine,next),prefixLine);
  const grid = box('grid');
  const stage = box('stage',walk,graph,grid);
  const details = box('proof');
  const cert = certificate();
  const originMachine = proveDigits({U:'U',L:'L',R:'R',J:'J'}).machine;
  const origin = {machine:originMachine,names:stateNames(originMachine).map(a => a[0])};
  let proof = null, tones = {}, stateTable = null, trace = null, raw = null, step = 0;
  const formHint = note('同名标签给出同一输出。d = 1 读 U，其余按 i = 0、i = d − 1 和两端之间分别读 L、R、J。');
  root.append(head,labels,formHint,labelIssue,numbers,numberIssue,stage,details,cert.body,
    el('p','scope','SM83.20–21 给出一般构造和分类。本页用 JavaScript 核对当前标签下所有 0 ≤ i < d 的二进制输入，允许高位补零。所选 (d, i) 只用来演示读法。此处未调用 ShirLean 内核。'));
  host.replaceChildren(root);

  function drawTable() {
    const sets = stateNames(proof.machine);
    const rows = sets.map((set,s) => {
      const fixed = set.some(name => emit[name]);
      const output = fixed ? proof.machine.output[s] : '任取';
      return [String(s),set.join(' '),...proof.machine.next[s].map(String),el('bdi','',output)];
    });
    stateTable = table('合并后的状态转移表',['行','原态',...DIGIT_COLUMNS,'输出'],rows,'transitions');
    grid.replaceChildren(heading('合并后的转移表'),stateTable,
      note('位对内先 d 后 i。四列中的数字是下个状态的行号。着色的一格对应当前步骤。'));
  }
  function showStep(k) {
    if (!trace || k < 1 || k > trace.bits.length) return;
    step = k;
    const bits = trace.bits[k-1];
    const from = origin.names[raw.trace[k-1]], to = origin.names[raw.trace[k]];
    diagram.show(from,to,bits,tones);
    for (const [j,b] of Array.from(cells.children).entries())
      b.setAttribute('aria-pressed',String(j === k-1));
    const selected = cells.children[k-1];
    const outer = cells.getBoundingClientRect(), inner = selected.getBoundingClientRect();
    if (inner.right > outer.right || inner.left < outer.left)
      cells.scrollLeft += inner.left - outer.left - (outer.width-inner.width)/2;
    back.disabled = k === 1;
    next.disabled = k === trace.bits.length;
    stepLine.textContent = '第 '+k+' / '+trace.bits.length+' 列　'+from+' 读 '+bits+' → '+to;
    const mask = (1n<<BigInt(k))-1n;
    const d = BigInt(trace.d)&mask, i = BigInt(trace.i)&mask;
    prefixLine.textContent = '已读 ('+d+', '+i+')。'+to+' 表示'+meaning[to]+'。'+(d > i ?
      '此处停下可读出「'+proof.machine.output[trace.trace[k]]+'」。' : '此处还不合法，继续读高位。');
    const source = trace.trace[k-1], col = DIGIT_COLUMNS.indexOf(bits);
    for (const row of stateTable.tBodies[0].rows) {
      const active = row.sectionRowIndex === source;
      row.dataset.active = String(active);
      for (const c of row.cells) c.dataset.active = String(active && c.cellIndex === col+2);
    }
  }
  function updateRead(first=false) {
    trace = null;
    numberIssue.hidden = true;
    answer.replaceChildren();
    stage.hidden = true;
    if (!proof) return;
    try {
      if (givenD.value.length > 36 || givenI.value.length > 36) throw Error('示例中每个整数限 36 位十进制数字。');
      const pad = Number(zeros.value);
      trace = readDigits(proof.machine,givenD.value,givenI.value,pad);
      raw = readDigits(origin.machine,trace.d,trace.i,pad);
    } catch (err) {
      numberIssue.hidden = false;
      numberIssue.textContent = err.message;
      return;
    }
    const kind = raw.output;
    answer.dataset.tone = tones[kind];
    answer.append(el('span','minor','完整读数'),el('strong','',kind),el('bdi','value',trace.output));
    cells.replaceChildren();
    trace.bits.forEach((b,j) => {
      const dest = origin.names[raw.trace[j+1]];
      const cell = button('',() => showStep(j+1),'bit');
      label(cell,'第 '+(j+1)+' 列，读 '+b+' 到 '+dest);
      cell.append(el('span','',b[0]),el('span','',b[1]),el('strong','',dest));
      cells.append(cell);
    });
    stage.hidden = false;
    showStep(first ? Math.max(1,trace.bits.length-1) : trace.bits.length);
  }
  function updateSpec(first=false) {
    const values = fields.map(x => x.field.value);
    const invalid = values.some(v => !v.trim());
    fields.forEach(({field}) => field.setAttribute('aria-invalid',String(!field.value.trim())));
    const idx = presets.findIndex(([,v]) => v.every((s,j) => s === values[j]));
    sample.value = String(idx < 0 ? presets.length : idx);
    proof = null;
    const outputs = Object.fromEntries(kinds.map((k,j) => [k,values[j]]));
    tones = Object.fromEntries(kinds.map((k,j) => [k,String(values.indexOf(values[j]))]));
    for (const {key,wrap} of fields) wrap.dataset.tone = tones[key];
    try {
      if (invalid) throw Error('每个标签都要填入可见文字。相同的文字代表相同的输出。');
      const built = proveDigits(outputs);
      const result = replayDigits(built,outputs,built.machine);
      if (!result.equivalent || !result.minimal) throw Error('本次示例未通过最小性核对。');
      proof = built;
      count.textContent = '本例最少 '+result.minimum+' 态';
      labelIssue.hidden = true;
      details.hidden = false;
      drawTable();
      details.replaceChildren(evidence(proof,origin));
    } catch (err) {
      proof = null;
      count.textContent = '待核对';
      labelIssue.textContent = err.message;
      labelIssue.hidden = false;
      details.hidden = true;
    }
    cert.bind(proof);
    updateRead(first);
  }
  for (const {field} of fields) field.addEventListener('input',() => updateSpec());
  sample.addEventListener('change',() => {
    const preset = presets[Number(sample.value)];
    if (!preset) return;
    fields.forEach(({field},j) => { field.value = preset[1][j]; });
    updateSpec();
  });
  for (const field of [givenD,givenI]) field.addEventListener('input',() => updateRead());
  zeros.addEventListener('change',() => updateRead());
  updateSpec(true);
}
