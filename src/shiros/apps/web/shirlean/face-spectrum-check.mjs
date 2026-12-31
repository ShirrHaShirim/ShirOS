import {produceProfile} from './face-spectrum-profile.mjs'
import {FORMAT} from './core.mjs'
import {parseFaceSpectrumSource} from './face-spectrum-source.mjs'
import {solveFaceSpectrum} from './face-spectrum.mjs'
import {pathFromStrategy} from './face-spectrum-path.mjs'
import {FACE_SYNTAX,replayFaceSpectrumSource,faceFailure} from './face-spectrum-program.mjs'

export function checkFaceSpectrumSource(source,options){
  let p
  try{
    p=parseFaceSpectrumSource(source)
    if(p.anchor!==undefined){
      const result=produceProfile(p,options)
      if(!result.ok)return faceFailure(source,p,result,'check')
      const c={format:FORMAT,source,answers:[result.entry]}
      const checked=replayFaceSpectrumSource(source,c,options)
      if(!checked.ok&&checked.status==='invalid')return faceFailure(source,p,{status:'error'},'check')
      return {...checked,mode:'check'}
    }
    const r=solveFaceSpectrum(p.question,options)
    if(!r.ok)return faceFailure(source,p,r,'check')
    const entry={kind:'face-spectrum',syntax:FACE_SYNTAX,proof:r.certificate}
    if(r.answer==='yes'&&p.read){
      const path=pathFromStrategy(p.question,r.certificate,p.address,options)
      if(!path.ok){
        const error=path.status==='exhausted'?{...path,
          reason:'完整谱正证书已通过。所选地址尚未展开完毕。'+path.reason+' 删除 read 行可单独导出谱证书。'}:{status:'error'}
        return faceFailure(source,p,error,'check',p.read)
      }
      entry.expansion=path.expansion
    }
    const checked=replayFaceSpectrumSource(source,{format:FORMAT,source,answers:[entry]},options)
    if(!checked.ok&&checked.status==='invalid')return faceFailure(source,p,{status:'error'},'check')
    return {...checked,mode:'check'}
  }catch(error){return faceFailure(source,p,error,'check')}
}
