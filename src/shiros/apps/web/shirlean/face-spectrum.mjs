// Public entry point. The verifier does not import the searcher.
import {searchFaceSpectrum} from './face-spectrum-search.mjs'
import {pathFromStrategy} from './face-spectrum-path.mjs'
import {verifyFaceSpectrum,verifyFaceSpectrumPath} from './face-spectrum-replay.mjs'
export {verifyFaceSpectrum,verifyFaceSpectrumPath}
export {FACE_SPECTRUM_FORMAT,FACE_SPECTRUM_TAIL_FORMAT,FACE_SPECTRUM_PATH_FORMAT,FACE_SPECTRUM_DEFAULT_WORK,FACE_SPECTRUM_MAX_WORK} from './face-spectrum-data.mjs'

export function solveFaceSpectrum(question,options) {
  const result=searchFaceSpectrum(question,options)
  if (!result.ok) return result
  const replay=verifyFaceSpectrum(question,result.certificate,options)
  if (!replay.ok && replay.status==='exhausted') return replay
  if (!replay.ok || replay.answer!==result.answer)
    return {ok:false,status:'error',reason:'生成的分支逆谱证书未通过独立重放。'}
  return result
}

export function expandFaceSpectrum(question,certificate,address,options) {
  const checked=verifyFaceSpectrum(question,certificate,options)
  if (!checked.ok) return checked
  if (checked.answer!=='yes')
    return {ok:false,status:'invalid',reason:'只有正证书可以展开。'}
  const result=pathFromStrategy(question,certificate,address,options)
  if (!result.ok) return result
  const replay=verifyFaceSpectrumPath(question,certificate,address,result.expansion,options)
  if (!replay.ok && replay.status==='exhausted') return replay
  if (!replay.ok)
    return {ok:false,status:'error',reason:'展开的实际头部未通过独立重放。'}
  return result
}
