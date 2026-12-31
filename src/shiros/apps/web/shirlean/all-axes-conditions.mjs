import {perform} from './all-axes-data.mjs'
import {finiteExpGraph} from './finite-exp-graph.mjs'
import {CONDITIONS_FORMAT,conditions} from './all-axes-conditions-data.mjs'
import {partition} from './all-axes-partition.mjs'
import {realize} from './all-axes-realizer.mjs'
import {verifyAllAxesConditions} from './all-axes-conditions-verify.mjs'
export {verifyAllAxesConditions}

export function solveAllAxesConditions(input,options={}){
 return perform(options,(tick,stage)=>{
  const {question,graph,different}=conditions(input,finiteExpGraph,tick,stage)
  stage('search')
  const state=partition(graph,tick)
  tick(different.length)
  const idx=different.findIndex(([a,b])=>state.q[a]===state.q[b])
  stage('realization')
  const certificate={format:CONDITIONS_FORMAT,question,graph,steps:state.steps,classes:state.q,
   realization:idx===-1?realize(graph,state,tick):null,conflict:idx===-1?null:idx}
  stage('replay')
  const result=verifyAllAxesConditions(question,certificate,options)
  if(result.ok)return {...result,certificate}
  return result.status==='invalid'?{ok:false,status:'error',issue:{...result.issue,origin:'replay'}}:result
 })
}
