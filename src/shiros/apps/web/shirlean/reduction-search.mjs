import { generate } from './reduction-generate.mjs'
import { reductionFormat, reductionInput, replayReduction } from './reduction-check.mjs'

// The generator uses capped integers. Recompute its proposed negative
// certificate by structural recursion, with exact integer arithmetic.
// The JSON reader has already bounded the height and generate() has
// validated all term and template occurrences before returning impossible.
function exclusion(q) {
  const count=u=>u==='a'?1n:count(u[0])+count(u[1])
  const mult=q.templates.map(count)
  function bounds(v) {
    if(v==='a')return [0n,0n]
    if(Array.isArray(v)) {
      const [a,b]=bounds(v[0]),[c,d]=bounds(v[1])
      return [a+c,b+d]
    }
    const [l,h]=bounds(v.input)
    return [1n+l,1n+mult[v.source]*h]
  }
  const [l,h]=bounds(q.term),steps=BigInt(q.steps)
  const reason=steps<l?'below':steps>h?'above':(steps-l)%BigInt(q.d)!==0n?'gap':null
  return {lower:String(l),upper:String(h),reason}
}

export function checkReduction(source, options) {
  const input=reductionInput(source,options)
  if(!input.ok)return input
  const {q,limits}=input
  const issue=(status,message)=>({ok:false,status,issue:{stage:'reduction',message}})
  try {
    const answer=generate(q,limits)
    let certificate
    if(answer.status==='ok') {
      certificate={format:reductionFormat,source,kind:'route',data:answer.addresses}
    } else if(answer.status==='impossible') {
      const data=exclusion(q)
      if(!data.reason)return issue('error','生成与核验所得的步数范围不一致。')
      certificate={format:reductionFormat,source,kind:'excluded',data}
    } else if(answer.status==='unsupported') {
      return issue('unsupported','端点中的名字出现次数不符合给定的公差。')
    } else if(answer.status==='limit') {
      return issue('exhausted','生成约化列超过计算上限。')
    } else return issue('invalid','取面约化的输入格式不正确。')
    const verified=replayReduction(source,JSON.stringify(certificate)+'\n',options)
    if(!verified.ok)return verified.status==='invalid' ?
      issue('error','生成的取面约化证书未通过独立核验。'):verified
    return {...verified,certificate}
  } catch(e) {
    if(e?.ok===false && e.issue)return e
    return issue(e instanceof RangeError?'exhausted':'error','未能生成取面约化证书。')
  }
}

