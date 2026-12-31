import {sumOrbits,sumForT,checkSumSlots} from './sum-orbits.mjs';
import {circleStudy,circleRecord,replayCircles} from './circle-matrices.mjs';
import {pathPasting} from './path-pasting.mjs';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const word=w=>w.map(e=>'f'+e).join(' ');
const yes=b=>b?'合':'不合';
const matrixText=x=>x.map(row=>row.join(' ')).join('\n');
const orbitsText=xs=>xs.map(o=>'('+o.join(' ')+')').join(' ');
function readNumbers(t){
  const parts=t.trim().split(/[\s,，]+/);
  if(!parts.every(x=>/^(?:0|[1-9]\d{0,14})$/.test(x)))throw Error('请给出由空格分开的非负整数。');
  return parts.map(Number);
}
function readRows(t){
  return t.trim().split(/[\n;；]+/).filter(x=>x.trim()).map(readNumbers);
}
function notifyChange(ctx,fields,label) {
  for(const x of fields){
    x.maxLength=300;
    x.addEventListener('input',()=>ctx.work.replaceChildren(ctx.v.note('输入已改动','请选择「'+label+'」再看结果。')));
  }
}
function choices(){
  return [
    ['双瓣五元和',[[0,1],[1,0],[2,0],[0,2]],5,[1,2,3,0]],
    ['有向四边形',[[0,1],[1,2],[2,3],[3,0]],5,[2,3,1,0]],
    ['三点六箭',[[0,1],[1,0],[0,2],[2,1],[1,2],[2,0]],7,[1,2,3,4,5,0]],
    ['同点双回路',[[0,0],[0,0]],3,[1,0]]
  ];
}
function sumPreset([title,edges,m,T]){return {title,edges,m,T,e:0,r:Math.min(2,m-1),custom:null}}
function expansionLabel(a){
  if(a.raw)return '逐字相同';
  if(a.square)return '走 '+a.steps.length+' 步方格';
  return '只能按次数相认';
}
function slotLine(v,tag,x,y) {
  const {el}=v;
  const line=el('div','cy-tagged');
  const desc=[];
  x.word.forEach((j,i)=>{
    const diff=y&&j!==y.word[i];
    line.append(el('span','cy-tag'+(diff?' cy-diff':''),el('b','','f'+x.route[i]),el('sup','',String(j))));
    desc.push('第 '+j+' 份的 f'+x.route[i]);
  });
  const out=el('div','cy-stack',v.kicker(tag),line);
  line.setAttribute('aria-label',desc.join('，'));
  return out;
}
function tabulate(g){
  const mk=f=>Array.from({length:g.r},(_,i)=>Array.from({length:g.r},(_,j)=>f(i,j)));
  return {edges:g.edges,m:g.m,T:g.T,offset:false,P:mk((i,j)=>+(i===j||i===0&&j===1)),
    Q:mk((i,j)=>+(i===j||i===1&&j===0))};
}
export function cycleSumPane(ctx){
  const {st,v,side,work,go,refresh}=ctx;
  const {row,h,para,minor,kicker,button,select,field,range,nums,rule,detail,note,panel,save,table}=v;
  const cases=choices(),s=st.sum||(st.sum=sumPreset(cases[0]));
  const entries=field('各箭的起点和终点',matrixText(s.edges));
  entries.t.rows=Math.min(6,s.edges.length+1);
  const n=select('每次相加几份',nums(2,7),s.m,()=>{},true);
  const label='列出可用的和';
  notifyChange(ctx,[entries.t,n],label);
  function compute(){
    try{
      const edges=readRows(entries.t.value),m=Number(n.value);
      const a=sumOrbits(edges,m);
      const T=same(s.edges,edges)&&s.m===m?s.T:a.permutations[0]?.T;
      st.sum=sumPreset(['自定箭表',edges,m,T]);refresh();
    }catch(err){work.replaceChildren(note('请核对箭表',err.message,'cy-warn'))}
  }
  side.append(kicker('SM60.3–15 · SM61.7'),h('同一份输入取哪支箭'),
    minor('每行给出一支箭的两个端点，用空格分开。从上到下标作 f0、f1、…，最多六支箭。'),
    entries.label,v.el('label','cy-field',v.el('span','','每次相加几份'),n),
    button(label,compute,'cy-primary cy-compute'),rule(),kicker('四张箭表'),
    row(...cases.map(c=>button(c[0],()=>{st.sum=sumPreset(c);refresh()}))));
  const a=sumOrbits(s.edges,s.m);
  work.append(panel('结合条件留下多少种和','01　'+s.title+'　·　'+s.m+' 份输入',
    para('先要求相加与每一次换名、换字相容，在单点单环上能消去各份。再试全部内层括号。'),
    table(['认同的条件','可用取名置换','不同的和'],[
      ['只改括号',a.permutations.filter(t=>t.rawCount).length,a.rawCount],
      ['另准同轴方格',a.squareTCount,a.squareCount],
      ['按各名次数',a.countCount,a.countCount]]),
    minor('在方格一行，逐字列有 '+a.writtenCount+' 种写法。写法不同，可能由同轴方格相连。')));
  if(!a.countCount) {
    work.append(note('没有满足条件的和','每条置换轨道的箭须连通，逐点出入数相等，轨道长度还须整除 '+a.l+'。放宽到只比次数也未成立。','cy-warn'));
    return;
  }
  const which=Math.max(0,a.permutations.findIndex(z=>same(s.T,z.T)));
  const z=a.permutations[which],r=sumForT(s.edges,s.m,z.T);
  const checks=s.custom?checkSumSlots(s.edges,s.m,z.T,s.custom):r.checks;
  const selected={checks,slots:s.custom||r.slots,raw:checks.every(x=>x.raw),square:checks.every(x=>x.square)};
  const pick=select('取名置换 T 的轨道',a.permutations.map((p,i)=>[i,orbitsText(p.orbits)]),which,x=>{
    s.T=a.permutations[Number(x)].T;s.custom=null;refresh();
  });
  const edit=field('逐行给各份的先后次序',matrixText(selected.slots));edit.t.rows=s.edges.length+1;
  edit.t.maxLength=220;
  const msg=v.el('p','cy-minor');msg.setAttribute('role','status');
  const check=()=>{
    try{
      const t=readRows(edit.t.value);checkSumSlots(s.edges,s.m,r.T,t);
      s.custom=t;refresh();
    }catch(e){msg.textContent=e.message}
  };
  const pickSlot=select('查看输出行',range(s.edges.length).map(i=>[i,'f'+i]),s.e,x=>{s.e=Number(x);refresh()});
  const pickR=select('内层和从哪一份开始',range(s.m),s.r,x=>{s.r=Number(x);refresh()});
  const tags=r.T.map((t,i)=>'f'+i+' → f'+t).join('，');
  work.append(panel('逐行接起各份','02　先取名，再排次序',pick,minor(tags),
    para('在第 e 行，第 j 份取从 e 出发沿 T 走 j 步所得的箭。接合时允许重新排列这些带编号的箭。'),
    table(['输出行','各份的次序','实际箭路','逐字','方格'],selected.checks.map(c=>[
      'f'+c.edge,c.slots.join(' '),word(c.route),yes(c.raw),yes(c.square)])),
    note(s.custom?'本次手排的各行':'这一种 T 下的选择',
      s.custom?'逐字结合'+(selected.raw?'成立':'不成立')+'，允许方格后'+(selected.square?'成立。':'仍不成立。'):
      '逐字结合有 '+r.rawCount+' 种。允许方格后有 '+r.squareCount+' 类，合计 '+r.writtenCount+' 种写法。'+(r.reason?.message||'')),
    detail('自己改排各行',minor('每一行都须将 0 到 '+a.l+' 各用一次。核对后，上表和下方的展开都按手排的次序计算。'),
      edit.label,row(button('核对槽序',check),button('恢复程序所选',()=>{s.custom=null;refresh()})),msg)));
  const expansions=selected.checks[s.e].expansions,x=expansions[0],y=expansions[s.r];
  const path=pathPasting(x.vertices,x.word,y.target);
  const original=s.e;
  function toPath(proof){
    st.path={vertices:x.vertices.slice(),labels:x.word.slice(),target:y.target.slice(),step:0};
    if(proof){st.proof={type:'path',r:path,axis:1};go('proof')}else go('path');
  }
  work.append(panel('两次展开后的实际路','03　比较 '+(2*a.l+1)+' 份输入',
    row(pickSlot,pickR),minor('箭右上角是输入的份号。橙色标出两行在同一位置取到不同份的地方。'),
    slotLine(v,'从第 0 份开始',x,y),slotLine(v,'从第 '+s.r+' 份开始',y,x),
    note(expansionLabel(y),y.reason?.message||'这次展开共经过 '+y.route.length+' 支箭。转到「两条路」时，份号就是每支箭的新名字。'),
    row(button('逐步看两条路',()=>toPath(false),'cy-primary'),
       ...(path.reachable&&path.steps.length?[button('给这一步写筒',()=>toPath(true))]:[])),
    detail('核对这一行的全部内层位置',
      table(['起始份','按行进次序读份号','与第 0 份比较'],expansions.map(u=>[u.r,u.word.join(' '),expansionLabel(u)]))),
    row(button('保存展开记录',()=>save('SumSlots.json',{edges:s.edges,m:s.m,T:r.T,row:original,chosen:selected})))));
  try{
    const g=circleStudy(s.edges,s.m,r.T);
    work.append(panel('若允许消去前后共同的路','04　固定点名的整份代入',
      minor('接着比较所有同端路。叠加左右分配律并保留一处加法消去，会得到怎样的表？'),
      row(button('带着这张表看圈与矩阵',()=>{st.circles=tabulate(g);go('circles')}))));
  }catch(e){if(e.code!=='disconnected')throw e;work.append(minor(e.message))}
}

function showMatrix(v,title,b,other) {
  const node=v.el('div','cy-matrix');
  node.style.setProperty('--cy-dim',String(b.length));
  for(const [i,r] of b.entries())for(const [j,n] of r.entries()){
    const changed=other&&other[i][j]!==n;
    node.append(v.el('span','cy-entry'+(changed?' cy-diff':''),String(n)));
  }
  node.setAttribute('role','img');
  node.setAttribute('aria-label',title+'，各行为 '+b.map(a=>a.join('、')).join('，'));
  return v.el('div','cy-mwrap',v.kicker(title),node);
}
function recordRoutes(v,title,a,other) {
  const out=a.words.map((w,i)=>['f'+i,word(w),w.length]);
  return v.detail(title,v.table(['原箭','换入的字','步数'],out),
    v.row(showMatrix(v,'各支箭出现的次数',a.counts,other?.counts),
      ...(a.matrix?[showMatrix(v,'各圈的读数',a.matrix,other?.matrix)]:[])));
}
function pairExample(n){
  const edges=[[0,1],[1,0],[0,2],[2,0]],T=[1,0,3,2],m=5;
  if(n===1)return tabulate(circleStudy(edges,m,[1,2,3,0]));
  if(n===2)return {edges,m,T,offset:true,P:[[0,1],[0,0]],Q:[[0,0],[1,0]]};
  if(n===3)return {edges:[[0,0],[0,1],[1,0],[1,1]],m:3,T:[0,2,1,3],offset:false,
    P:[[0,1,2],[3,1,1],[2,1,0]],Q:[[0,1,0],[0,1,0],[0,0,1]]};
  return tabulate(circleStudy(edges,m,T));
}
export function cycleMatrixPane(ctx) {
  const {v,st,side,work,refresh,go}=ctx;
  const {kicker,h,minor,rule,detail,note,row,para,button,save,field,panel,table,select,formula}=v;
  const s=st.circles||(st.circles=pairExample(0)),g=circleStudy(s.edges,s.m,s.T);
  side.append(kicker('SM62–64'),h('让同端的路都能换入'),
    minor('固定每个点，允许把一支箭换成任意非空的同端路径。先消去共同前后段，再要求相加有一处可消且左右都能分配。'),
    row(...['两条二步圈','改作一条轨道','从正表取零','自环与接点'].map((label,i)=>
      button(label,()=>{st.circles=pairExample(i);refresh()}))),rule(),
    kicker(g.q+' 支箭　·　'+g.m+' 份输入'),para('轨道　'+orbitsText(g.orbits)),
    detail('每支箭的两端',table(['名字','起点','终点'],g.edges.map(([a,b],i)=>['f'+i,a,b]))),
    button('看这张表的取名次序',()=>{
      st.sum=sumPreset(['由圈数返回',g.edges,g.m,g.T]);go('sums');
    }));
  const first=panel(g.good?'保留 '+g.r+' 个圈的读数':'任何两份填写都将相同',
    '01　分配以后',
    formula('轨道数',String(g.r),'r'),
    formula('箭数 − 点数 + 1',g.q+' − '+g.p+' + 1 = '+g.c,'c'),
    minor(g.good?'两数相等。每个轨道恰是一条简单有向圈的边集。逐圈相加各行，再在每圈选一列，就得到一张 '+g.r+' 阶矩阵。':
      '轨道数比独立圈数少。最小的认同已使各项合一。若不要求消去，或不要求左分配，不能由此断定合一。'));
  work.append(first);
  let r;
  if(g.good){
    const x=field('第一张表 P',matrixText(s.P)),y=field('第二张表 Q',matrixText(s.Q));
    for(const t of [x.t,y.t])t.rows=g.r;
    const label='实际换入两次';
    const mode=select('用哪种表示',[[0,'直接写圈数'],[1,'平移到全正的表']],+s.offset,()=>{},true);
    notifyChange(ctx,[x.t,y.t,mode],label);
    const compute=()=>{
      try{
        const P=readRows(x.t.value),Q=readRows(y.t.value),offset=mode.value==='1';
        circleRecord(g.edges,g.m,g.T,P,Q,offset);
        Object.assign(s,{P,Q,offset});refresh();
      }catch(e){work.replaceChildren(note('不能写成这一份填写',e.message,'cy-warn'))}
    };
    side.append(v.el('label','cy-field',v.el('span','','用哪种表示'),mode),x.label,y.label,
      button(label,compute,'cy-primary cy-compute'),
      minor('每行 '+g.r+' 个整数，逐行换行。各格可填 0 至 9。直接写时，经过两个以上点的圈须保留自己的箭。'));
    r=circleRecord(g.edges,g.m,g.T,s.P,s.Q,s.offset);
    const k=r.calculation;
    const blocks=[row(showMatrix(v,'P 后换入 Q',k.pq,k.qp),showMatrix(v,'Q 后换入 P',k.qp,k.pq)),
      minor(k.commute?'两张结果逐格相同。':'橙色格标出两种次序的差别。')];
    if(k.offset){
      blocks.push(para('W 每格都是一。实际写回的两份是 X = W + P，Y = W + Q。矩阵的零由 W 表示。'),
        row(showMatrix(v,'实际 X',k.x.matrix),showMatrix(v,'实际 Y',k.y.matrix),showMatrix(v,'直接代入 XY',k.xy.matrix)),
        formula('只在正表内求解','Z + XW + WY = W + XY + WW'),
        row(showMatrix(v,'解 Z',k.forward.solution.matrix),showMatrix(v,'方程两端',k.forward.rhs)),
        minor('在这一表示中，Z 表示 PQ。交换 X、Y 再解一次才得到 QP。实际换入 XY 通常不直接表示 PQ。'));
    }
    work.append(panel(k.commute?'这两项的乘积相同':'这两次代入不能交换','02　先换箭，再从箭路读回',...blocks));
    const A=s.offset?'X':'P',B=s.offset?'Y':'Q';
    work.append(panel('把矩阵写回箭串','03　每一行都有行程',
      minor('每一行从原箭起点出发，走过所填的所有边，回到原箭终点。检查各行的两端后才读次数。'),
      recordRoutes(v,'第一份 '+A,k.x),recordRoutes(v,'第二份 '+B,k.y),
      recordRoutes(v,'先 '+A+' 后 '+B,k.xy,k.yx),recordRoutes(v,'先 '+B+' 后 '+A,k.yx,k.xy),
      ...(s.offset?[recordRoutes(v,'正表中解出的 Z',k.forward.solution)]:[]),
      detail('没有空路径，如何只相加两份',
        para('把取名相接记作 S。上标 l 表示连续放 l 份相同的输入，这里 l = '+g.l+'。I 是原样换入。'),
        formula('二元和的方程','S('+A+'ˡ, S(I, '+B+'ˡ)) = S(I, Hˡ)'),
        row(showMatrix(v,'解 H',k.sum.answer.matrix),showMatrix(v,'方程两端',k.sum.both)),
        ...(s.offset?[para('平移表示还需解 Z + W = H。'),showMatrix(v,'表示 P + Q 的 Z',k.sum.offset.matrix)]:[]))));
  }else{
    r=circleRecord(g.edges,g.m,g.T);
    const t=g.bad,z=r.proof.mismatch;
    work.append(panel('找出一条被打散的简单圈','02　失败发生在哪里',
      para('实际可走的闭路为 '+word(t.word)+'。其中 f'+t.i+' 的后继名 f'+t.lost+' 却不在这条闭路中。'),
      formula('两次差再相减','第 '+z.index+' 列，沿 T 移 '+z.shift+' 步'),
      formula('所得的列',v.fmt(z.column)),
      note('在这条圈上求和，得到 '+z.value,
        '绝对值为一，连取模都无法保留区别。把列差代入任意一行的闭路差，便能使这一行的任意两种同端填写相认。'))); 
  }
  const {trials,left,change}=r.proof;
  work.append(panel('只改一份，再试分配','SM64　两次总是足够',
    para('左乘固定为 A。第一次在每处放单步填写 I，第二次只把编号 1 的输入改成 A。比较先相接再左乘，以及先逐份左乘再相接。'),
    recordRoutes(v,'查看固定的 A',left),
    ...trials.map((t,i)=>detail(i?'第二次，只改第 1 份':'第一次，全放 I',
      row(showMatrix(v,'两侧次数之差',t.defect)),
      recordRoutes(v,'先相接再左乘',t.lhs),recordRoutes(v,'先逐份左乘',t.rhs))),
    detail('两次差再相减',showMatrix(v,'第二次 − 第一次',change),
      minor('这里只对已经写成的两对路比较次数，没有用负数作输入。差不为零时，原来的路上未必已有左分配。')),
    row(button('生成代入原稿',()=>{st.proof={type:'circles',record:r};go('proof')},'cy-primary'),
      button('保存圈数记录',()=>{
      replayCircles(r);save('CircleRecord.json',r);
    })),minor('记录包含实际换入的字和矩阵。可用 circle-matrices.mjs 中的 replayCircles 重新核验。')));
}
