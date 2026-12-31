import {produceAxisConstruction,produceAxisConstructionAt} from './single-axis-produce-v2.mjs'
import {constructionFailure,replayAxisGoal} from './single-axis-program.mjs'

export function checkAxisGoal(source,options,at){
  const r=at===undefined?produceAxisConstruction(source,options):produceAxisConstructionAt(source,at,options)
  if(!r.ok)return constructionFailure(source,r,'check')
  const v=replayAxisGoal(source,r.proof,options)
  if(v.status==='invalid')return constructionFailure(source,{status:'error',issue:{}},'check')
  return {...v,mode:'check'}
}
