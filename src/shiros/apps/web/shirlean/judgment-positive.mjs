import {LIMITS} from './core.mjs'
import {Terms,CAPS,natural,need,bound,bug,budget,fail} from './proof-lines-data.mjs'
import {recoverJudgments} from './judgment-produce.mjs'
import {verifyJudgments} from './judgment-replay.mjs'
import {judgmentReport} from './judgment-program.mjs'
import {notation} from './judgment-view.mjs'
import {verifyTranslation} from './judgment-correspondence.mjs'
import {POSITIVE} from './judgment-positive-check.mjs'

// Translate each literal expression once, in constructor order. A context
// can coalesce with another context when their statements acquire the same
// spelling. No judgment is inferred by this purely syntactic pass.
function syntax(plan,k,tick){
  const T=new Terms(tick),terms=[],tables=[[]],ids=new Map(),prefix=[0]
  for(const [op,a,b,c] of plan.T.rows){
    tick()
    if(op==='name')terms.push(T.put('name',a))
    else if(op!=='M')terms.push(T.face(op,terms[a]))
    else if(a>0)terms.push(T.mul(a,terms[b],terms[c]))
    else{
      const Y=T.face('I',terms[b],k),X=T.face('I',terms[c],k)
      terms.push(T.face('s',T.mul(k,Y,X),k))
    }
  }
  function image([p,d,...xs]){
    tick()
    return [prefix[p],d,...xs.map(i=>terms[i])]
  }
  for(let j=1;j<plan.tables.length;++j){
    const entry=image(plan.tables[j]),key=entry.join(',')
    if(!ids.has(key)){ids.set(key,tables.length);tables.push(entry)}
    prefix.push(ids.get(key))
  }
  return {T,tables,goals:plan.rows.map(v=>image(v.goal))}
}

// Mark a formation only when its right projection will actually be used.
// A reflexive image has a direct proof even if the input record chooses
// binary congruence. Weakening propagates a request back to its premise.
function marks(steps,goals,tick){
  const needEq=new Set()
  for(let i=steps.length-1;i>=0;i--){
    tick()
    const [rule,,r]=steps[i]
    if(rule==='value.zero'||rule==='weakTerm'&&needEq.has(i+1))needEq.add(r[0])
    if(rule==='cong.zero'&&goals[i][2]!==goals[i][3]){
      needEq.add(r[2]);needEq.add(r[3])
    }
  }
  return needEq
}

function derive(plan,proof,k,tick){
  const base=syntax(plan,k,tick),{T,goals}=base,{steps}=proof
  const use=marks(steps,goals,tick)
  const lines=[null],ends=[0],projection=[],first=new Map()
  const goal=n=>lines[n].goal
  let ctx
  function add(g,rule,refs,original=false,p=[]){
    tick()
    const key=g.join(','),seen=first.get(key)
    if(seen&&!original)return seen
    bug(refs.every(x=>x>0&&x<lines.length),'改写所用的前提尚未形成。')
    bound(lines.length<=CAPS.steps,'正轴改写的中间记录超过容量。')
    if(!seen)first.set(key,lines.length)
    const step=seen?lines[seen].step:[rule,p,refs]
    lines.push({goal:g,step})
    return lines.length-1
  }
  const form=(a,rule,refs,original)=>add([ctx,'term',a],rule,refs,original)
  const eq=(a,b,rule,refs,original)=>add([ctx,'eq',a,b],rule,refs,original)
  function symm(n){
    const [,,a,b]=goal(n)
    return eq(b,a,'symm',[n])
  }
  function trans(i,j,original=false){
    const [,,a,b]=goal(i),[,,c,d]=goal(j)
    bug(b===c,'同余传递的中间表达式不一致。')
    return eq(a,d,'trans',[i,j],original)
  }
  function iterate(d,start,keepLast=false){
    const list=[start]
    for(let i=1;i<=k;i++){
      const prev=list.at(-1)
      list.push(form(T.face(d,goal(prev)[2]),'form.'+d,[prev],i===k&&keepLast))
    }
    return list
  }

  // Given the k lifts of Z, form A_i = D^i I^k Z and prove
  // A_i == I^(k-i) Z. For i=1 the two inputs coincide literally.
  function cancel(d,lifts){
    const chain=[lifts[k]]
    let row
    for(let i=1;i<=k;i++){
      const prev=chain.at(-1),R=lifts[k-i],IR=lifts[k-i+1]
      const A=T.face(d,goal(prev)[2]),H=T.face(d,goal(IR)[2])
      const f=form(A,'form.'+d,[prev]),g=form(H,'form.'+d,[IR])
      chain.push(f)
      const raised=i===1?null:eq(A,H,'cong.'+d,[row,f,g])
      const back=eq(H,goal(R)[2],'identity.'+d,[R,g,R])
      row=i===1?back:trans(raised,back)
    }
    return {chain,row}
  }
  function congruence(d,seed,U,V){
    for(let i=1;i<=k;i++)
      seed=eq(goal(U[i])[2],goal(V[i])[2],'cong.'+d,[seed,U[i],V[i]])
    return seed
  }
  function composite(i,refs){
    const [x,y,yx]=refs,X=goal(x)[2],Y=goal(y)[2]
    const ix=iterate('I',x),iy=Y===X?ix:iterate('I',y)
    const want=use.has(i)
    let sx,syx,tx
    if(Y===X){
      sx=cancel('s',ix)
      syx=sx.row
      tx=cancel('t',ix)
    }else if(want&&k>=2){
      sx=cancel('s',ix)
      tx=cancel('t',ix)
      const lifted=congruence('I',yx,iy,ix),sy=iterate('s',iy[k])
      const across=congruence('s',lifted,sy,sx.chain)
      syx=trans(across,sx.row)
    }else{
      const sy=cancel('s',iy)
      tx=cancel('t',ix)
      if(want)sx=cancel('s',ix)
      syx=trans(sy.row,yx)
    }
    const join=trans(syx,symm(tx.row))
    const C=T.mul(k,goal(iy[k])[2],goal(ix[k])[2])
    const comp=form(C,'form.M',[ix[k],iy[k],join])
    const p=iterate('s',comp,true)[k]
    if(want){
      const h=sx.chain[k]
      const main=eq(goal(p)[2],goal(h)[2],'main.s',[ix[k],iy[k],comp,p,h])
      projection[i]=trans(main,sx.row)
    }
    return p
  }
  for(let i=1;i<=steps.length;i++){
    tick()
    const [op,params,pre]=steps[i-1],target=goals[i-1],refs=pre.map(j=>ends[j])
    ctx=target[0]
    let r
    if(op==='form.zero')r=composite(i,refs)
    else if(op==='value.zero'){
      const [rule,p,v]=lines[projection[pre[0]]].step
      r=add(target,rule,v,true,p)
    }else if(op==='cong.zero'){
      const [,,P,Q]=target
      if(P===Q)r=eq(P,P,'refl',[refs[2]],true)
      else{
        const a=projection[pre[2]],b=projection[pre[3]],right=symm(b)
        const left=goal(a)[3]===goal(b)[3]?a:trans(a,refs[1])
        r=trans(left,right,true)
      }
    }else{
      r=add(target,op,refs,true,params)
      if(use.has(i)){
        bug(op==='weakTerm','只有零阶形成与其弱化能附带右端的同余。')
        const old=projection[pre[0]]
        projection[i]=eq(goal(old)[2],goal(old)[3],'weakEq',[old,refs[1]])
      }
    }
    bug(goal(r).join(',')===target.join(',')&&ends[i-1]<r,'原判断与改写位置不符。')
    ends.push(r)
  }

  // Close the protected occurrences under the citations of their chosen
  // records. Every retained premise is earlier than the row which cites it.
  const keep=new Set(ends.slice(1)),serial=[0],rows=[],out=[]
  for(let j=lines.length-1;j>0;--j){
    tick()
    if(keep.has(j))for(const p of lines[j].step[2])keep.add(p)
  }
  bound(keep.size<LIMITS.lines,'正轴改写的判断列超过行数上限。')
  for(let j=1;j<lines.length;j++)if(keep.has(j)){
    tick()
    const [rule,p,refs]=lines[j].step
    rows.push(goal(j))
    out.push([rule,p,refs.map(v=>serial[v])])
    serial[j]=rows.length
  }
  return {base,rows,out,ends:ends.slice(1).map(v=>serial[v])}
}

// Keep comments, including on lines on which only a continuation of the
// original formula stood. The protected row gets its original comment.
function render(source,plan,expanded,tick){
  const {base,rows,ends}=expanded,view=notation(base,tick),{header}=plan
  const raw=source.split(/\r\n?|\n/u),out=[]
  let size=-1,p=0,j=0
  function write(s){
    tick()
    size+=s.length+1
    bound(size<=LIMITS.source&&out.length<LIMITS.lines,'正轴改写的稿件超过源码容量。')
    out.push(s)
  }
  const h=header.line-1,col=header.nameAt-1
  raw[h]=raw[h].slice(0,col)+'basic'+raw[h].slice(col+4)
  for(const [i,{line,last}] of plan.rows.entries()){
    while(p<line-1)write(raw[p++])
    while(j<ends[i]-1)write(view.judgment(rows[j++]))
    const statement=view.judgment(rows[j++])
    while(p<last){
      const text=raw[p],indent=/^\s*/u.exec(text)[0],note=/(?:#|--|\/\/).*$/su.exec(text)
      const value=p===line-1?statement:''
      write(indent+value+(note?(value?' ':'')+note[0]:''))
      ++p
    }
  }
  bug(j===rows.length,'改写没有保留末行。')
  if(raw.at(-1)===''&&p===raw.length-1&&(size===LIMITS.source||out.length===LIMITS.lines))p++
  while(p<raw.length)write(raw[p++])
  return out.join('\n')
}

export function positiveTranslation(source,k,options,destination='basic',input){
  let stage='source'
  try{
    need(destination==='basic','正轴表示的目标演算须为 basic。')
    need(natural(k)&&k>0,'正轴表示需要正整数轴号。')
    bound(k<=LIMITS.axis,'正轴表示超出当前支持的轴号范围。')
    const l=verifyJudgments(source,input===undefined?recoverJudgments(source,options):input,options)
    if(!l.ok){
      if(input===undefined)bug(l.status!=='invalid','原稿的恢复结果未通过独立核验。')
      return l
    }
    need(l.plan.calculus==='zero','正轴表示只适用于 judgments zero。')
    if(l.proof.failed)return judgmentReport(l,'check')
    stage='translation'
    const tick=budget(options),expanded=derive(l.plan,l.proof,k,tick)
    const target=render(source,l.plan,expanded,tick)
    const to={format:l.proof.format,source:target,steps:expanded.out,failed:0}
    const proof={format:POSITIVE,axis:k,ends:expanded.ends,from:l.proof,to}
    const result=verifyTranslation(source,target,proof,options)
    bug(result.status!=='invalid','所得基本推导或正轴表示的对应位置未通过独立核验。')
    return result.ok?{...result,mode:'translate',target}:result
  }catch(e){return fail(e,stage)}
}
