import { mixedGenerate } from './mixed-generate.mjs'
import { reductionFormat,reductionInput } from './reduction-check.mjs'
import { forestFormat,replayForest } from './forest-check.mjs'

export function checkForest(source,options) {
  const input=reductionInput(source,options)
  if(!input.ok)return input
  const problem=(status,message)=>({ok:false,status,issue:{stage:'forest',message}})
  try {
    const a=mixedGenerate(input.q,input.limits)
    if(a.status==='invalid')return problem('invalid','取面约化请求的编码不正确。')
    if(a.status==='limit')return problem('exhausted','枚举约化位置超过计算上限。')
    let certificate
    if(a.status==='ok')certificate={format:reductionFormat,source,kind:'route',data:a.addresses}
    else if(a.status==='impossible')certificate={format:forestFormat,source,kind:'blocked',data:a.rows}
    else return problem('error','未能构造森林证书。')
    const result=replayForest(source,JSON.stringify(certificate)+'\n',options)
    if(!result.ok)return result.status==='invalid' ?
      problem('error','生成的证书未通过独立核验。'):result
    return {...result,certificate}
  } catch(e) {
    return problem(e instanceof RangeError?'exhausted':'error','未能完成约化位置的搜索。')
  }
}

