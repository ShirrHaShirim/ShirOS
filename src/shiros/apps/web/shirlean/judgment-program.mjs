import {replayAxisGoal} from './single-axis-program.mjs'
import {minimumView} from './judgment-minimum-view.mjs'
import {fail} from './proof-lines-data.mjs'
import {verifyJudgments} from './judgment-replay.mjs'
import {recordNote,gapNote} from './judgment-view.mjs'

const judgment='judgments'
export function judgmentFailure(source,result,mode){
  const {status,issue}=result
  const code=status==='exhausted'?'limit':status==='unsupported'?'unsupported':
    status==='error'?'unknown':issue.code==='translation'?'translation':issue.stage==='certificate'?'certificate':issue.code||'syntax'
  const line=issue.line||1,column=issue.column||1
  const raw=typeof source==='string'&&source.length<=65536?source.split(/\r\n?|\n/u)[line-1]||'':''
  const message=status==='error'?'判断列核验未完成。':issue.message
  return {ok:false,mode,status,judgment,issue:{...issue,line,column,code,message},
    rows:[{line,column,raw,note:message,kind:'error',state:'failed',checks:[],givens:[]}]}
}

export function judgmentReport({plan,proof,gaps},mode){
  const {calculus,header}=plan,{failed,steps}=proof,okCount=steps.length
  const title=calculus==='zero'?'零阶扩充演算':calculus==='basic'?'基本演算':'直接引用演算'
  const status=failed?'notDerivation':'proved'
  const claim=failed?'判断 '+failed+'（稿行 '+plan.rows[failed-1].line+'）是首个无法由此前各行得到的判断。':
    '给定的 '+okCount+' 个判断依次构成'+title+'中的一份推导。'
  const summary=failed?claim+gapNote(gaps,plan):claim
  const rows=plan.rows.map(({line,last,column,raw},i)=>{
    const step=i+1,state=i<okCount?'proved':step===failed?'failed':'blocked'
    const note=i<okCount?recordNote(steps[i],plan.rows):step===failed?summary:'前缀已经失败，此处未作判断。'
    const statement=step+'　'+raw.trim()
    return {line,last,column,step,raw,note,statement,kind:'apply',judgment,state,checks:[],givens:[]}
  })
  const derivation=rows.slice(0,okCount).map(r=>r.step+'（L'+r.line+'） '+r.note)
  const basis=[{kind:judgment,header:title+' · 判断列',line:header.line,conditions:[],calls:[],refs:[],
    derivation,result:summary,resultLine:rows[(failed||rows.length)-1].line,goals:rows.length,steps:okCount,separations:0}]
  return {ok:true,mode,status,judgment,calculus,claim,summary,failed,stats:{goals:rows.length,steps:okCount,
    conditions:0,separated:0},basis,rows,certificate:proof}
}

export function replayJudgments(source,input,options){
  try{
    const result=verifyJudgments(source,input,options)
    if(result.issue?.code==='axis-construction')return replayAxisGoal(source,input,options)
    if(result.issue?.code==='minimum'){
      const v=minimumView(source,input,options)
      return v.ok?v:judgmentFailure(source,{...v,issue:{...v.issue,stage:'certificate'}},'replay')
    }
    return result.ok?judgmentReport(result,'replay'):judgmentFailure(source,result,'replay')
  }catch(e){return judgmentFailure(source,fail(e,'report'),'replay')}
}
