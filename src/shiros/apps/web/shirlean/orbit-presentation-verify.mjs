// SM114a.99–104. Only the ground fragment constructor is shared with the
// presentation producer. No search, generated table or source cache is used.
import {fragment} from './core.mjs';
import {
  attempt,budget,check,equal,Fault,keys,nat,snapshot,ORBIT_DEFAULT_WORK,ORBIT_MAX_WORK
} from './orbit-data.mjs';
import {verifyOrbitInput} from './orbit-input-verify.mjs';

export const ORBIT_PRESENTATION_DEFAULT_WORK=ORBIT_DEFAULT_WORK;
export const ORBIT_PRESENTATION_MAX_WORK=ORBIT_MAX_WORK;

const format='shirlean.orbit-presentation/1';
const index=(i,n)=>nat(i)&&i<n;
const row=(r,n)=>Array.isArray(r)&&r.length===n;
function capacity(ok,why) { if(!ok)throw new Fault('exhausted',why); }

// Keep shared literal subterms as nodes. No textual expansion of a DAG.
function pool(tick) {
  const ids=new Map();
  let building=false,calls=0;
  function node(op,a,b,k,name,key) {
    tick();
    if(building)capacity(++calls<=500_000,'单张有限项表的构造调用超过上限。');
    const hit=ids.get(key);
    if(hit)return hit;
    capacity(ids.size<200_000,'本侧的项池超过上限。');
    const u={id:ids.size,op,a,b,k,name,depth:1+Math.max(a?.depth||0,b?.depth||0)};
    ids.set(key,u);
    return u;
  }
  return {
    budget:{spend:tick},
    name:(name,i)=>node('name',null,null,0,name,'N'+i),
    unary:(op,a)=>node(op,a,null,0,null,op+a.id),
    product:(y,k,x)=>node('M',y,x,k,null,'M'+k+':'+y.id+':'+x.id),
    read(scope,a,b) {
      tick(scope.names.size+scope.equations.length+1);
      calls=0;building=true;
      try {return fragment(scope,a,b);}
      catch(e) {
        if(e?.code==='limit')throw new Fault('exhausted','单张有限项表的项数超过上限。');
        throw e;
      } finally {building=false;}
    }
  };
}

// Dual finite partitions. A merge in E also merges in P. Parallelism of
// two inputs to face records only identifies their respective outputs.
function partition(n,tick) {
  const id=Int32Array.from({length:n},(_,i)=>i),size=new Int32Array(n).fill(1);
  function root(x) {
    while(id[x]!==x) {tick();id[x]=id[id[x]];x=id[x];}
    return x;
  }
  function merge(x,y) {
    let a=root(x),b=root(y);
    if(a===b)return false;
    if(size[a]<size[b])[a,b]=[b,a];
    id[b]=a;size[a]+=size[b];
    return true;
  }
  function labels() {
    tick(n);
    const order=new Map();
    return Array.from(id,(_,i)=>{
      const r=root(i);
      if(!order.has(r))order.set(r,order.size);
      return order.get(r);
    });
  }
  return {merge,labels};
}

function close(f,tick) {
  const e=partition(f.D.length,tick),p=partition(f.D.length,tick);
  let changed=false;
  function identify(x,y) {
    if(e.merge(x,y)) {p.merge(x,y);changed=true;}
  }
  tick(f.B.length+f.H.length+f.G.length);
  for(const [,s,t] of f.B)p.merge(s,t);
  for(const [x,y] of f.H)identify(x,y);
  for(const [x,y] of f.G)identify(x,y);
  for(;;) {
    const E=e.labels(),P=p.labels(),boundary=[],lift=[],product=new Map();
    changed=false;
    tick(1+f.B.length+f.J.length+f.M.length);
    for(const r of f.B) {
      const g=P[r[0]],first=boundary[g];
      if(first) {identify(first[1],r[1]);identify(first[2],r[2]);}
      else boundary[g]=r;
    }
    for(const [x,v] of f.J) {
      const g=E[x];
      if(lift[g]===undefined)lift[g]=v;
      else identify(lift[g],v);
    }
    for(const [k,y,x,v] of f.M) {
      const g=k+':'+E[y]+':'+E[x];
      if(product.has(g))identify(product.get(g),v);
      else product.set(g,v);
    }
    if(!changed)return {E,P};
  }
}

// The domain check at a declaration uses exactly its preceding prefix.
// Only equations enter scope.equations. Checking a let or the root cannot
// add records to the final SM114a.99 fragment.
function present(src,label,replace,tick) {
  let location;
  function at(field,i,j) {
    tick();
    location={table:label,field,index:i};
    if(j!==undefined)location.subindex=j;
  }
  try {
    keys(src,['names','declarations','terms','root']);
    const {names,declarations,terms,root}=src;
    for(const key of ['names','declarations','terms']) {
      at(key,0);
      check(Array.isArray(src[key]),'呈示的 '+key+' 字段须为数组。');
    }
    at('names',0);
    check(names.length>0,'完整替换判据要求至少声明一个名字。');
    const unique=new Set();
    for(let i=0;i<names.length;i++) {
      at('names',i);
      const name=names[i];
      check(typeof name==='string'&&name.length>0&&!unique.has(name),'名字须为互异的非空字符串。');
      capacity(name.length<=96,'名字超过 96 个码元。');
      unique.add(name);
    }
    const depths=[];
    for(let i=0;i<terms.length;i++) {
      at('terms',i);
      const r=terms[i];
      check(Array.isArray(r)&&r.length>=2,'项记录有误。');
      const ref=j=>{
        at('terms',i,j);
        check(index(r[j],i),'输入只能引用先前的项行。');
        return depths[r[j]];
      };
      let depth;
      if(r[0]==='name') {
        at('terms',i,1);
        check(row(r,2)&&index(r[1],names.length),'名字项须引用名字表中的一项。');
        depth=1;
      } else if(r[0]==='compose') {
        at('terms',i,1);
        check(row(r,4)&&nat(r[1]),'复合需要非负轴号及两个输入。');
        capacity(r[1]<=8192,'具体复合轴号超过上限。');
        depth=1+Math.max(ref(2),ref(3));
      } else {
        check(row(r,2)&&['s','t','I'].includes(r[0]),'需要名字、源、靶、提升或复合项。');
        depth=1+ref(1);
      }
      capacity(depth<=512,'项嵌套深度超过上限。');
      depths.push(depth);
    }
    const store=pool(tick);
    const scope={pool:store,names:new Map(),equations:[]};
    const values=[];
    function compose(k,y,x) {
      capacity(Math.max(y.depth,x.depth)+k<=1500,'临时接合端的深度超过上限。');
      let a=y,b=x;
      for(let h=0;h<k;h++) {a=store.unary('s',a);b=store.unary('t',b);}
      if(a!==b) {
        const f=store.read(scope,a,b);
        const {E}=close(f,tick);
        check(E[f.left]===E[f.right],k===0?'此前条件不能推出零轴复合的两输入同余。':
          '此前条件不能推出第 '+k+' 轴复合的接合等式。');
      }
      return k===0?x:store.product(y,k,x);
    }
    function term(i) {
      tick();
      if(values[i])return values[i];
      const [op,a,y,x]=terms[i];
      let value;
      if(op==='name') {
        at('terms',i,1);
        check(a<scope.names.size,'所用名字尚未声明。');
        value=scope.names.get(names[a]);
      } else if(op==='compose') {
        const left=term(y),right=term(x);
        at('terms',i,0);
        value=compose(a,left,right);
      } else value=store.unary(op,term(a));
      values[i]=value;
      return value;
    }
    for(let i=0;i<declarations.length;i++) {
      at('declarations',i);
      const r=declarations[i];
      check(Array.isArray(r)&&r.length>=2,'声明的格式有误。');
      if(r[0]==='name') {
        at('declarations',i,1);
        const j=r[1];
        check(row(r,2)&&index(j,names.length)&&j===scope.names.size,'名字必须按原顺序各声明一次。');
        scope.names.set(names[j],store.name(names[j],j));
      } else {
        const eq=r[0]==='eq';
        check((eq||r[0]==='let')&&row(r,eq?3:2),'声明只能给出名字、别名或等式。');
        for(let j=1;j<r.length;j++) {
          at('declarations',i,j);
          check(index(r[j],terms.length),'声明引用的项不存在。');
        }
        const a=term(r[1]);
        if(eq) {
          const b=term(r[2]);
          scope.equations.push({a,b,line:i+1});
        }
      }
    }
    at('names',scope.names.size);
    check(scope.names.size===names.length,'名字表中有尚未声明的名字。');
    at('root',index(root,terms.length)?root:0);
    if(replace)check(root===null,'完整替换查询不指定根项。');
    else {
      check(index(root,terms.length),'需要一个已给出的根项。');
      term(root);
    }
    for(let i=0;i<terms.length;i++) {
      at('terms',i);
      check(values[i]!==undefined,'项行未被声明或根项引用。');
    }
    location=undefined;
    const first=scope.names.get(names[0]);
    const f=store.read(scope,first,first);
    const {E,P}=close(f,tick);
    return graph(f,E,P,terms.length,tick);
  } catch(e) {
    if(e instanceof Fault&&location)e.location=location;
    throw e;
  }
}

function graph(f,E,P,count,tick) {
  const n=1+Math.max(...E);
  const vertices=f.N.map(([,i])=>E[i]);
  const next=Array(n).fill(-1),degree=Array(n).fill(0);
  const byOutput=Array.from({length:n},()=>[]);
  const operations=[],set=new Set();
  function record(r) {
    const key=JSON.stringify(r);
    if(set.has(key))return;
    set.add(key);operations.push(r);
    byOutput[r.at(-1)].push(r);
  }
  tick(n+f.J.length+f.M.length);
  for(const [i,j] of f.J) {
    const x=E[i],u=E[j];
    if(next[x]<0) {next[x]=u;degree[u]++;}
    else check(next[x]===u,'同一提升输入的输出不唯一。');
    record(['I',x,u]);
  }
  for(const [k,y,x,u] of f.M)record([k,E[y],E[x],E[u]]);

  // Remove all sources of the graph of the partial function I. Exactly
  // its cyclic vertices remain (including one-element cycles).
  const queue=[];
  for(let i=0;i<n;i++)if(!degree[i])queue.push(i);
  for(let i=0;i<queue.length;i++) {
    tick();
    const x=next[queue[i]];
    if(x>=0&&--degree[x]===0)queue.push(x);
  }
  const W=[],marked=new Uint8Array(n);
  let cycles=0;
  for(let i=0;i<n;i++)if(degree[i]) {
    W.push(i);
    if(!marked[i]) {
      cycles++;
      for(let j=i;!marked[j];j=next[j]) {tick();marked[j]=1;}
    }
  }
  const stats={names:vertices.length,terms:count,equations:f.H.length,
    vertices:n,records:operations.length,periodic:W.length,cycles};
  return {E,P,W,operations,vertices,stats,next,set,byOutput,marked};
}

// A negative certificate names an actual obstruction; no particular choice
// among valid obstructions, records or cycle rotations is required.
function obstruction(g,proof,tick) {
  const {stats,marked,set,byOutput}=g;
  const outside=x=>index(x,stats.vertices)&&!marked[x];
  function presentRecord(r) {
    check(Array.isArray(r)&&(r.length===3||r.length===4)&&set.has(JSON.stringify(r)),
      '指定的运算不在原顶点的运算记录中。');
    return r;
  }
  if(proof.kind==='inflow') {
    keys(proof,['kind','record']);
    const r=presentRecord(proof.record);
    check(marked[r.at(-1)]&&r.slice(1,-1).some(outside),'该记录没有从圈外输入得到圈内输出。');
  } else if(proof.kind==='missing') {
    keys(proof,['kind','vertex']);
    const v=proof.vertex;
    check(outside(v)&&byOutput[v].length===0,'该顶点不在圈外或已有产生它的运算记录。');
  } else if(proof.kind==='multiple') {
    keys(proof,['kind','records']);
    check(row(proof.records,2),'需要两条不同的产生记录。');
    const [a,b]=proof.records.map(presentRecord);
    check(outside(a.at(-1))&&a.at(-1)===b.at(-1)&&!equal(a,b,tick),
      '两条记录须互异，且有相同的圈外输出。');
  } else if(proof.kind==='cycle') {
    keys(proof,['kind','path']);
    const path=proof.path;
    check(Array.isArray(path)&&path.length>0&&path.length<=stats.vertices,'依赖圈的长度有误。');
    const seen=new Set();
    for(let i=0;i<path.length;i++) {
      const v=path[i],u=path[(i+1)%path.length];
      check(outside(v)&&outside(u)&&!seen.has(v),'依赖圈的顶点重复或不是圈外顶点。');
      seen.add(v);
      tick(1+byOutput[v].length);
      check(byOutput[v].some(r=>r.slice(1,-1).includes(u)),'依赖圈中缺少从输出到输入的边。');
    }
  } else throw new Fault('invalid','完整替换证据的种类有误。');
  return {table:null,indices:null};
}

function translate(src,g,proof,tick) {
  keys(proof,['kind','order']);
  const {W,stats,marked,operations,vertices,byOutput,next}=g,n=stats.vertices;
  check(W.length>0&&row(proof.order,n-W.length),'提升圈为空或圈外顶点数与证书不符。');
  const indices=Array(n).fill(-1),names=[],terms=[],compositions=[],I=[],s=[];
  for(const [i,v] of W.entries()) {
    tick();
    indices[v]=i;names.push('v'+v);terms.push(['name',i]);
  }
  for(const [i,v] of W.entries()) {
    const j=indices[next[v]];
    check(j>=0&&s[j]===undefined,'圈上的提升不是置换。');
    I.push(j);s[j]=i;
  }
  for(const r of operations) {
    tick();
    if(!marked[r.at(-1)])continue;
    check(r.slice(1,-1).every(v=>marked[v]),'圈内输出存在圈外输入。');
    if(r[0]!=='I') {
      const [k,y,x,v]=r;
      check(x===y&&x===v,'圈内复合不是原相位的平方记录。');
      compositions.push([k,indices[y],indices[x],indices[v]]);
    }
  }
  for(const v of proof.order) {
    tick();
    check(index(v,n)&&indices[v]===-1,'替换次序中有重复、越界或圈内的顶点。');
    check(byOutput[v].length===1,'圈外顶点须恰有一条产生记录。');
    const r=byOutput[v][0];
    check(r.slice(1,-1).every(u=>indices[u]!==-1),'产生记录的输入尚未构造。');
    const [k,y,x]=r;
    indices[v]=terms.length;
    terms.push(k==='I'?['I',indices[y]]:['compose',k,indices[y],indices[x]]);
  }
  // Each translated name copies its entire representative row; the other
  // translated references address the second, original-indexed segment.
  if(src.root!==null) {
    for(const [op,a,b,c] of src.terms) {
      tick();
      if(op==='name')terms.push([...terms[indices[vertices[a]]]]);
      else if(op==='compose')terms.push([op,a,n+b,n+c]);
      else terms.push([op,n+a]);
    }
    if(src.root!==src.terms.length-1)terms.push([...terms[n+src.root]]);
  }
  return {table:{names,s,t:[...s],I,compositions,terms},indices};
}

function replacement(src,g,provided,tick) {
  keys(provided,['E','P','W','proof']);
  const {E,P,W,vertices,operations,stats}=g;
  check(equal(E,provided.E,tick),'同余划分与原呈示不符。');
  check(equal(P,provided.P,tick),'平行关系划分与原呈示不符。');
  check(equal(W,provided.W,tick),'提升圈顶点与原呈示不符。');
  const {proof}=provided;
  check(proof&&typeof proof==='object'&&!Array.isArray(proof),'缺少完整替换证据。');
  const data=proof.kind==='replace'?translate(src,g,proof,tick):obstruction(g,proof,tick);
  return {E,P,W,proof,vertices,operations,...data,stats};
}

export function verifyOrbitPresentation(input,certificate,options) {
  return attempt(()=>{
    const opt=snapshot(options===undefined?{}:options,budget(32),16);
    check(opt&&typeof opt==='object'&&!Array.isArray(opt),'工作预算的格式有误。');
    keys(opt,Object.hasOwn(opt,'work')?['work']:[]);
    const work=Object.hasOwn(opt,'work')?opt.work:ORBIT_PRESENTATION_DEFAULT_WORK;
    check(nat(work)&&work<=ORBIT_PRESENTATION_MAX_WORK,'工作预算超出范围。');
    const tick=budget(work);
    const question=snapshot(input,tick,200_000);
    check(question&&typeof question==='object'&&!Array.isArray(question)&&typeof question.mode==='string','缺少查询类别。');
    const {mode}=question,replace=mode==='replace',compare=mode==='full'||mode==='ordinary';
    if(!replace&&!compare&&mode!=='minimum'&&mode!=='member')throw new Fault('unsupported','未知的有限呈示查询类别。');
    keys(question,compare?['mode','A','B']:mode==='member'?['mode','A','prefix','block','step']:['mode','A']);
    if(mode==='member') {
      check(nat(question.step),'步长须为非负整数。');
      for(const field of ['prefix','block']) {
        const a=question[field];
        check(Array.isArray(a)&&(field==='prefix'||a.length>0),'前段须为数组，周期块须为非空数组。');
        for(const k of a) {tick();check(nat(k)&&k>0,'轴号须为正整数。');}
      }
    }
    // Validate both declarations and roots before allowing a blocked result.
    const labels=compare?['A','B']:['A'],graphs={};
    for(const label of labels)graphs[label]=present(question[label],label,replace,tick);
    const c=snapshot(certificate,tick);
    keys(c,['format','question','work','replacements','input']);
    check(c.format===format&&c.work===work,'有限呈示证书版本或工作预算不符。');
    check(equal(question,c.question,tick),'有序呈示、原项表或指定问题不符。');
    keys(c.replacements,labels);
    const replacements={};
    for(const label of labels)replacements[label]=replacement(question[label],graphs[label],c.replacements[label],tick);
    const success=labels.every(k=>replacements[k].table!==null);
    if(replace||!success) {
      check(c.input===null,'只作完整替换或替换受阻时不能附加根项判定。');
      const result={ok:true,status:replace?'verified':'blocked',replacements,
        compiled:null,reduced:null,extraction:null,summary:null};
      if(replace)result.answer=success?'yes':'no';
      return result;
    }
    const compiled={...question};
    for(const label of labels)compiled[label]=replacements[label].table;
    const inner=verifyOrbitInput(compiled,c.input,{work});
    if(!inner.ok)return inner;
    return {...inner,replacements,compiled};
  });
}
