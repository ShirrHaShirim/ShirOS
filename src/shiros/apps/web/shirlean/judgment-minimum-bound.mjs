// Independent /2 lower bound. No calls into the search or proof producers.
// A zero-weight edge is present. Only absence from the row means unavailable.
import {bug, bound, natural} from './proof-lines-data.mjs'

const key = row=>row.join(',')
const inputs = t => t[0]==='name'?[]:t[0]==='M'?[t[2],t[3]]:[t[1]]

// H1–H7. Rows have sparse available cells. The search result is used only
// after a separate traversal verifies the matching and its dual inequalities.
export function certifiedWeight(rows,tick) {
  const m=rows.length
  if(!m)return 0
  tick(m)
  let limit=0
  const l=[], r=new Float64Array(m), c=new Float64Array(m)
  for(let i=0;i<m;i++){
    let maximum=0
    for(const [j,x] of rows[i]){
      tick()
      bug(natural(j)&&j<m&&natural(x),'选格的列号或权有误。')
      if(x>maximum)maximum=x
    }
    bug(rows[i].has(i),'对角格必须可选。')
    l.push(maximum)
    limit+=maximum
    bound(Number.isSafeInteger(limit+limit),'标号比较超过自然数表示范围。')
  }
  const owner=new Int32Array(m).fill(-1)
  const chosen=new Int32Array(m).fill(-1)
  const reached=new Uint8Array(m)
  const prev=new Int32Array(m)
  const slack=new Float64Array(m)
  let sumDelta=0
  for(let first=0;first<m;first++){
    tick(m)
    reached.fill(0)
    slack.fill(Infinity)
    const tree=[first], used=[]
    let x=first
    for(;;){
      // The newly reached row is the only source of additional edges.
      for(const [j,value] of rows[x]){
        tick()
        if(reached[j])continue
        const gap=(l[x]+c[j])-(r[x]+value)
        bug(natural(gap),'出现不可行的行列标号。')
        if(gap<slack[j]){slack[j]=gap;prev[j]=x}
      }
      let delta=Infinity,y=-1
      tick(m)
      for(let j=0;j<m;j++){
        if(!reached[j]&&slack[j]<delta){delta=slack[j];y=j}
      }
      bug(y>=0&&natural(delta),'选格记录不能增广。')
      sumDelta+=delta
      bug(sumDelta<=limit,'累计标号超过总权上界。')
      if(delta){
        tick(tree.length+used.length+m)
        for(const i of tree)r[i]+=delta
        for(const j of used)c[j]+=delta
        for(let j=0;j<m;j++)if(!reached[j])slack[j]-=delta
      }
      if(owner[y]===-1){
        // Follow old selected columns to the one new row.
        let hops=0
        while(y!==-1){
          tick()
          bug(++hops<=tree.length,'选格的前驱次序有误。')
          const i=prev[y], released=chosen[i]
          owner[y]=i
          chosen[i]=y
          y=released
        }
        break
      }
      reached[y]=1
      used.push(y)
      x=owner[y]
      tree.push(x)
    }
  }
  const seen=new Set()
  let weight=0
  for(let i=0;i<m;i++){
    tick()
    const j=chosen[i]
    bug(!seen.has(j)&&rows[i].has(j)&&natural(r[i])&&natural(c[i]),'选格或标号不完整。')
    seen.add(j)
    for(const [t,x] of rows[i]){
      tick()
      bug(r[i]+x<=l[i]+c[t],'选格证书中有不满足上界的格。')
    }
    const w=rows[i].get(j)
    bug(r[i]+w===l[i]+c[j],'选中的格未取等号。')
    weight+=w
  }
  bug(weight+sumDelta===limit,'最大总权与累计标号不符。')
  return weight
}

// Z32/Z57. Collect literal judgments, including separate prefix lengths.
// The final table is the one read from the source, never a certificate table.
function exactRequirements(env,tick) {
  const {target,declarations}=env
  const A=new Map(), first=new Map()
  const add=row=>A.set(key(row),row)
  for(let p=0;p<=declarations.length;p++){tick();add([p,'ok'])}
  for(const [p,[kind,x,y]] of declarations.entries()){
    tick()
    if(kind==='name'){if(!first.has(x))first.set(x,p+1)}
    else{add([p,'term',x]);add([p,'term',y])}
  }
  add(target)
  return {A,first}
}

function joinPair(t,env,tick) {
  let [,k,y,x]=t
  for(let i=0;i<k;i++){
    tick()
    y=env.face('s',y)
    x=env.face('t',x)
  }
  return [y,x]
}

function premises(p,u,env,tick) {
  const t=env.terms[u]
  if(t[0]==='name')return []
  if(t[0]!=='M')return [[p,'term',t[1]]]
  const [y,x]=joinPair(t,env,tick)
  return [[p,'term',t[3]],[p,'term',t[2]],[p,'eq',y,x]]
}

// Z60. Every pair of alternatives starts afresh from M. Keep at most
// one pair in memory. No cross product or implicit merge of the branches.
function* covers(env,base,first,tick) {
  const M=new Map(base)
  tick(M.size)
  if(env.direct){
    // This iterator also visits appended formation premises. Repeated pairs
    // of (table,term) have identical children and are expanded only once.
    for(const [p,kind,w] of M.values()){
      tick()
      if(kind!=='term')continue
      for(const row of premises(p,w,env,tick))M.set(key(row),row)
    }
    yield [M]
    return
  }
  function fillNames(out,rows){
    for(const [p,kind,w] of rows){
      tick()
      if(kind!=='term'||env.terms[w][0]!=='name')continue
      for(let h=first.get(w)??p;h<p;h++){
        tick()
        const row=[h,'term',w]
        out.set(key(row),row)
      }
    }
  }
  fillNames(M,base.values())
  yield [M]
  function branch(rows){
    tick(M.size)
    const out=new Map(M)
    for(const row of rows)out.set(key(row),row)
    // The initial name intervals in M were already filled. Their completion
    // cannot change when only the newly appended exact rows are considered.
    fillNames(out,rows)
    return out
  }
  for(const [p,kind,w] of M.values()){
    tick()
    if(kind!=='term'||env.terms[w][0]==='name')continue
    const variants=[branch(premises(p,w,env,tick))]
    if(p>0)variants.push(branch([[p-1,'term',w]]))
    yield variants
  }
}

// Z53, Z63. W consists of the state, missing exact rows, and uncovered
// projections. Only whole formation rows contribute to n(x).
function counts(env,actual,M,tick){
  const seen=new Map(), n=new Map(), needed=new Map()
  let L=0
  function include(row){
    tick()
    const [p,kind,u]=row
    if(kind==='ok')return
    const part=key(row.slice(1))
    if(p<(seen.get(part)??Infinity))seen.set(part,p)
    if(kind==='term')n.set(u,1+(n.get(u)??0))
  }
  for(const row of actual.values())include(row)
  for(const [id,row] of M){
    tick()
    if(!actual.has(id)){include(row);L++}
  }
  function project(p,kind,u,v) {
    tick()
    const part=kind==='term'?key([kind,u]):key([kind,u,v])
    if(p<(needed.get(part)?.p??Infinity))needed.set(part,{p,kind,u})
  }
  // The earliest reader of a subexpression supplies the tightest prefix.
  // Guard faces are additional projections, not new exact requirements.
  const ordered=[...M.values()].sort((a,b)=>{tick();return a[0]-b[0]})
  const visited=new Set()
  for(const [p,kind,a,b] of ordered){
    if(kind==='ok')continue
    const stack=kind==='term'?[a]:[a,b]
    while(stack.length){
      tick()
      const w=stack.pop()
      if(visited.has(w))continue
      visited.add(w)
      project(p,'term',w)
      const t=env.terms[w]
      stack.push(...inputs(t))
      if(t[0]!=='M')continue
      let [,k,y,x]=t
      for(let i=0;i<k;i++){
        tick()
        y=env.face('s',y)
        x=env.face('t',x)
        project(p,'term',y)
        project(p,'term',x)
      }
      project(p,'eq',y,x)
    }
  }
  for(const [part,{p,kind,u}] of needed){
    tick()
    if((seen.get(part)??Infinity)<=p)continue
    L++
    if(kind==='term')n.set(u,1+(n.get(u)??0))
  }
  return {L,n}
}

// Z83–89. A name row may select a target starting at a different name.
// The common off-diagonal target weights are shared, not expanded densely.
function adjusted(env,M,first,{L,n},tick) {
  const index=new Map(), targets=new Map()
  for(const [p,kind,u] of M.values()){
    tick()
    if(kind!=='term')continue
    targets.set(u,Math.max(p,targets.get(u)??0))
    const todo=[u]
    while(todo.length){
      tick()
      const id=todo.pop()
      if(index.has(id))continue
      index.set(id,index.size)
      todo.push(...inputs(env.terms[id]))
    }
  }
  const ports=new Map()
  for(const [u,p] of targets){tick();ports.set(index.get(u),p)}
  const rows=[]
  let B=0
  for(const [u,i] of index){
    tick()
    const t=env.terms[u]
    const beta=Math.max(0,(n.get(u)??0)-1)+(t[0]==='name'?(first.get(u)??env.declarations.length+1):0)
    B+=beta
    if(t[0]==='name'){
      const diag=Math.max(beta,ports.get(i)??0)
      rows.push({
        has:j=>j===i||ports.has(j),
        get:j=>j===i?diag:ports.get(j),
        *[Symbol.iterator](){
          yield [i,diag]
          for(const [j,weight] of ports)if(j!==i)yield [j,weight]
        }
      })
    }else{
      const row=new Map([[i,beta]])
      for(const child of inputs(t))row.set(index.get(child),0)
      rows.push(row)
    }
  }
  const total=certifiedWeight(rows,tick)
  bug(total>=B,'最大总权低于对角基重。')
  return L+(total-B)
}

// Passing no cutoff computes the exact h. With finite b we only need to
// decide h>b. A returned number over b may be a proved smaller bound.
export function replayBound(env,tick) {
  const {A,first}=exactRequirements(env,tick)
  return (state,b=Infinity)=>{
    const actual=new Map()
    for(const id of state){tick();const row=env.goals[id];actual.set(key(row),row)}
    let maximum=0
    for(const group of covers(env,A,first,tick)){
      let minimum=Infinity
      for(const M of group){
        const data=counts(env,actual,M,tick)
        const x=env.direct||data.L>b?data.L:adjusted(env,M,first,data,tick)
        if(x<minimum)minimum=x
        if(minimum<=maximum)break
      }
      if(minimum>maximum)maximum=minimum
      if(maximum>b)return maximum
    }
    return maximum
  }
}
