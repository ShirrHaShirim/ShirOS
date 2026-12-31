// Finite table exploration. The same module is used offline and in ShirLean.
import {analyze, verify, MAX_SIZE} from './OneTable.mjs';
import {tableSource} from './table-source.mjs';

const range = n => Array.from({length:n}, (_,i) => i);
const grid = (n, f) => range(n).map(i => range(n).map(j => f(i,j)));
const examples = [
  ['五个记号', grid(5, (i,j) => (1 + 2*(i+j)) % 5), 3, 3],
  ['两位互换', grid(4, (a,b) => ((a^b)>>1) ^ (((a^b)&1)<<1) ^ 1), 2, 3],
  ['取平均', grid(5, (a,b) => 3*(a+b)%5), 1, 2],
  ['三元反例', grid(3, (a,b) => (7-a-b)%3), 0, 0],
  ['不能消去', grid(3, (a,b) => Math.min(a,b)), 1, 2],
];
const elt = (tag,cls='',text='') => {
  const n=document.createElement(tag);
  if(cls) n.className='st-'+cls;
  if(text!=='') n.textContent=text;
  return n;
};
function btn(label, fn, cls='button'){
  const b=elt('button',cls,label); b.type='button';
  b.addEventListener('click',fn); return b;
}
function download(file,text){
  const a=elt('a');
  const src=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
  a.href=src; a.download=file;
  try{a.click()}finally{setTimeout(()=>URL.revokeObjectURL(src),3000)}
}
function labeled(title,control){
  const label=elt('label','field');
  label.append(elt('span','label',title),control);
  control.setAttribute('aria-label',title);
  return label;
}
function parse(text){
  if(!text.trim()) throw Error('请按行写出一张非空表。');
  if(text.length>65536) throw Error('输入过长。请只保留本次要读的表。');
  const clean=text.trim();
  if(clean[0]==='[' || clean[0]==='{'){
    let data;
    try{ data=JSON.parse(clean); }catch{throw Error('JSON 格式有误。可直接每行写一行数字，用空格隔开。');}
    return Array.isArray(data)? {table:data}: data;
  }
  return {table:clean.split(/\r?\n/).map((line,i)=>line.trim().split(/[,\s，]+/).map(t=>{
    if(!/^[0-9]+$/.test(t)) throw Error('第 '+(i+1)+' 行有一格不是非负整数。');
    return Number(t);
  }))};
}
const print = t => t.map(row=>row.join(' ')).join('\n');
const basis = ['原合支','加法','内根乘法','整树代入'];
const glyphs = ['C','+','×','∗'];
function explanation(report){
  const w=report.witness||{};
  if(report.law==='swap')return 'C('+w.a+', '+w.b+') = '+w.left+'，交换后是 '+w.right+'。';
  if(report.law==='cancel')return 'C('+w.a+', '+w.b+') = C('+w.a+', '+w.c+') = '+w.left+'，但 '+w.b+' 和 '+w.c+' 不同。';
  if(report.law==='rectangle')return '四角依次取 '+[w.a,w.b,w.c,w.d].join('、')+'。按行先合得 '+w.left+'，按列先合得 '+w.right+'。';
  return '';
}
function shorter(name,r,a,memo=new Map()){
  if(memo.has(a))return memo.get(a);
  const p=r.trees[r.roots[a]];
  if(!p)return '—';
  if(p.left===undefined)return name;
  const x=shorter(name,r,r.trees[p.left].value,memo);
  const y=shorter(name,r,r.trees[p.right].value,memo);
  const t=x.length+y.length>62?'T'+r.roots[a]:'C('+x+', '+y+')';
  memo.set(a,t);return t;
}
export function tablePanel(root,{openDraft}={}){
  root.classList.add('st-model');
  const sidebar=elt('section','side'), work=elt('section','work');
  const sample=elt('div','examples'), input=elt('textarea','matrix'), o=elt('input','origin');
  const left=elt('select','operand'),right=elt('select','operand');
  const controls=elt('div','controls'), unit=elt('div','units'), desc=elt('p','note');
  const go=btn('检验并恢复',()=>compute(),'go');
  const links=elt('div','links'),out=elt('p','state'),result=elt('div','result');
  const values=elt('div','values'), nav=elt('div','nav'), gridBox=elt('div','gridbox');
  const facts=elt('div','facts'),walk=elt('div','walk'), statement=elt('div','statement');
  let table,r,mode=2,selection=[3,3],source,hot, sampleNo=0;
  const labels=['输入','换支','消去','矩形'];
  const rawFile=btn('题目 JSON',()=>download('table.json',JSON.stringify({table,o:r.o},null,2)+'\n'));
  const analysisFile=btn('运算报告',()=>download('report.json',JSON.stringify(r,null,2)+'\n'));
  const proofFile=btn('原稿 .shir',()=>download('table.shir',source));
  const draft=btn('复制为新稿',()=>openDraft?.(source),'go');
  const proofNote=elt('p','note');
  input.rows=5; input.spellcheck=false; input.autocapitalize='off';
  input.setAttribute('aria-keyshortcuts','Control+Enter Meta+Enter');
  o.type='number';o.min=0;o.step=1;o.inputMode='numeric';o.max=MAX_SIZE-1;
  controls.append(labeled('原点 o',o),go);
  const data=elt('div','data');
  data.append(labeled('合支表 C',input),controls);
  sample.setAttribute('role','group'); sample.setAttribute('aria-label','合支表算例');
  examples.forEach(([name],i)=>sample.append(btn(name,()=>choose(i),'sample')));
  const foot=elt('div','side-foot');
  const intro=elt('p','note','第 a 行、第 b 列写 C(a, b)。编号从 0 开始。可改任一格，或粘贴题目 JSON。');
  const hints=elt('details','hints');
  hints.append(elt('summary','','三条检验的含义'),
    elt('p','note','换支要求 C(a, b) = C(b, a)。消去要求每行各值不重复。'),
    elt('p','note','矩形要求四角按行合、再按列合，与先按列再按行得到同一值。'),
    elt('code','eq','C(C(a,b), C(c,d))\n = C(C(a,c), C(b,d))'),
    elt('p','note','三条都过以后，方程 C(z, o) = C(a, b) 在原表中有唯一解 z，它给出 a + b。'));
  links.append(rawFile,analysisFile,proofFile);
  if(openDraft) links.append(draft);
  foot.append(hints,links,proofNote);
  sidebar.append(sample,data,intro,foot);
  out.setAttribute('role','status');
  const operands=elt('div','choices');
  operands.append(labeled('左项 a',left),labeled('右项 b',right));
  const top=elt('div','top');
  top.append(operands,unit);
  for(const [m,label] of basis.entries())nav.append(btn(label,()=>{mode=m;showGrid(true)},'tab'));
  nav.setAttribute('role','group');nav.setAttribute('aria-label','选择一张结果表');
  gridBox.tabIndex=0;
  const display=elt('div','display');
  display.append(nav,gridBox);
  result.append(top,values,display,desc,facts,walk);
  work.append(out,statement,result);
  root.replaceChildren(sidebar,work);
  function choose(i){
    const [,t,a,b]=examples[i];
    sampleNo=i;
    input.value=print(t);o.value=0;
    selection=[a,b];mode=i===2?1:2;
    compute();
  }
  function mark(){
    [...sample.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===sampleNo)));
  }
  function state(state,text){
    out.dataset.state=state;out.textContent=text;
  }
  function reset(){
    r=null;source=null;
    result.hidden=statement.hidden=links.hidden=true;
    proofNote.textContent='';
  }
  function dirty(){
    sampleNo=-1;mark();reset();
    state('dirty','输入已改。按 Ctrl + Enter 重新检验。');
  }
  function compute(){
    reset();mark();
    try{
      const data=parse(input.value);
      if(!Array.isArray(data?.table))throw Error('题目须含 table 数组，也可直接输入矩阵。');
      table=data.table;
      if(Object.hasOwn(data,'o')){
        if(!Number.isInteger(data.o))throw Error('JSON 中的 o 须为整数。');
        o.value=data.o;
      }
      const origin=o.value===''?NaN:Number(o.value);
      r=analyze(table,origin);
      if(!r.ok){
        const k=labels[['input','swap','cancel','rectangle'].indexOf(r.law)];
        state('error',(k||'表')+'未通过');
        statement.textContent=[r.message,explanation(r)].filter(Boolean).join(' ');
        statement.hidden=false;return;
      }
      if(!verify(table,origin,r)) throw Error('运算报告未通过重算。');
      input.value=print(table);
      o.max=r.n-1;
      const ids=range(r.n);
      for(const [i,p] of [left,right].entries()){
        p.replaceChildren(...ids.map(a=>new Option(String(a),String(a))));
        if(!ids.includes(selection[i]))selection[i]=origin;
        p.value=String(selection[i]);
      }
      state('ok','换支、消去、矩形均通过。'+(r.full?'原点生成全表。':'原点只能生成 '+r.generated.length+' 个值。'));
      unit.replaceChildren(elt('span','chip','加法零元 '+r.o),elt('span','chip','乘法单位 '+r.h));
      result.hidden=links.hidden=false;
      render(true);
      work.scrollTop=0;
    }catch(e){
      reset();state('error',String(e.message||'题目有误。'));
    }
  }
  function showGrid(rebuild){
    if(!r?.ok)return;
    const [a,b]=selection, domain=mode<2?range(r.n):r.generated;
    const rows=[table,r.addition,r.multiplication,r.substitution][mode];
    [...nav.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===mode)));
    const on=domain.includes(a)&&domain.includes(b);
    if(rebuild){
      const matrix=elt('table','grid'), head=elt('thead'), header=elt('tr'), body=elt('tbody');
      matrix.setAttribute('aria-label',basis[mode]+'的计算表');
      header.append(elt('th','op',glyphs[mode]));
      for(const i of domain){const t=elt('th','',String(i));t.scope='col';header.append(t);}
      head.append(header);matrix.append(head,body);
      for(const [i,y] of domain.entries()){
        const tr=elt('tr'),title=elt('th','',String(y));title.scope='row';tr.append(title);
        for(const [j,x] of domain.entries()){
          const td=elt('td'),u=btn(String(rows[i][j]),()=>{
            selection=[y,x];left.value=String(y);right.value=String(x);render(false);
          },'cell');
          u.setAttribute('aria-label',basis[mode]+'，左项 '+y+'，右项 '+x+'，结果 '+rows[i][j]);
          td.append(u);tr.append(td);
        }
        body.append(tr);
      }
      gridBox.replaceChildren(matrix);
      gridBox.scrollLeft=0;gridBox.scrollTop=0;
    }
    const t=gridBox.firstChild;
    for(const n of t.querySelectorAll('[data-picked]'))delete n.dataset.picked;
    hot=null;
    if(on){
      const l=domain.indexOf(a), g=domain.indexOf(b)+1;
      hot=t.tBodies[0].rows[l].cells[g];
      for(const cell of [hot,t.tHead.rows[0].cells[g],t.tBodies[0].rows[l].cells[0]])cell.dataset.picked='yes';
      if(rebuild&&t.offsetWidth>gridBox.clientWidth){
        gridBox.scrollLeft=Math.max(0,hot.offsetLeft-gridBox.clientWidth/2);
        gridBox.scrollTop=Math.max(0,hot.offsetTop-gridBox.clientHeight/2);
      }
    }
    const notes=[
      '点表中任一格可选左右两项。表头沿用原来的编号。',
      '固定右端为原点。在原表的这一列查找 C(a, b)，得到的行号就是 a + b。',
      '每对内根贡献一项，作用层数相加。乘法单位是只合一次的值 h。',
      '在左树每片叶的位置，填入同一棵右树。代入单位是独叶 o。'
    ];
    desc.textContent=!on?'有输入在原点生成的部分以外。表中只列可用的值，点击任意格可换一对。':notes[mode];
  }
  function render(rebuild){
    if(!r?.ok)return;
    const [a,b]=selection, i=r.generated.indexOf(a), j=r.generated.indexOf(b);
    const both=i>=0&&j>=0;
    const vals=[table[a][b],r.addition[a][b],both?r.multiplication[i][j]:null,both?r.substitution[i][j]:null];
    values.replaceChildren();
    for(const [k,t] of ['C('+a+', '+b+')',a+' + '+b,a+' × '+b,a+' ∗ '+b].entries()){
      const v=elt('div','item');v.append(elt('span','key',t),elt('strong','val',vals[k]===null?'—':String(vals[k])));
      values.append(v);
    }
    showGrid(rebuild);
    const line='C('+vals[1]+', '+r.o+') = C('+a+', '+b+') = '+vals[0];
    const info=elt('p','note','移位 V 依次取值 '+r.V.join('、')+'。由 o 可生成 '+r.generated.join('、')+'。');
    facts.replaceChildren(elt('code','eq',line),info);
    if(both){
      const t=shorter('o',r,a),u=shorter('o',r,b);
      const m=vals[2],w=vals[3];
      const math=elt('p','note','用 '+m+' 记这里的内根乘积。整树代入为 '+a+' + '+b+' + V('+m+') + V('+m+') − '+m+' = '+w+'，运算都在复原的加法表中进行。');
      facts.append(elt('code','eq',a+' = '+t+(a===b?'':'\n'+b+' = '+u)),math);
    }else facts.append(elt('p','note','— 表示这里没有指定乘法或代入。选取由 o 生成的两个输入就能继续计算。'));
    const tree=elt('details','steps');tree.append(elt('summary','','查看从原点生成各值的 '+r.trees.length+' 步记录'));
    tree.append(elt('pre','trace',r.trees.map((t,k)=>'T'+k+' = '+(k?'C(T'+t.left+', T'+t.right+')':'o')+' = '+t.value).join('\n')));
    walk.replaceChildren(tree);
    source=null;
    try{
      if(r.n>8)throw Error('表超过 8 行，保留数值报告。逐格原稿仅为 8 行以内的表生成。');
      source=tableSource(table,r,a,b);
      proofNote.textContent='原稿把合支表逐格列作条件，核对本次取值。'+(openDraft?'复制后可在 ShirLean 检查和回放。':'可在 ShirLean 打开 .shir 检查。');
    }catch(e){proofNote.textContent=String(e.message||'此表无法生成原稿。');}
    draft.hidden=proofFile.hidden=!source;
  }
  input.addEventListener('input',dirty);o.addEventListener('input',dirty);
  for(const p of [left,right])p.addEventListener('change',()=>{selection=[Number(left.value),Number(right.value)];render(false)});
  root.addEventListener('keydown',e=>{
    if(!e.isComposing && (e.ctrlKey||e.metaKey)&&e.key==='Enter'){
      e.preventDefault();e.stopPropagation();if(!e.repeat)compute();
    }
  });
  choose(0);
  return {focus:()=>input.focus({preventScroll:true})};
}
