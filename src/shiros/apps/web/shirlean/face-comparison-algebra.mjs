// V.7–11. A whole side is summarised only after the independent positions
// have been chosen. In a shared group, one candidate must satisfy both sides.
import {capacity} from './face-spectrum-data.mjs'
import {MAX_AXIS} from './face-comparison-data.mjs'

function joinMasks(xs,ys,make,ctx) {
  const out=new Map()
  for (const x of xs.values()) for (const y of ys.values()) {
    ctx.tick()
    const mask=x.mask & y.mask
    if (out.has(mask)) continue
    capacity(++ctx.alloc<=240_000,'两表比较的中间结果过多。')
    out.set(mask,make(x,y,mask))
  }
  return out
}
function deepMasks(ctx,F,kind) {
  // kind 0: deepest source. kind 1: target k=2. kind 2: target k>2.
  const tests=[]
  for (const {side,a,bit} of ctx.G) {
    const {A,records,fbit}=side
    const v=A.lift[a]
    let accept=0n
    if (!kind || v===null) accept=fbit.get(records.T(1,a))
    else if (kind===2) accept=fbit.get(records.C[v])
    else for (const h of records.byFaces(a,a)) {
      ctx.tick()
      if (h.D.has(v)) accept |= fbit.get(h)
    }
    tests.push({bit,accept})
  }
  const out=new Map()
  for (const entry of F.values()) {
    let mask=0n
    ctx.tick(tests.length)
    for (const t of tests) if (entry.mask & t.accept) mask |= t.bit
    if (!out.has(mask)) out.set(mask,{mask,entry})
  }
  return out
}
function panels(ctx,F,G,L,limit) {
  const src=deepMasks(ctx,F,0),tgt2=deepMasks(ctx,F,1),tgt=deepMasks(ctx,F,2)
  const table=[]
  let prefix=new Map([[ctx.fullG,{mask:ctx.fullG,prev:null}]])
  for (let k=2;k<=limit;k++) {
    // The first product already gives all choices for the unique top.
    const allowed=[]
    ctx.tick(G.size)
    for (const item of G.values()) if (item.s<=k) allowed.push(item)
    const once=joinMasks(prefix,allowed,(prev,entry,mask)=>({prev,entry,mask}),ctx)
    const twice=joinMasks(once,allowed,(one,entry,mask)=>
      ({prev:one.prev,source:one.entry,target:entry,r:k,mask}),ctx)
    const below=joinMasks(once,src,(one,s,mask)=>
      ({chain:one.prev,top:one.entry,deepSource:s.entry,mask}),ctx)
    table[k]=joinMasks(below,k===2?tgt2:tgt,(info,t,mask)=>
      ({...info,deepTarget:t.entry,mask}),ctx)
    // The neutral all-G row ensures prefix is contained in twice.
    if (k>=Math.max(L,3) && twice.size===prefix.size) break
    prefix=twice
  }
  return table
}
function firstOptions(ctx) {
  const tests=[]
  for (const {side,rec,bit} of ctx.F) {
    if (!rec.D) continue
    const {A,records,fbit}=side
    const {lift,lookup}=A
    function output(gamma,alpha,v) {
      if (v===null || !records.reaches(gamma,alpha,v)) return 0n
      let allowed=fbit.get(records.T(1,v))
      if (gamma.leaf!==null && alpha.leaf!==null) {
        const u=lookup(gamma.leaf,alpha.leaf)
        if (u!==undefined) for (const h of records.byFaces(u,v)) {
          ctx.tick()
          allowed |= fbit.get(h)
        }
      }
      return allowed
    }
    let left=0n,right=0n
    const joint=[]
    for (const beta of records.byFaces(rec.t,rec.s)) {
      ctx.tick()
      const l=output(beta,rec,lift[rec.s]), r=output(rec,beta,lift[rec.t])
      left |= l; right |= r
      if (l && r) {
        capacity(++ctx.baseSize<=160_000,'第一轴共用候选的记录过多。')
        joint.push([l,r])
      }
    }
    tests.push({left,right,joint,bit})
  }
  return tests
}
function firstPairs(ctx,F,tests,offer) {
  const singles=[[],[]]
  for (let index=0;index<2;index++) {
    const left=index===0
    for (const child of F.values()) {
      let mask=0n
      ctx.tick(tests.length)
      for (const t of tests) if (child.mask & (left?t.left:t.right)) mask |= t.bit
      const choice={k:1,left,child,mask}
      singles[index].push(choice)
      offer(mask,1,left?choice:null,left?null:choice)
    }
  }
  for (const l of singles[0]) for (const r of singles[1]) {
    ctx.tick()
    const sep=l.mask & r.mask
    offer(sep,1,l,r,'sep')
    let same=0n
    if (sep) for (const t of tests) {
      ctx.tick()
      if (!(t.bit & sep)) continue
      for (const [a,b] of t.joint) {
        ctx.tick()
        if ((a & l.child.mask) && (b & r.child.mask)) {same |= t.bit;break}
      }
    }
    offer(same,1,l,r,'same')
  }
  return singles
}

export function createAlgebra(data) {
  const ctx={...data,alloc:0,baseSize:0}, {N,horizon,tick}=ctx
  const tests=firstOptions(ctx)
  const rawCache=new Map()
  function raw(side,x,left,gap) {
    // x is the value of the principal cell after taking target faces.
    // The candidate on this side is t^gap b for a group leader b.
    const key=(side===ctx.A?'A':'B')+'/'+x+'/'+left+'/'+gap
    if (rawCache.has(key)) return rawCache.get(key)
    const {src,tgt,lift,lookup}=side.A
    const c=lift[left?src[x]:tgt[x]]
    const accepts=b=>c!==null && src[b]===tgt[x] && tgt[b]===src[x] &&
      (left?lookup(b,x):lookup(x,b))===c
    let candidates=0n
    if (c!==null) for (const b of side.G) {
      tick()
      if (accepts(side.power(b,gap))) candidates |= side.gbit[b]
    }
    const item={cbit:c===null?0n:side.gbit[c],accepts,candidates}
    capacity(rawCache.size<180_000,'高轴候选检验结果过多。')
    rawCache.set(key,item)
    return item
  }
  function high(r,k,left,available) {
    const inputs=r===1?ctx.F:ctx.G
    const delta=Math.min(horizon,k-1-r)
    const requirements=[]
    let mixed=0n
    for (const entry of inputs) {
      tick()
      const {side,rec,bit}=entry
      const a=r>1?entry.a:rec.D?rec.t:rec.a
      const x=side.power(a,delta)
      const row=raw(side,x,left,0)
      if (!row.candidates) continue
      if (r===1 && rec.D && row.accepts(side.power(rec.s,delta))) mixed |= bit
      requirements.push({bit,cbit:row.cbit})
    }
    const choices=new Map()
    for (const panel of available.values()) {
      let mask=0n
      tick(requirements.length+1)
      for (const row of requirements) if (row.cbit & panel.mask) mask |= row.bit
      if (!choices.has(mask)) {
        capacity(++ctx.alloc<=240_000,'高轴各侧的中间结果过多。')
        choices.set(mask,{left,k,panel,mask})
      }
    }
    return {choices:[...choices.values()],mixed,k,delta}
  }
  const common=new Map()
  function shared(r,l,u) {
    const min=Math.min(l.k,u.k)
    const dl=Math.min(horizon,l.k-min),dr=Math.min(horizon,u.k-min)
    const key=[r===1,l.delta,u.delta,dl,dr].join('/')
    if (common.has(key)) return common.get(key)
    let pass=0n
    for (const entry of r===1?ctx.F:ctx.G) {
      tick()
      const {side,rec,bit}=entry
      const a=r>1?entry.a:rec.D?rec.t:rec.a
      const p=raw(side,side.power(a,l.delta),true,dl)
      const q=raw(side,side.power(a,u.delta),false,dr)
      if (p.candidates & q.candidates) pass |= bit
    }
    capacity(common.size<150_000,'双侧共用的中间结果过多。')
    common.set(key,pass)
    return pass
  }
  return function next(F,G,offer) {
    ctx.alloc=0
    let L=2
    for (const entry of G.values()) L=Math.max(L,entry.s)
    const C=L+N, limit=C+2*N+3
    capacity(limit<=MAX_AXIS,'闭合检验的轴号达到容量上限。')
    const first=firstPairs(ctx,F,tests,offer)
    const columns=panels(ctx,F,G,L,limit)
    const stable=columns.length-1
    const lastR=Math.min(C,Math.max(2,stable-1))
    for (let r=1;r<=lastR;r++) {
      // For r>=2, the presence of any k<=r gives the empty result.
      if (r>1) offer(0n,r,first[0][0],null)
      const sides=[[],[]]
      const maxK=Math.min(limit,Math.max(stable,r+1+horizon,3)+horizon)
      for (let index=0;index<2;index++) {
        const left=index===0
        for (let k=r+1;k<=maxK;k++) {
          const part=high(r,k,left,columns[Math.min(k,stable)])
          sides[index].push(part)
          for (const x of part.choices) {
            tick()
            offer(x.mask,r,left?x:null,left?null:x)
            if (r===1) for (const y of first[1-index]) {
              tick()
              const mask=x.mask & y.mask
              offer(mask,1,left?x:y,left?y:x,'sep')
              // A first-axis candidate has t_beta=s_tau. It fixes the
              // mixed high-axis test independently of the top record.
              offer(mask & part.mixed,1,left?x:y,left?y:x,'same')
            }
          }
        }
      }
      for (const l of sides[0]) for (const u of sides[1]) {
        const compatible=shared(r,l,u)
        for (const x of l.choices) for (const y of u.choices) {
          tick()
          const sep=x.mask & y.mask
          offer(sep,r,x,y,'sep')
          offer(sep & compatible,r,x,y,'same')
        }
      }
    }
  }
}

