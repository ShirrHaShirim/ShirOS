// Verify an externally supplied pair. No table search, proof construction
// or simulation of the generator is used to accept the certificate.
import {FORMAT,LIMITS} from './core.mjs'
import {fields,list,meter,readFaceCertificate,requireThat} from './spectrum-table-data.mjs'
import {parseFaceComparisonSource} from './face-spectrum-source.mjs'
import {verifyFaceDelayObstruction,FACE_DELAY_OBSTRUCTION_FORMAT} from './face-delay-obstruction.mjs'
import {verifyFaceComparison} from './face-comparison-replay.mjs'

export const COMPARISON_SYNTAX='shirlean.face-comparison-source/1'
const judgment='face-comparison'
export function comparisonFailure(source,p,error,mode){
  const k=error?.status??error?.code
  const code=k==='exhausted'||k==='limit'||error instanceof RangeError?'limit':
    k==='syntax'||k==='unsupported'||k==='undetermined'?k:k==='invalid'?(mode==='check'?'presentation':'certificate'):'unknown'
  const status=code==='limit'?'exhausted':code==='unknown'?'error':code==='undetermined'?'undetermined':code==='unsupported'?'unsupported':'invalid'
  const {line=1,column=1}=error?.line?error:p?.root??{}
  const detail=error instanceof RangeError?'运行环境容量不足。':error?.reason??error?.message??'请核对输入。'
  const message=code==='unknown'?'两表比较未完成。':(code==='certificate'?'比较证书未通过。':
    code==='limit'?'超出计算资源限制。':'')+detail
  const raw=typeof source==='string'&&source.length<=LIMITS.source?source.split(/\r\n?|\n/u)[line-1]??'':''
  return {ok:false,judgment,mode,status,issue:{code,line,column,message},
    rows:[{state:'failed',kind:'error',raw,line,column,note:message,givens:[],checks:[]}]}
}
function comparisonReport(p,certificate,mode){
  const {answer,proof}=certificate.answers[0].proof
  const yes=answer==='yes',status=yes?'proved':'refuted'
  const title='两张取面表在有限深度的比较'
  const scope='对每份逆谱和每个自然数 d，若左表强制该谱的深度 d 截断，右表也强制同一截断。'
  const claim=yes?'已证明逐个有限深度的包含。':'已证伪逐个有限深度的包含。'
  const rule=yes?'逐行核对封闭条件。每个含左表根记录的次数为 1 的行也含右表根记录。':
    '左表在每处给出候选和全部后继。右表的正规式模型在根处拒绝同一截断。'
  const count=yes?proof.F.length+proof.G.length:proof.nodes.length
  const facts=yes?{first:proof.F.length,higher:proof.G.length}:
    {height:proof.height,root:proof.nodes.length-1}
  const extra=yes?'次数为 1 的记录有 '+facts.first+' 行，次数大于 1 的记录有 '+facts.higher+' 行。':
    '分离深度为 '+facts.height+'，共 '+count+' 个节点。'
  return describe(p,certificate,mode,{answer,status,title,scope,claim,rule,count,facts,extra})
}
export const DELAY_SYNTAX='shirlean.face-delay-source/1'
function delayReport(p,c,entry,options){
  const r=verifyFaceDelayObstruction(p.question,entry.proof,options)
  if(!r.ok)return comparisonFailure(p.source,p,r,'replay')
  const {rank,width,rows,g,answer}=r
  const scope='是否存在自然数 m，使任意一族左表的完整填写都有对应的右表完整填写，保留各自的谱，且对每个自然数 d，任意两份输入在长度不超过 d+m 的地址上一致时，对应输出在长度不超过 d 的地址上也一致？'
  const claim='已证明所需的预读层数没有统一的有限上界。'
  const title='传递完整填写所需的层数'
  const rule='对每个自然数 m，都有一列输入，使右表在深度 '+rank+'(m + '+(g+1)+') 就无法满足共同初段条件。'
  const extra=rows+' 行，列宽 '+width+'，根行的秩为 '+rank+'。'
  return describe(p,c,'replay',{answer,status:'refuted',title,scope,claim,rule,count:rows,
    facts:{rank,g,width,root:entry.proof.root},extra})
}
function describe(p,certificate,mode,{answer,status,title,scope,claim,rule,count,facts,extra}){
  const judgment=answer==='unbounded'?'face-delay':'face-comparison'
  const summary=claim+extra
  const info={title,scope,rule,...facts,leftRoot:p.left.root.line,rightRoot:p.right.root.line}
  const aliases=[],rows=p.places.map(place=>{
    const item={...place,givens:[],checks:[],state:'declared'}
    if(place===p.root)Object.assign(item,{judgment,status,state:status,statement:scope,note:summary})
    else if(place.kind==='faceData'||place.kind==='faceRoot'||place.kind==='faceHeader'&&place!==p.places[0])aliases.push({line:place.line,text:place.raw})
    return item
  })
  const stats={goals:1,conditions:p.places.filter(x=>x.kind==='faceData').length,
    separated:0,nodes:count,heads:0,steps:count}
  const basis=[{kind:judgment,header:title,line:p.root.line,goals:1,steps:count,separations:0,
    conditions:[],aliases:[...aliases,{line:p.root.line,text:p.root.raw}],calls:[],refs:[],
    result:scope+summary+rule,resultLine:p.root.line}]
  return {ok:true,mode,judgment,status,answer,claim,summary,rows,basis,stats,certificate,faceComparison:info}
}
export function replayFaceComparisonSource(source,input,options){
  let p
  try{
    p=parseFaceComparisonSource(source)
    const c=readFaceCertificate(input,meter(options))
    if(c?.format===FACE_DELAY_OBSTRUCTION_FORMAT){
      const entry={kind:'face-delay-obstruction',syntax:DELAY_SYNTAX,proof:c}
      const wrapper=readFaceCertificate({format:FORMAT,source,answers:[entry]},meter(options))
      return delayReport(p,wrapper,wrapper.answers[0],options)
    }
    fields(c,['format','source','answers'])
    requireThat(c.format===FORMAT&&c.source===source,'证书版本或所附源码与当前稿不符。')
    const [entry]=list(c.answers,1)
    fields(entry,['kind','syntax','proof'])
    if(entry.kind==='face-delay-obstruction'){
      requireThat(entry.syntax===DELAY_SYNTAX,'层数证书的语法版本不符。')
      return delayReport(p,c,entry,options)
    }
    requireThat(entry.kind===judgment&&entry.syntax===COMPARISON_SYNTAX,'判断类别或语法版本不符。')
    const r=verifyFaceComparison(p.question,entry.proof,options)
    if(!r.ok)return comparisonFailure(source,p,r,'replay')
    return comparisonReport(p,c,'replay')
  }catch(error){return comparisonFailure(source,p,error,'replay')}
}
