// A storage scheme for ordinary one-declaration weakening. No inference
// rule can refer to the hidden interior of a run; split there to share it.
import {need,natural,CAPS,bound,same} from './proof-lines-data.mjs'

export const RUN_FORMAT='shirlean.lines/4'
const noop=()=>{}
const list=(s,n)=>Array.isArray(s)&&s.length===n
const inRange=(x,m)=>natural(x)&&x<m
const spanKind=op=>op==='weakTermSpan'||op==='weakEqSpan'

// contexts is the independent source projection, not the untrusted table.
// A theorem declared in the middle of the text starts a different chain.
// Compute depth and predecessor from the chain itself, never c - parent.
export function indexRuns(contexts,operations,segments,tick){
  const depth=[],chain=[],license=[],ends=[0],terminal=new Map()
  let spans=0,lifted=0
  for(let c=0;c<contexts.length;c++){
    tick()
    const [op,parent]=contexts[c]
    const path=op==='empty'?[]:chain[parent]
    need(path&&(op==='empty'||path.at(-1)===parent),'声明表必须沿原稿的同一作用域逐项扩张。')
    chain.push(path);depth.push(path.length);path.push(c)
  }
  const count=operations.length
  bound(count<=CAPS.steps)
  const rows=segments.map((r,i)=>{
    need(list(r,5)&&natural(r[3])&&r[3]<=count&&Array.isArray(r[4]),'压缩稿段的结构或末项有误。')
    tick(1+r[4].length)
    return [r[0],r[1],r[2],r[3],r[4].slice()]
  })
  let slot=0
  for(let n=1;n<=count;n++){
    tick()
    while(slot<rows.length&&rows[slot][3]<n)slot++
    const at={step:n,line:rows[slot]?.[0]}
    const check=(v,msg='压缩记录的结构或前提越界。')=>need(v,msg,at)
    const raw=operations[n-1]
    check(list(raw,5))
    const [r,c,p,pre,v]=raw
    check(typeof r==='string'&&inRange(c,contexts.length)&&Array.isArray(p)&&p.length<=5&&p.every(natural)
      &&Array.isArray(pre)&&pre.length<=5&&pre.every(q=>natural(q)&&q>0&&q<n)&&Array.isArray(v)&&v.length<=3)
    let size=1
    if(r==='empty'||r==='extendName'||r==='extendEq'){
      check(license[c]===undefined,'同一声明表重复给出合法性证明。')
      license[c]=n
    }
    if(spanKind(r)){
      const from=p[0],kind=r==='weakTermSpan'?'term':'eq'
      check(inRange(from,contexts.length)&&chain[from]===chain[c]&&depth[from]+2<=depth[c],
        '连续弱化须跨越本作用域内的至少两项实际声明。')
      size=depth[c]-depth[from]
      check(p.length===(kind==='term'?2:3)&&same(v,[kind,...p.slice(1)])&&
        pre.length===2&&pre[1]===license[c]&&operations[pre[0]-1][1]===from,
        '连续弱化的起点、终表或结论不符。')
      tick(size-1)
      spans++;lifted+=size
    }
    ends.push(ends.at(-1)+size)
    terminal.set(ends[n],n)
  }
  for(const row of rows){
    const end=row[3]
    row[3]=ends[end]
    row[4]=row[4].map(q=>{
      need(natural(q)&&q<=end,'稿行所用的记录尚不存在。',{line:row[0]})
      return ends[q]
    })
  }
  let hint=1
  function record(q,charge=noop){
    need(natural(q)&&q>0&&q<=ends[count],'要求的判断号不在推导内。')
    charge()
    const last=terminal.get(q)
    if(last)return last
    if(ends[hint-1]<q&&q<ends[hint])return hint
    let lo=1,hi=count
    while(lo<hi){
      charge()
      const m=(lo+hi)>>1
      if(q<=ends[m])hi=m
      else lo=m+1
    }
    hint=lo
    return lo
  }
  function read(q,charge=noop){
    const n=record(q,charge),[r,c,p,pre,v]=operations[n-1]
    if(!spanKind(r))return [r,c,p,pre.map(j=>ends[j]),v]
    // Each generated tuple is checked by the ordinary weakTerm / weakEq
    // case. Its legal-context reference must itself pass the regular checks.
    const dst=chain[c][depth[c]-(ends[n]-q)],parent=contexts[dst][1]
    const base=q===ends[n-1]+1?ends[pre[0]]:q-1
    return [r==='weakTermSpan'?'weakTerm':'weakEq',dst,[parent,...p.slice(1)],
      [base,ends[license[dst]]],v]
  }
  return {read,record,rows,terminal,ends,spans,lifted,count,length:ends[count]}
}

