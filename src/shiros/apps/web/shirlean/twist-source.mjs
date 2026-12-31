import {logicalLines} from './syntax.mjs'
import {Issue,limit,LIMITS} from './core.mjs'

export const TWIST_SYNTAX='shirlean.twist/1'
const size=128

export function isTwistSource(source){
  if(typeof source!=='string')return false
  for(const line of source.slice(0,LIMITS.source).split(/\r\n?|\n/u)){
    const s=line.trimStart()
    if(s&&!/^(?:#|--|\/\/|;\s*(?:$|#|--|\/\/))/u.test(s))return /^twist(?=\s|$|#|--|\/\/|;)/u.test(s)
  }
  return false
}

function need(ok,at,message){
  if(!ok)throw new Issue('syntax',message,at)
}

// A declaration refers to positions of phi. The two lists in a record
// have separate signs and may contain repeated occurrences of a label.
function labels(r,m,domain){
  const terms=[]
  r.need('[')
  if(!r.eat(']')){
    do{
      const t=r.take()
      m?.cost()
      need(/^(0|[1-9][0-9]*)$/u.test(t.text),t,'标记须为从零起算的十进制编号。')
      if(terms.length===size)limit('每列至多支持 '+size+' 个位置',t)
      terms.push(t)
    }while(r.eat(','))
    r.need(']')
  }
  const n=domain??terms.length
  return terms.map(t=>{
    const x=Number(t.text)
    need(Number.isSafeInteger(x)&&x<n,t,n?'编号须小于标记数 '+n+'。':'空标记表只允许空列。')
    return x
  })
}

export function parseTwist(source,m){
  const [header,mapping,first,second,extra]=logicalLines(source)
  need(header,{},'缺少 twist 判断。')
  const head=header.reader
  head.need('twist')
  const variant=head.take()
  const kind=variant.text
  need(['forward','common','records','distance','map'].includes(kind),variant,'twist 后需要 forward、common、records、distance 或 map。')
  let expected,property
  if(kind==='map'){
    const key=head.take()
    need(['nuLe','nuEq','distanceLe','distanceEq'].includes(key.text),key,
      'map 后需要 nuLe、nuEq、distanceLe 或 distanceEq。')
    property=key.text
  }
  if(kind==='distance'){
    const n=head.take()
    need(/^(0|[1-9][0-9]*)$/u.test(n.text),n,'distance 后需要一个十进制自然数。')
    expected=n.text
  }
  head.done()
  const records=kind==='records'||kind==='distance',names=records?['first','second']:['left','right']
  need(mapping,header,'缺少标记表 phi。')
  mapping.reader.need('phi')
  const phi=labels(mapping.reader,m)
  mapping.reader.done()
  if(kind==='map'){
    need(first,mapping,'缺少目标的后继表 psi。')
    first.reader.need('psi')
    const psi=labels(first.reader,m)
    first.reader.done()
    need(second,first,'缺少标记映射 beta。')
    second.reader.need('beta')
    const beta=labels(second.reader,m,psi.length)
    second.reader.done()
    need(beta.length===phi.length,second,'beta 须为 phi 的每个标记给出一个像。')
    need(!extra,extra,'map 判断只接受 phi、psi 和 beta 三张表。')
    const places=[header,mapping,first,second].map(({line,last,column,raw},i)=>({
      kind:['twist','phi','psi','beta'][i],line,last,column,raw
    }))
    return {source,kind,phi,psi,beta,property,places,root:places[0]}
  }
  function read(row,name,prior){
    need(row,prior,'缺少 '+name+'。')
    const r=row.reader
    r.need(name)
    const plus=labels(r,m,phi.length)
    const minus=records?labels(r,m,phi.length):[]
    r.done()
    return {plus,minus}
  }
  const x=read(first,names[0],mapping),y=read(second,names[1],first)
  need(!extra,extra,'一份扭转原稿只能有一个判断、一张标记表和两份输入。')
  // For (P,N) and (Q,T), match P ++ T to Q ++ N.
  const A=x.plus.concat(y.minus),B=y.plus.concat(x.minus)
  if(A.length>size||B.length>size)limit('两列交叉连接后每侧至多支持 '+size+' 个位置',second)
  const mode=kind==='forward'||kind==='distance'?'forward':'common'
  const places=[header,mapping,first,second].map(({line,last,column,raw},i)=>({
    kind:['twist','phi',...names][i],line,last,column,raw
  }))
  return {source,kind,phi,A,B,mode,places,root:places[0],x,y,...(kind==='distance'?{expected}:{})}
}

// Comments and optional final semicolons keep their original line. Change
// spacing only in the code preceding a comment.
export function formatTwist(source){
  const {places}=parseTwist(source)
  const lines=source.split(/\r\n?|\n/u)
  for(const p of places){
    for(let i=p.line-1;i<p.last;i++){
      const raw=lines[i],at=raw.search(/#|--|\/\//u)
      const comment=at<0?'':raw.slice(at)
      const code=(at<0?raw:raw.slice(0,at)).trim()
        .replace(/[ \t]+/gu,' ').replace(/\s*,\s*/gu,', ')
        .replace(/\[\s*/gu,'[').replace(/\s*\]/gu,']')
        .replace(/^(left|right|first|second|phi|psi|beta)\s*\[/u,'$1 [')
        .replace(/\]\s*\[/gu,'] [')
      lines[i]=(i===p.line-1||!code&&!comment?'':'  ')+code+(code&&comment?' ':'')+comment
    }
  }
  const out=lines.join('\n')
  if(out.length>LIMITS.source)limit('整理后的原稿过长')
  return out
}
