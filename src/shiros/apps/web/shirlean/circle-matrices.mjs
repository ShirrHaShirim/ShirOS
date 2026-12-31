// SM62–64. Edges, slots and rows are numbered from zero. The input is always
// finite. A failed construction never substitutes a truncated route or matrix.
const ids=n=>Array.from({length:n},(_,i)=>i);
const times=(k,f)=>ids(k).map(f);
const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
const columnSum=x=>x.reduce((a,b)=>a+b,0);
const sq=(n,fn)=>times(n,i=>times(n,j=>fn(i,j)));
const I=n=>sq(n,(i,j)=>+(i===j));
const W=n=>sq(n,()=>1);
const add=(a,b)=>a.map((row,i)=>row.map((x,j)=>x+b[i][j]));
const subtract=(a,b)=>a.map((row,i)=>row.map((x,j)=>x-b[i][j]));
const dot=(a,b)=>a.map(row=>times(b[0].length,j=>columnSum(row.map((v,k)=>v*b[k][j]))));
const indexes=(xs,test)=>ids(xs.length).filter(i=>test(xs[i],i));
const nat=x=>Number.isSafeInteger(x)&&x>=0;
const includes=(a,b)=>a.some(e=>b.includes(e));

function expect(ok,code,text) {
  if(!ok)throw Object.assign(new (code==='limit'?RangeError:Error)(text),{code});
}
function dense(a,n,what){
  expect(Array.isArray(a)&&a.length===n&&ids(n).every(i=>Object.hasOwn(a,i)),'input',what+' 应有 '+n+' 项，不能跳格。');
}
function components(keys,touch) {
  const rest=new Set(keys),answer=[];
  while(rest.size) {
    const group=[rest.values().next().value];
    rest.delete(group[0]);
    for(const i of group)for(const j of rest)if(touch(i,j)){rest.delete(j);group.push(j)}
    answer.push(group);
  }
  return answer;
}
// Edges may occur repeatedly. Construct an actual circuit from the chosen
// base point and check every seam after splicing in the unused excursions.
function tour(edges,letters,start) {
  const next=new Map();
  for(const e of letters){
    const v=edges[e][0];
    if(!next.has(v))next.set(v,[]);
    next.get(v).push(e);
  }
  for(const row of next.values())row.reverse();
  const points=[start],held=[],out=[];
  while(points.length) {
    const v=points[points.length-1],row=next.get(v);
    if(row?.length){
      const e=row.pop(); points.push(edges[e][1]); held.push(e);
    }else{
      points.pop();if(held.length)out.push(held.pop());
    }
  }
  out.reverse();
  let v=start;
  for(const e of out){
    expect(edges[e][0]===v,'orbit','这些箭的出入次数不相等，走完一段就无法接上。');
    v=edges[e][1];
  }
  expect(out.length===letters.length&&v===start,'orbit','这些箭不能从所选起点走成一条闭路。');
  return out;
}
function badCycle(edges,T) {
  const outgoing=new Map();
  edges.forEach(([from],e)=>{
    if(!outgoing.has(from))outgoing.set(from,[]);
    outgoing.get(from).push(e);
  });
  for(const start of outgoing.keys()) {
    const visited=new Set([start]),word=[];
    function visit(at) {
      for(const e of outgoing.get(at)||[]) {
        const to=edges[e][1];
        word.push(e);
        if(to===start) {
          const i=word.find(x=>!word.includes(T[x]));
          if(i!==undefined)return {word:word.slice(),i,lost:T[i]};
        }else if(!visited.has(to)){
          visited.add(to);
          const hit=visit(to);
          if(hit)return hit;
          visited.delete(to);
        }
        word.pop();
      }
    }
    const hit=visit(start);
    if(hit)return hit;
  }
  return null;
}
function rotateTo(w,e){
  const k=w.indexOf(e);
  expect(k>=0,'invariant','闭路中找不到指定的箭。');
  return w.slice(k).concat(w.slice(0,k));
}
export function circleStudy(edges,m,T) {
  expect(Array.isArray(edges)&&edges.length&&nat(m)&&m>=2,'input','请给非空箭表和至少两份输入。');
  const q=edges.length;
  expect(q<=6&&m<=7,'limit','此页列出至多六支箭、二至七份输入。');
  dense(edges,q,'箭表');dense(T,q,'取名置换');
  for(const e of edges){dense(e,2,'每支箭');expect(e.every(nat),'input','端点须为非负安全整数。')}
  expect(T.every(x=>nat(x)&&x<q)&&new Set(T).size===q,'input','取名列须恰列出各箭号一次。');
  const groups=components(ids(q),(i,j)=>includes(edges[i],edges[j]));
  expect(groups.length===1,'disconnected','本页研究一张连通的表。请分别选取有共同接点的部分。');
  const orbits=[],walks=[],index=new Array(q),sites=[],l=m-1;
  for(const a of ids(q)){
    if(index[a]!==undefined)continue;
    const orbit=[];let e=a;
    do{index[e]=orbits.length;orbit.push(e);e=T[e]}while(e!==a);
    expect(l%orbit.length===0,'period','每一条取名轨道的长度都须整除输入数减一。');
    const walk=rotateTo(tour(edges,orbit,edges[a][0]),a);
    orbits.push(orbit);
    walks.push(walk);
    sites.push(Array.from(new Set(walk.map(k=>edges[k][0]))));
  }
  const r=orbits.length,p=new Set(edges.flat()).size,c=q-p+1;
  const bad=badCycle(edges,T),good=r===c;
  expect(r<=c&&good===!bad,'invariant','计数判据与简单圈检验不符。');
  // Each block of the output is an actual path. The order of turns of T need
  // not itself be a directed path. Distinguish the slots before reordering.
  const slots=ids(q).map(e=>{
    const d=index[e],o=rotateTo(orbits[d],e),walk=rotateTo(walks[d],e);
    return times(l,j=>j-j%o.length+o.indexOf(walk[j%o.length])).concat(l);
  });
  return {edges:edges.map(e=>e.slice()),m,l,T:T.slice(),q,p,r,c,good,bad,orbits,walks,index,sites,slots,
    incidence:orbits.map(o=>ids(q).map(e=>+o.includes(e))),
    adjacency:sq(r,(i,j)=>+(i!==j&&includes(sites[i],sites[j])))};
}

function counts(g,words) {
  dense(words,g.q,'实际填写');
  let size=0;
  return words.map((w,i)=>{
    expect(Array.isArray(w)&&w.length,'word','每支箭须换成非空字。');
    size+=w.length;expect(size<=200000,'limit','这次填写超过二十万步。');
    let v=g.edges[i][0];const row=Array(g.q).fill(0);
    for(const e of w){
      expect(nat(e)&&e<g.q,'word','填写中有未声明的箭名。');
      expect(g.edges[e][0]===v,'seam','第 '+i+' 行在箭 '+e+' 前不能接上。');
      row[e]++;v=g.edges[e][1];
    }
    expect(v===g.edges[i][1],'seam','第 '+i+' 行结束于错误的点。');
    return row;
  });
}
function read(g,words) {
  const A=counts(g,words),PA=dot(g.incidence,A);
  let matrix=null;
  if(g.good){
    matrix=PA.map(row=>g.orbits.map(o=>row[o[0]]));
    expect(eq(PA,dot(matrix,g.incidence)),'invariant','圈上不同列给出了不同读数。');
  }
  return {words:words.map(w=>w.slice()),counts:A,matrix};
}
export function readCircleWords(edges,m,T,words){
  return read(circleStudy(edges,m,T),words);
}
function matrixInput(a,n,max) {
  dense(a,n,'矩阵');
  for(const row of a){
    dense(row,n,'矩阵行');
    expect(row.every(nat),'input','各格请填非负整数。');
    expect(row.every(x=>x<=max),'limit','输入的每格最多 '+max+' 次。');
  }
}
function lift(g,b){
  expect(g.good,'collapse','这里的最小分配商只有一个类，不能按各圈恢复矩阵。');
  const words=ids(g.q).map(e=>[e]);
  for(const [i,row] of b.entries()){
    const loop=g.orbits[i].length===1;
    expect(row.some(Boolean),'empty','圈 '+i+' 的一行没有用到任何箭。');
    expect(loop||row[i]>0,'diagonal','圈 '+i+' 经过不止一点，它自己的边至少要出现一次。');
    const more=row.slice();
    if(more[i])more[i]--;else words[g.orbits[i][0]]=[];
    const pieces=components(indexes(more,Boolean),(h,j)=>g.adjacency[h][j]===1);
    for(const piece of pieces){
      const e=g.walks[i].find(a=>piece.some(j=>g.sites[j].includes(g.edges[a][0])));
      expect(e!==undefined,'support','圈 '+i+' 的行里有一片支集，无法从本圈到达。');
      const multiset=piece.flatMap(j=>times(more[j],()=>g.walks[j]).flat());
      const prefix=tour(g.edges,multiset,g.edges[e][0]);
      words[e]=prefix.concat(words[e]);
    }
  }
  const result=read(g,words);
  expect(eq(result.matrix,b),'invariant','实际逐箭读回的矩阵与要求不符。');
  return result;
}
export function writeCircleWords(edges,m,T,b){
  const g=circleStudy(edges,m,T);
  matrixInput(b,g.r,64);
  return lift(g,b);
}
function replaceWords(g,f,h){
  const res=read(g,f.words.map(w=>w.flatMap(e=>h.words[e])));
  expect(eq(res.counts,dot(f.counts,h.counts))&&(!g.good||eq(res.matrix,dot(f.matrix,h.matrix))),
    'invariant','逐字代入和次数计算所得不同。');
  return res;
}
function sumActual(g,inputs) {
  const res=read(g,g.slots.map((order,e)=>{
    const name=[e];for(let j=0;j<g.l;j++)name.push(g.T[name[j]]);
    return order.flatMap(j=>inputs[j].words[name[j]]);
  }));
  if(g.good)expect(eq(res.matrix,inputs.map(x=>x.matrix).reduce(add)),'invariant','整圈读数不满足相接式。');
  return res;
}

// A common left factor and two batches of m actual inputs. A single column
// of the change in the two defects is already a unit difference. No modular
// calculation, floating point threshold, or assumed formal inverse is used.
function twoChecks(g){
  const reps=g.orbits.map(o=>o.includes(g.bad?.i)?g.bad.i:o[0]);
  const one=read(g,ids(g.q).map(e=>[e]));
  const left=read(g,ids(g.q).map(e=>reps.includes(e)?rotateTo(g.walks[g.index[e]],e).concat(e):[e]));
  const trials=times(2,k=>{
    const inputs=times(g.m,j=>k===1&&j===1?left:one);
    const joined=sumActual(g,inputs);
    const lhs=replaceWords(g,left,joined);
    const rhs=sumActual(g,inputs.map(y=>replaceWords(g,left,y)));
    if(g.good)expect(eq(lhs.matrix,rhs.matrix),'invariant','整圈分配读数不相等。');
    return {joined,lhs,rhs,defect:subtract(lhs.counts,rhs.counts)};
  });
  const change=subtract(trials[1].defect,trials[0].defect);
  const X=subtract(left.counts,I(g.q));
  expect(eq(change,subtract(X,g.T.map(e=>X[e]))),'invariant','两次分配试验相减的结果有误。');
  let mismatch=null;
  if(g.bad){
    // v(I-R) has a positive entry at an index in v with predecessor outside.
    // The chosen representative need not be that entry. Shift the same column.
    const j=g.bad.i,v=ids(g.q).map(e=>+g.bad.word.includes(e));
    let col=change.map(row=>row[j]),shift=0;
    while(shift<g.l&&Math.abs(columnSum(g.bad.word.map(e=>col[e])))!==1){
      col=g.T.map(e=>col[e]);shift++;
    }
    const value=columnSum(g.bad.word.map(e=>col[e]));
    expect(Math.abs(value)===1,'invariant','没有找到绝对值为一的圈读数。');
    mismatch={index:j,shift,column:col,v,value};
  }
  return {reps,left,trials,change,mismatch};
}
export function checkCircleLaws(edges,m,T) {
  const graph=circleStudy(edges,m,T);
  return {graph,proof:twoChecks(graph)};
}
function offsetProduct(g,x,y,z,w) {
  // Find the unique positive solution, then realize it on the same graph.
  const ww=replaceWords(g,w,w),xw=replaceWords(g,x,w),wy=replaceWords(g,w,y);
  const rhs=add(w.matrix,add(z.matrix,ww.matrix)),fixed=add(xw.matrix,wy.matrix);
  const wanted=sq(g.r,(i,j)=>{
    let b=1;
    while(b+fixed[i][j]<rhs[i][j])b++;
    expect(b+fixed[i][j]===rhs[i][j],'invariant','表内方程没有正解。');
    return b;
  });
  const sol=lift(g,wanted);
  return {XW:xw.matrix,WY:wy.matrix,rhs,solution:sol,decoded:subtract(sol.matrix,w.matrix)};
}
// P and Q are *inputs*. In direct mode they must themselves be realizable;
// in offset mode they describe W+P and W+Q, which are always realizable.
export function circleRecord(edges,m,T,P=null,Q=null,offset=false) {
  const {graph:g,proof}=checkCircleLaws(edges,m,T);
  expect(typeof offset==='boolean','input','请指定是否使用正表中的平移表示。');
  if(!g.good){
    expect(P===null&&Q===null&&!offset,'collapse','须先检验分圈。此处已只有一个类。');
    return {format:'ShirMath.Circles.1',graph:g,proof,calculation:null};
  }
  matrixInput(P,g.r,9);matrixInput(Q,g.r,9);
  const w=lift(g,W(g.r));
  const x=lift(g,offset?add(P,w.matrix):P),y=lift(g,offset?add(Q,w.matrix):Q);
  const xy=replaceWords(g,x,y),yx=replaceWords(g,y,x);
  const plus=add(x.matrix,y.matrix);
  // Test the positive equation for binary addition with no zero word.
  const identity=lift(g,I(g.r));
  const inner=sumActual(g,times(g.m,j=>j===0?identity:y));
  const lhs=sumActual(g,times(g.m,j=>j===g.l?inner:x));
  const plusWords=lift(g,plus);
  const rhs=sumActual(g,times(g.m,j=>j===0?identity:plusWords));
  expect(eq(lhs.matrix,rhs.matrix),'invariant','相加方程核对失败。');
  const sum={answer:plusWords,both:lhs.matrix};
  if(offset){
    sum.offset=lift(g,add(w.matrix,add(P,Q)));
    expect(eq(add(sum.offset.matrix,w.matrix),plus),'invariant','平移表示的加法有误。');
  }
  const forward=offset?offsetProduct(g,x,y,xy,w):null;
  const reverse=offset?offsetProduct(g,y,x,yx,w):null;
  const pq=forward?.decoded??xy.matrix,qp=reverse?.decoded??yx.matrix;
  expect(eq(pq,dot(P,Q))&&eq(qp,dot(Q,P)),'invariant','独立复算两项乘积时发现差异。');
  return {format:'ShirMath.Circles.1',graph:g,proof,calculation:{offset,
    P:P.map(row=>row.slice()),Q:Q.map(row=>row.slice()),x,y,xy,yx,sum,forward,reverse,pq,qp,commute:eq(pq,qp)}};
}

export function replayCircles(record) {
  expect(record?.format==='ShirMath.Circles.1'&&record.graph,'record','需要整份圈数记录。');
  const {edges,m,T}=record.graph,k=record.calculation;
  const replay=k===null?circleRecord(edges,m,T):circleRecord(edges,m,T,k?.P,k?.Q,k?.offset);
  const same=(a,b)=>{
    if(a===b)return true;
    if(a===null||b===null||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
    const keys=Object.keys(a);
    return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&same(a[key],b[key]));
  };
  expect(same(replay,record),'record','重新走过各支箭，结果与所交记录不同。');
  return true;
}
