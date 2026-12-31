// Appendix C: finite certified head construction plus structurally guarded
// recursion on a clock and a separate face-depth bound. All terms are DAGs.
import {addressData,at,axisSource,bound,formats,names,need,presentation,run,stop} from './lazy-axis-data.mjs';
import {verifyAxisHead,verifyLazyAxis,verifyLazyAddress,verifyLazyObstruction} from './lazy-axis-verify.mjs';
export {axisSource,verifyAxisHead,verifyLazyAxis,verifyLazyAddress,verifyLazyObstruction};

function negative(q,kind) {
  const rank=kind==='parameter'?q.r:0;
  return {format:formats.negative,question:q,model:'ternary-tail/1',
    witness:{kind,rank,nonzero:rank?[rank-1]:[],reason:q.m?'tail':'no-square'}};
}
function dag(r,budget) {
  const terms=r?[['e'],['z']]:[['e']], ids=new Map();
  function put(t) {
    budget.spend();
    const key=t.join('/');
    if (ids.has(key)) return ids.get(key);
    budget.size(terms.length+1);
    const i=terms.push(t)-1;
    ids.set(key,i);
    return i;
  }
  return {terms,
    face:(x,k)=>x && k ? put(['s',x,k]):x,
    lift:(x,k)=>x && k ? put(['I',x,k]):x,
    mul:(y,k,x)=>put(['M',y,k,x])};
}
function nextRule(next,i,k) {
  if (Array.isArray(next)) return next[i];
  if (!i) return next.top;
  if (i===2*k-2) return next.lastTarget;
  if (i===2*k-3) return next.lastSource;
  return i%2?next.source:next.target;
}
function successorBound(b,i) {
  if (!b || i>=2*b) return 0;
  return b+1-Math.ceil(i/2);
}
function cylinder(dag,z,r,k,m,task,budget) {
  budget.axis(k);
  need(k>r && m>=1);
  // All faces at depth j >= b are e. The only non-trivial portion starts
  // immediately above it. Even where h=e, composing with it is NOT erased.
  const b=Math.max(r,k-m), u=dag.mul(z,k,z);
  const h=Array(2*k-1).fill(0);
  for (let j=b-1;j>=0;j--) {
    let U=dag.face(u,j), V=0;
    for (let i=k-j-1;i>=2;i--) {
      U=dag.mul(dag.lift(h[2*(j+i)],i-1),i,U);
      if (j!==b-1) V=dag.mul(V,i,dag.lift(h[2*(j+i)-1],i-1));
    }
    h[2*j+1]=U;
    h[2*j+2]=V;
  }
  if (b) h[0]=dag.lift(dag.mul(h[2],1,h[1]),1);
  budget.spend(h.length);
  const slots=h.map((cell,i)=>{
    const p={cell,r:successorBound(b,i)};
    if (task) p.next=nextRule(task.next,i,k);
    return p;
  });
  const side={candidate:z,k,u,v:0,slots};
  if (task) side.dir=task.dir;
  return side;
}
// Optional projection for the original, bounded ShirLean checker. Aliases
// are definitions only. The output adds no assumptions about a composite or
// comparison cell. An unbounded family is never passed off as one program.
function asSource(c,budget) {
  const q=c.question, local=c.format===formats.local;
  const lines=[q.source.trimEnd()];
  const unary=(name,x,j)=>j?name+'('+x+', '+j+')':x;
  const S=(x,j)=>unary('source',x,j),T=(x,j)=>unary('target',x,j);
  const I=(x,j)=>unary('identity',x,j);
  const sideName=i=>i===0?'e':local && q.r && i===1?'z':'c'+i;
  if (local && q.r) {
    lines.push('let z = cell()');
    for (let j=1;j<q.r;j++) lines.push('assume '+S('z',j)+' == '+T('z',j));
    lines.push('assume '+S('z',q.r)+' == e','assume '+T('z',q.r)+' == e');
  }
  for (const [i,t] of c.terms.entries()) {
    if (!i || t[0]==='z') continue;
    const x=sideName(t[1]);
    const rhs=t[0]==='s'?S(x,t[2]):t[0]==='I'?I(x,t[2]):
      'compose('+x+', '+sideName(t[3])+', axis='+t[2]+')';
    lines.push('let '+sideName(i)+' = '+rhs);
    budget.spend();
    bound(lines.length<=1000,'原版 ShirLean 的行数上限较低，可改用结构证书');
  }
  const heads=local?[{sides:[c.side]}]:c.heads;
  for (const head of heads) for (const side of head.sides) {
    const k=side.k, z=sideName(side.candidate);
    bound(k<=12,'原版 ShirLean 的整筒阶数上限为 12，可改用结构证书');
    lines.push('prove '+S(z,k)+' == '+T(z,k),
      'prove '+I(S(z,k),k)+' == e','prove '+I(T(z,k),k)+' == e',
      'cylinder('+sideName(side.u)+', e, ['+side.slots.map(p=>sideName(p.cell)).join(', ')+'], axis='+k+')');
    for (const {r,cell} of side.slots) {
      const x=sideName(cell);
      for (let j=1;j<r;j++) lines.push('prove '+S(x,j)+' == '+T(x,j));
      lines.push('prove '+S(x,r)+' == e');
      if (r) lines.push('prove '+T(x,r)+' == e');
      budget.spend(r+1);
      bound(lines.length<=1000,'原版 ShirLean 的行数上限较低，可改用结构证书');
    }
  }
  const source=lines.join('\n')+'\n';
  bound(source.length<=65536,'原版 ShirLean 源码长度超限，可改用结构证书');
  return source;
}
export function axisHeadSource(question,certificate,options={}) {
  const result=verifyAxisHead(question,certificate,options);
  if (!result.ok || result.status!=='proved') return result;
  return run(options,[result.certificate],(budget,c)=>({...result,source:asSource(c,budget)}));
}
export function lazyAddressSource(question,ruleCertificate,address,instance,options={}) {
  const result=verifyLazyAddress(question,ruleCertificate,address,instance,options);
  if (!result.ok || result.status!=='proved') return result;
  return run(options,[result.certificate],(budget,c)=>({...result,source:asSource(c,budget)}));
}
export function makeAxisHead(question,options={}) {
  return run(options,[question],(budget,q)=>{
    presentation(q,budget,true);
    if (q.m===0 || q.k<=q.r) return verifyAxisHead(q,negative(q,'parameter'),options);
    const pool=dag(q.r,budget);
    const side=cylinder(pool,q.r?1:0,q.r,q.k,q.m,null,budget);
    return verifyAxisHead(q,{format:formats.local,question:q,terms:pool.terms,side},options);
  });
}
function subtract(upper,lower) {
  const delta=[upper[0]-lower[0],upper[1]-lower[1]];
  if (delta[0]<0 || delta[1]<0) stop('unknown','lazy.invariant','给定的不变量未能证明全部位置可继续展开');
  return delta;
}
function proveSide(q,row,task,budget) {
  const [c,d]=row.cap;
  const fixed=typeof task.k==='number';
  const [a,b]=fixed?[0,task.k]:task.k;
  const guard=subtract([a,b],[c,d+1]);
  const positions=fixed?task.next.map((_,i)=>i):names;
  const edges=positions.map(slot=>{
    budget.spend(3);
    const to=task.next[slot], [p,t]=q.rule.states[to].cap;
    const [mult,step]=q.rule.clock;
    const goal=[p*mult,p*step+t];
    const slacks=[];
    function dominate(slope,offset,first=0) {
      const delta=subtract([goal[0],goal[0]*first+goal[1]],
        [slope,slope*first+offset]);
      slacks.push(delta);
    }
    if (fixed) dominate(0,successorBound(Math.max(d,task.k-q.m),slot));
    else if (slot==='lastTarget') dominate(0,0);
    else if (slot==='lastSource') {
      // b*=k-1 is necessary here. The affine guard gives k-1>=cap.
      if (q.m===1 || (a===c && b===d+1)) dominate(0,1,b===1?1:0);
      else dominate(0,Number(b>=2 && b===d+1));
    } else {
      // Only require the bound on the integer ray where this position
      // exists and could have a positive output.
      const top=slot==='top', min=slot==='target'?2:1;
      const active=top?0:Math.max(0,Math.ceil((3-b)/a));
      for (const [s,v] of [[c,d],[a,b-q.m]]) {
        if (s===0 && v<min) continue;
        const first=s ? Math.max(active,Math.ceil((min-v)/s)):active;
        dominate(s,v+Number(top),first);
      }
    }
    return {slot,to,slacks};
  });
  return {guard,edges};
}
export function proveLazyAxis(question,options={}) {
  return run(options,[question],(budget,q)=>{
    presentation(q,budget,false);
    if (q.m===0) return verifyLazyAxis(q,negative(q,'root'),options);
    const induction=q.rule.states.map(state=>state.sides.map(s=>proveSide(q,state,s,budget)));
    return verifyLazyAxis(q,{format:formats.rule,question:q,induction},options);
  });
}
// Keep only the largest reachable lower bound per state and clock. A
// smaller bound can never expose an obstruction before the larger one.
export function findLazyObstruction(question,options={}) {
  return run(options,[question],(budget,q)=>{
    presentation(q,budget,false);
    let frontier=new Map([[0,{r:0,previous:null}]]), n=0;
    const stationary=q.rule.clock[1]===0 || q.rule.states.every(s=>
      s.sides.every(t=>typeof t.k==='number'));
    const visited=new Map();
    for (let depth=0;depth<=budget.maxDepth;depth++) {
      const next=new Map();
      for (const [state,item] of frontier) {
        const {r}=item;
        if (stationary && visited.get(state)>=r) continue;
        visited.set(state,r);
        for (const task of q.rule.states[state].sides) {
          const k=typeof task.k==='number' ? task.k : at(task.k,n);
          budget.axis(k);
          const step={state,n,r,dir:task.dir,k};
          if (q.m===0 || r>=k) {
            const steps=[];
            for (let cursor=item;cursor.previous;cursor=cursor.previous) steps.push(cursor.edge);
            return verifyLazyObstruction(q,{format:formats.denied,question:q,
              model:'ternary-tail/1',steps:steps.reverse(),terminal:step},options);
          }
          const b=Math.max(r,k-q.m);
          for (let slot=0;slot<2*k-1;slot++) {
            budget.spend();
            const child=nextRule(task.next,slot,k);
            const rank=successorBound(b,slot);
            if (!next.has(child) || next.get(child).r<rank)
              next.set(child,{r:rank,previous:item,edge:{...step,slot}});
          }
        }
      }
      if (!next.size) stop('unknown','lazy.no-obstruction','未找到返回深度障碍，完整性须用归纳证书核对');
      frontier=next;
      n=at(q.rule.clock,n);
    }
    bound(false,'所查地址深度内未找到障碍');
  });
}
export function readLazyAxis(question,ruleCertificate,address,options={}) {
  return run(options,[question,ruleCertificate,address],(budget,q,c,path)=>{
    const verified=verifyLazyAxis(q,c,options);
    if (!verified.ok) return verified;
    need(verified.status==='proved','没有可供读取的完整规则');
    addressData(path,budget);
    const pool=dag(0,budget), heads=[];
    let state=0,n=0,main=0,r=0;
    for (let d=0;d<=path.length;d++) {
      const row=q.rule.states[state];
      const sides=row.sides.map(task=>{
        const k=typeof task.k==='number'?task.k:at(task.k,n);
        return cylinder(pool,main,r,k,q.m,task,budget);
      });
      heads.push({state,n,main,r,same:row.same,sides});
      if (d===path.length) break;
      const {dir,slot}=path[d];
      const selected=sides.find(s=>s.dir===dir)?.slots[slot];
      need(selected!==undefined,'地址指定了不存在的侧或协调位置');
      state=selected.next;
      r=selected.r;
      main=selected.cell;
      n=at(q.rule.clock,n);
    }
    return verifyLazyAddress(q,c,path,{format:formats.path,question:q,address:path,terms:pool.terms,heads},options);
  });
}
