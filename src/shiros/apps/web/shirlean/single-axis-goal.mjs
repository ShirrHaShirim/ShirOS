// This module validates only the externally supplied target. No proof is inferred here.
import {parseJudgments,need,bound,Stop} from './axis-studio-adapter.mjs'

export const isAxisGoal=s=>typeof s==='string'&&/^axis-goal(?=\s|$)/u.test(s)
export const WIRE='shirlean.axis-construction/1'
export const LIMIT=Object.freeze({source:65536,axis:32768,word:400000,rows:400000,blocks:20000,body:32,runs:2048})
const domain=(v,why='只接受一项名字声明、两端都是该名提升 k 次的第 k 轴复合及指定的面。')=>{
  if(!v)throw new Stop('unsupported',why)
}
const positive=s=>{
  need(/^[1-9][0-9]*$/u.test(s),'须为无前导零的正整数。')
  bound(s.length<=7,'正整数超出允许的范围。')
  return Number(s)
}
function ordinary(source,tick){
  const p=parseJudgments(source,tick)
  domain(p.calculus==='basic'&&p.rows.length===1,'只接受 judgments basic 下的一项目标。')
  const [c,kind,left,right]=p.rows[0].goal,T=p.T.rows
  domain(c>0&&(kind==='term'||kind==='eq'))
  const [prefix,tag,a]=p.tables[c]
  domain(prefix===0&&tag==='name'&&(kind==='term'||a===right))
  let t=left,word=''
  while(T[t][0]==='s'||T[t][0]==='t'){tick();word+=T[t][0];t=T[t][1]}
  const [op,k,y,x]=T[t]
  domain(op==='M'&&k>0&&x===y)
  t=x
  for(let j=0;j<k;j++){tick();domain(T[t][0]==='I');t=T[t][1]}
  domain(t===a)
  return {name:T[a][1],k,kind,word,origin:'judgments basic'}
}
function compact(source,tick){
  // This deliberately smaller language is NOT the normal judgments source file.
  const lines=(source.endsWith('\n')?source.slice(0,-1):source).split('\n')
  need(lines.length===2&&lines[0]==='axis-goal basic','专用目标须有两行。')
  const m=/^\[([a-zA-Z][a-zA-Z0-9_]{0,63})\] : /u.exec(lines[1])
  need(m,'专用目标只接受一项简单名字声明。')
  const name=m[1],s=lines[1].slice(m[0].length)
  const ctx=parseJudgments('judgments basic\nok ['+name+']',tick)
  domain(ctx.tables.length===2&&ctx.tables[1][1]==='name'&&ctx.T.rows[ctx.tables[1][2]][1]===name)
  const kind=s.startsWith('formed(')?'term':'eq'
  let pos=kind==='term'?7:0,groups=0,word=''
  const f=/([st])\^([1-9][0-9]*)\(/uy
  while(true){
    f.lastIndex=pos
    const found=f.exec(s)
    if(!found)break
    const n=positive(found[2])
    bound(++groups<=LIMIT.runs&&word.length+n<=LIMIT.word,'取面符号或分段超过容量。')
    tick(n)
    word+=found[1].repeat(n)
    pos=f.lastIndex
  }
  const base=/\(I\^([1-9][0-9]*)\(([a-zA-Z][a-zA-Z0-9_]{0,63})\) @([1-9][0-9]*) I\^([1-9][0-9]*)\(([a-zA-Z][a-zA-Z0-9_]{0,63})\)\)/uy
  base.lastIndex=pos
  const row=base.exec(s)
  need(row,'须逐字写明两个提升、名字及中间的正轴号。')
  domain(row[1]===row[3]&&row[4]===row[3]&&row[2]===name&&row[5]===name)
  const k=positive(row[3])
  need(s.slice(base.lastIndex)===')'.repeat(groups)+(kind==='term'?')':' == '+name),'闭括号数目、结论方向或右端不符。')
  return {name,k,kind,word,origin:'axis-goal basic'}
}
export function readAxisTarget(source,tick){
  need(typeof source==='string','需要目标原文。')
  bound(source.length<=LIMIT.source,'目标原文过长。')
  const g=isAxisGoal(source)?compact(source,tick):ordinary(source,tick)
  const {k,kind,word}=g
  bound(k<=LIMIT.axis&&word.length<=LIMIT.word,'轴号或取面数超过容量。')
  domain(kind==='term'||word.length===k,'取值目标须恰取 k 次面，且右端是声明的名字。')
  return g
}
