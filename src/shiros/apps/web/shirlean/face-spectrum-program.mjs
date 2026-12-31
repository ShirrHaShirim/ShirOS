// Replay has no dependency on strategy generation or on the term builder.
// The address is read from the external source, never inferred from the proof.
import {verifyProfile} from './face-spectrum-profile-replay.mjs'
import {FORMAT} from './core.mjs'
import {fields,list,meter,readFaceCertificate,requireThat} from './spectrum-table-data.mjs'
import {parseFaceSpectrumSource} from './face-spectrum-source.mjs'
import {verifyFaceSpectrum,verifyFaceSpectrumPath} from './face-spectrum-replay.mjs'
import {faceSpectrumReport} from './face-spectrum-report.mjs'

export const FACE_SYNTAX='shirlean.face-spectrum-source/1'
export function faceFailure(source,parsed,error,mode,at=parsed?.root){
  const k=error?.status??error?.code
  const code=k==='exhausted'||k==='limit'||error instanceof RangeError?'limit':
    k==='syntax'||k==='unsupported'?k:k==='invalid'?(mode==='check'?'presentation':'certificate'):'unknown'
  const status=code==='limit'?'exhausted':code==='unknown'?'error':code==='unsupported'?'unsupported':'invalid'
  const {line=1,column=1}=error?.line?error:at??{}
  const message=(code==='certificate'?'分支逆谱证书未通过。':code==='limit'?'超出计算资源限制。':'')+
    (code==='unknown'?'分支逆谱核验未完成。':error instanceof RangeError?'运行环境容量不足。':
      error?.reason??error?.message??'请核对输入。')
  const raw=typeof source==='string'&&source.length<=65536?source.split(/\r\n?|\n/u)[line-1]??'':''
  return {ok:false,judgment:'face-spectrum',mode,status,issue:{code,line,column,message},
    rows:[{state:'failed',kind:'error',raw,line,column,note:message,givens:[],checks:[]}]}
}
export function replayFaceSpectrumSource(source,input,options){
  let p
  try{
    p=parseFaceSpectrumSource(source)
    const c=readFaceCertificate(input,meter(options))
    fields(c,['format','source','answers'])
    requireThat(c.format===FORMAT&&c.source===source,'证书版本或所附源码与当前稿不符。')
    const [entry]=list(c.answers,1)
    if(p.anchor!==undefined){
      const result=verifyProfile(p,c,entry,options)
      if(!result.ok)return faceFailure(source,p,result,'replay')
      return result
    }
    const path=!!p.read&&entry?.proof?.answer==='yes'
    fields(entry,path?['kind','syntax','proof','expansion']:['kind','syntax','proof'])
    requireThat(entry.kind==='face-spectrum'&&entry.syntax===FACE_SYNTAX,'判断类别或语法版本不符。')
    const r=path?verifyFaceSpectrumPath(p.question,entry.proof,p.address,entry.expansion,options):
      verifyFaceSpectrum(p.question,entry.proof,options)
    if(!r.ok)return faceFailure(source,p,r,'replay',path?p.read:p.root)
    return faceSpectrumReport(p,c)
  }catch(error){return faceFailure(source,p,error,'replay')}
}
