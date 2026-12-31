// Untrusted construction for SM93. This file is not imported by the checker.
// ids[c] is a cell of the finite partial algebra. 0 is the extra default
// boundary of an unrecorded class, never a requested term or a product.
import {limit} from './core.mjs';

export function findArrow(f, model, ids) {
  const {budget}=f, n=model.faces.length;
  const rows=Array.from({length:n},()=>new Map()), cols=Array.from({length:n},()=>new Map());
  const queue=[],joins=new Map();
  const left=ids[f.left],right=ids[f.right];
  const add=(a,b,proof)=>{
    if(rows[a].has(b))return;
    budget.spend();
    if(queue.length>=100000)limit('可达关系过大');
    rows[a].set(b,proof);cols[b].set(a,proof);
    queue.push([a,b,proof]);
  };
  // The unrepresented default has a reflexive edge only.
  for(let i=0;i<ids.length;i++)add(ids[i],ids[i],['identity',i]);
  for(const [i,[,a,b]] of f.B.entries())add(ids[a],ids[b],['face',i]);

  // Same-axis pairs are implications with exactly two premises.
  const byAxis=new Map();
  if(!rows[left].has(right)) for(const [i,[k,y,x,z]] of f.M.entries()) {
    if(!byAxis.has(k))byAxis.set(k,[]);
    byAxis.get(k).push([i,ids[y],ids[x],ids[z]]);
  }
  const link=(a,b,r)=>{
    const id=a*n+b;
    if(!joins.has(id))joins.set(id,[]);
    joins.get(id).push(r);
  };
  for (const group of byAxis.values()) {
    budget.spend(group.length**2);
    if(group.length**2>250000)limit('同轴乘法记录的配对过多');
    for(const [i,u,v,z] of group)for(const [j,w,t,s] of group){
      if(rows[z].has(s))continue;
      const implication=[u,w,v,t,z,s,i,j];
      link(u,w,implication);
      if(u!==v||w!==t)link(v,t,implication);
    }
  }

  for(let h=0;h<queue.length&&!rows[left].has(right);h++){
    const [a,b,edge]=queue[h];
    // Process each incoming and outgoing edge once when its other half
    // becomes available. Map iteration may also see new entries.
    for(const [prev,p] of cols[a]){
      budget.spend();
      if(!rows[prev].has(b))add(prev,b,['then',p,edge]);
    }
    for(const [next,p] of rows[b]){
      budget.spend();
      if(!rows[a].has(next))add(a,next,['then',edge,p]);
    }
    for(const [u,w,v,t,z,s,i,j] of joins.get(a*n+b)||[]){
      budget.spend();
      const y=rows[u].get(w),x=rows[v].get(t);
      if(y&&x&&!rows[z].has(s))add(z,s,['pair',y,x,i,j]);
    }
  }
  const last=rows[left].get(right);
  if(!last) {
    // Include just strict pairs. The checker supplies the full diagonal.
    const relation=queue.filter(([a,b])=>a!==b).map(([a,b])=>[a,b]);
    return {noArrow:{model,relation}};
  }
  const program=[],order=new Map(),todo=[last];
  while(todo.length) {
    budget.spend();
    const p=todo.at(-1),child=p.find(x=>Array.isArray(x)&&!order.has(x));
    if(child){todo.push(child);continue}
    order.set(p,program.length);
    program.push(p.map(x=>Array.isArray(x)?order.get(x):x));
    todo.pop();
  }
  return {arrow:program};
}
