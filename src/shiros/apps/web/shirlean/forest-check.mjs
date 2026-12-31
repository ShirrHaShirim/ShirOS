// Only the original request, the address replayer and the independent
// forest verifier participate in a replay. No search module is loaded.
import { decodeAllAxesJSON } from './all-axes-json.mjs'
import { reductionFormat,reductionInput,replayReduction } from './reduction-check.mjs'
import { mixedRefute } from './mixed-replay.mjs'

export const forestFormat='shirlean.forest/1'
const problem=(status,message)=>({ok:false,status,issue:{stage:'forest',message}})
export function replayForest(source,proofText,options) {
  const input=reductionInput(source,options)
  if(!input.ok)return input
  try {
    if(typeof proofText!=='string')return problem('invalid','需要提交证书的 JSON 原文。')
    const size=8*1024*1024
    if(proofText.length>size || new TextEncoder().encode(proofText).length>size)
      return problem('exhausted','森林证书超过 8 MiB。')
    const decoded=decodeAllAxesJSON(proofText)
    if(!decoded.ok)return decoded
    const obj=decoded.value
    if(obj?.format===reductionFormat && obj.kind==='route')
      return replayReduction(source,proofText,options)
    if(obj===null || Array.isArray(obj) || typeof obj!=='object' ||
       Object.keys(obj).length!==4 || !['format','kind','source','data'].every(k=>Object.hasOwn(obj,k)) ||
       obj.format!==forestFormat || obj.kind!=='blocked' || obj.source!==source)
      return problem('invalid','森林证书的格式或所附原稿不符。')
    const result=mixedRefute(input.q,obj.data,input.limits)
    if(result.status==='limit')return {...problem('exhausted','核验森林证书超过计算上限。'),detail:result}
    if(result.status!=='ok')return {...problem('invalid','森林证书没有通过逐行核验。'),detail:result}
    const {status,steps,...stats}=result
    return {ok:true,status:'refuted',judgment:'reduction',steps,forest:stats}
  } catch(e) {
    return problem(e instanceof RangeError?'exhausted':'error','无法完成森林证书核验。')
  }
}

