import {fail,bug} from './proof-lines-data.mjs'
import {recoverJudgments} from './judgment-produce.mjs'
import {verifyJudgments} from './judgment-replay.mjs'
import {judgmentReport,judgmentFailure} from './judgment-program.mjs'

export function checkJudgments(source,options){
  let stage='source'
  try{
    const proof=recoverJudgments(source,options)
    stage='verification'
    const result=verifyJudgments(source,proof,options)
    if(!result.ok){
      bug(result.status!=='invalid','恢复的记录没有通过独立核验。')
      return judgmentFailure(source,result,'check')
    }
    stage='report'
    return judgmentReport(result,'check')
  }catch(e){return judgmentFailure(source,fail(e,stage),'check')}
}
