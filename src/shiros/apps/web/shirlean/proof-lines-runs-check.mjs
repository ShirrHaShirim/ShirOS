import {deriveRuns} from './proof-lines-runs-produce.mjs'
import {fail} from './proof-lines-data.mjs'
import {runLimits,failedRun,runReport} from './proof-lines-runs-program.mjs'

export function checkRunProof(source,options={lines:true,compact:true}){
  try{
    const {limits,number}=runLimits(options)
    const result=deriveRuns(source,limits)
    if(!result.ok)return failedRun(source,result,'check')
    return runReport(source,result.certificate,result.summary,'check',number)
  }catch(e){return failedRun(source,fail(e,'check'),'check')}
}

