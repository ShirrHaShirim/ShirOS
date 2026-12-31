import {FORMAT} from './core.mjs'
import {parseFaceComparisonSource} from './face-spectrum-source.mjs'
import {searchFaceComparison} from './face-comparison-search.mjs'
import {COMPARISON_SYNTAX,comparisonFailure,replayFaceComparisonSource} from './face-comparison-program.mjs'

export function checkFaceComparisonSource(source,options){
  let p
  try{
    p=parseFaceComparisonSource(source)
    const r=searchFaceComparison(p.question,options)
    if(!r.ok)return comparisonFailure(source,p,r,'check')
    const entry={kind:'face-comparison',syntax:COMPARISON_SYNTAX,proof:r.certificate}
    const verified=replayFaceComparisonSource(source,{format:FORMAT,source,answers:[entry]},options)
    if(verified.status==='invalid'||(verified.ok&&verified.answer!==r.answer))
      return comparisonFailure(source,p,{status:'error'},'check')
    return {...verified,mode:'check'}
  }catch(error){return comparisonFailure(source,p,error,'check')}
}
