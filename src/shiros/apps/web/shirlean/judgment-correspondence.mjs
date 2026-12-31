// The two lists of term numbers, context numbers and source lines have
// separate origins. Compare syntax, never the numbers across the two lists.
import {POSITIVE,verifyPositivePositions} from './judgment-positive-check.mjs'
import {verifyJudgments} from './judgment-replay.mjs'
import {budget,need,fail,read,natural,same} from './proof-lines-data.mjs'

export const TRANSLATION='shirlean.judgments.translation/1'

// Unlike conversion by weakening, zero elimination preserves every position
// and transports a particular record. Check the origin of each citation.
function transport(L,R,proof,tick){
  const {from,to}=proof
  need((L.calculus==='basic'||R.calculus==='basic')&&from.steps.length===to.steps.length,
    '零阶扩充演算只与基本演算逐行互换。')
  for(let i=0;i<from.steps.length;i++){
    tick()
    const [op,params,refs]=from.steps[i]
    let expected=from.steps[i]
    if(op==='form.zero'||op==='cong.zero'){
      const j=refs[op==='form.zero'?0:1]
      expected=to.steps[j-1]
    }else if(op==='value.zero')expected=['refl',[],[refs[1]]]
    const [rule,p,r]=to.steps[i]
    need(rule===expected[0]&&same(p,expected[1])&&same(r,expected[2]),
      '这一行的规则或前提号不符合逐行变换的规定。',{step:i+1,line:L.rows[i].line,targetLine:R.rows[i].line})
  }
}

function align(L,R,proof,tick){
  const {ends}=proof
  if(L.calculus==='zero'||R.calculus==='zero')transport(L,R,proof,tick)
  need(L.calculus!==R.calculus,'原稿与转换稿须分属两种演算。')
  need(Array.isArray(ends)&&ends.length===L.rows.length&&ends.at(-1)===R.rows.length,
    '原稿的每个判断都需要一个对应位置，且末行须相互对应。')
  const terms=new Set(),tables=new Set()
  function match(x,y){
    tick()
    const key=x+','+y
    if(terms.has(key))return true
    const [tag,a,b,c]=L.T.rows[x],[op,u,v,w]=R.T.rows[y]
    if(L.calculus==='zero'&&tag==='M'&&a===0){
      if(!match(c,y))return false
      terms.add(key)
      return true
    }
    if(tag!==op)return false
    if(tag==='name'?a!==u:tag==='M'?a!==u||!match(b,v)||!match(c,w):!match(a,u))return false
    terms.add(key)
    return true
  }
  function context(x,y){
    while(x&&y){
      tick()
      const key=x+','+y
      if(tables.has(key))return true
      const [p,d,a,b]=L.tables[x],[q,e,u,v]=R.tables[y]
      if(d!==e||!match(a,u)||d==='eq'&&!match(b,v))return false
      tables.add(key)
      x=p;y=q
    }
    return x===y
  }
  let last=0
  for(const [i,n] of ends.entries()){
    tick()
    need(natural(n)&&n>last&&n<=R.rows.length,'对应位置须严格递增且落在转换稿内。',{step:i+1})
    const [x,d,a,b]=L.rows[i].goal,[y,e,u,v]=R.rows[n-1].goal
    need(d===e&&context(x,y)&&(d==='ok'||match(a,u))&&(d!=='eq'||match(b,v)),
      '对应位置的声明表或判断不同。',{step:i+1,line:L.rows[i].line,targetLine:R.rows[n-1].line})
    last=n
  }
}

export function verifyTranslation(source,target,input,options){
  let stage='correspondence'
  try{
    const tick=budget(options),proof=read(input,tick)
    const positive=proof?.format===POSITIVE
    const fields=positive?['axis','ends','format','from','to']:['ends','format','from','to']
    need(proof&&typeof proof==='object'&&!Array.isArray(proof)&&
      same(Object.keys(proof).sort(),fields)&&(positive||proof.format===TRANSLATION),
      '转换证书的格式有误。')
    stage='from'
    const l=verifyJudgments(source,proof.from,options)
    if(!l.ok)return {...l,side:stage}
    need(!l.proof.failed,'原稿的判断列没有构成推导。')
    stage='to'
    const r=verifyJudgments(target,proof.to,options)
    if(!r.ok)return {...r,side:stage}
    need(!r.proof.failed,'转换稿的判断列没有构成推导。')
    stage='correspondence'
    if(positive)verifyPositivePositions(l.plan,r.plan,proof,tick)
    else align(l.plan,r.plan,proof,tick)
    const before=l.plan.rows.length,after=r.plan.rows.length
    return {ok:true,status:'proved',judgment:'judgment-translation',mode:'replay',
      from:l.plan.calculus,to:r.plan.calculus,before,after,added:after-before,...(positive?{axis:proof.axis}:{}),certificate:proof}
  }catch(e){return fail(e,stage)}
}
