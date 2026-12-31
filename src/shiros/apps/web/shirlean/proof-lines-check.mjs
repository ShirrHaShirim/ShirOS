import {deriveLines} from './proof-lines-produce.mjs'
import {fail} from './proof-lines-data.mjs'
import {lineFailure,lineLimits} from './proof-lines-program.mjs'
import {lineReport} from './proof-lines-report.mjs'

export function checkLineProof(source,options={lines:true}){
  try{
    const result=deriveLines(source,lineLimits(options))
    if(!result.ok)return lineFailure(source,result,'check')
    return lineReport(source,result.certificate,result.summary,'check')
  }catch(e){return lineFailure(source,fail(e,'check'),'check')}
}

