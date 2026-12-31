import {verifyAllAxes} from './all-axes-verify.mjs'
import {verifyAllAxesConditions} from './all-axes-conditions-verify.mjs'
import {verifyAllAxesMinimum} from './all-axes-minimum-verify.mjs'
import {decodeAllAxesJSON} from './all-axes-json.mjs'

// The caller selects a judgment. Conditions and minimum deliberately share
// the same question schema; the format field cannot select the judgment.
export function replayAllAxes(mode,question,certificate,options={}){
 switch(mode){
  case 'universal':return verifyAllAxes(question,certificate,options)
  case 'conditions':return verifyAllAxesConditions(question,certificate,options)
  case 'minimum':return verifyAllAxesMinimum(question,certificate,options)
  default:return {ok:false,status:'invalid',issue:{stage:'mode',message:'未识别的指定项判断。'}}
 }
}
export function replayAllAxesJSON(mode,questionText,certificateText,options={}){
 const q=decodeAllAxesJSON(questionText)
 if(!q.ok)return q
 const c=decodeAllAxesJSON(certificateText)
 if(!c.ok)return c
 return replayAllAxes(mode,q.value,c.value,options)
}
