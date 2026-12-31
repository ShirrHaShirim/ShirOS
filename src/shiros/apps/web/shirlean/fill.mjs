// SM92.24–26, SM96.15. Enumerate substitutions *in the old presentation*. No new
// equations are admitted here. Every equality, failure of a guard and
// distinction is decided separately and must be justified again on replay.
import {Issue,limit,fragment,LIMITS} from './core.mjs';

const bad=(text,at)=>{throw new Issue('filling',text,at)};
const bounds={names:12,choices:48,trials:512};
const cost=(ctx,n=1)=>ctx.run.budget.spend(n);

function paths(ctx,vars,requirements) {
  const edges=[], names=new Set(vars);
  // Only a path consisting of positive products and lifts decomposes its
  // root. A face in between breaks that argument, even on an old alias.
  function read(t,start,mark=null,height=0,depth=1) {
    cost(ctx);
    // Count compact unary runs even when there is no old candidate to try.
    if(depth>LIMITS.depth)limit('填写条件展开后嵌套过深',t.at);
    if(t.kind==='name') {
      if(names.has(t.name)){
        if(start)edges.push({from:start,to:t.name,mark,height});
      } else if(!ctx.names.has(t.name)&&!ctx.aliases.has(t.name))
        bad('未声明「'+t.name+'」',t.at);
      return;
    }
    if(t.kind==='M') {
      if(!(t.k>0))bad('填写判断中请展开零轴，并另列它的同余要求',t.at);
      read(t.y,start,{axis:t.k,slot:1},0,depth+1);
      read(t.x,start,{axis:t.k,slot:2},0,depth+1);
      return;
    }
    if(t.kind==='s'||t.kind==='t'||t.kind==='I') {
      const lifts=t.kind==='I';
      read(t.arg,lifts||!t.count?start:null,mark,height+(lifts?t.count:0),depth+t.count);
      return;
    }
    bad('填写判断请只用原名、旧别名、取面、提升和正轴复合',t.at);
  }
  const variable=t=>{
    while(t?.count===0&&['I','s','t'].includes(t.kind))t=t.arg;
    return t?.kind==='name'&&names.has(t.name)?t.name:null;
  };
  for(const {goal:g} of requirements) {
    if(!['formed','equal'].includes(g.op))bad('require 只接受 formed 或 ==',g.a.at);
    read(g.a,variable(g.b));
    if(g.b)read(g.b,variable(g.a));
  }
  const reaches=new Map(vars.map(x=>[x,new Set([x])]));
  for(const {from,to} of edges)reaches.get(from).add(to);
  for(const via of vars)for(const x of vars)if(reaches.get(x).has(via))
    for(const y of reaches.get(via))reaches.get(x).add(y);

  const chosen=new Map();
  // In a positive-length cycle every decomposition stays in the old classes.
  // For I^n(w) the input of its innermost lift is w itself, not s^n(w).
  const lift=(e,path)=>({kind:'lift',lifts:e.height,height:0,path});
  function extend() {
    // Iterating the Map also visits its newly inserted entries.
    for(const [x,w] of chosen)for(const e of edges)if(e.from===x&&!chosen.has(e.to)){
      const path=[...w.path,e.to];
      if(e.mark)chosen.set(e.to,{...e.mark,height:e.height,path});
      else if(w.kind==='lift'&&e.height>0)chosen.set(e.to,lift(e,path));
      else chosen.set(e.to,{...w,height:w.height+e.height,path});
    }
  }
  // Keep the previous product-based candidates and enumeration order wherever
  // they already cover a variable, even if a lift cycle is also available.
  for (const e of edges)if(e.mark&&reaches.get(e.to).has(e.from)&&!chosen.has(e.to))
    chosen.set(e.to,{...e.mark,height:e.height,path:[e.from,e.to]});
  extend();
  for(const e of edges)if(!e.mark&&e.height>0&&reaches.get(e.to).has(e.from)&&!chosen.has(e.to))
    chosen.set(e.to,lift(e,[e.from,e.to]));
  extend();
  for(const x of vars)if(!chosen.has(x))
    bad('不能由含正轴复合或正次提升的圈沿分解走到「'+x+'」。本项未作有解性判定');
  return chosen;
}

function collect(ctx,vars,chosen) {
  const head=ctx.names.values().next().value;
  // Only original names and OLD equations supply J and M. In particular,
  // identity(...) and compose(...) inside require must never add records.
  const f=head?fragment(ctx,head,head):null;
  ctx.mark(262);ctx.mark(268);
  return vars.map(x=>{
    const {kind,axis,slot,height}=chosen.get(x), terms=[],seen=new Set();
    const lifting=kind==='lift', records=lifting?f?.J:f?.M;
    if(height>LIMITS.depth)limit('候选的取面路径过长');
    for(const m of records||[]) {
      cost(ctx);
      if(!lifting&&m[0]!==axis)continue;
      let q=f.D[m[lifting?0:slot]];
      for(let i=0;i<height;i++)q=ctx.pool.unary('s',q);
      if(seen.has(q))continue;
      seen.add(q);
      if(terms.some(t=>ctx.decide(q,t,'候选去重 · '+x,null)))continue;
      if(terms.length>=bounds.choices)limit('「'+x+'」的候选超过 '+bounds.choices+' 类');
      terms.push(q);
    }
    return terms;
  });
}

export function fill(ctx,start,requirements) {
  const vars=start.params;
  if(!vars.length||new Set(vars).size!==vars.length)bad('须给出互异的待填名',start);
  if(vars.length>bounds.names)limit('同一问题的待填名不得超过 '+bounds.names+' 个',start);
  if(!requirements.length)bad('须列出填写条件',start);
  for(const x of vars)ctx.fresh(x);
  const chosen=paths(ctx,vars,requirements);
  const candidates=collect(ctx,vars,chosen), solutions=[], checks=[];
  let count=candidates.some(list=>!list.length)?0:1;
  for (const list of candidates) {
    count*=list.length;
    if(count>bounds.trials)limit('待逐一检验的搭配超过 '+bounds.trials+' 份',start);
  }
  const tuple=[];
  function trial() {
    const row=ctx.row, begin=row.checks.length;
    let failed=null,kind='';
    const values=tuple.map(t=>t.text);
    try {
      for(const [i,x] of vars.entries())ctx.aliases.set(x,tuple[i]);
      for(const req of requirements) {
        cost(ctx);
        const checkpoint=row.checks.length;
        try {
          const a=ctx.term(req.goal.a);
          if(req.goal.b) {
            const b=ctx.term(req.goal.b);
            if(!ctx.decide(a,b,'第 '+(checks.length+1)+' 份 · L'+req.line,null,req)){
              failed=req.line;kind='不同余';break;
            }
          }
        } catch(e) {
          const c=row.checks.at(-1);
          if(!(e instanceof Issue)||e.code!=='unformed'||row.checks.length===checkpoint||
             c?.equal!==false||c.accepted!==false||!c.model)throw e;
          c.accepted=true;c.expected=null;failed=req.line;kind='接缝不成立';break;
        }
      }
    } finally {
      for(const x of vars)ctx.aliases.delete(x);
    }
    cost(ctx,1+values.reduce((n,s)=>n+s.length,0));
    checks.push({values,failed,kind,begin,end:row.checks.length});
    if(failed===null)solutions.push(values);
  }
  function walk(i) {
    if(i===vars.length){trial();return}
    for(const term of candidates[i]){tuple[i]=term;walk(i+1)}
  }
  if(count)walk(0);
  return {names:vars,candidates:candidates.map(list=>list.map(t=>t.text)),
    origins:vars.map(x=>chosen.get(x)),trials:count,solutions,checks};
}
