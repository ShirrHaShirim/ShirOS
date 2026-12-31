// Trusted replay and finite-address evaluation. No proof search dependency.
import {replay} from './elaborate.mjs';
import {Issue, limit, LIMITS, Pool} from './core.mjs';
import {parse} from './syntax.mjs';
import {
  compile, list, idx, render, bind, demand, budget, shape, safety, copyJSON, sameJSON,
  CORULE_FORMAT, CORULE_LIMITS
} from './corule-compile.mjs';

export {CORULE_FORMAT,CORULE_LIMITS};

export function proofFailure(label,issue) {
  throw new Issue(issue?.code||'corule',label+' 未通过。'+(issue?.message||'局部判断失败'),issue);
}
function checked(question,certificate,options,read) {
  return safety(()=>{
    const spend=budget(options);
    const program=compile(question,spend);
    const cert=copyJSON(certificate);
    shape(cert,['format','question','proofs'],'共归纳证书');
    demand(cert.format===CORULE_FORMAT && sameJSON(program.q,cert.question),
      '证书没有绑定当前原文、根、逆谱、参数与全部条件','certificate');
    demand(Array.isArray(cert.proofs)&&cert.proofs.length===program.pieces.length,
      '局部推导数目不符','certificate');
    let goals=0,steps=0;
    const sections=[];
    for(const [i,{source,label}] of program.pieces.entries()){
      const local=cert.proofs[i];
      shape(local,['format','source','answers'],label+' 的本地证书');
      demand(local.source===source,label+' 的局部程序与重建的声明和判断不符','certificate');
      spend(source.length+1);
      const result=replay(source,local);
      if(!result.ok)proofFailure(label,result.issue);
      spend(result.stats.steps+result.stats.goals);
      steps+=result.stats.steps;
      goals+=result.stats.goals;
      if(steps>LIMITS.instructions)limit('共归纳局部证明总步数过多');
      sections.push({label,goals:result.stats.goals,steps:result.stats.steps});
    }
    const output={
      ok:true,status:'proved',certificate:cert,sections,goals,steps,
      conditional:program.q.laws.length>0,conditions:program.q.laws
    };
    if(read)output.head=read(program,spend);
    return output;
  });
}
export function verifyCoRules(question,certificate,options={}) {
  return checked(question,certificate,options);
}
export function readCoRule(question,certificate,address,options={}) {
  return checked(question,certificate,options,(program,spend)=>expand(program,address,spend).head);
}
export function verifyCoReading(question,certificate,address,head,options={}) {
  return verifyReading(question,certificate,address,head,options,false);
}
// Only for replay of saved whole-program certificates. Older readings used
// the rule's instantiated main term. Never expose that value as the new head.
export function verifyCoProgramReading(question,certificate,address,head,options={}) {
  return verifyReading(question,certificate,address,head,options,true);
}
function verifyReading(question,certificate,address,head,options,allowLegacy) {
  return checked(question,certificate,options,(program,spend)=>{
    const {head:actual,ruleMain}=expand(program,address,spend);
    const supplied=copyJSON(head,CORULE_LIMITS.program);
    demand(sameJSON(supplied,actual) ||
      (allowLegacy && sameJSON(supplied,{...actual,main:ruleMain})),
      '所给头部与此地址逐步代入的结果不同','certificate');
    return actual;
  });
}

// A legal substitution may exceed the parser's or the term pool's size limits.
// Track the actual expression after expansion of old aliases. The proof of its
// formation comes from the replayed root, heads and substitution judgments.
function trackSize(source,spend) {
  const names=new Map(), pool=new Pool({spend}), seen=new Set();
  function term(t) {
    if(t.kind==='name'){
      demand(names.has(t.name),'展开遇到根呈示以外的名字');
      return names.get(t.name);
    }
    if(t.kind==='M'){
      const y=term(t.y),x=term(t.x);
      return t.k===0?x:pool.product(y,t.k,x);
    }
    return pool.unary(t.kind,term(t.arg),t.count);
  }
  for(const stmt of parse(source)){
    if(stmt.kind==='cell')for(const name of stmt.names)names.set(name,pool.name(name));
    if(stmt.kind==='arrow'||stmt.kind==='bridge')names.set(stmt.name,pool.name(stmt.name));
    if(stmt.kind==='let')names.set(stmt.name,term(stmt.a));
  }
  return text=>{
    spend(text.length);
    if(!seen.has(text)){
      const rows=[...parse('check '+text)];
      demand(rows.length===1&&rows[0].kind==='check','代换未产生单一的箭胞项');
      term(rows[0].a);
      seen.add(text);
    }
    return text;
  };
}

// Only call this evaluator from a successful replay. It uses no proof oracle.
function expand(program,address,spend) {
  const {q,rules,entry}=program;
  const path=list(copyJSON(address,65536),CORULE_LIMITS.address,'地址');
  const bounded=trackSize(q.source,spend);
  function instance(c,env){
    const args=c.args.map(t=>bounded(render(t,env,spend)));
    return {rule:c.rule,args};
  }
  // Each call proves congruence to its input. Transport the head to that
  // exact input without changing the substitution, candidates or slots.
  let main=bounded(program.rootTerm);
  let current=instance(entry,null);
  for(const step of path){
    shape(step,['side','slot'],'地址分量');
    const r=rules.get(current.rule);
    const row=r.sides[idx(step.side,r.sides.length,'侧')];
    const slot=row.slots[idx(step.slot,row.slots.length,'位置')];
    const parent=bind(r,current.args,r.name);
    main=bounded(render(slot.term,parent,spend));
    current=instance(slot.call,parent);
  }
  const r=rules.get(current.rule), env=bind(r,current.args,r.name);
  function read(t){return bounded(render(t,env,spend));}
  const spec=q.spectrum[r.state];
  const sides=r.sides.map((side,i)=>({
    dir:spec.sides[i].dir,k:spec.sides[i].k,candidate:read(side.candidate),
    slots:side.slots.map(el=>({term:read(el.term),call:instance(el.call,env)}))
  }));
  const ruleMain=read(r.main);
  const head={rule:r.name,state:r.state,params:current.args,main,same:spec.same,sides};
  copyJSON(head,CORULE_LIMITS.program);
  return {head,ruleMain};
}

