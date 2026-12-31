import {pack,Fault} from "./finite-axis-data.mjs"
import {firstContext,choices,inspect,buildFirst} from "./finite-axis-first.mjs"
import {unaryContext,seed,code,closureRules,aligned,roots,combine,accepts,covers} from "./finite-axis-unary.mjs"

function first(ctx) {
  const F=firstContext(ctx), trace=[], prefix=[]
  function visit() {
    if (trace.length>=480000) throw new Fault("exhausted","排除树规模超过限制")
    const step=inspect(F,prefix)
    if (typeof step==="string") { trace.push(step); return }
    if (step!==null) return buildFirst(F,step)
    trace.push(null)
    for (const a of choices(F,prefix)) {
      prefix.push(a)
      const hit=visit()
      prefix.pop()
      if(hit) return hit
    }
  }
  return {env:visit(),no:{trace}}
}
function closure(U) {
  const E=new Map(), upper=[], has=(a,b)=>E.has(code(a,b)), arc=(a,b)=>E.get(code(a,b))
  for (;;) {
    const n=E.size
    for(const [a,b,why,k,u,w,v,z] of closureRules(U,has)) {
      if(has(a,b)) continue
      U.tick()
      if(E.size>=120000) throw new Fault("exhausted","常量关系规模超过限制")
      const t=why==="id" ? ["I",U.C.get(a)] : why==="direct" ? k :
        why==="transitive" ? [1,arc(k,b),arc(a,k)] : [k+1,arc(u,w),arc(v,z)]
      E.set(code(a,b),t); upper.push([a,b])
    }
    if(n===E.size) return {has,arc,upper}
  }
}
// Build witness terms directly. A binary node combines two directed witnesses
// simultaneously at axis k+1. A root recording a letter folds by equality.
function realise(U,P,E,trees) {
  const {arc}=E, {tick}=U
  function term(t) { tick(); return typeof t==="number" ? U.C.get(t) : [t[0],term(t[1]),term(t[2])] }
  function reach(a,b) {
    tick()
    const u=typeof a==="number",v=typeof b==="number"
    if(u&&v) return arc(a,b)
    if(u||v) {
      for (const [k,c,p,q] of U.rules) {
        tick()
        if (k!==(u?b:a)[0]) continue
        const edge=u?arc(a,c):arc(c,b)
        if (!edge) continue
        const l=u?reach(p,b[1]):reach(a[1],p)
        if(!l) continue
        const r=u?reach(q,b[2]):reach(a[2],q)
        if(!r) continue
        const w=[k+1,l,r]
        return u ? [1,w,edge] : [1,edge,w]
      }
      return
    }
    if(a[0]===b[0]) {
      const l=reach(a[1],b[1]), r=l && reach(a[2],b[2])
      if (r) return [a[0]+1,l,r]
    }
    for(const c of U.letters) {
      const l=reach(a,c),r=l&&reach(c,b)
      if(r) return [1,r,l]
    }
  }
  const at=a=>P.fixed.get(a)??trees[P.index.get(a)]
  const env=new Map(), witnesses=new Map()
  for(const a of [...P.free,...P.fixed.keys()]) env.set(a,term(at(a)))
  for (const [a,b,h] of P.edges) {
    const t=reach(at(a),at(b))
    if (!t) throw Error("state lacked a directed witness")
    witnesses.set(h,t)
  }
  return {env,witnesses}
}
function component(U,P,E) {
  const {tick}=U, {has}=E
  if(typeof P==="string") return {no:P}
  if (P.edges.some(([a,b])=>P.fixed.has(a)&&P.fixed.has(b)&&!has(P.fixed.get(a),P.fixed.get(b)))) return {no:"edge"}
  if(!P.free.length) return realise(U,P,E,[])
  const blank=[P.free.map(()=>null),[]], states=[{s:blank, trees:blank[0]}]
  // Existing states are never deleted. Skip any new state below an old one.
  for(let i=0;i<states.length;i++) for(let j=0;j<=i;j++) {
    tick()
    if (aligned(states[i].s)!==aligned(states[j].s)) continue
    for (const [l,r] of (i===j?[[i,j]]:[[i,j],[j,i]])) {
      const left=states[l], right=states[r]
      for (const row of roots(U,left.s)) {
        const s=combine(U,P,has,left.s,right.s,row)
        if (states.some(m=>{tick();return covers(m.s,s)})) continue
        const trees=row.map((k,h)=>left.trees[h]===null ? k : [k,left.trees[h],right.trees[h]])
        if (accepts(P,has,s)) return realise(U,P,E,trees)
        if(states.length>=50000) throw new Fault("exhausted","树状态数超过限制")
        states.push({s,trees})
      }
    }
  }
  return {no:{cover:states.map(m=>m.s)}}
}
function unary(ctx) {
  const U=unaryContext(ctx), E=U.cycles.length ? closure(U):null, env=new Map(), witnesses=new Map()
  for(const cycle of U.cycles) {
    const rejected=[]
    for(const x of U.letters) {
      const res=component(U,seed(U,cycle,x),E)
      if(res.no) {rejected.push(res.no); continue}
      for(const [i,t] of res.env) env.set(i,t)
      for(const [h,t] of res.witnesses) witnesses.set(h,t)
      break
    }
    if (rejected.length===U.letters.length) return {no:{cycle:cycle[0],upper:E.upper,rejected}}
  }
  const pending=new Set([...U.Y.members.keys()].filter(g=>!env.has(U.Y.members.get(g)[0])))
  while(pending.size) {
    const n=pending.size
    for(const g of pending) {
      U.tick()
      const pair=U.Y.D.get(g)
      if (pair && !env.has(pair[0])) continue
      const t=!pair ? U.X.raw.names[0] : witnesses.get(g)??["I",env.get(pair[0])]
      for(const i of U.Y.members.get(g)) env.set(i,t)
      pending.delete(g)
    }
    if (pending.size===n) throw Error("cycle not handled")
  }
  return {env}
}
export function arrow(ctx) {
  const answer=ctx.Y.b===0 ? {env:new Map()} : ctx.X.b===0 ? {no:"empty"} :
    ctx.mode==="first" ? first(ctx) : unary(ctx)
  const proof=answer.env ? pack(ctx,answer.env) : answer.no

  return {status:answer.env?"yes":"no",proof}
}
export function exponent(parts) {
  const all=[]
  for(const [i,ctx] of parts.entries()) {
    const result=arrow(ctx)
    if(result.status==="yes") return {status:"no",proof:{component:i,mapping:result.proof}}
    all.push(result.proof)
  }
  return {status:"yes",proof:{all}}
}
