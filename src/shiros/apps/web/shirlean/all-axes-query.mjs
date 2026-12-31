import {solveAllAxes} from './all-axes.mjs'
import {solveAllAxesConditions} from './all-axes-conditions.mjs'
import {solveAllAxesMinimum} from './all-axes-minimum.mjs'
import {decodeAllAxesJSON} from './all-axes-json.mjs'

export function solveAllAxesQuery(mode,question,options={}){
 switch(mode){
  case 'universal':return solveAllAxes(question,options)
  case 'conditions':return solveAllAxesConditions(question,options)
  case 'minimum':return solveAllAxesMinimum(question,options)
  default:return {ok:false,status:'invalid',issue:{stage:'mode',message:'未识别的指定项判断。'}}
 }
}
export function solveAllAxesJSON(mode,questionText,options={}){
 const q=decodeAllAxesJSON(questionText)
 return q.ok?solveAllAxesQuery(mode,q.value,options):q
}
