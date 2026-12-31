// This entry does not import the elaborator or the certificate producer.
import {need,natural,read,budget,fail} from './proof-lines-data.mjs'
import {lineFailure} from './proof-lines-program.mjs'
import {replayRuns} from './proof-lines-runs-replay.mjs'
import {lineReport} from './proof-lines-report.mjs'
import {runView,inspectRunStep} from './proof-lines-runs-view.mjs'

export function runLimits(options){
  need(options&&typeof options==='object'&&!Array.isArray(options)&&
    Reflect.ownKeys(options).every(k=>['work','lines','compact','step'].includes(k))&&
    Object.getOwnPropertyDescriptor(options,'lines')?.value===true&&
    Object.getOwnPropertyDescriptor(options,'compact')?.value===true,
    '压缩记录需要明确选择 lines 和 compact。')
  const work=Object.getOwnPropertyDescriptor(options,'work')
  const q=Object.getOwnPropertyDescriptor(options,'step')
  need(!q||(natural(q.value)&&q.value>0),'判断号必须是正整数。')
  return {limits:work?{work:work.value}:{},number:q?.value}
}
export function failedRun(source,result,mode){
  const bad=lineFailure(source,result,mode)
  if(result.issue.stage==='lookup'&&result.status==='invalid'){
    bad.issue.code='range'
    bad.issue.message=bad.rows[0].note=result.issue.message
  }
  return {...bad,compact:true}
}
export function runReport(source,c,summary,mode,number){
  const index=runView(c)
  let step
  try{if(number!==undefined)step=inspectRunStep(c,index,number)}
  catch(e){return failedRun(source,fail(e,'lookup'),mode)}
  const result=lineReport(source,c,summary,mode,index)
  result.compact=true
  if(step)result.step=step
  return result
}
export function replayRunProof(source,certificate,options={lines:true,compact:true}){
  try{
    const {limits,number}=runLimits(options)
    const c=read(certificate,budget(limits)),result=replayRuns(source,c,limits)
    if(!result.ok)return failedRun(source,result,'replay')
    return runReport(source,c,result.summary,'replay',number)
  }catch(e){return failedRun(source,fail(e,'certificate'),'replay')}
}

