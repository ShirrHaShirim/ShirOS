// A positive translation preserves a subsequence of occurrences. It
// promises no particular algorithm for producing the intervening proof.
import {CAPS,need,natural} from './proof-lines-data.mjs'

export const POSITIVE='shirlean.judgments.positive/1'

export function verifyPositivePositions(L,R,{axis:k,ends},tick){
  need(L.calculus==='zero'&&R.calculus==='basic','正轴表示要求从零阶扩充演算变换到基本演算。')
  need(natural(k)&&k>=1&&k<=CAPS.axis,'证书中的正轴号无效。')
  need(Array.isArray(ends)&&ends.length===L.rows.length&&ends.at(-1)===R.rows.length,
    '原稿的每个判断都需要对应位置，且两个末行须相互对应。')
  const seen=new Map(),contexts=new Map([[0,0]])
  function strip(m,op){
    for(let j=0;j<k;j++){
      tick()
      const [tag,child]=R.T.rows[m]
      if(tag!==op)return -1
      m=child
    }
    return m
  }
  function match(i,m){
    tick()
    if(m<0)return false
    if(seen.has(i))return m===seen.get(i)
    const [d,a,b,c]=L.T.rows[i],[e,x,y,z]=R.T.rows[m]
    if(d==='M'&&a===0){
      const inner=strip(m,'s')
      if(inner<0)return false
      const [h,l,v,w]=R.T.rows[inner]
      if(h!=='M'||l!==k||!match(b,strip(v,'I'))||!match(c,strip(w,'I')))return false
    }else if(d!==e)return false
    else if(d==='name'){if(a!==x)return false}
    else if(d==='M'){if(a!==x||!match(b,y)||!match(c,z))return false}
    else if(!match(a,x))return false
    // The target is unique for each source tree. Many source trees can
    // have the same image, so the reverse test would be incorrect.
    seen.set(i,m)
    return true
  }
  function table(i,m){
    while(!contexts.has(i)){
      tick()
      if(!m)return false
      const [p,d,a,b]=L.tables[i],[q,e,x,y]=R.tables[m]
      if(d!==e||!match(a,x)||d==='eq'&&!match(b,y))return false
      contexts.set(i,m)
      i=p;m=q
    }
    return contexts.get(i)===m
  }
  let previous=0
  for(const [i,n] of ends.entries()){
    tick()
    need(natural(n)&&previous<n&&n<=R.rows.length,'对应位置应为严格递增的判断序号。',{step:i+1})
    const [a,d,u,v]=L.rows[i].goal,[b,e,x,y]=R.rows[n-1].goal
    need(d===e&&table(a,b)&&(d==='ok'||match(u,x))&&(d!=='eq'||match(v,y)),
      '声明或判断与指定正轴的改写不符。',{step:i+1,line:L.rows[i].line,targetLine:R.rows[n-1].line})
    previous=n
  }
}

