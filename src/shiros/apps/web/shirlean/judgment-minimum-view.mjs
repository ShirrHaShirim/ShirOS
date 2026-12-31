// Recompute the bounds before reporting a minimum or excluding a range.
import {logicalLines} from './syntax.mjs'
import {verifyJudgmentMinimum} from './judgment-minimum-replay.mjs'

export function minimumView(source,input,options){
  const verified=verifyJudgmentMinimum(source,input,options)
  if(!verified.ok)return verified
  const {length:m,excludedThrough:e,bound:b,status,within,certificate}=verified
  const before=certificate.upper.steps.length
  const claim=status==='minimum'?'最短推导有 '+m+' 个判断。':
    status==='excluded'?'判断数不超过 '+b+' 的推导不存在。已核验一份含 '+m+' 个判断的推导。':
    '最短推导的判断数在 '+(e+1)+' 至 '+m+' 之间。'
  const answer=within===true?'候选推导符合 '+b+' 个判断的上限。':
    within===false?'判断数不超过 '+b+' 的推导不存在。':
    '是否有判断数不超过 '+b+' 的推导，尚未判定。'
  return {...verified,judgment:'judgment-minimum',mode:'replay',before,
    calculus:sourceCalculus(certificate.upper.source),candidate:certificate.proof.source,
    claim,summary:status==='excluded'?claim:claim+answer}
}
function sourceCalculus(source){
  const {reader}=logicalLines(source).next().value
  reader.need('judgments')
  return reader.name()
}
