import {attempt,check,snapshot} from './face-spectrum-data.mjs'
import {verifyFaceSpectrum} from './face-spectrum-replay.mjs'
import {verifyFaceComparison} from './face-comparison-replay.mjs'
import {searchFaceComparison} from './face-comparison-search.mjs'
import {comparisonWork,comparisonBudget} from './face-comparison-data.mjs'
import {materializedPair} from './face-comparison-proof.mjs'
export {verifyFaceComparison}
export {FACE_COMPARISON_FORMAT,FACE_COMPARISON_CERTIFICATE_FORMAT,
  FACE_COMPARISON_DEFAULT_WORK,FACE_COMPARISON_MAX_WORK} from './face-comparison-data.mjs'

export function solveFaceComparison(question,options) {
  return attempt(()=>{
    const result=searchFaceComparison(question,options)
    if (!result.ok) return result
    const replay=verifyFaceComparison(question,result.certificate,options)
    if (!replay.ok && replay.status==='exhausted') return replay
    if (!replay.ok || replay.answer!==result.answer)
      return {ok:false,status:'error',reason:'两表比较证书未通过独立重放。'}
    return result
  })
}

export function materializeFaceSeparation(question,certificate,options) {
  return attempt(()=>{
    const replay=verifyFaceComparison(question,certificate,options)
    if (!replay.ok) return replay
    check(replay.answer==='no','只有否定证书可以导出分离谱。')
    const tick=comparisonBudget(comparisonWork(options))
    const bound=snapshot(certificate,tick)
    const pair=materializedPair(bound.question,bound.proof,tick)
    for (const side of ['left','right']) {
      const data=pair[side]
      const verified=verifyFaceSpectrum(data.question,data.certificate,options)
      if (!verified.ok && verified.status==='exhausted') return verified
      if (!verified.ok || verified.answer!==(side==='left'?'yes':'no'))
        return {ok:false,status:'error',reason:'导出后的分支逆谱证书未通过独立重放。'}
    }
    return pair
  })
}

