// The narrow CLI and Worker path imports only this projection and the
// primitive checker. It never imports the ordinary presentation evaluator.
import {read,budget,fail,need} from './proof-lines-data.mjs'
import {replayLines} from './proof-lines-replay.mjs'
import {lineReport} from './proof-lines-report.mjs'

export function lineLimits(options){
  need(options&&typeof options==='object'&&!Array.isArray(options)&&
    Reflect.ownKeys(options).every(k=>k==='work'||k==='lines')&&
    Object.getOwnPropertyDescriptor(options,'lines')?.value===true,'逐行判断需要明确指定 lines。')
  const work=Object.getOwnPropertyDescriptor(options,'work')
  return work?{work:work.value}:{}
}

export function lineFailure(source,result,mode){
  const {status,issue}=result
  const code=status==='exhausted'?'limit':status==='unsupported'?'unsupported':
    status==='error'?'unknown':mode==='replay'&&issue.stage!=='source'?'certificate':
      issue.code||'presentation'
  const list=typeof source==='string'&&source.length<=65536?source.split(/\r\n?|\n/u):[]
  const line=Number.isSafeInteger(issue.line)&&issue.line>=1&&issue.line<=list.length?issue.line:1
  const column=issue.column||1,raw=list[line-1]||''
  const message=(status==='exhausted'?'逐行核验超限，未作判断。':code==='certificate'?'逐行证书未通过。':'')+
    (status==='error'?'未能完成逐行核验。':issue.message)
  return {ok:false,mode,status,judgment:'proof-lines',
    issue:{code,line,column,message,stage:issue.stage,...(issue.step?{step:issue.step}:{})},
    rows:[{line,column,raw,note:message,kind:'error',state:'failed',checks:[],givens:[]}]}
}

export function replayLineProof(source,input,options={lines:true}){
  try{
    const limits=lineLimits(options)
    // Capture once before the checked value is used to build the display.
    const c=read(input,budget(limits))
    const result=replayLines(source,c,limits)
    if(!result.ok)return lineFailure(source,result,'replay')
    return lineReport(source,c,result.summary,'replay')
  }catch(e){return lineFailure(source,fail(e,'certificate'),'replay')}
}

