// Untrusted search. The checker receives only the source problem and certificate.
import {budget,check,Fault,keys,nat,snapshot} from './orbit-data.mjs'
import {finiteExpGraph} from './finite-exp-graph.mjs'

const format='shirlean.finite-exp/2'
// A feasible coloring may be coarsened by identifying all its zero
// classes. Every union below is forced in EVERY such coarsening.
function solve(graph,tick) {
  const {size:n,B,J,M,G,H}=graph,zero=n
  const ops=[...J.map(([x,z])=>['I',x,z]),...M]
  const parent=Int32Array.from({length:n+1},(_,i)=>i)
  const weight=new Int32Array(n+1).fill(1),merges=[]
  function root(a){
    while(parent[a]!==a){tick();a=parent[a]=parent[parent[a]]}
    return a
  }
  const black=a=>root(a)===root(zero)
  function merge(u,v,rule,...why){
    tick()
    let a=root(u),b=root(v)
    if(a===b)return
    if(weight[a]<weight[b])[a,b]=[b,a]
    parent[b]=a;weight[a]+=weight[b]
    merges.push([u,v,rule,...why])
  }
  for(const [i,[u,v]]of H.entries())merge(u,v,'H',i)
  for(const [i,[u,v]]of G.entries())merge(u,v,'G',i)

  // An old key can stop being representative during a pass. Equal keys
  // still certify equality; repeat until an entire pass changes nothing.
  function closeRows(){
    const firstFace=Array(n+1),firstOutput=Array(n+1)
    tick(n+B.length+ops.length+1)
    for(const [i,row]of B.entries()){
      const r=root(row[0]),j=firstFace[r]
      if(j===undefined)firstFace[r]=i
      else for(let d=1;d<=2;d++)merge(B[j][d],row[d],'face',j,i,d)
      if(black(row[0]))for(let d=1;d<=2;d++)merge(row[d],zero,'zeroFace',i,d)
    }
    for(const [i,row]of ops.entries()){
      const out=row.at(-1),r=root(out),j=firstOutput[r]
      if(j===undefined)firstOutput[r]=i
      else if(ops[j][0]!==row[0])merge(ops[j].at(-1),zero,'clash',j,i)
      else for(let d=1;d<row.length-1;d++)merge(ops[j][d],row[d],'arg',j,i,d)
      if(black(out)){
        for(let d=1;d<row.length-1;d++)merge(row[d],zero,'zeroArg',i,d)
      } else if(black(row[1])&&(row.length===3||black(row[2])))merge(out,zero,'zeroOut',i)
    }
  }

  function projection(){
    const min=Array(n+1),groups=[],active=[]
    tick(n+1)
    for(let v=0;v<n;v++){
      const r=root(v)
      if(min[r]===undefined)min[r]=v
      groups.push(min[r]);active.push(Number(!black(v)))
    }
    return {groups,active}
  }
  // Iterative depth-first search. Stack edges retain the original record
  // and position, even when the representative belongs to another term.
  function inspect({groups,active}){
    const edges=Array.from({length:n},()=>[]),height=Array(n).fill(0)
    const index=new Int32Array(n).fill(-1),definition=new Int32Array(n).fill(-1)
    tick(n+B.length+ops.length+1)
    function edge(tag,i,d,from,to){
      if(active[from]&&active[to])edges[groups[from]].push({tag,i,d,from,to})
    }
    for(const [i,[u,s,t]]of B.entries()){
      edge('B',i,1,u,s);edge('B',i,2,u,t)
    }
    for(const [i,row]of ops.entries()){
      const z=row.at(-1)
      if(active[z]&&definition[groups[z]]<0)definition[groups[z]]=i
      for(let d=1;d<row.length-1;d++)edge('O',i,d,z,row[d])
    }
    const stack=[]
    function enter(v,via){
      index[v]=stack.length;stack.push({v,via,next:0,depth:1})
    }
    for(let v=0;v<n;v++){
      if(groups[v]!==v||!active[v]||height[v])continue
      enter(v,null)
      while(stack.length){
        tick()
        const top=stack.at(-1),arc=edges[top.v][top.next++]
        if(arc===undefined){
          height[top.v]=top.depth
          index[top.v]=-1
          stack.pop()
          if(stack.length)stack.at(-1).depth=Math.max(stack.at(-1).depth,top.depth+1)
          continue
        }
        const w=groups[arc.to]
        if(index[w]!==-1){
          const cycle=stack.slice(index[w]+1).map(item=>item.via)
          cycle.push(arc)
          return {cycle}
        }
        if(height[w])top.depth=Math.max(top.depth,1+height[w])
        else enter(w,arc)
      }
    }
    return {height:groups.map(v=>height[v]),definition}
  }
  for(;;){
    if(merges.length===n)return {kind:'eliminated',merges}
    const prior=merges.length
    closeRows()
    if(merges.length!==prior)continue
    const part=projection(),deps=inspect(part)
    if(!deps.cycle)return {...witness(graph,ops,part,deps,tick),merges}
    // All classes along the cycle are zero. Certify only the first by
    // a cycle; the next classes then follow one local edge at a time.
    const cycle=deps.cycle
    tick(cycle.length)
    merge(cycle[0].from,zero,'cycle',cycle.map(({tag,i,d})=>[tag,i,d]))
    for(let h=0;h+1<cycle.length;h++){
      const {tag,i,d,to}=cycle[h]
      merge(to,zero,tag==='B'?'zeroFace':'zeroArg',i,d)
    }
  }
}

function witness(g,operations,partition,deps,tick) {
  const {groups,active}=partition,{height,definition}=deps
  const positive=[]
  let pivot=-1,L=0
  tick(g.size+g.M.length)
  for(const r of g.M)L=Math.max(L,r[0])
  for(let i=0;i<g.size;i++)if(groups[i]===i&&active[i]){
    positive.push(i)
    if(definition[i]<0&&(pivot<0||height[i]>height[pivot]))pivot=i
  }
  check(pivot>=0,'正组中缺少可以引入第一级比较的自由组。')
  positive.sort((a,b)=>{tick();return height[a]-height[b]||a-b})
  const values=Array(g.size).fill(0),dag=[['e'],['K',0]],non=[false,true]
  values[pivot]=1
  for(const i of positive){
    tick()
    if(definition[i]<0)continue
    const [op,a,b]=operations[definition[i]]
    const x=values[groups[a]],y=op==='I'?null:values[groups[b]]
    values[i]=dag.length
    dag.push(op==='I'?['I',x]:[op,x,y])
    non.push(non[x]||(y!==null&&non[y]))
  }
  for(let i=0;i<g.size;i++)values[i]=values[groups[i]]
  const images=g.N.map(v=>values[v]),nonbasic=images.findIndex(id=>non[id])
  check(nonbasic>=0,'构造未产生含有比较的名字像。')
  return {kind:'counterexample',groups,active,height,pivot,witness:{L,dag,values,images,nonbasic}}
}

export function searchFiniteExp(input,options={}) {
  try {
    const opts=snapshot(options,budget(64),16)
    const supplied=opts&&Object.hasOwn(opts,'work')
    keys(opts,supplied?['work']:[])
    const work=supplied?opts.work:8000000
    check(nat(work)&&work<=100000000,'工作预算须在 0 到 100000000 之间。')
    const tick=budget(work)
    const question=snapshot(input,tick,200000)
    const graph=finiteExpGraph(question,tick),proof=solve(graph,tick)
    const certificate=snapshot({format,question,graph,proof},tick,500000)
    return {ok:true,status:proof.kind,certificate}
  } catch(e) {
    const exceeded=e instanceof RangeError||e instanceof Fault&&e.status==='exhausted'||e?.code==='limit'
    const status=exceeded?'resourceLimit':'invalid'
    const message=e instanceof Fault?e.message:exceeded?'运行环境容量不足。':'无法读取问题或构造证书。'
    return {ok:false,status,issue:{code:status,message,...(e instanceof Fault&&e.location?{location:e.location}:{})}}
  }
}
