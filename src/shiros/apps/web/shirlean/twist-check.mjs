import {FORMAT} from './core.mjs'
import {meter} from './spectrum-table-data.mjs'
import {parseTwist,TWIST_SYNTAX} from './twist-source.mjs'
import {replayTwist,twistFailure} from './twist-replay.mjs'

// Each free position is used at most once. Visit the orbit in time order,
// then scan matched pairs backwards to obtain an optimal closed set.
function partial(phi,A,B,tick){
  const slots=phi.map(()=>[])
  for(let j=B.length-1;j>=0;j--){tick();slots[B[j]].push(j)}
  const at=A.map(()=>-1),pairs=[]
  for(let i=0;i<A.length;i++){
    let x=A[i]
    for(let h=0;h<phi.length;h++){
      tick()
      if(slots[x].length){
        const j=slots[x].pop()
        at[i]=j
        pairs.push([i,j,h])
        break
      }
      x=phi[x]
    }
  }
  const C=new Set()
  for(let i=A.length-1;i>=0;i--){
    tick()
    if(at[i]>=0&&!C.has(B[at[i]]))continue
    let x=A[i]
    while(!C.has(x)){tick();C.add(x);x=phi[x]}
  }
  return {pairs,labels:[...C]}
}

// Search uses the distances of one- and two-position records. The
// verifier instead checks reachability or betweenness on the full domain.
function compareMaps({phi,psi,beta,property},tick){
  const dist=property.startsWith('distance'),exact=property.endsWith('Eq')
  function enumerate(f){
    const rows=[],cycles=[]
    for(let i=0;i<f.length;i++){
      const times=new Map()
      let x=i
      while(!times.has(x)){
        tick()
        times.set(x,times.size)
        x=f[x]
      }
      const start=times.get(x)
      cycles.push([start,times.size-start])
      rows.push(times)
    }
    return {rows,cycles}
  }
  const a=enumerate(phi),b=enumerate(psi)
  function witness(f,L,R){
    const ab=partial(f,L,R,tick)
    if(!dist)return ab
    const ba=partial(f,R,L,tick)
    return {kind:'distance',ab,ba,value:L.length+R.length-ab.pairs.length-ba.pairs.length}
  }
  function fail(left,right){
    const image=x=>beta[x]
    return {kind:'map-counter',left,right,before:witness(phi,left,right),
      after:witness(psi,left.map(image),right.map(image))}
  }
  const bad=(u,v)=>exact?u!==v:v>u
  const one=(r,x,y)=>r[x].has(y)?0:1
  function three(r,x,y,z){
    const ab=r[x].has(y)||r[z].has(y)
    const ba=r[y].has(x)||r[y].has(z)
    return 3-Number(ab)-Number(ba)
  }
  for(let x=0;x<phi.length;x++){
    for(let y=0;y<phi.length;y++){
      tick()
      const u=beta[x],v=beta[y]
      const s=one(a.rows,x,y),t=one(b.rows,u,v)
      if(!dist){
        if(bad(s,t))return fail([x],[y])
        continue
      }
      if(bad(s+one(a.rows,y,x),t+one(b.rows,v,u)))return fail([x],[y])
      for(let z=0;z<phi.length;z++){
        tick()
        if(bad(three(a.rows,x,y,z),three(b.rows,u,v,beta[z])))return fail([x,z],[y])
      }
    }
  }
  return {kind:'map-proof',left:a.cycles,right:b.cycles}
}

function generate(input,tick){
  if(input.kind==='map')return compareMaps(input,tick)
  const {kind,phi,A,B,mode}=input
  if(kind==='distance'){
    const ab=partial(phi,A,B,tick),ba=partial(phi,B,A,tick)
    return {kind:'distance',ab,ba,value:A.length-ab.pairs.length+B.length-ba.pairs.length}
  }
  if(A.length!==B.length)return {kind:'length'}
  const two=mode==='common'
  // The least label on the eventual cycle serves as a common endpoint.
  const orbits=phi.map((_,x)=>{
    const t=new Map(),path=[]
    while(!t.has(x)){tick();t.set(x,path.length);path.push(x);x=phi[x]}
    return {t,root:Math.min(...path.slice(t.get(x)))}
  })
  const hit=(x,y)=>two?orbits[x].root===orbits[y].root:orbits[x].t.has(y)
  const p=Array(A.length).fill(-1),q=Array(B.length).fill(-1)
  for(let start=0;start<A.length;start++){
    const S=new Set(),T=new Set()
    function augment(i){
      if(S.has(i))return false
      S.add(i)
      for(let j=0;j<B.length;j++){
        tick()
        if(T.has(j)||!hit(A[i],B[j]))continue
        T.add(j)
        if(q[j]<0||augment(q[j])){p[i]=j;q[j]=i;return true}
      }
      return false
    }
    if(!augment(start)){
      const labels=[]
      for(let x=0;x<phi.length;x++){
        for(const i of S){
          tick()
          if(hit(A[i],x)){labels.push(x);break}
        }
      }
      const C=new Set(labels),indices=xs=>xs.flatMap((x,i)=>C.has(x)?[i]:[])
      return {kind:'cut',labels,left:indices(A),right:indices(B)}
    }
  }
  const m=A.map((x,i)=>orbits[x].t.get(two?orbits[x].root:B[p[i]]))
  const n=two?p.map(j=>orbits[B[j]].t.get(orbits[B[j]].root)):null
  function trace(xs,counts){
    const out=[]
    xs.forEach((x,i)=>{
      for(let j=0;j<counts[i];j++){tick();out.push(x);x=phi[x]}
    })
    return out
  }
  const H=trace(A,m),K=two?trace(B,q.map(i=>n[i])):[]
  const left=A.concat(H.map(x=>phi[x]),K),right=B.concat(H,K.map(x=>phi[x]))
  const buckets=phi.map(()=>[])
  right.forEach((y,j)=>{tick();buckets[y].push(j)})
  const direct={p:[],q:[]}
  left.forEach((x,i)=>{
    tick()
    const j=buckets[x].pop()
    if(j===undefined)throw new Error('unbalanced')
    direct.p[i]=j;direct.q[j]=i
  })
  return {kind:'pairing',p,q,m,H,...(two?{n,K}:{}),direct}
}

// Search and public replay each have a separate bounded budget.
export function checkTwist(source,options){
  let p
  try{
    const m=meter(options)
    p=parseTwist(source,m)
    const proof=generate(p,m.cost)
    const entry={kind:'twist',syntax:TWIST_SYNTAX,proof}
    const result=replayTwist(source,{format:FORMAT,source,answers:[entry]},options)
    const yes=p.kind==='map'?proof.kind==='map-proof':
      p.kind==='distance'?String(proof.value)===p.expected:proof.kind==='pairing'
    if(result.status==='invalid'||result.ok&&result.answer!==(yes?'yes':'no'))
      return twistFailure(source,p,{status:'error'},'check')
    return {...result,mode:'check'}
  }catch(e){return twistFailure(source,p,e,'check')}
}
