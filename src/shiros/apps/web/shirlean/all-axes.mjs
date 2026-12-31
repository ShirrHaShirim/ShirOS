import {FORMAT,perform,problem} from './all-axes-data.mjs'
import {finiteExpGraph} from './finite-exp-graph.mjs'
import {partition} from './all-axes-partition.mjs'
import {realize} from './all-axes-realizer.mjs'
import {verifyAllAxes} from './all-axes-verify.mjs'
export {ALL_AXES_DEFAULT_WORK,ALL_AXES_MAX_WORK} from './all-axes-data.mjs'
export {verifyAllAxes}

export function solveAllAxes(input,options={}){
 return perform(options,(tick,stage)=>{
  const {q,g}=problem(input,finiteExpGraph,tick,stage)
  stage('search')
  const state=partition(g,tick)
  stage('realization')
  const realization=realize(g,state,tick)
  const certificate={format:FORMAT,question:q,graph:g,steps:state.steps,classes:state.q,realization}
  stage('replay')
  const result=verifyAllAxes(q,certificate,options)
  if(result.ok)return {...result,certificate}
  return result.status==='invalid'?{ok:false,status:'error',issue:{...result.issue,origin:'replay'}}:result
 })
}
