import {check,row,ref,keys,bound,FORMAT,perform,problem,snapshot,equal} from './all-axes-data.mjs'
import {finiteExpGraph} from './finite-exp-present.mjs'
import {checkRealization} from './all-axes-separation.mjs'
export {ALL_AXES_DEFAULT_WORK,ALL_AXES_MAX_WORK} from './all-axes-data.mjs'

// Recheck a proposed derivation, without constructing any terminal graph,
// searching for cycles, enumerating candidate partitions or calling a solver.
function derive(g,steps,claimed,tick){
 const n=g.size
 check(row(claimed,n+1)&&Array.isArray(steps)&&steps.length<=n,'类号或合并序列长度不符。')
 const B=g.B.concat([[n,n,n]]),O=g.J.map(([x,u])=>['I',x,u]).concat(g.M)
 let q=Array.from({length:n+1},(_,i)=>i),edges=0
 // Components of the undirected graph of pairs of opposite faces.
 function parallel(){
  tick(B.length+n+1)
  const graph=Array.from({length:n+1},()=>[]),color=Array(n+1)
  for(const [,a,b]of B){
   graph[q[a]].push(q[b]);graph[q[b]].push(q[a])
  }
  for(const root of q)if(color[root]===undefined){
   color[root]=root
   const todo=[root]
   while(todo.length){
    const v=todo.pop()
    for(const u of graph[v])if(color[u]===undefined){color[u]=root;todo.push(u)}
   }
  }
  return v=>color[q[v]]
 }
 function get(list,i){
  check(ref(i,list.length),'合并依据引用的记录越界。');return list[i]
 }
 function slot(op,d){
  check(d===1||op[0]!=='I'&&d===2,'运算输入位置越界。');return op[d]
 }
 function side(b,d){
  check(d===1||d===2,'取面位置越界。');return b[d]
 }
 function cycle(path){
  check(Array.isArray(path)&&path.length>=1&&path.length<=n,'闭路长度越界。')
  edges+=path.length;bound(edges<=150000,'闭路证据超出容量。')
  const component=parallel(),seen=new Set()
  let start,previous
  for(const edge of path){
   tick();check(Array.isArray(edge),'闭路的边格式不符。')
   const [tag,i,d,v]=edge
   let from,to
   if(tag==='B'){
    const b=get(B,i)
    check(row(edge,4)&&ref(v,n+1)&&component(v)===component(b[0]),'借用的面记录与出发类不平行。')
    from=q[v];to=q[side(b,d)]
   }else{
    check(tag==='O'&&row(edge,3),'闭路的边类型不符。')
    const op=get(O,i)
    from=q[op.at(-1)];to=q[slot(op,d)]
   }
   check(from!==n&&to!==n&&!seen.has(from),'闭路经过零类或重复的出发类。')
   if(start===undefined)start=from
   else check(from===previous,'闭路的相邻两边不相接。')
   seen.add(from);previous=to
  }
  check(previous===start,'末边未回到起点。')
  return start
 }
 function endpoints(s){
  check(Array.isArray(s),'合并步骤格式不符。')
  const [tag,i,j,d]=s
  if(tag==='H'||tag==='G'){
   check(row(s,2),'等式合并步骤格式不符。')
   return get(g[tag],i)
  }
  if(tag==='face'){
   check(row(s,4)&&i!==j,'平行取面步骤格式不符。')
   const a=get(B,i),b=get(B,j),comp=parallel()
   check(comp(a[0])===comp(b[0]),'两个取面记录的出发类不平行。')
   return [side(a,d),side(b,d)]
  }
  if(tag==='cycle'){
   check(row(s,2),'闭路步骤格式不符。');return [cycle(i),n]
  }
  const a=get(O,i),out=a.at(-1),args=a.slice(1,-1)
  if(tag==='zeroArg'){
   check(row(s,3)&&q[out]===n,'运算的输出未归入零类。')
   return [slot(a,j),n]
  }
  if(tag==='zeroOut'){
   check(row(s,2)&&args.every(x=>q[x]===n),'运算仍有输入未归入零类。')
   return [out,n]
  }
  const b=get(O,j)
  check(i!==j,'不得重复引用同一运算。')
  if(tag==='same'){
   check(row(s,3)&&a[0]===b[0]&&args.every((u,k)=>q[u]===q[b[k+1]]),'运算符号或相应位置的输入类不同。')
   return [out,b.at(-1)]
  }
  check(q[out]===q[b.at(-1)]&&q[out]!==n,'运算没有同一非零输出类。')
  if(tag==='clash'){
   check(row(s,3)&&a[0]!==b[0],'运算根标记没有冲突。')
   return [out,n]
  }
  check(tag==='arg'&&row(s,4)&&a[0]===b[0],'合并依据不符或运算根不同。')
  return [slot(a,d),slot(b,d)]
 }
 for(const step of steps){
  tick(n+1)
  const [u,v]=endpoints(step),a=q[u],b=q[v]
  check(a!==b,'证据中出现未减少类数的步骤。')
  const z=a===n||b===n?n:Math.min(a,b)
  q=q.map(x=>x===a||x===b?z:x)
 }
 check(equal(q,claimed,tick),'提交的最终类号与已证合并不符。')
 return q
}

export function verifyAllAxes(input,certificate,options={}){
 return perform(options,(tick,stage)=>{
  const {q,g}=problem(input,finiteExpGraph,tick,stage)
  stage('certificate')
  const c=snapshot(certificate,tick,1200000)
  keys(c,['format','question','graph','steps','classes','realization'])
  check(c.format===FORMAT&&equal(c.question,q,tick),'证据格式或原问题不符。')
  check(equal(c.graph,g,tick),'证据中的有限表与从呈示重建的表不符。')
  stage('merges')
  const quotient=derive(g,c.steps,c.classes,tick)
  stage('substitution')
  const witness=checkRealization(g,quotient,c.realization,tick)
  stage('result');tick(g.roots.length+q.tests.length+quotient.length)
  const n=g.size,classes=g.roots.map(i=>quotient[i]),basic=classes.map(x=>x===n)
  const answers=q.tests.map(([a,b])=>classes[a]===(b===null?n:classes[b])?'yes':'no')
  const distinct=new Set(classes)
  const summary={
   vertices:n,zero:n,merges:c.steps.length,classes:new Set(quotient).size,
   ...witness,minimumSourceNames:Number(q.names.length>0),
   minimumShapes:classes.length?1:0,maximumShapes:distinct.size,
   minimumNonbasicShapes:0,maximumNonbasicShapes:distinct.size-Number(distinct.has(n))
  }
  return {ok:true,status:'verified',answers,classes,basic,summary}
 })
}

// Local proof checker for an already compiled table, shared with conditional replay.
export {derive as checkAllAxesMerges}
