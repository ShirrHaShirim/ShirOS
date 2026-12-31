import {read,budget,fail,need} from './proof-lines-data.mjs'
import {verifyTranslation} from './judgment-correspondence.mjs'
import {verifyJudgments} from './judgment-replay.mjs'
import {judgmentReport,judgmentFailure} from './judgment-program.mjs'
import {POSITIVE} from './judgment-positive-check.mjs'

// For a pair supplied in the editor, the open original is independent.
// The second document is a proposed witness, made available as a copy
// only after checking its steps and its relation to the original.
function paired(source,input,options){
  const file=read(input,budget(options))
  need(file?.format===POSITIVE&&typeof file.to?.source==='string',
    '核对两份独立稿件时请使用命令行的 --source 和 --target。')
  const result=verifyTranslation(source,file.to.source,file,options)
  return result.ok?{...result,target:file.to.source}:result
}

export function showAnalysis(source,result,input,options,mode){
  try{
    if(result.issue?.code==='translation'&&mode==='replay')result=paired(source,input,options)
    if(result.judgment==='judgments')return result
    if(!result.ok)return judgmentFailure(source,result,mode)
    const {certificate,...info}=result
    const upper=info.judgment==='judgment-minimum'?certificate.upper:certificate.from
    const original=verifyJudgments(source,upper)
    if(!original.ok)return judgmentFailure(source,original,mode)
    const report=judgmentReport(original,mode)
    return {...report,analysis:info,certificate}
  }catch(e){return judgmentFailure(source,fail(e,'certificate'),mode)}
}
