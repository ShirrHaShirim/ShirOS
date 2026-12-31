import {keys,check,row,ref,nat,bound} from './all-axes-data.mjs'

// Trusted checker for a small grammar of actual substitutions on E_b.
// A nonzero semantic ID never implies inequality. Equality below uses only
// congruence, boundary rules and the displayed equations in E_b.
export function checkRealization(g,q,proof,tick){
 const n=g.size
 keys(proof,['b','signatures','terms','values'])
 const {b,signatures,terms,values}=proof
 check(b===g.M.reduce((a,[k])=>Math.max(a,k),1),'单名源的轴界不符。')
 check(Array.isArray(terms)&&Array.isArray(signatures)&&row(values,n+1),'代换记录的长度不符。')
 bound(signatures.length<=150000&&terms.length<=150000,'比较符号或代换项数超过限制。')
 const usedS=new Set(),usedT=new Set(),defined=[],symbols=[],indices=new Map()
 function axis(k){
  check(nat(k)&&k>0,'生成式的轴号必须是正整数。')
  bound(k<=8192,'生成式的轴号过大。')
 }
 // Number comparisons by their entire fixed template, orientation and
 // predecessor (including the predecessor's orientation for contractions).
 // K_l and V_l take a single compressed argument repeated in every position.
 function symbol(tag,p=0,back=false){
  tick()
  if(tag==='K')back=false
  const key=[tag,p,+back].join('/')
  if(indices.has(key))return indices.get(key)
  const parent=tag==='con'?symbols[p]:undefined
  const level=parent?parent.level+1:tag==='V'?2:1
  const arity=parent?parent.arity:tag==='K'||tag==='V'?p:tag==='LU'||tag==='II'?1:4
  const slots=parent?parent.slots:tag==='K'||tag==='V'?1:arity
  bound(symbols.length<300000,'展开的比较符号过多。')
  const i=symbols.length
  symbols.push({tag,p,back,level,arity,slots});indices.set(key,i)
  return i
 }
 function dual(f){
  const {tag,p,back}=symbols[f]
  return symbol(tag,p,!back)
 }
 for(const [i,a]of signatures.entries()){
  tick()
  check(Array.isArray(a),'比较符号的记录格式不符。')
  const [tag,p]=a
  let f
  if(tag==='rev'||tag==='con'){
   check(row(a,2)&&ref(p,i),'比较只能引用先前的符号。')
   usedS.add(p)
   f=tag==='rev'?dual(defined[p]):symbol('con',defined[p])
  }else if(tag==='K'||tag==='V'){
   check(row(a,2)&&nat(p)&&p>=1&&p<=n,'重复实参的元数不在表长范围内。')
   f=symbol(tag,p)
  }else if(tag==='LK'||tag==='LH'||tag==='J'){
   check(row(a,2),'轴比较的记录格式不符。')
   axis(p);check(tag!=='J'||p>1,'互换比较需要两个不同的正轴。')
   f=symbol(tag,p)
  }else {
   check(row(a,1)&&['LU','II','DA','DU'].includes(tag),'未知比较指标。')
   f=symbol(tag)
  }
  check(symbols[f].level<=n,'比较的引入级号超过有限表长。')
  defined.push(f)
 }
 // A partial projection of S. At a first-axis product with a comparison
 // on the left, retain just that arity. A contraction with hidden shape
 // has ID -1, which cannot serve as evidence of any distinction.
 const classes=new Map(),syntax=[['e']],shapes=[0],shapeIds=new Map(),sides=[[0,0]]
 function shape(key){
  if(!shapeIds.has(key))shapeIds.set(key,shapeIds.size+1)
  return shapeIds.get(key)
 }
 function intern(a,ends=undefined){
  tick()
  const key=a.join('/')
  if(classes.has(key))return classes.get(key)
  const i=syntax.length
  bound(i<300000,'展开的代换项和边界过多。')
  let image
  if(a[0]==='C')image=shape('C/'+symbols[a[1]].arity)
  else if(a[0]==='L'||a[0]==='rL')image=-1
  else if(a[0]==='I'){
   const t=shapes[a[1]]
   image=t<=0?t:shape('I/'+t)
  }else {
   const y=shapes[a[2]],x=shapes[a[3]]
   if(a[1]===1&&syntax[a[2]][0]==='C')image=shape('marked/'+y)
   else image=y===-1||x===-1?-1:y||x?shape([a[1],y,x].join('/')):0
  }
  syntax.push(a);shapes.push(image);sides.push(ends??[]);classes.set(key,i);return i
 }
 const I=u=>u===0?0:intern(['I',u])
 const product=(k,y,x)=>y===0&&x===0&&k<=b?0:intern(['M',k,y,x])
 function face(v,d,depth=0){
  tick();bound(depth<=700,'代换项取面递归过深。')
  if(sides[v][d]!==undefined)return sides[v][d]
  const [tag,k,y,x]=syntax[v]
  let u
  if(tag==='I')u=k
  else if(k===1)u=face(d===0?x:y,d,depth+1)
  else u=product(k-1,face(y,d,depth+1),face(x,d,depth+1))
  sides[v][d]=u;return u
 }
 const S=u=>face(u,0),T=u=>face(u,1)
 function seam(k,y,x){
  tick()
  for(let i=0;i<k&&(y!==0||x!==0);i++){y=S(y);x=T(x)}
  check(y===x,'生成式中的重源、重靶未接合。')
 }
 const M=(k,y,x)=>{seam(k,y,x);return product(k,y,x)}
 const m=(y,x)=>M(1,y,x)
 function apply(f,args,depth=0){
  tick();bound(depth<=700,'比较指标展开过深。')
  const key=['C',f,...args],cached=classes.get(key.join('/'))
  if(cached!==undefined)return cached
  const {tag,p,back}=symbols[f]
  const [a,h,c,d]=args
  let from,to
  if(tag==='K'){from=a;to=a}
  else if(tag==='V'){from=apply(symbol('K',p),args,depth+1);to=I(a)}
  else if(tag==='con'){
   const u=apply(p,args,depth+1),v=apply(dual(p),args,depth+1)
   from=m(v,u);to=I(S(u))
  }else if(tag==='LU'){from=m(I(T(a)),a);to=a}
  else if(tag==='II'){from=m(I(a),I(a));to=I(a)}
  else if(tag==='DA'||tag==='DU'){
   check(S(h)===T(a)&&S(c)===T(h)&&T(c)===T(a)&&S(d)===T(a),'消去比较的边界呈示未实现。')
   from=tag==='DA'?m(m(d,c),m(h,a)):m(m(d,I(T(a))),a)
   to=tag==='DA'?m(m(d,m(c,h)),a):m(d,a)
  }else if(tag==='J'){
   check(S(h)===T(a)&&S(d)===T(c),'互换比较的行未接合。')
   seam(p,c,a)
   from=M(p,m(d,c),m(h,a));to=m(M(p,d,h),M(p,c,a))
  }else {
   const [x,y,u,v]=args
   seam(p,y,x)
   check(S(u)===T(x)&&T(u)===S(x)&&S(v)===T(y)&&T(v)===S(y),'左收缩比较所用反向的边界不符。')
   if(tag==='LK'){
    from=m(p===1?m(u,v):M(p,v,u),M(p,y,x))
    to=p===1?m(m(u,m(v,y)),x):M(p,m(v,y),m(u,x))
   }else {
    from=p===1?m(m(u,I(T(x))),x):M(p,I(S(y)),I(S(x)))
    to=p===1?m(u,x):I(M(p-1,S(y),S(x)))
   }
  }
  check(S(from)===S(to)&&T(from)===T(to),'比较的两端不平行。')
  return intern(key,back?[to,from]:[from,to])
 }
 // reverse[i] is evaluated along the *raw* row i. It is not a function
 // of ids[i]. In particular e carries no generation proof, whereas Ie does.
 const ids=[],levels=[],reverse=[]
 let macros=0
 for(const [i,r]of terms.entries()){
  tick()
  check(Array.isArray(r),'代换项记录格式不符。')
  const [tag,p]=r
  let level=0,v,rho
  function get(j){
   check(ref(j,i),'代换子项必须严格在先。')
   usedT.add(j);level=Math.max(level,levels[j]);return ids[j]
  }
  if(tag==='e'){
   check(i===0&&row(r,1),'单名源只在首行给出 e。');v=0
  }else if(tag==='I'){
   check(row(r,2),'提升记录的元数不符。');v=I(get(p));rho=v
  }else if(tag==='L'||tag==='rL'){
   check(row(r,2),'收缩记录的元数不符。')
   const u=get(p),inv=reverse[p]
   check(inv!==undefined,'收缩需要附带生成式的项。')
   level++;macros++
   const a=m(inv,u),z=I(S(u))
   check(S(a)===S(z)&&T(a)===T(z),'收缩的两端不平行。')
   // Fixed contraction of the exact raw row, or its exact reverse.
   // Dual construction never interchanges rL(u) with L(reverse(u)).
   const direct=intern(['L',p],[a,z]),back=intern(['rL',p],[z,a])
   v=tag==='L'?direct:back;rho=tag==='L'?back:direct
  }else if(tag==='M'){
   check(row(r,4),'复合记录的元数不符。')
   axis(p);v=M(p,get(r[2]),get(r[3]))
   const y=reverse[r[2]],x=reverse[r[3]]
   if(y!==undefined&&x!==undefined)rho=p===1?m(x,y):M(p,y,x)
  }else {
   check(tag==='C'&&ref(p,defined.length),'比较指标越界。')
   const f=defined[p],symbol=symbols[f]
   check(row(r,symbol.slots+2),'实参数量与比较指标不合。')
   usedS.add(p);level=symbol.level
   const args=r.slice(2).map(get)
   v=apply(f,args);rho=apply(dual(f),args)
  }
  check(level<=n,'代换项的构造级号上界超过有限表长。')
  if(rho!==undefined)check(S(v)===T(rho)&&T(v)===S(rho),'生成式反向的边界不符。')
  ids.push(v);levels.push(level);reverse.push(rho)
 }
 check(values[n]===0,'零类须用首行 e。')
 const byVertex=[],reps=new Map(),seen=new Set()
 let level=0
 for(const [i,k]of values.entries()){
  tick();check(ref(k,ids.length),'图顶点所取代换项越界。')
  usedT.add(k);level=Math.max(level,levels[k]);byVertex.push(ids[k])
  if(reps.has(q[i]))check(reps.get(q[i])===k,'同类顶点必须给出同一份生成式。')
  else {
   reps.set(q[i],k)
   const shape=shapes[ids[k]]
   check(shape!==-1&&!seen.has(shape),'两类没有被给定的有序树投影分离。')
   seen.add(shape)
  }
 }
 check(usedT.size===terms.length&&usedS.size===signatures.length,'代换中含有未使用的项或比较指标。')
 tick(g.B.length+g.H.length+g.G.length+g.J.length+g.M.length)
 for(const [a,b,c]of g.B)check(S(byVertex[a])===byVertex[b]&&T(byVertex[a])===byVertex[c],'代换不满足取面记录。')
 for(const [a,z]of g.J)check(I(byVertex[a])===byVertex[z],'代换不满足提升记录。')
 for(const [k,y,x,z]of g.M)check(M(k,byVertex[y],byVertex[x])===byVertex[z],'代换不满足复合记录。')
 for(const list of [g.H,g.G])for(const [a,c]of list)check(byVertex[a]===byVertex[c],'代换不满足等式或接合记录。')
 return {sourceAxis:b,level,levelBound:n,generatedTerms:terms.length,comparisons:signatures.length,macros}
}
