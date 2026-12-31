import {positiveTranslation} from './judgment-positive.mjs'
import {LIMITS} from './core.mjs'
import {budget,bug,bound,fail,need} from './proof-lines-data.mjs'
import {recoverJudgments} from './judgment-produce.mjs'
import {verifyJudgments} from './judgment-replay.mjs'
import {judgmentReport} from './judgment-program.mjs'
import {notation} from './judgment-view.mjs'
import {TRANSLATION,verifyTranslation} from './judgment-correspondence.mjs'

function convert({plan,proof},raw,tick){
  const {rows}=plan
  const out=[],first=new Map(),ends=[]
  function add(goal,original=false){
    tick()
    const key=goal.join(',')
    // Cache only intermediate judgments. Every occurrence in the input,
    // including an exact duplicate, receives its own new position.
    if(!first.has(key))first.set(key,out.length)
    else if(!original)return
    bound(out.length<LIMITS.lines-1,'转换后的判断列超过行数上限。')
    out.push(goal)
  }
  for(const [i,{path,goal}] of rows.entries()){
    const [rule,p,refs]=proof.steps[i]
    if(rule==='direct.name'||rule==='direct.assumption'){
      for(let j=p[0];j<path.length-1;j++)add([path[j],...goal.slice(1)])
    }else if(rule==='weakTerm'||rule==='weakEq'){
      const pre=rows[refs[0]-1].goal,stop=first.get(pre.join(','))
      bug(stop!==undefined,'弱化的第一前提没有对应位置。')
      // Replay the part over the smaller context up to the first proof
      // of the premise. Its final judgment is added by add(goal,true).
      for(let j=0;j<stop;j++){
        tick()
        const v=out[j]
        if(v[0]===pre[0]&&v[1]!=='ok')add([goal[0],...v.slice(1)])
      }
    }
    add(goal,true)
    ends.push(out.length)
  }
  // Copy original physical lines verbatim, including comments. Only the
  // calculus word is replaced. Insert freshly written premises immediately
  // before the original judgment for which they are needed.
  const view=notation(plan,tick),inserts=new Map()
  let size=raw.length-1+raw.reduce((n,v)=>n+v.length,0)
  for(let i=0;i<ends.length;i++){
    const added=[]
    for(let j=i?ends[i-1]:0;j<ends[i]-1;j++){
      tick()
      const text=view.judgment(out[j])
      added.push(text);size+=text.length+1
      bound(size<=LIMITS.source+1,'转换后的判断列超过源码容量。')
    }
    if(added.length)inserts.set(rows[i].line-1,added)
  }
  const text=raw.flatMap((s,i)=>[...(inserts.get(i)||[]),s])
  if((text.length>LIMITS.lines||size>LIMITS.source)&&text.at(-1)==='')text.pop()
  return {target:text.join('\n'),ends}
}

// Source tokens are removed only after the entire source derivation is
// checked. Text inside a comment is never a token. Locations count UTF-16.
function erasedLines(lines,plan,tick){
  const {omissions:tokens,rows}=plan
  const affected=new Set(tokens.map(x=>x.line))
  const multiline=new Set()
  // Infix notation may lose the opening delimiter of a continued line.
  // Rewrite the complete judgment on its first line in that case. Retain
  // the comments from each of its original physical lines and their order.
  const view=notation(plan,tick,true)
  for(const {line,last,goal} of rows){
    if(line===last)continue
    let touch=false
    for(let j=line;j<=last&&!touch;j++){tick();touch=affected.has(j)}
    if(!touch)continue
    for(let j=line;j<=last;j++){
      tick();multiline.add(j)
      const raw=lines[j-1],m=/(?:#|--|\/\/).*$/su.exec(raw)
      const indent=/^\s*/u.exec(raw)[0]
      lines[j-1]=indent+(j===line?view.judgment(goal):'')+(m?(j===line?' ':'')+m[0]:'')
    }
  }
  const chunks=[]
  let old=-1,last=0
  function finish(){
    if(old<0)return
    const rest=lines[old].slice(last)
    chunks.push(rest.trimStart())
    lines[old]=chunks.join('')
    chunks.length=0
  }
  for(const {line,column,text} of tokens){
    tick()
    if(multiline.has(line))continue
    if(old!==line-1){finish();old=line-1;last=0}
    const end=column-1
    bug(last<=end&&lines[old].slice(end,end+text.length)===text,'消去位置与原文不符。')
    const visible=lines[old].slice(last,end)
    chunks.push(last===0?visible:visible.trimStart())
    last=end+text.length
  }
  finish()
}

// This side constructs the record directly, without running recovery on the
// translated column. The replay module checks both columns independently.
function byPosition(original,source,tick){
  const steps=[]
  for(const [rule,args,refs] of original.steps){
    tick()
    if(rule==='form.zero')steps.push(steps[refs[0]-1])
    else if(rule==='cong.zero')steps.push(steps[refs[1]-1])
    else if(rule==='value.zero')steps.push(['refl',[],[refs[1]]])
    else steps.push([rule,args,refs])
  }
  return {source,steps,failed:0,format:original.format}
}

export function translateJudgments(source,options,destination,axis){
  if(axis!==undefined)return positiveTranslation(source,axis,options,destination)
  let stage='source'
  try{
    const from=recoverJudgments(source,options),l=verifyJudgments(source,from,options)
    if(!l.ok){
      bug(l.status!=='invalid','原稿的规则记录没有通过独立核验。')
      return l
    }
    if(l.proof.failed)return judgmentReport(l,'check')
    stage='translation'
    const {header,calculus,rows}=l.plan
    const dest=destination===undefined?(calculus==='basic'?'direct':'basic'):destination
    need(['basic','direct','zero'].includes(dest)&&dest!==calculus&&(dest==='basic'||calculus==='basic'),
      '转换要求一端是 basic，另一端是 direct 或 zero。')
    const positional=calculus==='zero'||dest==='zero'
    const tick=budget(options)
    const swapped=source.split(/\r\n?|\n/u),head=swapped[header.line-1],at=header.nameAt-1
    swapped[header.line-1]=head.slice(0,at)+dest+head.slice(at+calculus.length)
    if(calculus==='zero')erasedLines(swapped,l.plan,tick)
    let target=swapped.join('\n'),ends=rows.map((_,i)=>i+1),to
    if(target.length>LIMITS.source&&target.endsWith('\n'))target=target.slice(0,-1)
    to=positional?byPosition(from,target,tick):recoverJudgments(target,options)
    if(to.failed){
      const expanded=convert(l,swapped,budget(options))
      target=expanded.target
      ends=expanded.ends
      to=recoverJudgments(target,options)
    }
    const result=verifyTranslation(source,target,{format:TRANSLATION,from,to,ends},options)
    bug(result.status!=='invalid','转换所得的推导或对应位置没有通过独立核验。')
    return result.ok?{...result,mode:'translate',target}:result
  }catch(e){return fail(e,stage)}
}
