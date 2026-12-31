// Search limits restrict generation only. A negative answer to the
// uniform-bound question always carries a fully rechecked certificate.
import {parseFaceComparisonSource} from './face-spectrum-source.mjs'
import {searchFaceDelayObstruction} from './face-delay-search.mjs'
import {comparisonFailure,replayFaceComparisonSource} from './face-comparison-program.mjs'
export function searchFaceDelaySource(source,options){
  let p
  const failure=error=>({...comparisonFailure(source,p,error,'check'),judgment:'face-delay',mode:'obstruction'})
  try {
    p=parseFaceComparisonSource(source)
    const r=searchFaceDelayObstruction(p.question,options)
    if(!r.ok)return failure(r)
    const budget=options?.work===undefined?undefined:{work:options.work}
    const report=replayFaceComparisonSource(source,r.certificate,budget)
    if(!report.ok&&report.status==='exhausted')return {...report,mode:'obstruction',judgment:'face-delay'}
    if(!report.ok||report.answer!=='unbounded'||report.judgment!=='face-delay')return failure({status:'error'})
    return {...report,mode:'obstruction'}
  } catch(e) {return failure(e)}
}
