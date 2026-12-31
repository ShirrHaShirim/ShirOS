// Syntax is shared with ordinary ShirLean programs. There is no elaborator:
// interning a term or a whole context licenses no judgment about it.
import {logicalLines} from './syntax.mjs'
import {Terms,Stop,need} from './proof-lines-data.mjs'

export const JUDGMENTS='shirlean.judgments/1'
export function isJudgmentSource(source) {
  if(typeof source!=='string')return false
  for(const raw of source.slice(0,65536).split(/\r\n?|\n/u)){
    const head=raw.trimStart()
    if(head&&!/^(?:#|--|\/\/|;\s*(?:$|#|--|\/\/))/u.test(head))return /^judgments(?=\s|$|#|--|\/\/)/u.test(head)
  }
  return false
}

export function parseJudgments(source,tick){
  const T=new Terms(tick),tables=[[]],keys=new Map(),rows=[],omissions=[]
  let calculus,header
  const outside=(why,at)=>{throw new Stop('unsupported',why,at)}
  function term(t){
    tick()
    if(t.kind==='name')return T.put('name',t.name)
    if(t.kind==='M'){
      if(!t.k&&calculus!=='zero')outside('基本演算与直接引用演算的判断列只接受正轴复合。',t.at)
      return T.mul(t.k,term(t.y),term(t.x))
    }
    if(['s','t','I'].includes(t.kind))return T.face(t.kind,term(t.arg),t.count)
    outside('判断列只接受名字、取面、恒等提升与指定演算的复合。',t.at)
  }
  for(const {reader:r,...at} of logicalLines(source)){
    tick(r.tokens.length+1)
    if(!header){
      r.need('judgments')
      const nameAt=r.at().column
      calculus=r.name()
      if(!['basic','direct','zero'].includes(calculus))outside('演算名称应为 basic、direct 或 zero。',at)
      r.done()
      header={...at,nameAt}
      continue
    }
    if(calculus==='zero')r.zeroCuts=[]
    const ok=r.eat('ok'),path=[]
    let c=0
    r.list(()=>{
      const start=r.pos,t=r.term(),a=term(t)
      let entry
      if(r.eat('='))entry=[c,'eq',a,term(r.term())]
      else {
        need(t.kind==='name'&&r.pos===start+1,'声明表中的一项须为名字或同余声明。',t.at)
        entry=[c,'name',a]
      }
      const key=entry.join(',')
      if(!keys.has(key)){keys.set(key,tables.length);tables.push(entry)}
      c=keys.get(key);path.push(c)
    },'[',']')
    let goal
    if(ok)goal=[c,'ok']
    else{
      r.need(':')
      const v=r.judgment()
      if(v.op==='formed')goal=[c,'term',term(v.a)]
      else if(v.op==='equal')goal=[c,'eq',term(v.a),term(v.b)]
      else outside('表后的判断须为 formed(x) 或 x == y。',at)
    }
    r.done()
    if(r.zeroCuts?.length){
      // Union of intervals, not their concatenation: an eliminated outer
      // operation may contain any number of zero operations on the left.
      const delta=new Int32Array(r.tokens.length+1)
      for(const [lo,hi] of r.zeroCuts){tick();delta[lo]++;delta[hi]--}
      let count=0
      for(let i=0;i<r.tokens.length;i++){
        tick();count+=delta[i]
        if(count)omissions.push(r.tokens[i])
      }
    }
    rows.push({...at,goal,path})
  }
  need(header&&rows.length,'judgments 后至少需要一个判断。',header)
  return {calculus,header,rows,tables,T,omissions}
}
