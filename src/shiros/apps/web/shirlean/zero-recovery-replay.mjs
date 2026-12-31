// Positive playback: the *given* constructor at each position prescribes
// both images. Negative playback: validate one forced address. No solver.
import {FORMAT,LIMITS,limit} from './core.mjs'
import {parseZeroRecovery} from './zero-recovery-source.mjs'
import {fields,list,meter,readFaceCertificate,requireThat as need} from './spectrum-table-data.mjs'

export const RECOVERY_SYNTAX='shirlean.zero-recovery/1'
const judgment='zero-recovery'
const face=op=>op==='s'||op==='t'
const fixed=(p,w,z)=>!p.axes||w==='s'.repeat(p.axes[0])&&z==='s'.repeat(p.axes[1])
const place=path=>path.length?path.join('.'):'根'
const label=x=>x.op==='name'?x.name:x.op==='M'?'@'+x.k:x.op
function render(x){
  if(x.op==='name')return x.name
  if(x.op==='M')return '('+render(x.a)+' @'+x.k+' '+render(x.b)+')'
  let t=x.a,n=1
  while(t.op===x.op&&n<LIMITS.axis){n++;t=t.a}
  return x.op+(n===1?'':'^'+n)+'('+render(t)+')'
}

function givenRecord(p,proof,m){
  fields(proof,['answer','record'])
  const rows=list(proof.record),zeros=[],path=[]
  let next=0
  function image(x,w){
    need(typeof w==='string'&&w.length>0&&w.length<=LIMITS.axis&&/^[st]+$/u.test(w),'需要非空边界词。')
    m.cost(w.length*3+1)
    for(const letter of w){
      need(x.op===letter,'给定词与原稿的取面顺序不符。')
      x=x.a
    }
    need(x.op==='M'&&x.k===w.length,'复合轴号与所给词长不符。')
    function remove(t){
      for(let i=0;i<w.length;i++){
        need(t.op==='I','所给表示缺少恒等提升。')
        t=t.a
      }
      return t
    }
    return [remove(x.a),remove(x.b)]
  }
  function child(i,a,b){
    path.push(i)
    const value=read(a,b)
    path.pop()
    return value
  }
  function read(x,y){
    m.cost()
    need(next<rows.length,'表示记录缺少输入。')
    const row=list(rows[next++]),op=row[0]
    if(op==='zero'){
      const [,w,z]=list(row,3)
      need(w!==z&&fixed(p,w,z),'两词相同或与固定轴号不符。')
      const [a,b]=image(x,w),[c,d]=image(y,z)
      m.cost(path.length)
      zeros.push({step:next,address:place(path),first:w,second:z})
      return {op:'M',k:0,a:child(1,a,c),b:child(2,b,d)}
    }
    if(op==='name'){
      const name=list(row,2)[1]
      need(x.op==='name'&&y.op==='name'&&x.name===name&&y.name===name,'名字记录与给定表示不符。')
      return {op,name}
    }
    if(op==='@'){
      const k=list(row,2)[1]
      need(x.op==='M'&&y.op==='M'&&x.k===k&&y.k===k,'正轴复合与给定表示不符。')
      return {op:'M',k,a:child(1,x.a,y.a),b:child(2,x.b,y.b)}
    }
    list(row,1)
    need((face(op)||op==='I')&&x.op===op&&y.op===op,'一元运算与给定表示不符。')
    return {op,a:child(1,x.a,y.a)}
  }
  const original=render(read(p.first,p.second))
  need(next===rows.length,'表示记录有多余节点。')
  if(original.length>LIMITS.source)limit('恢复后的表达式过长')
  return {answer:'yes',original,zeros,count:next}
}

// For a negative proof, inspect only the node selected at each step.
// A successful choice of two words at a zero cannot also be ordinary:
// removing a common leading face would leave a shorter mismatched word
// than the axis of its remaining product (core-zero-root-test).
function forcedPath(p,proof,m){
  fields(proof,['answer','path'])
  const path=list(proof.path),trace=[]
  let x=p.first,y=p.second
  function prefix(t){
    let w=''
    while(face(t.op)){m.cost();w+=t.op;t=t.a}
    return [w,t,t.op==='M'?t.k:0]
  }
  function underlying(t){
    const pair=[]
    for(let z of [t.a,t.b]){
      for(let i=t.k;i>0;i--){
        m.cost()
        if(z.op!=='I')return null
        z=z.a
      }
      pair.push(z)
    }
    return pair
  }
  for(let depth=0;depth<=path.length;depth++){
    m.cost()
    const [w,a,k]=prefix(x),[z,b,l]=prefix(y)
    let reason,children,constructor
    if(w!==z&&k===w.length&&l===z.length){
      if(k===0||l===0)reason='取面词不同且各自的长度等于余式的轴号，但其中一个词为空。'
      else if(!fixed(p,w,z))reason='由两个表示读出的边界词与所指定的固定轴不符。'
      else{
        const u=underlying(a),v=underlying(b)
        if(!u||!v)reason=(!u?'第一':'第二')+'表示的复合输入缺少所需的恒等提升。'
        else{
          constructor='@0'
          children=[[u[0],v[0]],[u[1],v[1]]]
        }
      }
    }else if(x.op!==y.op)reason='两个表示的最外层构造不同。'
    else if(x.op==='name'){
      if(x.name!==y.name)reason='两个表示在这个位置的名字不同。'
    }else if(x.op==='M'&&x.k!==y.k)reason='两个表示在这个位置的正轴号不同。'
    else{
      constructor=label(x)
      children=[[x.a,y.a]]
      if(x.op==='M')children.push([x.b,y.b])
    }
    if(depth===path.length){
      need(reason,'所给地址的末端没有局部矛盾。')
      return {answer:'no',path,address:place(path),reason,trace,count:depth+1,
        clash:{first:render(x),second:render(y),words:[w,z],axes:[k,l]}}
    }
    const j=path[depth]
    need(children&&(j===1||j===2)&&j<=children.length,'地址超出当前构造的输入范围。')
    trace.push({op:constructor,child:j})
    const step=children[j-1]
    x=step[0];y=step[1]
  }
}
function report(p,c,result){
  const {answer,count}=result,yes=answer==='yes',status=yes?'proved':'refuted'
  const title='由两种表示恢复原式'
  const scope=p.axes?'每处零阶复合的第一表示取源 '+p.axes[0]+' 次，第二表示取源 '+p.axes[1]+' 次。':
    '每处零阶复合分别使用两个不同的非空边界词。'
  const rule='按语法树逐个位置比较，复合的两个输入按书写次序编号为 1、2。'
  const claim=yes?'存在唯一的表示记录。':'不存在符合条件的表示记录。'
  const summary=claim+(yes?'原式为 '+result.original+'，含 '+result.zeros.length+' 处零阶复合。':
    '发生冲突的位置为 '+result.address+'。'+result.reason)
  const aliases=p.places.slice(1).map(({line,raw})=>({line,text:raw}))
  const rows=p.places.map((v,i)=>i?{...v,givens:[],checks:[],state:'declared',note:i===1?'第一表示。':'第二表示。'}:
    {...v,givens:[],checks:[],goal:true,judgment,status,state:status,statement:title,note:claim})
  const stats={goals:1,conditions:0,steps:count,separated:0,nodes:count,heads:0}
  const basis=[{kind:judgment,header:title,line:p.root.line,goals:1,steps:count,separations:0,
    conditions:[],aliases,calls:[],refs:[],result:scope+summary,resultLine:p.root.line}]
  return {ok:true,mode:'replay',judgment,status,answer,summary,claim,rows,basis,stats,certificate:c,
    recovery:{title,scope,rule,axes:p.axes,...result}}
}
export function recoveryFailure(source,p,e,mode){
  const error=e?.status??e?.code
  const status=error==='exhausted'||error==='limit'||e instanceof RangeError?'exhausted':
    error==='syntax'||error==='invalid'?'invalid':'error'
  const code=status==='exhausted'?'limit':status==='error'?'unknown':
    error==='syntax'?'syntax':mode==='replay'?'certificate':'options'
  const {line=1,column=1}=e?.line?e:p?.root??{}
  const raw=typeof source==='string'&&source.length<=LIMITS.source?source.split(/\r\n?|\n/u)[line-1]??'':''
  const message=status==='error'?'原式恢复未完成。':status==='exhausted'?'超出计算资源限制。'+
    (e instanceof RangeError?'':e.message):(code==='certificate'?'表示证书未通过。':'')+e.message
  return {ok:false,mode,judgment,status,issue:{code,line,column,message},
    rows:[{state:'failed',kind:'error',raw,line,column,note:message,givens:[],checks:[]}]}
}
export function replayZeroRecovery(source,certificate,options){
  let p
  try{
    const m=meter(options)
    p=parseZeroRecovery(source,m)
    const c=readFaceCertificate(certificate,m)
    fields(c,['format','source','answers'])
    need(c.format===FORMAT&&c.source===source,'证书版本或所附原稿不符。')
    const [entry]=list(c.answers,1)
    fields(entry,['kind','syntax','proof'])
    need(entry.kind===judgment&&entry.syntax===RECOVERY_SYNTAX,'判断类别或语法版本不符。')
    need(entry.proof?.answer==='yes'||entry.proof?.answer==='no','缺少正证书或反证书。')
    const verified=entry.proof.answer==='yes'?givenRecord(p,entry.proof,m):forcedPath(p,entry.proof,m)
    return report(p,c,verified)
  }catch(e){return recoveryFailure(source,p,e,'replay')}
}
