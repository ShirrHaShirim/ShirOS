// Verify an equality presentation obtained from a finite table, independently
// of the extractor and of the periodic-spectrum solver.
import {
  attempt, budget, check, equal, Fault, keys, nat, snapshot,
  ORBIT_DEFAULT_WORK, ORBIT_MAX_WORK
} from './orbit-data.mjs';
import {verifyOrbit} from './orbit-verify.mjs';

export const ORBIT_INPUT_DEFAULT_WORK=ORBIT_DEFAULT_WORK;
export const ORBIT_INPUT_MAX_WORK=ORBIT_MAX_WORK;

const FORM='shirlean.orbit-input/1', NODES=200_000;
const inRange=(i,n)=>nat(i)&&i<n;
function bounded(ok,why) { if(!ok)throw new Fault('exhausted',why); }

function table(t,label,tick) {
  let location;
  function at(field,index,subindex) {
    location={table:label,field,index};
    if(subindex!==undefined)location.subindex=subindex;
    tick();
  }
  try {
    keys(t,['names','s','t','I','compositions','terms']);
    const {names,s,t:target,I,compositions,terms}=t;
    for(const key of ['names','s','t','I','compositions','terms']) {
      at(key,0);
      check(Array.isArray(t[key]),'表的 '+key+' 字段须为数组。');
    }
    const n=names.length,seen=new Set();
    at('names',0);
    check(n>0,'需要非空有限表。');
    for(let i=0;i<n;i++) {
      at('names',i);
      const name=names[i];
      check(typeof name==='string'&&name.length>0,'表值需要非空名字。');
      bounded(name.length<=96,'表值名字超过 96 个码元。');
      check(!seen.has(name),'表内名字重复。');
      seen.add(name);
    }
    for(const key of ['s','t','I']) {
      const a=t[key];
      at(key,Math.min(n,a.length));
      check(a.length===n,'每个表值都需要且只需要一条 '+key+' 记录。');
      for(let i=0;i<n;i++) {
        at(key,i);
        check(inRange(a[i],n),'一元运算的表值下标越界。');
      }
    }
    for(let i=0;i<n;i++) {
      at('s',I[i]);
      check(s[I[i]]===i,'提升的源不等于原输入。');
      at('t',I[i]);
      check(target[I[i]]===i,'提升的靶不等于原输入。');
    }
    // On this finite set s I = t I = id entails that I is a permutation
    // with s=t its inverse. The globular equations follow as well.
    location=undefined;
    const cycle=Array(n),position=Array(n);
    for(let i=0;i<n;i++)if(!cycle[i]) {
      const c=[];
      let a=i;
      do {
        tick();
        check(!cycle[a],'提升的圈有重叠。');
        cycle[a]=c;
        position[a]=c.length;
        c.push(a);
        a=I[a];
      } while(a!==i);
    }
    function lower(a,d) {
      const c=cycle[a],p=c.length;
      return c[(position[a]+p-d%p)%p];
    }

    const squares=Array.from({length:n},()=>new Set());
    for(let i=0;i<compositions.length;i++) {
      const r=compositions[i];
      at('compositions',i);
      check(Array.isArray(r)&&r.length===4,'复合记录应给轴号、后行、先行和输出。');
      at('compositions',i,0);
      check(nat(r[0])&&r[0]>0,'实表内的复合记录须用正轴。');
      for(let j=1;j<=3;j++) {
        at('compositions',i,j);
        check(inRange(r[j],n),'复合记录的表值下标越界。');
      }
      const [k,y,x,u]=r;
      at('compositions',i,1);
      check(y===x,'两输入的同阶面不同，表内这条复合不能接合。');
      at('compositions',i,3);
      check(u===x,'复合输出的主面与输入不符。');
      at('compositions',i);
      check(!squares[x].has(k),'同一张表的一条复合记录不得重列。');
      squares[x].add(k);
    }
    for(let i=0;i<compositions.length;i++) {
      at('compositions',i,0);
      const [k,,x]=compositions[i];
      check(k===1||squares[s[x]].has(k-1),'缺少前一相位的第 '+(k-1)+' 轴平方记录。');
    }

    // Each initial value, genuinely new lift and genuinely new composite
    // has a distinct constructor. Canonical ids compare actual values in
    // the free extension, including faces still outside the initial table.
    const values=Array.from({length:n},(_,a)=>({a,r:0}));
    const pool=new Map(),faces=new Map();
    function intern(key,node) {
      const previous=pool.get(key);
      if(previous!==undefined)return previous;
      bounded(pool.size<NODES,'新增规范值超过上限。');
      tick();
      const id=values.length;
      values.push(node);
      pool.set(key,id);
      return id;
    }
    function lift(x) {
      if(x<n)return I[x];
      const {a,r}=values[x];
      bounded(r<Number.MAX_SAFE_INTEGER,'提升后的首次返回次数超过安全整数。');
      return intern('I:'+x,{a:I[a],r:r+1,x});
    }
    function firstReturn(a,k,start) {
      if(start>=k)return start;
      // Directly test SM114.21's corollary, independently of the producer's
      // diagonal maxima. Face closure makes successful j<k a terminal interval.
      // A success at j entails k-j distinct table records, so no need to start
      // before k-recordCount. The sentinel j=k always succeeds.
      let lo=Math.max(start,k-compositions.length),hi=k;
      while(lo<hi) {
        tick();
        const j=lo+Math.floor((hi-lo)/2);
        if(squares[lower(a,j)].has(k-j))hi=j;
        else lo=j+1;
      }
      return lo;
    }
    function join(k,y,x) {
      // The caller has already checked the seam, or obtained it by taking
      // equal numbers of faces of an already formed positive composite.
      const a=values[x].a;
      check(a===values[y].a,'可接的两项须同圈且同相位。');
      if(x===y&&x<n&&squares[x].has(k))return x;
      const r=firstReturn(a,k,Math.max(values[x].r,values[y].r));
      check(r>0,'表外复合的首次返回次数应为正。');
      return intern('M:'+k+':'+y+':'+x,{a,r,k,y,x});
    }
    function known(id,d) {
      if(!d)return id;
      const v=values[id];
      if(d>=v.r)return lower(v.a,d);
      return faces.get(id+':'+d);
    }
    function face(id,d) {
      // Explicit stack. A dependency is always a face of a strict input
      // of the constructor. The depth d is never expanded into d steps.
      const stack=[[id,d]];
      while(stack.length) {
        tick();
        const [h,j]=stack.at(-1),done=known(h,j);
        if(done!==undefined) {
          if(stack.length===1)return done;
          stack.pop();
          continue;
        }
        const {x,y,k}=values[h];
        const depth=k===undefined?j-1:j;
        let val=known(x,depth);
        if(val===undefined) { stack.push([x,depth]); continue; }
        if(k!==undefined&&j<k) {
          const left=known(y,j);
          if(left===undefined) { stack.push([y,j]); continue; }
          val=join(k-j,left,val);
        }
        bounded(faces.size<NODES,'取面记录超过上限。');
        faces.set(h+':'+j,val);
        stack.pop();
        if(!stack.length)return val;
      }
    }
    const ids=[],trace=[];
    at('terms',0);
    check(terms.length>0,'项表缺少根项。');
    for(let i=0;i<terms.length;i++) {
      const term=terms[i];
      at('terms',i);
      check(Array.isArray(term)&&term.length>0,'项的格式有误。');
      const op=term[0];
      function ref(j) {
        at('terms',i,j);
        check(inRange(term[j],i),'输入必须指向当前项以前的行。');
        return ids[term[j]];
      }
      let id;
      if(op==='name') {
        check(term.length===2,'名字项只需一个表值下标。');
        at('terms',i,1);
        check(inRange(term[1],n),'名字项的表值下标越界。');
        id=term[1];
      } else if(op==='s'||op==='t'||op==='I') {
        check(term.length===2,'一元项只需一个输入。');
        const x=ref(1);
        at('terms',i);
        id=op==='I'?lift(x):face(x,1);
      } else if(op==='compose') {
        check(term.length===4,'复合项须给出轴号和两个输入。');
        const k=term[1];
        at('terms',i,1);
        check(nat(k),'复合项的轴号须为非负整数。');
        const y=ref(2),x=ref(3);
        at('terms',i);
        check(y===x||face(y,k)===face(x,k),k===0?
          '零轴复合的两输入不同余。':'两输入的第 '+k+' 重面不同余，复合未形成。');
        id=k===0?x:join(k,y,x);
      } else {
        at('terms',i,0);
        throw new Fault('invalid','项表只支持名字、源、靶、提升和复合。');
      }
      ids.push(id);
      const {a,r}=values[id];
      trace.push([a,r]);
    }
    location=undefined;
    const [a,rank]=trace.at(-1),c=cycle[a];
    const rows=c.map(i=>{
      tick(1+squares[i].size);
      return [...squares[i]].sort((x,y)=>{tick();return x-y});
    });
    return {extraction:{cycle:c,trace},reduced:{rows,phase:position[a],rank}};
  } catch(e) {
    if(e instanceof Fault&&location)e.location=location;
    throw e;
  }
}

function extract(q,tick) {
  check(q&&typeof q==='object'&&!Array.isArray(q)&&typeof q.mode==='string','缺少查询类别。');
  const {mode}=q,compare=mode==='full'||mode==='ordinary';
  if(!compare&&mode!=='minimum'&&mode!=='member')throw new Fault('unsupported','未知的谱族查询类别。');
  keys(q,compare?['mode','A','B']:mode==='member'?['mode','A','prefix','block','step']:['mode','A']);
  const extraction={},reduced={mode};
  for(const label of compare?['A','B']:['A']) {
    const result=table(q[label],label,tick);
    extraction[label]=result.extraction;
    reduced[label]=result.reduced;
  }
  if(mode==='member') {
    for(const name of ['prefix','block','step'])reduced[name]=q[name];
    check(nat(q.step),'步长须为非负整数。');
    for(const name of ['prefix','block']) {
      const a=q[name];
      check(Array.isArray(a)&&(name==='prefix'||a.length>0),'轴列前段须为数组，周期块须为非空数组。');
      for(const k of a) { tick(); check(nat(k)&&k>0,'轴列中的每个轴号须为正整数。'); }
    }
  }
  return {extraction,reduced};
}

export function verifyOrbitInput(input,certificate,options) {
  return attempt(()=>{
    const opt=snapshot(options===undefined?{}:options,budget(32),16);
    check(opt&&typeof opt==='object'&&!Array.isArray(opt),'工作预算的格式有误。');
    keys(opt,Object.hasOwn(opt,'work')?['work']:[]);
    const work=Object.hasOwn(opt,'work')?opt.work:ORBIT_INPUT_DEFAULT_WORK;
    check(nat(work)&&work<=ORBIT_INPUT_MAX_WORK,'工作预算超出范围。');
    const tick=budget(work);
    const question=snapshot(input,tick,NODES);
    const {extraction,reduced}=extract(question,tick);
    const c=snapshot(certificate,tick);
    keys(c,['format','question','work','extraction','orbit']);
    check(c.format===FORM&&c.work===work,'表项证书版本或预算不符。');
    check(equal(question,c.question,tick),'实表、项表或完整查询不符。');
    check(equal(extraction,c.extraction,tick),'提升圈、逐项相位或首次返回次数不符。');
    const inner=verifyOrbit(reduced,c.orbit,{work});
    if(!inner.ok)return inner;
    return {ok:true,status:'verified',answer:inner.answer,extraction,reduced,summary:inner.summary};
  });
}
