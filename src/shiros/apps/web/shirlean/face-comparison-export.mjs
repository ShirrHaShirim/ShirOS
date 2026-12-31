// Derive two ordinary faceSpectrum programs for the *same* separating
// spectrum. Both programs go back through the public v2 source verifier.
import {FORMAT,LIMITS} from './core.mjs'
import {capacity} from './spectrum-table-data.mjs'
import {parseFaceComparisonSource} from './face-spectrum-source.mjs'
import {replayFaceComparisonSource,comparisonFailure} from './face-comparison-program.mjs'
import {FACE_SYNTAX,replayFaceSpectrumSource} from './face-spectrum-program.mjs'
import {materializeFaceSeparation} from './face-comparison.mjs'

function writeSource(q,termText){
  const lines=['faceSpectrum']
  let n=13
  function append(s){
    n+=s.length+1
    capacity(n<=LIMITS.source&&lines.length<LIMITS.lines-1,'分离谱超出单篇原稿容量。')
    lines.push(s)
  }
  const ref=x=>typeof x==='number'?'q'+x:'u'+x[1]
  q.names.forEach((x,i)=>append('cell '+x+' : '+q.s[i]+' -> '+q.t[i]))
  q.J.forEach((y,i)=>{if(y!==null)append('identity('+q.names[i]+') == '+y)})
  for(const [y,x,z] of q.M)append('compose('+y+', '+x+') == '+z)
  q.tails.forEach((t,i)=>{
    const side=t.sides+(t.sides==='both'?' '+t.mode:'')
    append('tail u'+i+' '+side+' start='+t.start+' step='+t.step)
  })
  q.rows.forEach((row,i)=>{
    let line='state q'+i+(row.mode?' '+row.mode:'')
    for(const k of ['left','right'])if(row[k])line+=' '+k+' ['+row[k].map(ref).join(', ')+']'
    append(line)
  })
  append('root '+termText+' in '+ref(q.root))
  return lines.join('\n')+'\n'
}
export function separateFaceComparison(source,input,options){
  let p
  try{
    const r=replayFaceComparisonSource(source,input,options)
    if(!r.ok)return r
    p=parseFaceComparisonSource(source)
    if(r.answer!=='no')return comparisonFailure(source,p,{code:'unsupported',
      message:'只有证伪包含的比较证书才能导出一对分离谱。'},'separate')
    const result=materializeFaceSeparation(p.question,r.certificate.answers[0].proof,options)
    if(!result.ok)return comparisonFailure(source,p,result,'separate')
    const out={ok:true,status:'separated',height:result.height}
    for(const side of ['left','right']){
      const {question:q,certificate:proof}=result[side]
      const text=writeSource(q,p[side].termText)
      const c={format:FORMAT,source:text,answers:[{kind:'face-spectrum',syntax:FACE_SYNTAX,proof}]}
      const read=replayFaceSpectrumSource(text,c,options)
      if(!read.ok||read.answer!==(side==='left'?'yes':'no')){
        if(read.status==='exhausted')return comparisonFailure(source,p,{status:'exhausted',
          reason:'分离谱的独立重放未完成。'+read.issue.message},'separate')
        return comparisonFailure(source,p,{status:'error'},'separate')
      }
      out[side]={source:text,certificate:read.certificate,status:read.status}
    }
    return out
  }catch(e){return comparisonFailure(source,p,e,'separate')}
}
