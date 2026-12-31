import {produceJudgmentMinimum} from './judgment-minimum-produce.mjs'
import {minimumView} from './judgment-minimum-view.mjs'
import {fail} from './proof-lines-data.mjs'

export function searchJudgmentMinimum(source,options={}){
  const result=produceJudgmentMinimum(source,options)
  if(!result.ok)return result
  try{
    const replayOptions=Object.hasOwn(options,'work')?{work:options.work}:{}
    const checked=minimumView(source,JSON.stringify(result.certificate),replayOptions)
    if(!checked.ok){
      if(checked.status==='exhausted')return checked
      return {ok:false,status:'error',issue:{stage:'checking',message:'查找所得的证书未通过独立重放。'}}
    }
    return {...checked,mode:'minimum',resource:result.resource,stats:result.stats,
      ...(Object.hasOwn(options,'maxStates')?{maxStates:options.maxStates}:{}),
      ...(result.issue?{issue:result.issue}:{})}
  }catch(e){return fail(e,'checking')}
}
