// SM93. A positive certificate describes an actual (shared) term. A negative
// certificate uses *any* independently checked finite partial algebra, plus a
// relation that overestimates the possible endpoint pairs at its old cells.
import {LIMITS,limit} from './core.mjs';
import {record,requireEvidence as need,verify} from './kernel.mjs';
import {unary,product} from './notation.mjs';

const ref=(rows,i)=>{
  need(Number.isSafeInteger(i)&&i>=0&&i<rows.length,'箭的记录引用了不存在的行');
  return rows[i];
};
function negative(f,data) {
  need(record(data,['model','relation']),'缺少无箭判断所需的表或关系');
  const {relation,model}=data;
  // The two terms must already be different. verify checks that the model
  // realizes all hypotheses, all formation requirements and both endpoints.
  const sep=verify(f,{model});
  need(Array.isArray(relation));
  f.budget.record(relation.length);
  const {faces,products}=model;
  const rows=faces.map((_,i)=>new Set([i]));
  for(const pair of relation) {
    need(Array.isArray(pair)&&pair.length===2);
    const [a,b]=pair,r=ref(rows,a);
    ref(rows,b);
    need(!r.has(b),'只列一次非对角有向对');
    r.add(b);
  }
  need(!rows[sep.left].has(sep.right),'给定关系没有排除所问的一支箭');
  for(const [a,b] of faces)need(rows[a].has(b),'遗漏已有胞的两面');
  for(const r of rows)for(const b of r) {
    f.budget.spend(rows[b].size);
    for (const c of rows[b])need(r.has(c),'给定关系没有沿接续闭合');
  }
  const axes=new Map();
  for (const m of products) {
    if(!axes.has(m[0]))axes.set(m[0],[]);
    axes.get(m[0]).push(m);
  }
  for (const list of axes.values()) {
    f.budget.spend(list.length**2);
    for(const [,y,x,z] of list)for(const [,t,u,v] of list)
      if(rows[y].has(t)&&rows[x].has(u))need(rows[z].has(v),'给定关系没有沿同轴复合闭合');
  }
  return {found:false, ...sep, relation};
}

function positive(f,ctx,program,wantTerm) {
  const {D,M,B,budget}=f,steps=[],used=new Set();
  need(Array.isArray(program)&&program.length>0,'未给出箭项');
  budget.record(program.length);
  const eq=(i,j,label)=>{
    if(i!==j)ctx.equal(ref(D,i),ref(D,j),'构箭 · '+label);
  };
  const get=i=>{const x=ref(steps,i);used.add(i);return x};
  const clipped=t=>t&&t.length<=LIMITS.width?t:null;
  // Do not blindly expand a witness: a linear program may denote a tree
  // with exponentially many leaves. Check endpoints on the DAG itself.
  for(const step of program) {
    need(Array.isArray(step)&&step.length>=2&&step.length<=5);
    const [op,i,j,l,r]=step;
    let a,b,term=null,text=null,recipe;
    if(op==='identity') {
      need(step.length===2);
      const d=ref(D,i);
      a=i;b=i;recipe=unary('I',d.text,1);text=clipped(recipe);
      if(wantTerm)term=ctx.pool.unary('I',d);
    } else if(op==='face') {
      need(step.length===2);
      const [d,s,t]=ref(B,i);
      a=s;b=t;recipe=text=D[d].text;
      if(wantTerm)term=D[d];
    } else if(op==='then'||op==='pair') {
      const first=get(i),second=get(j);
      let y,x,k,yi,xi;
      if(op==='then') {
        need(step.length===3);
        eq(first.b,second.a,'接续的中项');
        a=first.a;b=second.b;k=1;y=second;x=first;yi=j;xi=i;
      } else {
        need(step.length===5);
        const [k0,u,v,s]=ref(M,l),[k1,w,t,d]=ref(M,r);
        need(k0===k1,'两端的复合轴号不同');
        // By the two source equations, the seam of the first recorded
        // product and globularity imply the (k0+1)-seam of the two arrows.
        eq(first.a,u,'后行支的源');eq(second.a,v,'先行支的源');
        eq(first.b,w,'后行支的靶');eq(second.b,t,'先行支的靶');
        k=k0+1;a=s;b=d;y=first;x=second;yi=i;xi=j;
      }
      recipe=product('h'+(yi+1),k,'h'+(xi+1));
      if(y.text&&x.text&&k<=LIMITS.axis)text=clipped(product(y.text,k,x.text));
      if(wantTerm) {
        if(k>LIMITS.axis)limit('所求见证超过可展开轴号，请去掉别名仅查存在性');
        // The materialized term is checked again by the ordinary guard.
        term=ctx.compose(y.term,k,x.term,'构箭');
      }
    } else need(false,'未知构箭步骤');
    budget.spend(1+((recipe.length+(text?.length||0)+D[a].text.length+D[b].text.length)>>2));
    steps.push({a,b,term,text,recipe});
  }
  need(used.size===steps.length-1,'箭的证明有未使用的步骤');
  const last=steps.at(-1);
  eq(last.a,f.left,'所求起点');eq(last.b,f.right,'所求终点');
  if(wantTerm)ctx.type(last.term,D[f.left],D[f.right],'所得箭');
  return {found:true,term:last.term,witness:last.text,
    program:steps.map(({a,b,recipe},i)=>['h'+(i+1),recipe,D[a].text,D[b].text])};
}

export function arrowDecision(f,ctx,evidence,wantTerm) {
  if(record(evidence,['arrow']))return positive(f,ctx,evidence.arrow,wantTerm);
  if(record(evidence,['noArrow']))return negative(f,evidence.noArrow);
  need(false,'需要一支实际的箭或一张排除它的闭合表');
}
