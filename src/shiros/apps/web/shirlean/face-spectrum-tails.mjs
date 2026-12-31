// P.3–7. Only the width and the (k-1)st target survive inside a tail.
// The true, unbounded axis is needed for a requested head, never for search.
import {capacity} from './face-spectrum-data.mjs'

export function targetPowers({A,tick}) {
  const {n,tgt}=A
  const columns=[tgt]
  function jump(a,exponent) {
    let i=0
    while (exponent>0) {
      tick()
      if (i===columns.length) {
        tick(n)
        const previous=columns[i-1], next=[]
        for (let b=0;b<n;b++) next.push(previous[previous[b]])
        columns.push(next)
      }
      if (exponent%2===1) a=columns[i][a]
      exponent=Math.floor(exponent/2)
      i++
    }
    return a
  }
  return jump
}

export function tailCodec(ctx) {
  const {A,tick,tails}=ctx, {n,names,src,tgt,lift,lookup}=A
  const jump=targetPowers(ctx), cache=new Map()
  function ARecord(w,a) {
    const key=w*(n+1)+(a??n)
    let rec=cache.get(key)
    if (rec) return rec
    capacity(cache.size<100_000,'尾谱中的记录数超出上限。')
    rec={id:'A/'+key,w,a,token:['A',w,a===null?null:names[a]]}
    cache.set(key,rec)
    return rec
  }
  function project(row,rec) {
    if (!Array.isArray(row) || rec.w!==undefined) return rec
    const {start}=tails[row[1]]
    const r=rec.D===undefined?rec.r:1, c=rec.D===undefined?rec.a:rec.t
    return ARecord(Math.min(n,start),r>=start?null:jump(c,start-1-r))
  }
  function moves(row,{w,a}) {
    if (a===null) return []
    const {step,groups}=tails[row[1]]
    const nextWidth=step>=n-w?n:w+step
    const side=left=>lift[left?src[a]:tgt[a]]
    const alternatives=[]
    for (const parts of groups) {
      let b=0
      for (;b<n;b++) {
        tick()
        if (src[b]===tgt[a] && tgt[b]===src[a] && parts.every(left=>
          side(left)!==null && (left?lookup(b,a):lookup(a,b))===side(left))) break
      }
      if (b===n) return []
      const slots=[]
      for (const left of parts) {
        let next=jump(side(left),step-1)
        tick(w)
        for (let j=0;j<w;j++) {
          slots.push({row,choices:[ARecord(nextWidth,next)]})
          next=tgt[next]
        }
      }
      // All passing candidates in a high-axis group share these obligations.
      alternatives.push([{pick:['B',names[b]],slots}])
    }
    return alternatives
  }
  return {project,moves}
}

