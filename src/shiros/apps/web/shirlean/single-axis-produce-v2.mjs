// Repeated blocks describe actual instructions in the basic calculus.
// This file constructs actual positive instances only. Its cost tests choose which proof to build.
import {readAxisTarget,WIRE,LIMIT} from './single-axis-goal.mjs'
import {bound,budget,fail,natural,need,Stop} from './axis-studio-adapter.mjs'

const ref=(base,step=1)=>[base,step<0?'-':'+',Math.abs(step)]
const row=(op,...r)=>[op,[],r]
const M=(j,x,y,e)=>['form.M',[j],[x,y,e]]
function construct(source,g,tick,requested){
  const {k,kind,word}=g,blocks=[]
  if(requested!==null){
    need(natural(requested),'余轴须为安全自然数。')
    if(kind!=='eq'||!word||word===word[0].repeat(word.length))throw new Stop('unsupported','指定余轴只用于混合词的取值判断。')
    need(requested<k,'指定余轴须小于原轴号，零代表直接构造。')
  }
  let n=0
  function block(count,...body){
    if(!count)return n
    tick()
    bound(blocks.length<LIMIT.blocks&&count*body.length<=LIMIT.rows-n,'所需规则数或段数超过容量。')
    blocks.push([count,body])
    n+=count*body.length
    return n
  }
  const add=(...body)=>block(1,...body)
  add(row('empty'),row('extendName',1),row('name',2))
  const I=i=>3+i
  const X=block(k,row('form.I',ref(3)))
  const sides={}
  for(const d of ['s','t']){
    const one=add(row('form.'+d,X))
    block(k-1,row('form.'+d,ref(one)))
    sides[d]={one}
  }
  for(const d of ['s','t']){
    const {one}=sides[d]
    const base=add(row('identity.'+d,I(k-1),one,I(k-1)))
    if(k>1)block(k-1,
      row('form.'+d,ref(I(k-1),-1)),
      row('cong.'+d,ref(base,4),ref(one+1),ref(base+1,4)),
      row('identity.'+d,ref(I(k-2),-1),ref(base+1,4),ref(I(k-2),-1)),
      row('trans',ref(base+2,4),ref(base+3,4)))
    Object.assign(sides[d],{base,end:n})
  }
  const invertT=add(row('symm',sides.t.end))
  const seam=add(row('trans',sides.s.end,invertT))
  const C=add(M(k,X,X,seam))
  for(let i=word.length;i>0;){
    const d=word[i-1]
    let j=i-1
    while(j>0&&word[j-1]===d)j--
    tick(i-j)
    block(i-j,row('form.'+d,ref(n)))
    i=j
  }
  const Y=n
  if(kind==='eq'){
    const F=word[0],E=F==='s'?'t':'s',side=sides[F],delta=Number(F==='t')
    const at=i=>word[i-1],y=i=>Y+1-i
    let m=0,r=0
    for(let i=2;i<=k;i++)if(at(i)!==F){m=i;r++}
    tick(k)
    if(!r){
      const principal=add(row('main.'+F,X,X,C,Y,side.one+k-1))
      add(row('trans',principal,side.end))
    }else{
      // Try the direct construction and all residual axes 1..k-1.
      // t counts F strictly after j+1; e counts E through j; u records D_(j+1)=F.
      const lastF=word.lastIndexOf(F)+1
      let e=0,leftF=k-r,extra=2*m+4*r-1,plan=null
      for(let j=1;j<k;j++){
        if(at(j)===E)e++;else leftF--
        const u=Number(at(j+1)===F),t=leftF-u
        const suffixCost=t?2*(lastF-j)+4*t-3:0
        const turns=Math.min(e,t&&!u?1:2)
        const price=5*j+6+delta+4*(e+u)+suffixCost+turns
        if(requested===null?price<extra:requested===j){
          plan={j,e,u,t,lastF}
          extra=price
        }
      }
      tick(k)
      bound(extra<=LIMIT.rows-Y,'混合词构造超出逐行容量。')
      // Groups with equal operation lists and affine references may share a block.
      // n counts committed rows. pending.first is a small group of actual instructions.
      let pending=null
      const end=()=>n+(pending?pending.count*pending.first.length:0)
      function flush(){
        if(pending){
          const {first,diff,count}=pending
          block(count,...first.map(([op,args,a],j)=>[op,args,a.map((h,u)=>{
            const step=diff?diff[j][u]:0
            return step?ref(h,step):h
          })]))
          pending=null
        }
      }
      function append(group){
        tick(group.length)
        if(pending&&pending.first.length===group.length&&
          group.every(([op,params,a],i)=>op===pending.first[i][0]&&!params.length&&a.length===pending.first[i][2].length)){
          const {first,diff,count}=pending
          if(count===1){
            pending.diff=group.map(([,,a],j)=>a.map((v,u)=>v-first[j][2][u]))
            pending.count++;return
          }
          if(group.every(([,,a],j)=>a.every((v,u)=>v===first[j][2][u]+count*diff[j][u]))){
            pending.count++;return
          }
        }
        flush();pending={first:group,count:1,diff:null}
      }
      function stepDown(D,i,canonical,mixed,link,reverse,gap){
        const group=[],base=end()
        const push=(op,...refs)=>base+group.push(row(op,...refs))
        const a=push('form.'+D,canonical)
        const target=at(i)===D?y(i):push('form.'+D,y(i+1))
        const old=gap?push('form.'+D,mixed):target
        let proof=reverse?push('cong.'+D,link,a,old):push('cong.'+D,link,old,a)
        if(gap){
          const globe=push('globe.'+D,y(i+2),old,target)
          if(reverse)proof=push('trans',proof,globe)
          else proof=push('trans',push('symm',globe),proof)
        }
        append(group)
        return [a,target,proof]
      }
      function normalize(D,start,last){
        const first=add(row('form.'+D,y(last+1)))
        let pure=add(row('form.'+D,first))
        let mixed=at(last-1)===D?y(last-1):add(row('form.'+D,y(last)))
        let edge=add(row('globe.'+D,y(last+1),pure,mixed))
        for(let i=last-2;i>=start;i--){
          const gap=at(i+1)!==D
          ;[pure,mixed,edge]=stepDown(D,i,pure,mixed,edge,true,gap)
        }
        flush()
        return [pure,mixed,edge]
      }
      function shallowProof(l,initial){
        const t=k-l,R=sides[E].one+t-1
        const reduce=(d,i)=>sides[d].base+4*(i-1)
        let e=reduce(E,t),v=R
        for(let j=1;j<=l;j++){
          const id=reduce(F,t+j)
          const f=end()+1
          append([row('form.'+F,v),row('cong.'+F,e,f,id-3),row('trans',f+1,id-1)])
          v=f;e=f+2
        }
        flush()
        let match
        if(F==='s')match=add(row('trans',e,invertT))
        else{
          const inv=add(row('symm',e))
          match=add(row('trans',sides.s.end,inv))
        }
        const compound=add(M(l,R,R,match))
        const premise=add(row('shallow.'+E,X,X,C,initial,compound))
        return [R,v,e,compound,premise]
      }
      let left,composite,right,valuation,canonical,mixed,link
      if(plan){
        const {j,e,u,t,lastF}=plan
        let pure,pair,fold
        if(t){
          ;[pure,pair,fold]=normalize(E,j+1,lastF)
        }else{
          pair=pure=u?add(row('form.'+E,y(j+2))):y(j+1)
        }
        ;[left,right,valuation,composite,link]=shallowProof(j,pure)
        let reverse=!u&&e>=(t?1:2)
        if(reverse)link=add(row('symm',link))
        if(t){
          if(reverse)link=add(row('trans',link,fold))
          else{
            const inv=add(row('symm',fold))
            link=add(row('trans',inv,link))
          }
        }
        canonical=composite;mixed=pair
        if(u){
          // D_(j+1)=F: use FFv == FEv in this direction, then lift toward the target.
          const formed=add(row('form.'+F,composite))
          const target=at(j)===F?y(j):add(row('form.'+F,y(j+1)))
          const joined=add(row('form.'+F,pair))
          const lifted=add(row('cong.'+F,link,joined,formed))
          const forward=add(row('globe.'+F,y(j+2),target,joined))
          link=add(row('trans',forward,lifted))
          canonical=formed;mixed=target
          reverse=e>=2
          if(reverse)link=add(row('symm',link))
        }
        for(let i=j-u;i>=1;i--){
          const gap=i<j&&at(i+1)!==F
          ;[canonical,mixed,link]=stepDown(F,i,canonical,mixed,link,reverse,gap)
        }
        flush()
        if(reverse)link=add(row('symm',link))
      }else{
        left=X;composite=C;right=side.one+k-1;valuation=side.end
        ;[canonical,mixed,link]=normalize(F,1,m)
        link=add(row('symm',link))
      }
      const principal=add(row('main.'+F,left,left,composite,canonical,right))
      const value=add(row('trans',principal,valuation))
      add(row('trans',link,value))
      if(n!==Y+extra)throw Error('实际列长与所选构造的计数不符。')
    }
  }
  return {format:WIRE,source,rows:n,blocks}
}
function build(source,options,requested){
  let stage='source'
  try{
    const tick=budget(options),g=readAxisTarget(source,tick)
    stage='construct'
    return {ok:true,proof:construct(source,g,tick,requested)}
  }catch(e){return fail(e,stage)}
}
export function produceAxisConstruction(source,options){
  return build(source,options,null)
}
export function produceAxisConstructionAt(source,residual,options){
  // Passing null does not override the integer-only indexed entry.
  return build(source,options,residual===null?undefined:residual)
}
