import { FORMAT, safely, meter, readQuestion } from './word-level-data.mjs'
import { replayLevels } from './word-level-replay.mjs'

// Traverse only the ancestors of the requested pair(s). The same node may
// supply both operands, but the node itself is evaluated once per column.
function needed(q,pairs,m) {
  const seen=new Set(), order=[]
  for (const pair of pairs) for (const root of pair) {
    const pending=[root]
    while (pending.length) {
      m.cost()
      const k=pending.pop()
      if (seen.has(k)) continue
      const w=q.words[k]
      if (w[0]==='compose' && (!seen.has(w[2]) || !seen.has(w[3]))) {
        pending.push(k)
        if (!seen.has(w[2])) pending.push(w[2])
        if (!seen.has(w[3])) pending.push(w[3])
      } else {
        seen.add(k)
        order.push(k)
      }
    }
  }
  return order
}
function values(q,order,vector,m) {
  const a=new Map()
  for (const k of order) {
    m.cost()
    const w=q.words[k]
    const v=w[0]==='e'?0n:w[0]==='x'?vector[w[1]]:m.accumulate(a.get(w[2]),a.get(w[3]))
    a.set(k,v)
  }
  return a
}
function eliminate(q,active,m) {
  m.cost(q.d)
  const basis=[]
  for (let i=0;i<q.d;++i) {
    if (q.n===1 && !active.has(i)) continue
    m.cells(q.d)
    const c=Array(q.d).fill(0n)
    c[i]=1n
    basis.push(c)
  }
  let columns=basis
  const rows=[]
  for (const [u,v] of q.pairs) {
    m.cost()
    const equal=[], positive=[], negative=[], delta=[]
    const order=columns.length?needed(q,[[u,v]],m):[]
    for (const col of columns) {
      const word=values(q,order,col,m)
      const d=m.add(word.get(u),-word.get(v))
      delta.push(m.emit(d))
      if (d===0n) equal.push(col)
      else if (d>0n) positive.push([col,d])
      else negative.push([col,-d])
    }
    const count=equal.length+positive.length*negative.length
    m.cells(q.d*count)
    columns=equal
    for (const [p,d] of positive) for (const [r,e] of negative) {
      const s=[]
      for (let i=0;i<q.d;++i) s.push(m.add(m.mul(e,p[i]),m.mul(d,r[i])))
      columns.push(s)
    }
    rows.push({delta,next:columns.map(col=>col.map(m.emit))})
  }
  const total=Array(q.d).fill(0n)
  for (const col of columns) for (let i=0;i<q.d;++i) total[i]=m.accumulate(total[i],col[i])
  const forced=q.A.find(i=>total[i]===0n)
  if (forced===undefined) return {weights:total,lower:{kind:'chain',i:q.A[0]}}
  const weights=total.map((_,i)=>active.has(i)?1n:0n)
  return {weights,lower:{kind:'elimination',forced,rows}}
}

// Actual components in E1. The macro P is evaluated by the recurrence in the
// interface; neither P nor the shared input words are expanded into trees.
function substitution(q,active,weights,kind,order,m) {
  const {d,n,pairs}=q
  const zero=kind==='zero', lift=kind==='elimination'
  const bind=zero?['e']:lift?['v','e']:n===1?['K','Ie']:['A','B',n-1]
  const columns=[]
  for (let i=0;i<d;++i) {
    const on=active.has(i)
    m.cost()
    if (zero) { columns.push(['constant','e']); continue }
    const x=!lift && n===1?['P',m.emit(weights[i])]:on?['K']:['e']
    const steps=[]
    for (let j=1;j<n;++j) {
      m.cost()
      if (j<n-1 || lift) steps.push(on?[['A',j],['B',j]]:[['e'],['e']])
      else if (on) steps.push([['a'],['compose',1,['b'],['P',m.emit(weights[i]-1n)]]])
      else steps.push([['P',m.emit(weights[i])],['P','0']])
    }
    columns.push({x,steps})
  }
  const w=zero||lift?null:values(q,order,weights,m)
  const f=pairs.map(([u,v])=>{
    m.cost()
    if (zero) return ['e',u,v]
    if (lift) return ['kappa-v',u,v,n]
    return ['kappa-ab',u,v,m.emit(w.get(u))]
  })
  return {source:'E1',bind,weights:weights.map(m.emit),columns,f}
}
function propose(q,m) {
  m.cost(q.d+q.A.length)
  const active=new Set(q.A)
  let weights=Array.from({length:q.d},(_,i)=>active.has(i)?1n:0n)
  let lower={kind:'zero'}
  const order=active.size?needed(q,q.pairs,m):[]
  if (q.A.length!==0) {
    const w=values(q,order,weights,m)
    if (q.pairs.every(([u,v])=>w.get(u)===w.get(v))) lower={kind:'chain',i:q.A[0]}
    else ({weights,lower}=eliminate(q,active,m))
  }
  return {format:FORMAT,question:q,lower,upper:substitution(q,active,weights,lower.kind,order,m)}
}
function run(data,options,json) {
  return safely(()=>{
    const m=meter(options)
    const q=readQuestion(data,json,m)
    const certificate=propose(q,m)
    const answer=replayLevels(q,certificate,options)
    if (!answer.ok) {
      if (answer.status==='invalid') return {ok:false,status:'error',issue:'构造所得的证书未获通过'}
      return answer
    }
    return {...answer,certificate}
  })
}
export function solveLevels(question, options) { return run(question,options,false) }
export function solveLevelsJSON(text, options) { return run(text,options,true) }
