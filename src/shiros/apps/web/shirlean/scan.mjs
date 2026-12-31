// SM96.1–12. An old presentation is fixed once, even when its faces cycle.
// Scan positive parameters, never bound them by the concrete parser's axis limit.
// A row with an impossible seam is an outcome, not a premise added to the table.
import {Issue, LIMITS, limit, fragment} from './core.mjs';
import {fixedTable} from './fixed-table.mjs';
import {requireEvidence} from './kernel.mjs';

const caps = {axes:5, tests:100, states:16000, rows:256, points:180, defs:500};
const bad = (s,at) => { throw new Issue('scan',s,at); };
const add = (a,b) => a.map((v,i)=>v+b[i]);
const sub = (a,b) => a.map((v,i)=>v-b[i]);
const constant = (c,n) => [c,...Array(n).fill(0)];
const mod = (v,m) => ((v%m)+m)%m;
const sign = v => v<0 ? -1 : v>0 ? 1 : 0;
const gcd = (a,b) => b ? gcd(b,a%b) : Math.abs(a);

function linear(expr,params) {
  let out='';
  function put(n,name) {
    if(!n)return;
    out += (n<0?'−':out?'+':'') + (name&&Math.abs(n)===1?'':String(Math.abs(n))) + name;
  }
  params.forEach((p,i)=>put(expr[i+1],p));
  put(expr[0],'');
  return out||'0';
}

// This machine reads the bits of n-1, least significant first. The carry
// includes the constant and the shift to positive inputs. The second slot of
// a sign test says whether the low residue is nonzero; mod tests store 2^h.
// We may stop at every state, including the first (all parameters equal 1).
function profiles(tests,axes,budget,at) {
  if(!tests.length)return {states:1,rows:[{values:[],example:Array(axes).fill(1n)}]};
  const initial=[], shifts=[];
  for(const t of tests){
    const c=t.expr.reduce((a,b)=>a+b);
    initial.push(t.mod?mod(c,t.mod):c,t.mod?1:0);
  }
  for(let mask=0;mask<(1<<axes);mask++){
    const a=tests.map(t=>t.expr.slice(1).reduce((x,c,i)=>x+((mask>>i)&1)*c,0));
    shifts.push(a);
  }
  const queue=[{s:initial,p:-1,u:0}], seen=new Set([initial.join()]), rows=new Map();
  for(let i=0;i<queue.length;i++) {
    const {s}=queue[i];
    budget.spend(shifts.length*(tests.length+1));
    const values=tests.map((t,j)=>t.mod ? s[2*j] : (sign(s[2*j])||s[2*j+1]));
    const label=values.join();
    if(!rows.has(label)){
      if(rows.size>=caps.rows)limit('scan 可达分区过多，请减少一次所比的式子',at);
      const example=Array(axes).fill(0n);
      for(let k=i;k>0;k=queue[k].p){
        budget.spend(axes);
        for(let a=0;a<axes;a++)example[a]=2n*example[a]+BigInt((queue[k].u>>a)&1);
      }
      rows.set(label,{values,example:example.map(x=>x+1n)});
    }
    for(const [u,v] of shifts.entries()){
      const next=[];
      for(let j=0;j<tests.length;j++){
        const {mod:m}=tests[j], x=s[2*j], r=s[2*j+1];
        if(m)next.push(mod(x+r*v[j],m),mod(2*r,m));
        else {
          const w=x+v[j];
          next.push(Math.floor(w/2),r||mod(w,2));
        }
      }
      const key=next.join();
      if(seen.has(key))continue;
      if(queue.length>=caps.states)limit('scan 同步读位表过大，请分开几个参数',at);
      seen.add(key);queue.push({s:next,p:i,u});
    }
  }
  return {states:queue.length,rows:[...rows.values()]};
}

function queries(params,budget,at) {
  const tests=[],known=new Set();
  const c=v=>constant(v,params.length);
  function register(expr,m){
    if(!expr.every(Number.isSafeInteger))limit('仿射式过大',at);
    const id=[m,...expr].join();
    if(known.has(id))return;
    if(tests.length>=caps.tests)limit('scan 所需的分支条件过多',at);
    known.add(id);
    tests.push({op:m?'mod':'sign',expr,mod:m,label:linear(expr,params)+(m?' 模 '+m:'')});
  }
  function sample(example){
    const value=a=>a.slice(1).reduce((x,v,i)=>x+BigInt(v)*example[i],BigInt(a[0]));
    function compare(a,b=c(0)){
      budget.spend();
      const v=sub(a,b);
      if(v.slice(1).every(x=>x===0))return sign(v[0]);
      const min=v.reduce((x,y)=>x+y);
      if(min>0&&v.slice(1).every(x=>x>=0))return 1;
      if(min<0&&v.slice(1).every(x=>x<=0))return -1;
      const div=v.reduce(gcd,0)*sign(v.slice(1).find(x=>x));
      register(v.map(x=>x/div||0),0);
      return sign(value(v));
    }
    function residue(a,m){
      budget.spend();
      if(m===1)return 0;
      if(a.slice(1).every(x=>!(x%m)))return mod(a[0],m);
      register(a,m);
      const r=Number(value(a)%BigInt(m));
      return mod(r,m);
    }
    return {c,compare,residue,budget,params};
  }
  return {tests,sample};
}

// Arity and names are checked throughout both trees, even behind a seam
// that happens to fail on the first representative. Alias terms are fixed,
// but they may be absent from the literal old table. Read them as trees.
function terms(ctx,stmt,names,params) {
  const memo=new Map(), index=new Map(params.map((n,i)=>[n,i+1]));
  function width(w){
    const a=constant(0,params.length);
    if(typeof w==='number')a[0]=w;
    else for(const x of w.parts){
      if(x!==1&&!index.has(x))bad('未声明的正整数参数「'+x+'」',stmt);
      a[x===1?0:index.get(x)]++;
    }
    return a;
  }
  function read(t) {
    ctx.run.budget.spend();
    if(memo.has(t))return memo.get(t);
    const op=t.kind||t.op;
    let r;
    if(op==='name') {
      if(names.has(t.name))r={op,id:names.get(t.name)};
      else if(ctx.aliases.has(t.name))r=read(ctx.aliases.get(t.name));
      else bad('尚未声明「'+t.name+'」',t.at||stmt);
    } else if(op==='M')r={op,k:width(t.k),y:read(t.y||t.a),x:read(t.x||t.b),at:t.at};
    else if(['s','t','I'].includes(op))r={op,k:width(t.count??1),x:read(t.arg||t.a)};
    else bad('scan 只读原名、已展开的旧别名、取面、提升与复合',t.at||stmt);
    memo.set(t,r);
    return r;
  }
  return [read(stmt.a),read(stmt.b)];
}

function algebra(table,q) {
  const {c,compare,residue,budget}=q;
  const C=table.faces.map((_,id)=>({op:'C',id}));
  const inverse=new Map(table.lifts),products=new Map();
  for(const [j,y,x,z] of table.products){
    const id=y+','+x;
    if(!products.has(id))products.set(id,[]);
    products.get(id).push([j,z]);
  }
  const pair=(group,k,op)=>({op,group,k});
  const older=v=>v.op==='C';
  function equal(x,y){
    budget.spend();
    if(x===y)return true;
    if(x.op!==y.op)return false;
    switch(x.op){
      case 'C':return x.id===y.id;
      case 's':case 't':return x.group===y.group&&!compare(x.k,y.k);
      case 'I':return !compare(x.k,y.k)&&equal(x.x,y.x);
      case 'M':return !compare(x.k,y.k)&&equal(x.y,y.y)&&equal(x.x,y.x);
    }
  }
  function product(y,k,x){
    if(older(y)&&older(x))
      for(const [j,z] of products.get(y.id+','+x.id)||[])if(!compare(k,c(j)))return C[z];
    return {op:'M',y,k,x};
  }
  // Partial successor graph. Stop on a repeat or an empty slot. No step
  // across a long path is paid once per value of a variable parameter.
  function follow(node,op,n){
    const seen=new Map(), chain=[];
    let v=node.id;
    while(v!=null&&!seen.has(v)){
      budget.spend();
      seen.set(v,chain.length);chain.push(v);
      v=op==='I'?inverse.get(v):table.faces[v]?.[op==='s'?0:1];
    }
    const cycle=v!=null, start=cycle?seen.get(v):chain.length-1;
    const order=compare(n,c(start));
    if(order<0){
      let lo=0,hi=start;
      while(lo+1<hi){
        const j=Math.floor((lo+hi)/2);
        if(compare(n,c(j))<0)hi=j;
        else lo=j;
      }
      return C[chain[lo]];
    }
    const d=sub(n,c(start));
    if(cycle)return C[chain[start+residue(d,chain.length-start)]];
    if(!order)return C[chain[start]];
    const last=chain[start];
    return op==='I'?{op,k:d,x:C[last]}:pair(table.groups[last],d,op);
  }
  function iterate(t,op,n){
    budget.spend();
    if(!compare(n))return t;
    if(older(t))return follow(t,op,n);
    if(op==='I')
      return t.op==='I'?{op,k:add(n,t.k),x:t.x}:{op,k:n,x:t};
    if(t.op==='s'||t.op==='t')return pair(t.group,add(t.k,n),op);
    const cmp=compare(n,t.k);
    if(t.op==='I'){
      if(cmp<0)return {op:'I',k:sub(t.k,n),x:t.x};
      return cmp===0?t.x:iterate(t.x,op,sub(n,t.k));
    }
    if(cmp>=0)return iterate(op==='s'?t.x:t.y,op,n);
    return product(iterate(t.y,op,n),sub(t.k,n),iterate(t.x,op,n));
  }
  const memo=new Map();
  function normalize(t){
    if(memo.has(t))return memo.get(t);
    budget.spend();
    let v;
    if(t.op==='name')v=C[t.id];
    else if(t.op==='M'){
      const y=normalize(t.y), x=normalize(t.x);
      if(!equal(iterate(y,'s',t.k),iterate(x,'t',t.k)))
        throw new Seam(linear(t.k,q.params),t.at);
      v=compare(t.k)?product(y,t.k,x):x;
    } else v=iterate(normalize(t.x),t.op,t.k);
    memo.set(t,v);
    return v;
  }
  return {C,equal,normalize};
}

class Seam {
  constructor(axis,at){this.axis=axis;this.at=at}
}

// SM96.11–12. Never discard a second decomposition of an old point.
// I tails are opaque only here, after normalizing and comparing their bases.
function arrow(table,q,A,U,V) {
  const {C,equal}=A, {budget,compare,c}=q;
  if(equal(U,V))return {outcome:'yes',reason:'same'};
  const S=C.slice(), raw=table.products.map(([k,y,x,z])=>[c(k),y,x,z]);
  const faces=table.faces.filter(Boolean);
  function guard(){
    if(S.length>caps.points||raw.length>caps.defs)limit('scan 判箭的分解表过大');
  }
  guard();
  function put(t){
    if(t.op==='C')return t.id;
    for(let i=C.length;i<S.length;i++)if(equal(S[i],t))return i;
    const id=S.push(t)-1;
    if(t.op==='M')raw.push([t.k,put(t.y),put(t.x),id]);
    else if(t.op==='s'||t.op==='t'){
      const dual=S.push({...t,op:t.op==='s'?'t':'s'})-1;
      faces.push(t.op==='s'?[id,dual]:[dual,id]);
    }
    guard();
    return id;
  }
  const u=put(U),v=put(V),n=S.length;
  const aligned=[];
  for(const [j,y,x,a] of raw)for(const [k,Y,X,b] of raw)
    if(a!==b&&!compare(k,j))aligned.push([a,b,y,Y,x,X]);
  const R=Array.from({length:n},()=>new Uint8Array(n));
  let queue=[],filled=0;
  function give(i,j){
    if(!R[i][j]){R[i][j]=1;queue.push([i,j]);filled++}
  }
  for(let i=0;i<n;i++)give(i,i);
  for(const [i,j] of faces)give(i,j);
  while(queue.length&&!R[u][v]){
    for(let p=0;p<queue.length;p++){
      const [a,b]=queue[p];
      budget.spend(n);
      for(let z=0;z<n;z++){
        if(R[z][a])give(z,b);
        if(R[b][z])give(a,z);
      }
    }
    queue=[];
    budget.spend(1+aligned.length);
    for(const [a,b,y,Y,x,X] of aligned)if(R[y][Y]&&R[x][X])give(a,b);
  }
  return {outcome:R[u][v]?'yes':'no',points:n,registered:filled};
}

export function scan(ctx,start,stmt) {
  const {params}=start;
  if(!params.length||new Set(params).size!==params.length)bad('请列出互异的正整数参数',start);
  if(params.length>caps.axes)limit('scan 最多并读 '+caps.axes+' 个参数',start);
  for(const n of params){
    if(['axis','dim','times'].includes(n)||ctx.names.has(n)||ctx.aliases.has(n))
      bad('参数与内置字或旧名重复「'+n+'」',start);
  }
  const head=ctx.names.values().next().value;
  if(!head)bad('请先给出旧呈示中的箭胞名',start);
  const f=fragment(ctx,head,head), {budget}=f;
  const table=fixedTable(f);
  const [x,y]=terms(ctx,stmt,new Map(table.names),params);
  const {tests,sample}=queries(params,budget,start);
  for(;;){
    const count=tests.length;
    const {rows,states}=profiles(tests,params.length,budget,start);
    const branches=[];
    for(const {values,example} of rows){
      budget.spend(table.faces.length+table.products.length);
      const q=sample(example), A=algebra(table,q);
      let result;
      try {
        const a=A.normalize(x),b=A.normalize(y);
        result=stmt.kind==='classifyArrow'?arrow(table,q,A,a,b):
          {outcome:A.equal(a,b)?'equal':'distinct'};
      } catch(e) {
        if(!(e instanceof Seam))throw e;
        result={outcome:'unformed',axis:e.axis,line:e.at?.line||stmt.line};
      }
      branches.push({values,example:example.map(String),...result});
    }
    if(tests.length!==count)continue;
    const result={params,kind:stmt.kind,states,tests,branches};
    // A transcript is never trusted as an oracle. Running the whole table
    // again also checks empty regions and branches omitted by a bad proof.
    const run=ctx.run, evidence={kind:'scan',partition:JSON.parse(JSON.stringify(result))};
    if(run.answers.length>=LIMITS.judgments)limit('判断过多',stmt);
    if(run.replaying)requireEvidence(JSON.stringify(run.supply(f,run.answers.length))===
      JSON.stringify(evidence),'scan 的读位表或分支记录与重算不合');
    run.answers.push(evidence);
    run.stats.terms=Math.max(run.stats.terms,f.D.length);
    return result;
  }
}
