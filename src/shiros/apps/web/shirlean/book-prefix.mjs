import {
  PREFIX_EXAMPLES, PREFIX_LIMITS, prefixCount, comparePrefixes, replayPrefixes
} from './prefix-count.mjs';

function el(tag,kind,...children) {
  const node=document.createElement(tag);
  if (kind) node.className='sl-bp-'+kind;
  node.append(...children);
  return node;
}
const box=(kind,...items)=>el('div',kind,...items);
const note=(...items)=>el('p','note',...items);
const heading=title=>el('h4','heading',title);
function aria(node,label) { node.setAttribute('aria-label',label); return node; }
function action(title,run,kind='button') {
  const b=el('button',kind,title);
  b.type='button';
  b.addEventListener('click',run);
  return b;
}
function field(label,limit) {
  const x=aria(el('input','input'),label);
  x.type='text';
  x.inputMode='numeric';
  x.autocomplete='off';
  x.spellcheck=false;
  x.maxLength=limit+1;
  return x;
}
function report(kind='message') {
  const p=el('p',kind);
  p.setAttribute('role','status');
  p.setAttribute('aria-atomic','true');
  return p;
}
function message(node,text,state='') {
  node.textContent=text;
  node.dataset.state=state;
  node.hidden=!text;
}
function table(name,headers,rows) {
  const t=aria(el('table','table'),name);
  const head=el('tr',''),body=el('tbody','');
  for (const title of headers) {
    const th=el('th','',title);
    th.scope='col'; head.append(th);
  }
  for (const cells of rows) {
    const tr=el('tr','');
    cells.forEach((c,i)=>{
      const cell=el(i?'td':'th','',c);
      if (!i) cell.scope='row';
      tr.append(cell);
    });
    body.append(tr);
  }
  t.append(el('thead','',head),body);
  return t;
}
function natural(text,min,maxDigits) {
  return text.length>0 && text.length<=maxDigits && !/[^0-9]/u.test(text) && BigInt(text)>=min;
}
const sub={2:'₂',3:'₃',5:'₅'};
const power=(p,n)=>String(p)+String(n).replace(/[0-9]/gu,d=>'⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)]);
const models={
  decimal:{same:[1,3],different:[1,2],formula:'二和五的重数相加，和为偶数读 1，奇数读 −1。'},
  two:{same:[1,3],different:[1,2],formula:'只看二的重数，偶数读 1，奇数读 −1。五只参与进制，不参与读数。'},
  decimal4:{same:[1,9],different:[1,6],formula:'先按二和五的重数之和定正负。除尽二后，奇数模四余三就再变号。'},
  decimal8:{same:[1,3],different:[1,14],formula:'先按二和五的重数之和定正负。除尽二后，奇数模八余五或余七就再变号。'},
  six414:{same:[15,177],different:[4,31],formula:'除尽二后，模 16 余 ±5ⁱ 时第一项取 rⁱ，r 的阶为四。除尽三后，平方模 27 得到第二项。'}
};

// A user may try any positive high segment, including one different from the
// separating witness. Read the resulting positive lengths from the definitions.
function readLength(id,d) {
  let u=d,v=d,sign=1;
  while (u%2n===0n) { u/=2n; sign=-sign; }
  if (id==='six414') {
    while (v%3n===0n) v/=3n;
    const factor=['1','r³','r','r²','r²','r','r³','1'][Number(u%16n)/2-.5];
    return '('+factor+', '+(v*v%27n)+')';
  }
  if (id!=='two') while (v%5n===0n) { v/=5n; sign=-sign; }
  if (id==='decimal4' && u%4n===3n) sign=-sign;
  if (id==='decimal8' && (u%8n===5n || u%8n===7n)) sign=-sign;
  return String(sign);
}
function tagText(row) {
  if (row.singular.length) return '独占，'+row.singular.map(p=>p+'^L').join('、')+' 整除低段';
  return row.T.map(({p,t})=>'T'+sub[p]+' = '+t).join('，');
}
function verified(result) {
  if (result.method==='identity') return '两份低段完全相同，逐项相等。';
  if (result.method==='period') return '已遍验 '+result.checked+' 个余数类，并核对直接停止。';
  return '已复算两份正长度和读数，证实高段相同而读数不同。';
}

// The caller owns the scrollable dialog and loads book-prefix.css.
export function prefixPage(host) {
  const root=el('section','page');
  const selector=aria(el('select','select'),'选择进制与读法');
  for (const item of PREFIX_EXAMPLES) {
    const opt=el('option','',item.label); opt.value=item.id; selector.append(opt);
  }
  const formula=note();
  const header=box('header',el('h3','title','接上同一个高段'),selector);
  const overview=box('overview',header,formula);
  const L=field('已读位数 L',PREFIX_LIMITS.digits);
  const minus=aria(action('−',()=>stepLevel(-1),'step'),'上一层');
  const plus=aria(action('+',()=>stepLevel(1),'step'),'下一层');
  const jump=action('到稳定层',()=>changeLevel(count.first),'button');
  const controls=box('row',el('span','caption','已读位数 L'),box('stepper',minus,L,plus),jump);
  const low=field('第一份低段 x，十进制',PREFIX_LIMITS.digits);
  const other=field('第二份低段 y，十进制',PREFIX_LIMITS.digits);
  const high=field('共同高段 z，十进制正整数',PREFIX_LIMITS.witnessDigits);
  const levelError=report(), pairError=report(), highError=report();
  const math=box('ledger'), formulaCount=note(), stableLine=el('span','accent');
  const bars=aria(box('bars'),'前八层的常规标签数，点选柱子切换层数');
  bars.setAttribute('role','group');
  const columns=Array.from({length:8},(_,i)=>{
    const value=el('span','bar-number');
    const fill=el('span','fill');
    const b=action('',()=>changeLevel(i+1),'bar');
    b.append(value,el('span','track',fill),el('span','tick',String(i+1)));
    bars.append(b);
    return {b,value,fill};
  });
  const groups=el('details','groups');
  const groupSummary=el('summary','');
  const groupTable=box('group-table');
  groups.append(groupSummary,groupTable,note('T 是先约去公因子，再按各单位特征的模数求出的 bᴸ 与低段的商。没有单位特征时记零。只列非零 T 对应的 c。对素数 p，c 等于 L 减去低段中 p 的重数。空组表示所有 T 都为零。'));
  const graph=box('graph',box('spread',heading('常规标签数'),stableLine),bars,note('横轴为已读位数 L。点选前八层中的任一层，查看该层的计数。'));
  const stats=box('stats',math,formulaCount,graph,groups);
  const countPane=el('section','counts',heading('这一层有多少种区别'),controls,levelError,stats);

  const sampleSame=action('同读例',()=>example('same'),'link');
  const sampleDiff=action('异读例',()=>example('different'),'link');
  const sampleSingle=action('独占例',()=>example('single'),'link');
  const sampleLong=action('长高段例',()=>example('long'),'link');
  const samples=box('samples',sampleSame,sampleDiff,sampleSingle,sampleLong);
  const swap=aria(action('⇄',()=>{
    [low.value,other.value]=[other.value,low.value];
    compare();
  },'swap'),'交换两份低段');
  swap.title='交换两份低段，再按相反顺序复核';
  const fields=box('fields',el('label','field','低段 x',low),swap,el('label','field','低段 y',other));
  const bounds=note();
  const tags=box('tags');
  const verdict=box('verdict');
  verdict.setAttribute('role','status');
  const pairPane=el('section','pair',
    box('spread',heading('比较两份低段'),samples),fields,bounds,pairError,tags,verdict);
  const main=box('main',countPane,pairPane);

  const back=aria(action('−',()=>moveHigh(-1n),'step'),'高段减一');
  const ahead=aria(action('+',()=>moveHigh(1n),'step'),'高段加一');
  const resetHigh=action('回到证书高段',()=>setHigh(record.witness?.z??'1'));
  const highControls=box('row',el('span','caption','共同高段 z'),box('zstepper',back,high,ahead),resetHigh);
  const joins=box('joins');
  const observation=report('observation');
  const highCaption=note();
  const trial=el('section','trial',
    box('spread',heading('试接一个正高段'),highControls),highCaption,highError,joins,observation);

  const cert=el('details','cert');
  const certSummary=el('summary','');
  const json=aria(el('textarea','json'),'可编辑的续读证书 JSON');
  json.spellcheck=false; json.wrap='soft'; json.maxLength=PREFIX_LIMITS.json+1;
  const checkState=report(), copyState=report();
  const verifyButton=action('重新核验',()=>recheck(),'primary');
  const reverse=action('改错一项再验',rejectExample);
  const restore=action('恢复原证',()=>loadCertificate());
  const copyButton=action('复制证书',copyText);
  const certBody=box('cert-body',
    note('证书须与当前读法、层数和两份低段一致。可以粘贴此前复制的 JSON 原文重验。试接的高段只用于演算，不会改写证书。'),
    json,box('row',verifyButton,reverse,restore,copyButton),checkState,copyState);
  cert.append(certSummary,certBody);
  const scope=el('p','scope','SM90.17–21、SM95.1–15。只比较同一层的低段，后续高段取任意正整数。五份固定读法，L 为 1 至 128。计数和证书由本页 JavaScript 核验，未调用 ShirLean 内核。');
  root.append(overview,main,trial,cert,scope);
  host.replaceChildren(root);

  let model, count=null, record=null, edited=false;
  function setup() {
    model=PREFIX_EXAMPLES.find(m=>m.id===selector.value);
    const [n,x,y]=model.sample;
    L.value=String(n);low.value=x;other.value=y;
    formula.textContent=models[model.id].formula;
    sampleLong.hidden=model.id!=='two';
    edited=false;
    render();
  }
  function stepLevel(delta) {
    const n=(count?.L??model.sample[0])+delta;
    changeLevel(Math.max(1,Math.min(PREFIX_LIMITS.levels,n)));
  }
  function changeLevel(n) {
    L.value=String(n);
    render();
  }
  function example(kind) {
    const n=model.sample[0];
    let layer=count?.L??n;
    let x,y;
    if (kind==='long') {
      layer=128;
      x=0n; y=2n**350n;
    } else if (kind==='single') {
      x=0n; y=2n**BigInt(layer);
    } else if (layer>=n) {
      const scale=BigInt(model.base)**BigInt(layer-n);
      [x,y]=models[model.id][kind].map(z=>BigInt(z)*scale);
    } else if (kind==='same' && model.id==='six414') {
      layer=n;
      [x,y]=models[model.id].same;
    } else if (kind==='same') {
      [x,y]=[1,9];
    } else {
      [x,y]=[1,2];
    }
    L.value=String(layer); low.value=String(x); other.value=String(y);
    edited=false;
    render();
  }

  function render() {
    count=null;
    try {
      count=prefixCount(model.id,L.value);
    } catch (err) {
      message(levelError,err.message,'error');
    }
    L.setAttribute('aria-invalid',String(!count));
    minus.disabled=count?.L===1;
    plus.disabled=count?.L===PREFIX_LIMITS.levels;
    jump.disabled=!count || count.L===count.first;
    stats.hidden=!count;
    if (count) {
      message(levelError,'');
      const {singular,regular,total,stable,first}=count;
      jump.textContent='到第 '+first+' 层';
      jump.title='跳到常规标签首次稳定的层数';
      const metric=(title,v)=>box('metric',el('span','caption',title),el('strong','number',String(v)));
      math.replaceChildren(metric('独占低段',singular),el('span','op','+'),metric('常规标签',regular),
        el('span','op','='),metric('两两可分',total));
      math.dataset.large=String(total.length>8);
      const multiples=model.active.map(p=>power(p,count.L)).join(' 或 ');
      formulaCount.textContent='低段中，'+multiples+' 的倍数各自独占一种。其余低段按初值和余数 T 合并。';
      stableLine.textContent='第 '+first+' 层起固定为 '+stable+' 种';
      for (const [i,{b,value,fill}] of columns.entries()) {
        const n=prefixCount(model.id,i+1).regular;
        value.textContent=String(n);
        fill.style.height=100*n/stable+'%';
        b.setAttribute('aria-pressed',String(i+1===count.L));
        aria(b,'第 '+(i+1)+' 层，常规标签 '+n+' 种');
        b.title='第 '+(i+1)+' 层 · '+n+' 种';
      }
      const rows=count.groups.map(g=>[g.key==='empty'?'空组':g.label,String(g.count),String(g.stable),String(g.first)]);
      const t=table('常规标签的组内计数',['分组','本层','终值','首达层'],rows);
      count.groups.forEach((g,i)=>{ t.tBodies[0].rows[i].dataset.open=String(g.count<g.stable); });
      groupSummary.textContent='查看 '+rows.length+' 组的终值和首达层';
      groupTable.replaceChildren(t);
      sampleSame.textContent=model.id==='six414' && count.L<3?'第 3 层同读例':'同读例';
    }
    compare();
  }

  function compare() {
    let result;
    record=null;
    bounds.textContent=count?'输入十进整数。两份低段都须在 0 至 '+(BigInt(count.B)-1n)+' 之间。':'请先设置有效的层数。';
    for (const field of [low,other]) {
      const invalid=count && (!natural(field.value,0n,PREFIX_LIMITS.digits)|| BigInt(field.value)>=BigInt(count.B));
      field.setAttribute('aria-invalid',String(Boolean(invalid)));
    }
    message(pairError,'');
    if (count) {
      try {
        const proof=comparePrefixes(model.id,L.value,low.value,other.value);
        result=replayPrefixes(proof,model.id,L.value,low.value,other.value);
        record=proof;
      } catch (err) {
        message(pairError,err.message+' 可点上方示例换入一对有效低段。','error');
      }
    }
    for (const area of [tags,verdict,trial,cert]) area.hidden=!record;
    if (!record) return;
    const {left,right,equal,reason,witness}=record;
    tags.replaceChildren(table('初值和余数',['低段','初值','所记余数或独占条件'],[left,right].map((r,i)=>[
      i?'y':'x',r.value??'无',tagText(r)
    ])));
    const conclusion=equal?(reason==='identity'?'两份低段相同':'所有正高段都同读'):'可以分开';
    const method=equal?(result.period?'已验完整周期 '+result.period:'已验整数相等'):'已验一份共同高段';
    verdict.replaceChildren(box('spread',el('strong','outcome',conclusion),el('span','accent',method)),note(record.explanation));
    // Keep the certificate witness in view when a different trial gives equal readings.
    if (witness) verdict.append(el('p','witness','证书取 z = '+witness.z+'，两份读数依次为 '+witness.value1+' 和 '+witness.value2+'。'));
    setHigh(witness?.z??'1');
    if (edited) {
      certSummary.textContent='复核续读证书 · 题目已更新';
      message(checkState,'题目已改变。可按新题核验保留的文字，或点“恢复原证”载入当前题目的证书。');
      message(copyState,'');
    } else loadCertificate(result);
  }

  function setHigh(value) {
    high.value=value;
    inspectHigh();
  }
  function moveHigh(step) {
    if (!natural(high.value,1n,PREFIX_LIMITS.witnessDigits)) return;
    const n=BigInt(high.value)+step;
    if (n>=1n && String(n).length<=PREFIX_LIMITS.witnessDigits) setHigh(String(n));
  }
  function inspectHigh() {
    if (!record) return;
    const ok=natural(high.value,1n,PREFIX_LIMITS.witnessDigits);
    const z=ok?BigInt(high.value):0n;
    back.disabled=z<=1n;
    ahead.disabled=!ok || String(z+1n).length>PREFIX_LIMITS.witnessDigits;
    high.setAttribute('aria-invalid',String(!ok));
    resetHigh.textContent=record.witness?'回到证书高段':'回到高段 1';
    resetHigh.disabled=ok && String(z)===(record.witness?.z??'1');
    highCaption.textContent='输入十进正整数 z。'+(model.base===6?'六':'十')+'进制位列中，着色的高位接在低段左侧。长度为低段加 '+power(model.base,record.L)+' × z。';
    joins.hidden=observation.hidden=!ok;
    message(highError,ok?'':'高段须为 1 至 '+PREFIX_LIMITS.witnessDigits+' 位的十进正整数。','error');
    if (!ok) return;
    const digits=z.toString(model.base);
    const rows=[record.x,record.y].map((a,i)=>{
      const d=BigInt(a)+BigInt(record.B)*z;
      const suffix=BigInt(a).toString(model.base).padStart(record.L,'0');
      const line=box('digits',el('span','high',digits),el('span','low',suffix));
      const value=readLength(model.id,d);
      return {value,cells:[i?'y':'x',line,String(d),value]};
    });
    const joined=table('共同续写后的长度和读数',['段',model.base+' 进制位列','长度（十进）','读数'],rows.map(r=>r.cells));
    joins.replaceChildren(joined);
    const same=rows[0].value===rows[1].value;
    let text;
    if (record.equal) text='这一高段同读。'+(record.period?'证书还验遍了模 '+record.period+' 的全部余数类。':'两份低段原本相同。');
    else if (same) text='这次读数相同。换成证书里的高段就能分开。';
    else text='这一高段使两份读数不同，足以分开这两个低段。';
    if ((record.equal && !same) || (record.witness && String(z)===record.witness.z &&
      (rows[0].value!==record.witness.value1 || rows[1].value!==record.witness.value2))) {
      message(observation,'本次演算与独立复核不一致，请检查证书。','error');
    } else message(observation,text);
  }

  function loadCertificate(result) {
    if (!record) return;
    json.value=JSON.stringify(record);
    json.setAttribute('aria-invalid','false');
    edited=false;
    message(copyState,'');
    if (!result) { recheck(); return; }
    certSummary.textContent='复核续读证书 · 已通过';
    message(checkState,'当前证书已通过。'+verified(result),'ok');
  }
  function recheck(changed='') {
    if (!record) return;
    message(copyState,'');
    try {
      const result=replayPrefixes(json.value,model.id,L.value,low.value,other.value);
      json.setAttribute('aria-invalid','false');
      certSummary.textContent='复核续读证书 · 已通过';
      message(checkState,changed?'改动后的证书意外通过。':'复核通过。'+verified(result),changed?'error':'ok');
    } catch (err) {
      json.setAttribute('aria-invalid','true');
      certSummary.textContent='复核续读证书 · 未通过';
      message(checkState,(changed?'已将'+changed+'。复核器按预期拒绝。':'复核未通过。')+err.message,'error');
    }
  }
  function rejectExample() {
    if (!record) return;
    const altered=JSON.parse(JSON.stringify(record));
    let changed;
    if (record.witness) {
      altered.witness.d2=String(BigInt(record.witness.d2)+1n);
      changed='证书中的第二份长度加一，高段保持不变';
    } else if (record.period) {
      const value=record.left.value;
      altered.left.value=model.id==='six414'?(value==='(1, 1)'?'(r, 1)':'(1, 1)'):(value==='1'?'-1':'1');
      changed='证书中的第一份初值从 '+value+' 改为 '+altered.left.value;
    } else {
      altered.left.x=String(BigInt(record.x)+1n);
      changed='证书左侧的低段数值加一';
    }
    json.value=JSON.stringify(altered);
    edited=true;
    recheck(changed);
  }
  async function copyText() {
    const text=json.value;
    try {
      await navigator.clipboard.writeText(text);
      if (json.value===text) message(copyState,'已复制框内原文。','ok');
    } catch {
      if (json.value!==text) return;
      json.focus(); json.select();
      message(copyState,'已选中框内原文，请使用系统的复制命令。');
    }
  }

  selector.addEventListener('change',setup);
  L.addEventListener('input',render);
  low.addEventListener('input',compare);
  other.addEventListener('input',compare);
  high.addEventListener('input',inspectHigh);
  json.addEventListener('input',()=>{
    edited=true;
    certSummary.textContent='复核续读证书 · 待核验';
    json.setAttribute('aria-invalid','false');
    message(checkState,'证书已编辑，点“重新核验”检查当前文字。');
    message(copyState,'');
  });
  setup();
}
