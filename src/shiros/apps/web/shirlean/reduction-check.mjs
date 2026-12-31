// Independent verifier for one-step face reductions. Never imports the searcher.
import { decodeAllAxesJSON } from './all-axes-json.mjs'
import { replay } from './reduction-replay.mjs'

export const reductionFormat = 'shirlean.reduction/1'
const maxBytes = 8 * 1024 * 1024
const fail = (status,message) => ({ok:false,status,issue:{stage:'reduction',message}})
const objects = (o,keys) => o !== null && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k))
const nat = n=>Number.isSafeInteger(n) && n>=0 && !Object.is(n,-0)
const valid = x=>{ if (!x) throw fail('invalid','取面约化的输入或证书格式不正确。') }
const capacity = x=>{ if (!x) throw fail('exhausted','超过取面约化的计算或文件上限。') }

function decode(text) {
  valid(typeof text==='string')
  capacity(text.length<=maxBytes && new TextEncoder().encode(text).length<=maxBytes)
  const r=decodeAllAxesJSON(text)
  if (!r.ok) throw r
  return r.value
}
function guarded(run) {
  try { return run() }
  catch(e) {
    if (e?.ok===false && e.issue) return e
    return fail(e instanceof RangeError?'exhausted':'error','无法完成取面约化核验。')
  }
}
// Only text is accepted. The strict JSON reader checks duplicate keys and
// integer lexemes before any branch decodes terms or proof addresses.
export function reductionInput(source,options={}) {
  return guarded(()=>{
    const q=decode(source)
    valid(objects(q,['term','templates','d','steps']) && Array.isArray(q.templates))
    valid(nat(q.d) && q.d>0 && nat(q.steps))
    capacity(q.steps<=100000)
    const work=options?.work===undefined ? 8000000 : options.work
    valid(nat(work))
    const limits={work:Math.min(work,8000000)}
    return {ok:true,q,limits}
  })
}

// Sum, over the source occurrences, 1 for the lower bound, and for the
// upper bound the product of multiplicities of strict enclosing sources.
// This traversal is independent of the bottom-up choice of a route.
function reductionBounds(q,limits) {
  let remaining=limits.work, size=100000, lower=0n, upper=0n
  const mult=[]
  function visit(root,template) {
    let leaves=0n
    const stack=[[root,1n]]
    while(stack.length) {
      capacity(--remaining>=0 && --size>=0)
      const [v,weight]=stack.pop()
      if (v==='a') { leaves++; continue }
      if (Array.isArray(v)) {
        valid(v.length===2)
        stack.push([v[1],weight],[v[0],weight])
      } else {
        valid(!template && objects(v,['source','input']) && nat(v.source) && v.source<mult.length)
        lower++; upper+=weight
        stack.push([v.input,weight*mult[v.source]])
      }
    }
    return leaves
  }
  for (const u of q.templates) mult.push(visit(u,true))
  visit(q.term,false)
  const d=BigInt(q.d), n=BigInt(q.steps)
  if (mult.some(m=>m!==1n && m!==1n+d)) throw fail('unsupported','端点中的名字出现次数不符合给定的公差。')
  const reason=n<lower?'below':n>upper?'above':(n-lower)%d!==0n?'gap':null
  return {lower:String(lower),upper:String(upper),reason}
}

export function replayReduction(source,proofText,options) {
  return guarded(()=>{
    const given=reductionInput(source,options)
    if(!given.ok)return given
    const {q,limits}=given
    const proof=decode(proofText)
    valid(objects(proof,['format','source','kind','data']) && proof.format===reductionFormat)
    if (proof.source!==source) return fail('invalid','取面约化证书与给定原稿不符。')
    const base={ok:true,judgment:'reduction',steps:q.steps}
    if(proof.kind==='route') {
      const state=replay(q,proof.data,limits)
      if(state.status!=='ok') {
        const message='取面约化核验未通过。'
        return {...fail(state.status==='limit'?'exhausted':'invalid',message),detail:state}
      }
      const {term:result,status:_,...stats}=state
      return {...base,status:'proved',stats,result}
    }
    valid(proof.kind==='excluded' && objects(proof.data,['lower','upper','reason']))
    const b=reductionBounds(q,limits)
    if (!b.reason || !Object.keys(b).every(k=>proof.data[k]===b[k]))
      return fail('invalid','步数的界或排除理由与原稿不符。')
    return {...base,status:'refuted',bounds:b}
  })
}

