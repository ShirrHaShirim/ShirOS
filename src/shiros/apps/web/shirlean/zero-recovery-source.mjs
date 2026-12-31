// A pair of literal basic expressions. Names do not refer to a context.
// Iteration counts are notation. No conversion, formation or evaluation here.
import {logicalLines} from './syntax.mjs'
import {Issue,limit,LIMITS} from './core.mjs'

export function isZeroRecoverySource(source){
  if(typeof source!=='string')return false
  for(const line of source.slice(0,LIMITS.source).split(/\r\n?|\n/u)){
    const s=line.trimStart()
    if(s&&!/^(?:#|--|\/\/|;\s*(?:$|#|--|\/\/))/u.test(s))return /^recoverZero(?=\s|$|#|--|\/\/|;)/u.test(s)
  }
  return false
}
const need=(ok,at,message)=>{if(!ok)throw new Issue('syntax',message,at)}
function axis(r){
  const t=r.take()
  need(/^[0-9]+$/u.test(t.text),t,'这里需要正整数轴号。')
  if(t.text.length>6||Number(t.text)>LIMITS.axis)limit('轴号超过可用范围',t)
  need(Number(t.text)>0,t,'轴号必须是正整数。')
  return Number(t.text)
}
export function parseZeroRecovery(source,m){
  const [header,a,b,extra]=logicalLines(source)
  need(header,{},'缺少 recoverZero。')
  const r=header.reader
  r.need('recoverZero')
  let axes=null
  if(r.eat('axes')){
    axes=[axis(r),axis(r)]
    need(axes[0]!==axes[1],header,'两个固定轴号必须不同。')
  }
  r.done()
  need(a&&b,a??header,'请按 first、second 的次序各写一个基本表达式。')
  need(!extra,extra,'一份原稿只能给出两个表示。')
  let count=0
  function node(op,at,p={},depth=1){
    m?.cost()
    if(depth>LIMITS.depth)limit('展开后的表达式嵌套过深',at)
    if(++count>LIMITS.pool)limit('展开后的表达式过长',at)
    return {op,...p,depth}
  }
  function expand(t){
    const {at,kind}=t
    if(kind==='name')return node(kind,at,{name:t.name})
    if(kind==='M'){
      need(t.k>0,at,'两个表示中只能出现正轴复合。')
      const a=expand(t.y),b=expand(t.x)
      return node(kind,at,{a,b,k:t.k},Math.max(a.depth,b.depth)+1)
    }
    need(['s','t','I'].includes(kind),at,'这里只能使用名字、取面、恒等提升和正轴复合。')
    let a=expand(t.arg)
    for(let i=0;i<t.count;i++)a=node(kind,at,{a},a.depth+1)
    return a
  }
  function input(line,label){
    const r=line.reader
    r.need(label)
    const term=r.term()
    r.done()
    return expand(term)
  }
  const first=input(a,'first'),second=input(b,'second')
  const places=[header,a,b].map(({line,column,last,raw},i)=>({line,column,last,raw,
    kind:['zeroRecovery','firstImage','secondImage'][i]}))
  return {source,axes,first,second,places,root:places[0],count}
}

// The printer keeps comments, spelling of individual names and chosen powers.
// Prefix labels are separated from their expressions even in first(...).
export function formatZeroRecovery(source){
  const p=parseZeroRecovery(source)
  const lines=source.split(/\r\n?|\n/u)
  for(const [i,{line,last}] of p.places.entries()){
    for(let n=line-1;n<last;n++){
      const raw=lines[n].trim()
      lines[n]=n!==line-1?'  '+raw:!i?raw.replace(/^recoverZero\s+axes\s+([0-9]+)\s+([0-9]+)/u,'recoverZero axes $1 $2'):
        raw.replace(/^(first|second)\s*/u,'$1 ')
    }
  }
  const out=lines.join('\n')
  if(out.length>LIMITS.source)limit('整理后的原稿过长')
  return out
}
