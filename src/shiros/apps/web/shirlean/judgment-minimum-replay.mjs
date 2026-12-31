// Independent replay of Z31–Z39 and the /2 omission criterion. Only ordinary single-column proof checking
// and the data-reader are shared with the rest of Studio.
import {verifyJudgments} from './judgment-replay.mjs'
import {budget, read, fail, need, natural} from './proof-lines-data.mjs'

import {replayBound} from './judgment-minimum-bound.mjs'

export const JUDGMENT_MINIMUM = 'shirlean.judgments.minimum/2'
export const JUDGMENT_MINIMUM_V1 = 'shirlean.judgments.minimum/1'
const ops = ['s','t','I']
const key = a => a.join(',')
const prior = (id,n) => natural(id) && id<n
const fields = (obj,names) => obj!==null && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===names.length && names.every(name=>Object.hasOwn(obj,name))

// Only the goal matters across the two columns. Pool and context indices are local.
function matchingLast(A,B,tick) {
  const lhs=A.rows.at(-1), rhs=B.rows.at(-1), stack=[], done=new Set()
  if(A.calculus!==B.calculus || lhs.path.length!==rhs.path.length)return false
  function pair(x,y) {
    tick()
    if(x[1]!==y[1] || x.length!==y.length)return false
    for(let i=2;i<x.length;i++)stack.push([x[i],y[i]])
    return true
  }
  if(!pair(lhs.goal,rhs.goal))return false
  for(let i=0;i<lhs.path.length;i++){
    if(!pair(A.tables[lhs.path[i]],B.tables[rhs.path[i]]))return false
  }
  while(stack.length) {
    tick()
    const [a,b]=stack.pop(), code=a+','+b
    if(done.has(code))continue
    done.add(code)
    const [op,x,y,z]=A.T.rows[a],[tag,u,v,w]=B.T.rows[b]
    if(op!==tag)return false
    if(op==='name'){if(x!==u)return false}
    else if(op==='M'){
      if(x!==u)return false
      stack.push([y,v],[z,w])
    }else stack.push([x,u])
  }
  return true
}

function vocabulary(plan,negative,tick) {
  const last=plan.rows.at(-1), q=last.path.length, zero=plan.calculus==='zero'
  const terms=plan.T.rows.slice(), id=new Map(plan.T.map)
  const lookup=(...a)=>id.get(JSON.stringify(a))
  const add=a=>{
    const n=terms.length
    terms.push(a)
    id.set(JSON.stringify(a),n)
    return n
  }
  for(const [i,a] of negative.terms.entries()){
    tick()
    const n=terms.length
    need(Array.isArray(a)&&(
      (a.length===2&&ops.includes(a[0])&&prior(a[1],n)) ||
      (a.length===4&&a[0]==='M'&&natural(a[1])&&(zero||a[1]>0)&&prior(a[2],n)&&prior(a[3],n))
    ),'附加表达式的运算、轴号或输入下标有误。',{term:i})
    need(lookup(...a)===undefined,'附加表达式与已经列出的表达式重复。',{term:i})
    add(a)
  }
  const goalIds=new Map(),goals=negative.goals
  for(const [i,a] of goals.entries()){
    tick()
    need(Array.isArray(a)&&natural(a[0])&&a[0]<=q&&(
      (a[1]==='ok'&&a.length===2) ||
      (a[1]==='term'&&a.length===3&&prior(a[2],terms.length)) ||
      (a[1]==='eq'&&a.length===4&&prior(a[2],terms.length)&&prior(a[3],terms.length))
    ),'判断的表前缀、种类或表达式下标有误。',{goal:i})
    need(!goalIds.has(key(a)),'判断字典中有重复项。',{goal:i})
    goalIds.set(key(a),i)
  }
  const declarations=last.path.map(i=>plan.tables[i].slice(1))
  const target=[q,...last.goal.slice(1)]
  // A goal index always refers to the input dictionary. Internal face terms
  // used when computing the lower bound never authorize new goal indices.
  const face=(op,x)=>lookup(op,x)??add([op,x])
  return {terms,lookup,face,declarations,target,goalIds,goals,zero,direct:plan.calculus==='direct'}
}

// Z32. Project only the second requirement list, and remove projections of A
// once before looking at a state. One state row can cover at most one obligation.
function obligations({terms,face,declarations,target,goals},tick) {
  const exact=new Set(), projected=new Set(), covered=new Set(), todo=[], seen=new Set()
  function requireRow(row) {
    exact.add(key(row))
    if(row[1]==='ok')return
    covered.add(key(row.slice(1)))
    todo.push(...row.slice(2))
  }
  requireRow(target)
  requireRow([0,'ok'])
  for(const [i,d] of declarations.entries()){
    tick()
    requireRow([i+1,'ok'])
    if(d[0]==='eq'){
      requireRow([i,'term',d[1]])
      requireRow([i,'term',d[2]])
    }
  }
  while(todo.length) {
    tick()
    const u=todo.pop()
    if(seen.has(u))continue
    seen.add(u)
    projected.add(key(['term',u]))
    const [op,k,y,x]=terms[u]
    if(op==='name')continue
    if(op!=='M'){todo.push(k);continue}
    todo.push(y,x)
    let a=y,b=x
    for(let i=0;i<k;i++){
      tick()
      a=face('s',a);b=face('t',b)
      projected.add(key(['term',a]))
      projected.add(key(['term',b]))
    }
    projected.add(key(['eq',a,b]))
  }
  for(const item of covered)projected.delete(item)
  return (state)=>{
    let count=exact.size+projected.size
    const used=new Set()
    for(const i of state){
      tick()
      const row=goals[i]
      if(exact.has(key(row))){count--;continue}
      if(row[1]==='ok')continue
      const body=key(row.slice(1))
      if(projected.has(body)&&!used.has(body)){count--;used.add(body)}
    }
    return count
  }
}

// Check freshness on each actual prefix. A state needs no derivation of its own.
function prefixFresh({declarations,terms},tick) {
  const seen=new Set(), fresh=[]
  for(const [tag,a,b] of declarations){
    tick()
    fresh.push(tag==='name'&&!seen.has(a))
    const todo=tag==='name'?[a]:[a,b]
    while(todo.length){
      tick()
      const v=todo.pop()
      if(seen.has(v))continue
      seen.add(v)
      const [op,x,y,z]=terms[v]
      if(op==='M')todo.push(y,z)
      else if(op!=='name')todo.push(x)
    }
  }
  return fresh
}

function contexts(state,{goals},tick) {
  const byTable=new Map()
  for(const i of state){
    tick()
    const [p,kind,x,y]=goals[i]
    if(!byTable.has(p))byTable.set(p,{ok:false,formed:new Set(),eq:new Map()})
    const box=byTable.get(p)
    if(kind==='ok')box.ok=true
    else if(kind==='term')box.formed.add(x)
    else{
      if(!box.eq.has(x))box.eq.set(x,new Set())
      box.eq.get(x).add(y)
    }
  }
  return byTable
}

// Z26–Z27, implemented from primitive rule inputs. 'emit' must receive an
// output even if no entry for it was supplied. A missing mandatory premise,
// in contrast, makes that particular rule instance inapplicable.
function successors(state,env,fresh,emit,tick) {
  const {terms,lookup,declarations,direct,zero}=env
  const ctx=contexts(state,env,tick)
  emit(0,'ok')
  for(const [p,{ok,formed,eq}] of ctx){
    tick()
    if(ok&&p<declarations.length){
      const [tag,a,b]=declarations[p]
      if(tag==='name'?fresh[p]:formed.has(a)&&formed.has(b))emit(p+1,'ok')
    }
    if(ok&&p>0){
      for(let h=direct?0:p-1;h<p;h++){
        tick()
        const [tag,a,b]=declarations[h]
        if(tag==='name')emit(p,'term',a)
        else emit(p,'eq',a,b)
      }
    }
    const weaken=!direct&&ctx.get(p+1)?.ok
    const related=(a,b)=>eq.get(a)?.has(b)===true
    for(const [u,rights] of eq){
      for(const v of rights){
        tick()
        if(weaken)emit(p+1,'eq',u,v)
        emit(p,'eq',v,u)
        for(const w of eq.get(v)??[]){tick();emit(p,'eq',u,w)}
        // Positive joins may have more than one possible axis. Start also
        // at zero in the extended calculus and never stop at the first hit.
        let y=u,x=v,k=0
        while(true){
          tick()
          if((zero||k>0)&&formed.has(x)&&formed.has(y))emit(p,'term',lookup('M',k,y,x))
          if(terms[y][0]!=='s'||terms[x][0]!=='t')break
          y=terms[y][1];x=terms[x][1];k++
        }
      }
    }
    for(const u of formed){
      tick()
      if(weaken)emit(p+1,'term',u)
      for(const op of ops)emit(p,'term',lookup(op,u))
      emit(p,'eq',u,u)
      const [D,a,b,c]=terms[u]
      if(D==='name')continue
      // Congruence has a formation premise for both compound terms,
      // not for their individual inputs in this particular state.
      for(const v of formed){
        tick()
        const [E,f,g,h]=terms[v]
        if(D!==E)continue
        if(D==='M'?a===f&&related(b,g)&&related(c,h):related(a,f))emit(p,'eq',u,v)
      }
      if(D==='M'&&a===0&&formed.has(c))emit(p,'eq',u,c)
      if(D!=='s'&&D!=='t')continue
      const [inner,arg]=terms[a]
      if(inner==='I'&&formed.has(arg))emit(p,'eq',u,arg)
      if(inner===D&&formed.has(arg)){
        const mixed=lookup(D==='s'?'t':'s',arg)
        if(mixed!==undefined){
          const rhs=lookup(D,mixed)
          if(formed.has(rhs))emit(p,'eq',u,rhs)
        }
      }
      // Count a displayed face word on the left, not up to an untrusted
      // axis number. Both positive equation families have five premises.
      let base=u,j=0
      while(terms[base][0]===D){tick();base=terms[base][1];j++}
      const [tag,k,y,x]=terms[base]
      if(tag!=='M'||k<j||!formed.has(base)||!formed.has(x)||!formed.has(y))continue
      const lift=v=>{
        for(let h=0;h<j&&v!==undefined;h++){tick();v=lookup(D,v)}
        return v
      }
      let rhs
      if(k===j)rhs=lift(D==='s'?x:y)
      else{
        const l=lift(y),r=lift(x)
        if(l!==undefined&&r!==undefined)rhs=lookup('M',k-j,l,r)
      }
      if(formed.has(rhs))emit(p,'eq',u,rhs)
    }
  }
}

// Z38–Z39 permit duplicate representatives and arbitrary order inside a
// state. They do not permit a repeated judgment within a state.
function checkExclusion(plan,negative,e,tick,strong) {
  const env=vocabulary(plan,negative,tick)
  const missing=obligations(env,tick), fresh=prefixFresh(env,tick)
  const forbidden=env.goalIds.get(key(env.target))
  let advanced
  // No stronger bound is needed if every required successor is present.
  // An omitted successor can be excused only under the /2 criterion.
  const absent={}
  function layer(d){
    const raw=negative.layers[d]
    need(Array.isArray(raw)&&(d!==0||raw.length>0),'初层必须含有空状态，各层须为状态列。',{layer:d})
    const reps=new Map()
    for(const [i,ids] of raw.entries()){
      tick()
      const at={layer:d,state:i}
      need(Array.isArray(ids)&&ids.length===d,'状态长度与层号不同。',at)
      const used=new Set()
      for(const id of ids){
        tick()
        need(prior(id,env.goals.length)&&!used.has(id),'状态中有非法或重复的判断下标。',at)
        need(id!==forbidden,'否定证书中的状态含有所求判断。',at)
        used.add(id)
      }
      tick(ids.length)
      const s=ids.slice().sort((a,b)=>a-b)
      reps.set(key(s),s)
    }
    return reps
  }
  let current=layer(0)
  for(let d=0;d<e;d++){
    tick()
    const next=layer(d+1)
    for(const s of current.values()){
      tick()
      if(d+missing(s)>e)continue
      const checked=new Set(s)
      let gap
      function requireSuccessor(...row){
        tick()
        const id=env.goalIds.get(key(row))
        if(id===undefined){gap=['字典中缺少应列入后继的判断或其中的表达式。',{layer:d}];throw absent}
        if(checked.has(id))return
        checked.add(id)
        tick(d+1)
        let h=0
        while(h<d&&s[h]<id)h++
        const step=s.slice()
        step.splice(h,0,id)
        if(!next.has(key(step))){gap=['下一层缺少一个必需后继的代表。',{layer:d,goal:id}];throw absent}
      }
      try{
        successors(s,env,fresh,requireSuccessor,tick)
      }catch(err){
        if(err!==absent)throw err
        if(strong){
          advanced??=replayBound(env,tick)
          if(advanced(s,e-d)>e-d)continue
        }
        need(false,...gap)
      }
    }
    current=next
  }
}

export function verifyJudgmentMinimum(source,input,options={}) {
  let stage='certificate'
  try {
    const tick=budget(options)
    const c=read(input,tick)
    need(fields(c,['format','status','bound','upper','proof','negative'])&&
         (c.format===JUDGMENT_MINIMUM||c.format===JUDGMENT_MINIMUM_V1),'最短查找证书的格式或字段有误。')
    stage='upper'
    const upper=verifyJudgments(source,c.upper,options)
    if(!upper.ok)return {...upper,side:stage}
    if(upper.proof.failed)return {ok:false,status:'notDerivation',
      issue:{stage,message:'原稿不是推导。',step:upper.proof.failed},certificate:upper.proof}
    const n=upper.plan.rows.length,B=c.bound
    need(natural(B)&&B<=n,'请求的行数上界须在零与原稿行数之间。')
    stage='proof'
    need(typeof c.proof?.source==='string','候选记录缺少判断列原文。')
    const shorter=verifyJudgments(c.proof.source,c.proof,options)
    if(!shorter.ok)return {...shorter,side:stage}
    const m=shorter.plan.rows.length
    need(!shorter.proof.failed&&m>=1&&m<=n,'候选判断列须构成推导，且长度不得超过原推导。')
    need(matchingLast(upper.plan,shorter.plan,tick),'两份推导的演算、末表或末判断不同。')
    stage='negative'
    const neg=c.negative
    need(fields(neg,['terms','goals','layers'])&&Array.isArray(neg.terms)&&
         Array.isArray(neg.goals)&&Array.isArray(neg.layers),'否定证书的三个字典或层列字段有误。')
    const e=neg.layers.length-1
    need(e>=0&&e<=B&&e<m,'否定证书的层数与上界或已给推导冲突。')
    checkExclusion(upper.plan,neg,e,tick,c.format===JUDGMENT_MINIMUM)
    stage='status'
    const status=e===m-1?'minimum':e===B?'excluded':'partial'
    need(c.status===status,'证书声明的状态与已经核实的两个界不符。')
    const within=m<=B?true:e===B?false:'unknown'
    return {ok:true,status,bound:B,length:m,excludedThrough:e,within,certificate:c}
  }catch(error){return fail(error,stage)}
}
