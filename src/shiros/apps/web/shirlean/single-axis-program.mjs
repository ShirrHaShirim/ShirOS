// Report only the derivation which the interpreter actually checked.
import {verifyAxisConstruction} from './single-axis-replay-v2.mjs'
import {LIMIT} from './single-axis-goal.mjs'

const judgment='axis-construction'
export function constructionFailure(source,r,mode){
  const {status,issue}=r
  const line=issue.line??(issue.step?2:1),column=issue.column??1
  const raw=typeof source==='string'&&source.length<=LIMIT.source?source.split(/\r\n?|\n/u)[line-1]??'':''
  const code=status==='exhausted'?'limit':status==='unsupported'?'unsupported':status==='error'?'unknown':
    mode==='replay'?'certificate':'syntax'
  const where=issue.step?'第 '+issue.block+' 段第 '+issue.iteration+' 次，第 '+issue.step+' 个判断。':''
  const message=where+(status==='error'?'本次核验未完成。':issue.message)
  return {ok:false,mode,judgment,status,issue:{...issue,code,line,column,message},
    rows:[{state:'failed',kind:'error',raw,line,column,note:message,givens:[],checks:[]}]}
}
export function replayAxisGoal(source,input,options){
  const r=verifyAxisConstruction(source,input,options)
  if(!r.ok)return constructionFailure(source,r,'replay')
  const {positive:p,target:g,certificate:c}=r
  const title='单名声明表上的正轴推导'
  const scope='核验给定目标的一份基本演算推导。行数按每个重复段的实际执行次数计算。'
  const claim='已逐行核验所给的'+(g.kind==='eq'?'同余':'形成')+'判断。'
  const summary=claim+'第 '+g.k+' 轴，取面 '+g.word.length+' 次。'+p.blocks+' 段共 '+p.rows+' 个判断。'
  const list=source.split(/\r\n?|\n/u)
  const line=Math.max(1,list.findIndex(s=>s.trimStart().startsWith('['))+1)
  const rows=[{state:'proved',kind:'axisGoal',judgment,goal:true,line,column:1,raw:list[line-1],
    statement:title,note:claim,checks:[],givens:[]}]
  const basis=[{kind:judgment,header:title,line,conditions:[],calls:[],refs:[],aliases:[],
    result:summary+scope,resultLine:line,goals:1,steps:p.rows,separations:0}]
  const stats={goals:1,steps:p.rows,nodes:p.terms,conditions:0,heads:0,separated:0}
  return {ok:true,status:'proved',mode:'replay',judgment,claim,summary,certificate:c,rows,basis,stats,
    construction:{title,scope,axis:g.k,faces:g.word.length,kind:g.kind,blocks:p.blocks,rows:p.rows,terms:p.terms}}
}
