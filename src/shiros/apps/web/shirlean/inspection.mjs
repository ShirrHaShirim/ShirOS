import {constructionView} from './single-axis-view.mjs';
import {twistView} from './twist-view.mjs';
import {recoveryView} from './zero-recovery-view.mjs';
import {lineProofView} from './proof-lines-inspection.mjs';
import {faceComparisonView} from './face-comparison-inspection.mjs';
import {faceSpectrumView} from './face-spectrum-inspection.mjs';
import {spectrumTableView} from './spectrum-table-inspection.mjs';
import {wordLevelView} from './word-level-inspection.mjs';
import {allAxesView} from './all-axes-inspection.mjs';
import {finiteExpView} from './finite-exp-inspection.mjs';
import {commonCandidateView} from './common-candidate-inspection.mjs';
import {orbitView} from './orbit-inspection.mjs';
import {finiteAxisView} from './finite-axis-inspection.mjs';
import {coView} from './co-inspection.mjs';
import {caseText} from './varying.mjs';
import {guide} from './guide.mjs';
import {call,product} from './notation.mjs';
import {extendPair} from './extension.mjs';

export function el(tag, cls = '', text) {
  const n = document.createElement(tag);
  if (cls) n.className = 'sl-' + cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

export function button(label, fn, cls = 'btn', hint = label) {
  const b = el('button',cls,label);
  b.type = 'button';
  b.title = hint;
  b.addEventListener('click',fn);
  return b;
}

function group(summary, caption) {
  const details = el('details','disclosure');
  const title = el('summary');
  title.append(el('span','',summary));
  if (caption) title.append(el('small','',caption));
  details.append(title);
  return details;
}

function rules(body) {
  for (const [title,ref,list] of guide) {
    const part = group(title,ref);
    part.open = title === guide[0][0];
    for (const [code,text] of list) {
      const item = el('div','definition');
      item.append(el('code','',code),el('p','',text));
      part.append(item);
    }
    body.append(part);
  }
}

function showBasis(body,report,jump) {
  if (!report?.ok) {
    body.append(el('p','aside','整份源码通过后可查看条件、定义和引用的书稿条目。'));
    return;
  }
  if(report.judgment==='proof-lines')
    body.append(el('p','aside','按声明顺序重建各表。形成和同余逐条核对规则、实参及前提。分离表另核，不作基本判断的前提。'));
  else if(report.judgment==='common-candidate')
    body.append(el('p','aside','先检验基本呈示和两份输入见证，再按指定地址重算输出。结构比较按原指标和实参核验。'));
  else if(report.judgment==='axis-construction')
    body.append(el('p','aside',report.construction.scope));
  else if(report.judgment==='twist')
    body.append(el('p','aside',report.twist.scope+report.twist.rule));
  else if(report.judgment==='zero-recovery')
    body.append(el('p','aside',report.recovery.scope+report.recovery.rule));
  else if(report.judgment==='face-comparison'||report.judgment==='face-delay')
    body.append(el('p','aside',report.faceComparison.scope));
  else if(report.judgment==='face-spectrum')
    body.append(el('p','aside','独立重建正规式及可达记录。每个候选组单独核对，每个协调位置均有后继。'));
  else if(report.judgment==='spectrum-table')
    body.append(el('p','aside','按原稿核对判断方式、每行的侧别、候选、层号和各位置的后续轴号。'));
  else if(report.judgment==='word-level')
    body.append(el('p','aside','原稿给出各列、初项要求与有序词对。按词呈示的构造核验下界及达到下界的代换。'))
  else if(report.judgment==='all-axes')
    body.append(el('p','aside','原稿确定判断方式和指定列。先复核各行的形成，再核验合并及代换。最少树数的下界逐支核验。'));
  else if(report.judgment==='finite-exp')
    body.append(el('p','aside','对无底有限基本呈示检验基本代表条件。指数定理的第 1 项另行判断。'));
  else if(report.judgment==='orbit-presentation')
    body.append(el('p','aside','每个声明在先前条件下核验。完整替换判定使用全部名字和同余条件。各呈示的名字和条件只在本块中有效。'));
  else if(report.judgment==='orbit-input')
    body.append(el('p','aside','等式呈示由各表的运算记录给出。根项的圈、相位和首次返回次数由这些记录和项的构成算出。编号从零起。'));
  else if(report.judgment==='orbit')
    body.append(el('p','aside','根相位、返回参数及各行平方是问题所给的资料。相位从零起，前一相位按周期计算。核验以每张原表为准。'));
  else if(report.judgment==='finite-axis')
    body.append(el('p','aside','源表、目标表各自引入名字。每条同余的两端必须在同一表的先前条件下形成。'));
  else body.append(el('p','aside','条件按声明顺序列出。定理和定义从独立呈示开始，逆树沿用根所在处的条件。条目包括中间步骤。'));
  if (!report.basis.length) body.append(el('p','aside','本稿尚无定义、条件或判断。'));
  for (const [i,b] of report.basis.entries()) {
    const word = b.builtin ? 'ArrowCells · ' : '';
    const block = group(word + b.header,b.kind==='axis-construction'?b.steps+' 个判断':b.kind==='twist'&&report.twist.map?b.steps+' 项核验':(b.kind==='zero-recovery'||b.kind==='twist')?b.steps+' 个位置':b.kind==='judgments'?b.steps+' 个判断已核验':(b.kind==='face-spectrum'||b.kind==='face-comparison'||b.kind==='face-delay')?report.stats.conditions+' 条表记录':b.kind==='spectrum-table'?report.stats.given+' 行，'+report.stats.conditions+' 条禁行':b.kind==='word-level'?report.stats.branches+' 列，'+report.stats.pairs+' 对词':b.kind==='orbit-input'?report.stats.terms+' 个子项，'+report.stats.phases+' 个相位':b.kind==='orbit'?report.stats.phases+' 个相位':b.localLaws?b.conditions.length+' 条呈示条件，'+b.localLaws+' 条全称条件':b.conditions.length ? b.conditions.length+' 条条件' : '无呈示条件');
    block.open = i === 0;
    const view = el('div','basis');
    const lineLink = line => {
      const text = 'L' + line;
      return b.builtin ? el('small','',text) : button(text,() => jump(line),'link','定位到正文第 '+line+' 行');
    };
    if (b.declaredHeader) {
      const declaration = el('div','basis-item');
      declaration.append(lineLink(b.line),el('code','',b.declaredHeader));
      view.append(declaration,el('p','aside','标题列出调用时所需的全部参数，包括定理块内引入的原始名字。'));
    }
    if (b.branch) view.append(el('p','aside',caseText(b.branch)+'。SM92　低位进位机共 '+b.branch.states+' 个可达状态。'));
    if (b.ruler) {
      view.append(el('p','aside','SM84　'+(b.branch?'按本类次序压缩。':'由低到高的间隔为 '+b.ruler.steps.join('、')+'。')+
        '压成每段一格时，各输入的层为 '+b.ruler.levels.map(([name,h])=>name+'='+h).join('，')+'。'+
        '本条核对任意正间隔。分离针对原参数与原条件，代入时可能消失。'));
    }
    if (b.result) {
      const statement = el('div','basis-item');
      statement.append(lineLink(b.resultLine ?? b.line),el('code','',b.result));
      view.append(statement);
    }
    const entries = b.conditions.map(c=>({...c,text:'assume '+c.text})).concat(b.aliases || []);
    for (const c of entries.sort((a,b)=>a.line-b.line)) {
      const row = el('div','basis-item');
      row.append(lineLink(c.line),el('code','',c.text));
      view.append(row);
    }
    if (b.calls.length) {
      const row = el('div','basis-calls');
      row.append(el('strong','','调用'));
      for (const c of b.calls) row.append(c.builtin ? el('code','','ArrowCells.'+c.name) :
        button(c.name,() => jump(c.line),'link','查看定义或定理'));
      view.append(row);
    }
    if(b.kind==='proof-lines'||b.kind==='judgments') {
      for (const rule of b.derivation) view.append(el('p','aside',rule));
    }
    if (b.refs.length) {
      const row = el('div','basis-refs');
      for (const r of b.refs) {
        const item = el('div');
        item.append(el('small','',r.id),el('span','',r.title));
        row.append(item);
      }
      view.append(row);
    }
    block.append(view);
    body.append(block);
  }
}

function drawProof(body, check, jump) {
  const table = el('ol','steps');
  const items = [];
  function reveal(i) {
    items.forEach((item,n) => item.classList.toggle('sl-point', n === i));
    items[i].scrollIntoView({block:'nearest'});
  }
  check.steps.forEach((step,i) => {
    const item = el('li','step');
    items.push(item);
    const meta = el('div','meta');
    if (step.line) meta.append(button(step.reason,() => jump(step.line),'link','定位原声明'));
    else meta.append(el('span','',step.reason));
    for (const index of step.premises) {
      meta.append(button('#' + (index+1),() => reveal(index),'ref','查看前提 ' + (index+1)));
    }
    meta.append(el('small','rule-ref',step.ref));
    const content = el('div','step-content');
    content.append(el('code','',step.text),meta);
    item.append(el('span','index',String(i+1)),content);
    table.append(item);
  });
  body.append(table);
}

function grid(headings, lines) {
  const table = el('table','table');
  const head = table.createTHead().insertRow();
  headings.forEach(h => head.append(el('th','',h)));
  const rows = table.createTBody();
  for (const line of lines) {
    const row = rows.insertRow();
    for (const cell of line) row.append(el('td','',String(cell)));
  }
  return table;
}

function explorePair(c) {
  const section = group('继续扩张','1.1.267');
  const select = el('select','axis'), box = el('div','extension');
  select.setAttribute('aria-label','试算复合轴');
  for (const k of [1,2,3,4,5,6,7,8,12,16,32,64,128]) select.append(new Option('第 ' + k + ' 轴',k));
  select.value = '2';
  const bar = el('div','extension-bar');
  bar.append(select,el('span','','对分开的两个值各做一次相同的构造'));
  const values = el('div');
  function refresh() {
    const k = Number(select.value);
    try {
      const r = extendPair(c.model,c.left,c.right,k);
      const code = 'let u = identity(x, ' + k + ')\nlet w = compose(u, u, axis=' + k + ')\n' +
        'prove source(w, ' + k + ') == x';
      values.replaceChildren(el('code','assignments',code),
        grid(['x','u','w','source(w, ' + k + ')'],r.results),
        el('p','aside','从原表的 ' + r.start + ' 个值扩张到 ' + r.size +
          ' 个值。原值的编号不变。取 ' + k + ' 重源可以读回 x，两个 w 因此也不同。每次试算都从原表开始。'));
    } catch (err) {
      values.replaceChildren(el('p','aside','这次扩张未完成。' + err.message));
    }
  }
  select.onchange = refresh;
  section.ontoggle = () => { if (section.open && !values.firstChild) refresh(); };
  box.append(bar,values);
  section.append(box);
  return section;
}

function drawModel(body,c) {
  const {faces,lifts,products} = c.model;
  const header = el('div','distinction');
  for (const [term,value] of [[c.a,c.left],[c.b,c.right]]) {
    const row = el('div');
    row.append(el('code','',term),el('strong','', '= ' + value));
    header.append(row);
  }
  body.append(header,el('p','aside','此赋值满足当前 ' + c.equations + ' 条条件，两项的值不同。有限部分结构可依 1.1.267 扩张，保留已指定的值。'));
  const ve = group('名字赋值',c.variables.length + ' 个名字');
  ve.open = true;
  ve.append(el('code','assignments',c.variables.map(([n,i]) => n + ' = ' + i).join('    ')));
  const fb = group('取面表',faces.length + ' 个值');
  fb.append(grid(['值','源 s','靶 t'],faces.map(([s,t],i) => [i,s,t])));
  const op = group('已指定的运算',lifts.length + products.length + ' 条');
  const rows = [...lifts.map(([x,z]) => [call('identity',x),z]),
    ...products.map(([k,y,x,z]) => [product(y,k,x),z])];
  if (rows.length) op.append(grid(['输入','取值'],rows));
  else op.append(el('p','aside','本次判断只用到了取面。'));
  body.append(ve,fb,op,explorePair(c));
}

function choices(box, labels, initial, choose) {
  const items = labels.map((label,i) => button(label,() => select(i),'choice'));
  function select(i) {
    items.forEach((b,j) => b.setAttribute('aria-pressed', String(i === j)));
    choose(i);
  }
  box.replaceChildren(...items);
  select(initial);
}

function showArrow(body,info) {
  const title=el('strong','outcome',info.found?'已有一支箭':'旧呈示中没有这支箭');
  body.append(title,el('code','assignments',info.from+' → '+info.to));
  if(info.found) {
    if(info.witness)body.append(el('code','assumption',info.witness));
    body.append(el('p','aside','以下行号代表共用的子项。先验两条支路，再按接续或高一轴的复合得到下一行。最后核对两个端点。'),
      grid(['行号','所取项','源','靶'],info.program));
  } else {
    body.append(el('p','aside','有向对中缺少 '+info.left+' → '+info.right+
      '。此表含每个对角和已有胞的面边，沿接续与同轴复合均闭合。自由补入没有规定的运算后，这对旧值之间仍不能出现箭。见 SM93.11。'));
    const g=group('有向关系',info.relation.length+' 对非对角项');
    g.open=info.relation.length<=10;
    g.append(info.relation.length ? grid(['起点','终点'],info.relation) : el('p','aside','只有对角项。'));
    body.append(g);
    drawModel(body,{...info,a:info.from,b:info.to});
  }
}
const scanLabels={unformed:'接缝不合',equal:'同余',distinct:'不同余',yes:'有旧箭',no:'无旧箭'};
function showScan(body,r){
  const result=b=>scanLabels[b.outcome]+(b.outcome==='unformed'?' · L'+b.line+' 第 '+b.axis+' 轴':'');
  body.append(el('strong','outcome',r.branches.length+' 个非空分区 · '+r.states+' 个读位状态'),
    el('p','aside','固定本行以前的呈示。把正整数减一，从低位同时读入，保留所有可达状态。每行的实例只用来定位该分区。'));
  const controls=el('form','scan-form'), fields=[],out=el('output','scan-output');
  for(const name of r.params){
    const label=el('label','',name), f=el('input');
    f.type='text'; f.name=name; f.inputMode='numeric'; f.value='1'; f.maxLength=500;
    f.autocomplete='off'; label.append(f);controls.append(label);fields.push(f);
  }
  const code=(t,v)=>t.mod?String(v):v<0?'< 0':v>0?'> 0':'= 0';
  const read=()=>{
    if(fields.some(f=>!/^[0-9]{1,500}$/.test(f.value)||!BigInt(f.value))){
      out.textContent='各参数须为正整数，最多 500 位。';return;
    }
    const point=fields.map(f=>BigInt(f.value));
    const vs=r.tests.map(({expr,mod})=>{
      const n=point.reduce((a,x,i)=>a+BigInt(expr[i+1])*x,BigInt(expr[0]));
      if(!mod)return n<0n?-1:n>0n?1:0;
      const d=BigInt(mod);return Number(((n%d)+d)%d);
    });
    const index=r.branches.findIndex(b=>b.values.every((v,i)=>v===vs[i]));
    out.textContent=index<0?'未能定位分区':'第 '+(index+1)+' 区　'+result(r.branches[index]);
  };
  controls.addEventListener('submit',e=>{e.preventDefault();read()});
  controls.addEventListener('input',read);
  controls.append(out); read();
  body.append(controls);
  const rows=r.branches.map((b,i)=>[i+1,...r.tests.map((t,j)=>code(t,b.values[j])),b.example.join(', '),result(b)]);
  const g=group('完整分区',r.kind==='classifyArrow'?'SM96.12 · 两端间的箭':'SM96.8 · 形成与同余');
  g.open=true;
  g.append(grid(['区',...r.tests.map(t=>t.label),r.params.join(', ')+' 举例','判断'],rows));body.append(g);
  body.append(el('p','aside','所有分支都先查子树，缺缝处列出第一处失败。回放会重新生成分区并逐行核对。'));
}
function showFilling(body,r) {
  body.append(el('strong','outcome',r.solutions.length+' 份填写 · 按原有同余去重'),
    el('p','aside','按 SM92.25、SM96.15 从有复合或提升的圈沿分解取候选。逐份验接缝和等式，未添入任何假设。'));
  if(r.solutions.length)body.append(grid(r.names,r.solutions));
  const sources=group('候选从哪里来',r.names.length+' 个待填名');
  sources.open=!r.solutions.length;
  sources.append(grid(['待填名','分解路径','取候选依据','候选值'],r.origins.map((x,i)=>
    [r.names[i],x.path.join(' → '),x.kind==='lift'?'旧提升的输入（该段 '+x.lifts+' 次）':'第 '+x.axis+' 轴'+(x.slot===1?'后行支':'先行支')+
      (x.height?'，下读 '+x.height+' 重源':''),r.candidates[i].join('，')||'无'])));
  body.append(sources);
  if(r.trials){
    const list=group('代入的全部结果',r.trials+' 种搭配');
    list.open=r.trials<=8&&r.trials!==r.solutions.length;
    list.append(grid([...r.names,'结果'],r.checks.map(c=>[...c.values,c.failed?'L'+c.failed+' '+c.kind:'成立'])));
    body.append(list);
  }
}
function judgment(body,row,jump,follow) {
  if(row.co){coView(body,row,follow,{el,button,grid,group});return;}
  if(row.arrowProof)showArrow(body,row.arrowProof);
  if(row.scan){showScan(body,row.scan);return}
  if(row.filling)showFilling(body,row.filling);
  if (row.signatures) {
    for (const item of row.signatures) {
      const block = group(item.head,item.assumptions.length + ' 条条件');
      for (const a of item.assumptions) block.append(el('code','assumption','assume ' + a));
      block.append(el('code','assignments','show ' + item.goal));
      body.append(block);
    }
  }
  if (row.tree) {
    const lines = [];
    for (const n of row.tree.graph) {
      for (const t of n.sides) {
        lines.push([n.id + ' · ' + n.x, (n.same ? '共用 ' : '') + t.y,
          (t.side === 'L' ? 'left ' : 'right ') + t.k, t.targets.join(', ')]);
      }
    }
    body.append(el('p','aside','根状态 ' + row.tree.name + '。从任一状态按位置读出下一状态，重复的目标仍逐位置核对。'),
      grid(['状态 · 主胞','逆候选','侧轴','后继（按位置）'],lines));
  }
  for (const given of row.givens) body.append(el('code','assumption',row.statement || given));
  if (!row.checks.length) {
    if(row.arrowProof||row.filling)return;
    if (row.kind === 'check' || row.kind === 'show' || row.kind === 'prove')
      body.append(el('p','aside','由已声明的名字、处处定义的一元运算或先前已通过的接合条件形成。'));
    else if (row.state === 'given') body.append(el('p','aside','本行作为呈示的已知条件。'));
    return;
  }
  const nav = el('div','checks'), details = el('div','detail');
  const failed = row.checks.findIndex(c => !c.accepted);
  const manual = row.checks.findIndex(c => c.explicit);
  const start = failed >= 0 ? failed : manual >= 0 ? manual :
    Math.max(0,row.checks.findIndex(c => !c.label.includes('接合')));
  const short = c => {
    if (c.label.startsWith('源靶 · ')) return c.label.slice(5);
    if (c.label.startsWith('复合 · ')) return c.label.slice(5);
    return c.label;
  };
  if (row.checks.length > 1) body.append(nav);
  body.append(details);
  const labels = row.checks.map(short);
  const seen = new Map();
  choices(nav,row.checks.map((c,i) => {
    const title = labels[i], n = (seen.get(title) || 0) + 1;
    seen.set(title,n);
    const suffix = labels.indexOf(title) !== labels.lastIndexOf(title) ? ' ' + n : '';
    return (c.accepted ? '' : '× ') + title + suffix;
  }),start,i => {
    const c = row.checks[i];
    const label = el('div','claim');
    label.append(el('code','',c.equal ? c.a + ' == ' + c.b : call('separate',c.a,c.b)),
      el('span','',c.equal ? c.steps.length + ' 步' : '分离表'));
    details.replaceChildren(label);
    if (c.equal) drawProof(details,c,jump);
    else drawModel(details,c);
  });
  if (failed >= 0) nav.children[failed].scrollIntoView({block:'nearest',inline:'nearest'});
}

function rowList(box,rows,jump,report,follow) {
  const list = el('div','results'), detail = el('section','evidence');
  if (!rows.length) {
    box.append(el('p','aside',report.ok ? '呈示已经形成。用 prove 检查结论，或用 compare 比较两项。' : '请修正当前行后重新检查。'));
    return;
  }
  const selected = Math.max(0,rows.findIndex(r => r.state === 'failed' || r.co));
  const entries = [];
  function select(index, move) {
    const row = rows[index];
    entries.forEach((e,i) => e.setAttribute('aria-pressed',String(index === i)));
    if (move) jump(row.line,row.column);
    detail.replaceChildren();
    const title = el('div','evidence-title');
    const axis=row.judgment==='finite-axis';
    const common=row.judgment==='common-candidate';
    const orbit=row.judgment==='orbit-presentation'||row.judgment==='orbit'||row.judgment==='orbit-input';
    const construction=row.judgment==='axis-construction';
    const twist=row.judgment==='twist';
    const recovery=row.judgment==='zero-recovery';
    const comparison=row.judgment==='face-comparison'||row.judgment==='face-delay';
    const faces=row.judgment==='face-spectrum';
    const table=row.judgment==='spectrum-table';
    const words=row.judgment==='word-level';
    const allAxes=row.judgment==='all-axes';
    const basic=row.judgment==='finite-exp';
    const byLine=row.judgment==='proof-lines';
    const label = row.judgment==='judgments'?'判断 '+row.step:byLine?(row.separation?'分离与形成':'逐行核验'):construction?report.construction.title:twist?report.twist.title:recovery?report.recovery.title:comparison?report.faceComparison.title:faces?report.faceSpectrum.title:table?report.spectrumTable.title:words?report.wordLevel.title:allAxes?report.allAxes.title:basic?report.finiteExp.title:common?report.commonCandidate.title:row.judgment==='orbit-presentation'?report.presentation.title:row.judgment==='orbit-input'?'有限表的根项':orbit?'周期提升表':axis?'有限轴判定':row.co?'逆谱与见证':row.scan?'全参数判断':row.filling?'联立填写':row.arrowProof?'已有箭的判定':row.tree ? '见证图' : row.signatures ? '基础库' : row.state === 'given' ? '给定条件' :
      row.state === 'failed' ? '定位' : row.checks.length ? '逐步验算' : '行说明';
    title.append(el('strong','',label),button('第 ' + row.line + ' 行',() => jump(row.line,row.column),'link'));
    if (row.scope) title.append(el('span','scope',row.scope));
    detail.append(title);
    if(row.judgment==='judgments' && row.state==='proved'){
      const record=report.certificate.upper??report.certificate.from??report.certificate;
      const refs=record.steps[row.step-1][2];
      for(const [i,j] of refs.entries()){
        const cited=report.rows[j-1];
        const line=el('div','judgment-premise');
        line.append(button('前提 '+(i+1)+' · 判断 '+j,()=>select(j-1,true),'link','转到稿行 '+cited.line),
          el('code','',cited.raw));
        detail.append(line);
      }
    }
    if(row.branch) detail.append(el('p','aside',caseText(row.branch)+'。'+row.branch.states+' 个可达状态，正整数解已按全部可达次序划分。'));
    for (const c of row.cases||[]) detail.append(el('p','aside',c.name+' · '+caseText(c)));
    if(row.classification&&!row.arrowProof) detail.append(el('strong','outcome',row.note));
    if(row.ruler) detail.append(el('p','aside',row.ruler.levels.map(p=>p.join('=')).join('，')+'　·　每段一格时各参数所在的层'));
    if(row.family && row.statement) {
      detail.append(el('code','assumption',row.statement),
        el('p','aside','下列逐步验算把每个正间隔压成一格。分离只对代入前的呈示成立。'));
    }
    if (row.inTheorem && row.conditionCount && isGoal(row)) {
      const local = group('定理条件',row.conditionCount + ' 条');
      for (const previous of report.rows) {
        if (previous.line >= row.line) break;
        if (previous.line <= row.scopeStart) continue;
        if (previous.family && previous.kind==='let') {
          const item=el('div','basis-item');
          item.append(button('L'+previous.line,()=>jump(previous.line),'link','定位到别名'),
            el('code','',previous.statement));
          local.append(item);
        }
        for (const text of previous.givens) {
          const item = el('div','basis-item');
          item.append(button('L'+previous.line,() => jump(previous.line),'link','定位到条件'),
            el('code','',previous.statement || 'assume ' + text));
          local.append(item);
        }
      }
      local.open = row.conditionCount === 1;
      detail.append(local);
    }
    if ((!row.scan&&!row.tree&&!row.filling&&!row.arrowProof&&!row.classification || row.state==='failed') && (row.state === 'failed' || !row.checks.length || row.givens.length))
      detail.append(el('p','explain',table?report.summary:words||basic||common||orbit?report.summary+row.note:row.note));
    if(byLine)lineProofView(detail,row,report,{el,button,group,jump});
    else if(construction)constructionView(detail,row,report,{el,button,follow});
    else if(twist)twistView(detail,report,{el,button,grid,jump});
    else if(recovery)recoveryView(detail,report,{el,button,grid,jump});
    else if(comparison)faceComparisonView(detail,row,report,{el,button,grid,group,jump,follow});
    else if(faces)faceSpectrumView(detail,row,report,{el,button,grid,group,jump,follow});
    else if(table)spectrumTableView(detail,report,{el,button,grid,group,jump});
    else if(words)wordLevelView(detail,report,{el,button,grid,group,jump});
    else if(allAxes)allAxesView(detail,report,{el,button,grid,group,jump});
    else if(basic)finiteExpView(detail,report,{el,button,grid,group,jump});
    else if(common)commonCandidateView(detail,report,{el,button,grid,group,jump});
    else if(orbit)orbitView(detail,report,{el,button,grid,group,jump});
    else if(axis)finiteAxisView(detail,report,{el,button,grid,group});
    else judgment(detail,row,jump,follow);
    detail.scrollTop = 0;
    if (move && window.matchMedia('(max-width: 720px)').matches)
      detail.scrollIntoView({block:'nearest'});
  }
  rows.forEach((r,i) => {
    const b = button('',() => select(i,true),'result',r.raw);
    const icon = r.judgment==='spectrum-table'?(report.answer==='yes'?'是':'否'):r.judgment==='word-level'?'已验':r.judgment==='all-axes'?(r.state==='verified'?'已验':r.state==='refuted'?'无解':'有解'):r.state==='blocked'?'未判':(r.judgment==='finite-exp'||r.judgment==='orbit-presentation'||r.judgment==='orbit'||r.judgment==='orbit-input')?(r.state==='proved'?'是':'否'):r.state==='refuted'?'反证':r.state==='insufficient'?'不足':r.state === 'failed' ? '×' : r.state === 'separated' ? '分离' : r.state === 'unformed' ? '缺缝' : r.state==='excluded'?'无箭':
      r.state === 'given' ? '前提' : r.state === 'open' ? '…' : r.state === 'proved' ? '✓' : '·';
    const title = r.state === 'failed' ? r.raw || r.note :
      ['given','declared','alias'].includes(r.state) ? r.raw : r.statement || r.note || r.raw;
    b.dataset.result = r.state;
    b.dataset.line = r.line;
    const claim = el('div','result-claim');
    if (r.inTheorem && isGoal(r)) claim.append(el('small','context-label',r.scope + ' · ' +
      (r.conditionCount ? r.conditionCount + ' 条条件' : '无呈示条件')));
    if (r.branch && isGoal(r)) claim.append(el('small','context-label','第 '+r.branch.index+' 类 · '+(r.branch.conditions.join('，')||'全部正整数')));
    claim.append(el('code','',r.classification?r.note:title));
    b.append(el('span','line','L' + r.line),claim,el('span','verdict',icon));
    entries.push(b);
    list.append(b);
  });
  box.append(list,detail);
  select(selected,false);
  if (selected) list.scrollTop = entries[selected].offsetTop - list.offsetTop;
}

const isGoal = r => r.goal===true || r.kind==='coGoal' || ['prove','compare','check','separate','classify','classifyArrow','findArrow','noArrow','apply','cylinder','show'].includes(r.kind) || r.tree || r.filling;
export function inspect(container,report,jump,tab = 0,follow,tools) {
  const nav = el('div','tabs'), box = el('div','output');
  container.replaceChildren(nav,box);
  const rows = report?.rows || [];
  const locate=(report?.judgment==='axis-construction'||report?.judgment==='twist'||report?.judgment==='zero-recovery'||report?.judgment==='judgments'||report?.judgment==='proof-lines'||report?.judgment==='face-delay'||report?.judgment==='face-comparison'||report?.judgment==='face-spectrum'||report?.judgment==='spectrum-table'||report?.judgment==='word-level'||report?.judgment==='all-axes'||report?.judgment==='finite-exp'||report?.judgment==='common-candidate'||report?.judgment==='orbit-presentation'||report?.judgment==='orbit'||report?.judgment==='orbit-input')?(line,column)=>jump(line,column,true):jump;
  const goals = rows.filter(r => isGoal(r) || r.state === 'failed');
  const count = report?.stats?.goals;
  const labels = ['判断' + (count ? ' ' + count : ''),'呈示与各行','规则','依据'];
  choices(nav,labels,tab,i => {
    box.replaceChildren();
    box.dataset.view = ['goals','lines','guide','basis'][i];
    if (i === 2) { rules(box); return; }
    if (i === 3) { showBasis(box,report,locate); return; }
    if (!report) {
      box.append(el('p','aside','修改后按 Ctrl + Enter 重新检查。'));
      return;
    }
    rowList(box,i === 0 ? goals : rows,locate,report,follow);
    if(i===0&&tools)box.prepend(tools);
  });
}
