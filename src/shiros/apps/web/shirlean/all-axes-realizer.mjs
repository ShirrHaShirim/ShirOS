import {bound} from './all-axes-data.mjs'

// Symbolic terms are raw finite derivation trees with repeated subterms shared.
// No equations are used by the generator to identify two pieces of syntax.
export function realize(g,state,tick,expanded=false){
 const n=g.size,b=g.M.reduce((r,[k])=>Math.max(r,k),1)
 const {q,faces,descriptor,vertices}=state
 const terms=[],signatures=[],T=[],C=[],symbols=new Map(),nodes=new Map()
 const reverse=new Map(),leftward=new Map(),changes=new Map()
 function intern(rows,map,record){
  tick()
  const key=record.join('|')
  if(map.has(key))return map.get(key)
  const i=rows.length
  bound(i<150000,'生成式或比较符号的数量超过限制。')
  map.set(key,i);rows.push(record);return i
 }
 const arg=(...t)=>intern(terms,nodes,t)
 const sig=(...s)=>intern(signatures,symbols,s)
 const e=arg('e'),I=u=>arg('I',u),o=I(e),M=(k,y,x)=>arg('M',k,y,x),m=(y,x)=>M(1,y,x)
 const cmp=(s,...a)=>arg('C',s,...a)
 const opp=s=>signatures[s][0]==='K'?s:signatures[s][0]==='rev'?signatures[s][1]:sig('rev',s)
 function rev(u,depth=0){
  tick();bound(depth<=700,'反向生成式超过递归深度限制。')
  if(reverse.has(u))return reverse.get(u)
  const [kind,k,y,x]=terms[u]
  let v
  if(kind==='I')v=u
  else if(kind==='L'||kind==='rL')v=arg(kind==='L'?'rL':'L',k)
  else if(kind==='C')v=cmp(opp(k),...terms[u].slice(2))
  else if(kind==='M'){
   const p=rev(x,depth+1),r=rev(y,depth+1)
   v=k===1?m(p,r):M(k,r,p)
  }else throw Error('The basic generator is not reversible by definition.')
  reverse.set(u,v);reverse.set(v,u);return v
 }
 function left(u,depth=0){
  // L(u) and rL(u) refer to the exact generating tree, never its value.
  // The expanded branch provides the independent finite unfolding in tests.
  if(!expanded)return arg('L',u)
  tick();bound(depth<=700,'收缩生成式超过递归深度限制。')
  if(leftward.has(u))return leftward.get(u)
  const [kind,k,y,x]=terms[u]
  let v
  if(kind==='I')v=cmp(sig('II'),k)
  else if(kind==='C')v=cmp(sig('con',k),...terms[u].slice(2))
  else if(kind==='M'){
   const p=rev(x),r=rev(y),P=left(x,depth+1),Q=left(y,depth+1)
   const K=cmp(sig('LK',k),x,y,p,r),H=cmp(sig('LH',k),x,y,p,r)
   if(k===1){
    const middle=M(2,M(2,I(p),Q),I(x))
    v=m(P,m(H,m(middle,K)))
   }else v=m(H,m(M(k+1,Q,P),K))
  }else throw Error('Only generated terms admit a contraction.')
  leftward.set(u,v);return v
 }
 function D(a,f,h,c,d){
  const P=cmp(sig('DA'),a,f,h,c),Q=cmp(sig('DU'),a,f,h,c)
  return m(Q,m(M(2,M(2,I(c),d),I(a)),P))
 }
 function H(k,sy,ty,sx,tx,depth=0){
  tick();bound(depth<=700,'降轴比较超过递归深度限制。')
  const key=[k,sy,ty,sx,tx].join('/')
  if(changes.has(key))return changes.get(key)
  let v
  if(sy===n&&ty===n&&sx===n&&tx===n)v=o
  else if(k===1){
   if(sy!==tx)throw Error('The first-axis seam was lost.')
   const p=rev(C[sy])
   v=D(C[sx],p,C[sy],rev(C[ty]),left(p))
  }else {
   const A=M(k,C[sy],C[sx]),B=M(k,C[ty],C[tx])
   const L=H(k-1,...faces.get(sy),...faces.get(sx),depth+1)
   const J=cmp(sig('J',k),C[sx],rev(C[tx]),C[sy],rev(C[ty]))
   v=m(rev(D(A,L,rev(L),rev(B),left(L))),J)
  }
  changes.set(key,v);return v
 }
 // Compute only the C_z appearing in components. Their dependencies go to
 // strictly lower classes. The graph still certifies every vertex of D.
 const needed=new Set()
 for(let i=vertices.length-1;i>=0;i--){
  const z=vertices[i],op=descriptor.get(z)
  if(!op||needed.has(z)){
   for(const v of faces.get(z))needed.add(v)
   if(op)for(const v of op.slice(1))needed.add(v)
  }
 }
 T[n]=e;C[n]=o
 let count=0
 for(const z of vertices){
  tick()
  const op=descriptor.get(z),[s,t]=faces.get(z)
  if(!op){
   const l=++count,N=m(rev(C[t]),C[s])
   T[z]=m(cmp(sig('K',l),T[t]),N)
   if(needed.has(z))C[z]=m(cmp(sig('LU'),N),M(2,cmp(sig('V',l),T[t]),I(N)))
  }else if(op[0]==='I'){
   const x=op[1];T[z]=I(T[x])
   if(needed.has(z))C[z]=rev(left(C[x]))
  }else{
   const [k,y,x]=op
   T[z]=M(k,T[y],T[x])
   if(needed.has(z))C[z]=m(H(k,...faces.get(y),...faces.get(x)),M(k+1,C[y],C[x]))
  }
 }
 return prune(b,signatures,terms,q.map(z=>T[z]),tick)
}

// Certificates contain only subexpressions and symbols used by the witness.
function prune(b,signatures,terms,values,tick){
 tick(terms.length+signatures.length+values.length)
 const ns=new Set(),nt=new Set(values)
 for(let i=terms.length-1;i>=0;i--){
  if(!nt.has(i))continue
  const [tag,p,...rest]=terms[i]
  if(tag==='C')ns.add(p)
  if(tag==='I'||tag==='L'||tag==='rL')nt.add(p)
  for(const child of rest)nt.add(child)
 }
 for(let i=signatures.length-1;i>=0;i--){
  const [tag,p]=signatures[i]
  if(ns.has(i)&&(tag==='con'||tag==='rev'))ns.add(p)
 }
 const sn=[],tn=[],s=[],t=[]
 for(const [i,[tag,p]]of signatures.entries()){
  if(!ns.has(i))continue
  sn[i]=s.length
  s.push(p===undefined?[tag]:[tag,tag==='rev'||tag==='con'?sn[p]:p])
 }
 for(const [i,[tag,p,...rest]]of terms.entries()){
  if(!nt.has(i))continue
  tn[i]=t.length
  if(tag==='e')t.push(['e'])
  else if(tag==='I'||tag==='L'||tag==='rL')t.push([tag,tn[p]])
  else t.push([tag,tag==='C'?sn[p]:p,...rest.map(x=>tn[x])])
 }
 return {b,signatures:s,terms:t,values:values.map(i=>tn[i])}
}
