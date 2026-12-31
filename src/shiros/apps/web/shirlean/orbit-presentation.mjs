// Untrusted construction for SM114a.99–104. The verifier independently
// reconstructs the ordered presentation and checks the replacement proof.
import {fragment,Issue} from "./core.mjs"
import {attempt,budget,check,Fault,keys,nat,snapshot,ORBIT_DEFAULT_WORK,ORBIT_MAX_WORK} from "./orbit-data.mjs"
import {solveOrbitInput} from "./orbit-input.mjs"
import {verifyOrbitPresentation} from "./orbit-presentation-verify.mjs"
export {ORBIT_DEFAULT_WORK as ORBIT_PRESENTATION_DEFAULT_WORK,ORBIT_MAX_WORK as ORBIT_PRESENTATION_MAX_WORK} from "./orbit-data.mjs"

const format="shirlean.orbit-presentation/1"
function bound(ok,why) { if(!ok) throw new Fault("exhausted",why) }
const inside=(i,n)=>nat(i)&&i<n

// Literal syntax is shared, with no eager expansion into printed strings.
// A zero-axis operation is eliminated only after its two arguments agree.
function syntax(tick) {
  const cache=new Map()
  let remaining=null
  function intern(op,a,b,k,name) {
    tick()
    if(remaining!==null) bound(--remaining>=0,"单次编表的取面及降轴运算过多")
    const key=op==="name"?"N/"+name:op+"/"+a.id+"/"+(b?.id??"")+"/"+k
    const old=cache.get(key)
    if(old!==undefined)return old
    bound(cache.size<200000,"有限呈示的项节点过多")
    const depth=1+Math.max(a?.depth??0,b?.depth??0)
    const node={id:cache.size,op,a,b,k,name,depth}
    cache.set(key,node)
    return node
  }
  const pool={
    budget:{spend:tick},
    name:n=>intern("name",null,null,0,n),
    unary:(op,a)=>intern(op,a,null,0),
    product:(a,k,b)=>intern("M",a,b,k)
  }
  function compile(scope,x,y) {
    // Count repeated equations even when both sides are already interned.
    tick(scope.names.size+scope.equations.length+1)
    remaining=500000
    try { return fragment(scope,x,y) }
    catch(e) {
      if(e instanceof Issue&&e.code==="limit")throw new Fault("exhausted",e.message)
      throw e
    } finally { remaining=null }
  }
  return {pool,compile}
}

// A union returns the surviving and displaced class representatives.
// The externally visible class numbers are assigned only after saturation.
class Partition {
  constructor(n) {
    this.rep=Int32Array.from({length:n},(_,i)=>i)
    this.size=new Int32Array(n).fill(1)
  }
  find(x) {
    const r=this.rep
    while(r[x]!==x)x=r[x]=r[r[x]]
    return x
  }
  join(a,b) {
    a=this.find(a);b=this.find(b)
    if(a===b)return
    if(this.size[b]>this.size[a])[a,b]=[b,a]
    this.rep[b]=a
    this.size[a]+=this.size[b]
    return [a,b]
  }
  dense() {
    const index=new Map(),ids=[]
    for(let i=0;i<this.rep.length;i++) {
      const r=this.find(i)
      if(!index.has(r))index.set(r,index.size)
      ids.push(index.get(r))
    }
    return ids
  }
}

// 1.1.264. Each parallel class remembers one face record. Each congruence
// class keeps the operations that use it. When a representative disappears
// only its own uses need to be reindexed. No class ever splits.
function close(f,tick) {
  const n=f.D.length,E=new Partition(n),P=new Partition(n)
  const faces=Array(n),uses=Array.from({length:n},()=>new Set())
  const signatures=new Map(),todo=[],raw=[]
  const queue=(x,y)=>{if(E.find(x)!==E.find(y))todo.push([x,y])}
  function attach(i,pair) {
    if(faces[i]===undefined)faces[i]=pair
    else {
      queue(faces[i][0],pair[0])
      queue(faces[i][1],pair[1])
    }
  }
  function parallel(x,y) {
    const move=P.join(x,y)
    if(move&&faces[move[1]]!==undefined)attach(move[0],faces[move[1]])
  }
  function reindex(row) {
    tick()
    const [op,x,y,z]=row,out=op==="I"?y:z
    const key=op==="I"?"I/"+E.find(x):op+"/"+E.find(x)+"/"+E.find(y)
    if(signatures.has(key))queue(signatures.get(key),out)
    else signatures.set(key,out)
  }
  const seen=new Set()
  function record(row) {
    // The result of a literal J or M record is exactly its syntax node.
    // Lowering several products can produce the same node repeatedly.
    const out=row.at(-1)
    if(seen.has(out))return
    seen.add(out)
    raw.push(row)
    uses[row[1]].add(row)
    if(row[0]!=="I")uses[row[2]].add(row)
    reindex(row)
  }
  tick(n+f.H.length+f.G.length+f.B.length+f.J.length+f.M.length)
  for(const [x,y] of f.H)queue(x,y)
  for(const [x,y] of f.G)queue(x,y)
  for(const [x,a,b] of f.B) {
    attach(P.find(x),[a,b])
    parallel(a,b)
  }
  for(const [x,z] of f.J)record(["I",x,z])
  for(const r of f.M)record(r)
  while(todo.length) {
    tick()
    const [x,y]=todo.pop(),move=E.join(x,y)
    if(!move)continue
    parallel(x,y)
    const [keep,lose]=move
    for(const row of uses[lose]) {
      uses[keep].add(row)
      reindex(row)
    }
    uses[lose].clear()
  }
  return {E,P,raw}
}

function quotient(f,tick) {
  const closed=close(f,tick),E=closed.E.dense(),P=closed.P.dense()
  const n=1+Math.max(...E)
  const ops=[],seen=new Set()
  for(const row of closed.raw) {
    tick()
    const projected=row.map((part,i)=>i?E[part]:part)
    const key=projected.join("/")
    if(!seen.has(key)) {seen.add(key);ops.push(projected)}
  }
  return {E,P,n,ops,names:f.N.map(([,i])=>E[i])}
}


// 1.1.269. An equation is inserted only after *both* sides have formed.
// A term first reached from a let must pass its guard in that prefix.
// Reusing it later is sound by monotonicity of declarations.
function presentation(t,label,replaceOnly,tick) {
  let location
  function at(field,index,subindex) {
    location={table:label,field,index}
    if(subindex!==undefined)location.subindex=subindex
  }
  try {
    keys(t,["names","terms","declarations","root"])
    const {names,terms,declarations,root}=t
    for(const field of ["names","terms","declarations"]) {
      at(field,0)
      check(Array.isArray(t[field]),field+" 须为数组")
    }
    at("names",0)
    check(names.length>0,"有限呈示至少有一个名字")
    const distinct=new Set()
    for(const [i,name] of names.entries()) {
      at("names",i);tick()
      check(typeof name==="string"&&name.length>0&&!distinct.has(name),"呈示名字须为互异的非空字符串")
      bound(name.length<=96,"呈示名字过长")
      distinct.add(name)
    }
    const depths=[]
    for(const [i,r] of terms.entries()) {
      at("terms",i);tick()
      check(Array.isArray(r),"项记录格式错误")
      function earlier(p) {
        at("terms",i,p)
        check(inside(r[p],i),"子项只能引用严格在先的项")
        return depths[r[p]]
      }
      let depth
      if(r[0]==="name") {
        check(r.length===2,"名字项应给出一个表内下标")
        at("terms",i,1)
        check(inside(r[1],names.length),"名字下标越界")
        depth=1
      } else if(["s","t","I"].includes(r[0])) {
        check(r.length===2,"一元运算的输入数不符")
        depth=1+earlier(1)
      } else {
        check(r[0]==="compose"&&r.length===4,"复合项需要轴号和两个输入")
        at("terms",i,1)
        check(nat(r[1]),"复合轴号应为非负安全整数")
        bound(r[1]<=8192,"复合轴号超出展开限制")
        depth=1+Math.max(earlier(2),earlier(3))
      }
      at("terms",i,0)
      bound(depth<=512,"原式超过项深度限制")
      depths.push(depth)
    }
    const {pool,compile}=syntax(tick)
    const scope={names:new Map(),equations:[],pool},values=Array(terms.length)
    function product(y,k,x) {
      bound(k+Math.max(y.depth,x.depth)<=1500,"接合端项过深")
      let a=y,b=x
      for(let i=0;i<k;i++) {a=pool.unary("s",a);b=pool.unary("t",b)}
      if(a!==b) {
        const f=compile(scope,a,b),{E}=close(f,tick)
        check(E.find(f.left)===E.find(f.right),k===0?"零轴的两输入在此前的呈示中不同余":"此前的呈示不能推出复合两输入的同重源靶同余")
      }
      return k===0?x:pool.product(y,k,x)
    }
    function formed(index) {
      const stack=[index]
      while(stack.length) {
        tick()
        const i=stack.at(-1)
        if(values[i]!==undefined){stack.pop();continue}
        const [op,a,b,c]=terms[i]
        at("terms",i,0)
        if(op==="name") {
          at("terms",i,1)
          check(a<scope.names.size,"此名字在当前前缀中尚未声明")
          values[i]=scope.names.get(names[a])
        } else if(op==="compose") {
          if(!values[b]) {stack.push(b);continue}
          if(!values[c]) {stack.push(c);continue}
          values[i]=product(values[b],a,values[c])
        } else {
          if(!values[a]) {stack.push(a);continue}
          values[i]=pool.unary(op,values[a])
        }
        stack.pop()
      }
      return values[index]
    }
    for(const [i,row] of declarations.entries()) {
      at("declarations",i);tick()
      check(Array.isArray(row),"声明记录格式错误")
      const [op,a,b]=row
      if(op==="name") {
        check(row.length===2,"声明名字只需一个下标")
        at("declarations",i,1)
        check(inside(a,names.length)&&a===scope.names.size,"名字必须按次序逐个声明且只能声明一次")
        scope.names.set(names[a],pool.name(names[a]))
      } else {
        check((op==="let"&&row.length===2)||(op==="eq"&&row.length===3),"需要名字、子项或等式声明")
        for(let p=1;p<row.length;p++) {
          at("declarations",i,p)
          check(inside(row[p],terms.length),"声明中的项下标越界")
        }
        const lhs=formed(a)
        if(op==="eq") {
          const rhs=formed(b)
          scope.equations.push({a:lhs,b:rhs,line:i})
        }
      }
    }
    at("names",scope.names.size)
    check(scope.names.size===names.length,"存在未声明的名字")
    at("root",inside(root,terms.length)?root:0)
    if(replaceOnly)check(root===null,"完整替换判定不取根项")
    else {
      check(inside(root,terms.length),"需要合法的根项下标")
      formed(root)
    }
    for(let i=0;i<values.length;i++) {
      if(values[i]===undefined) {
        at("terms",i)
        check(false,"该项不在任何声明或根项中")
      }
    }
    location=undefined
    // SM114a.99 excludes the query root and auxiliary lets. Choosing the
    // first declared name twice cannot introduce any new literal nodes.
    const first=scope.names.get(names[0])
    return quotient(compile(scope,first,first),tick)
  } catch(e) {
    if(e instanceof Fault&&location)e.location=location
    throw e
  }
}


// Follow the partial function J from every unvisited vertex. A repetition
// within this walk identifies its periodic suffix. Old walks have no open
// vertices, so reaching an earlier component cannot add a spurious cycle.
function periodic(n,ops,tick) {
  const next=new Int32Array(n).fill(-1),state=new Uint8Array(n),W=[]
  tick(n+ops.length)
  for(const row of ops)if(row[0]==="I")next[row[1]]=row[2]
  for(let start=0;start<n;start++)if(!state[start]) {
    const walk=[]
    let x=start
    while(x>=0&&!state[x]) {
      tick()
      state[x]=1
      walk.push(x)
      x=next[x]
    }
    let mark=2
    for(const v of walk) {
      if(v===x)mark=3
      state[v]=mark
    }
  }
  for(let x=0;x<n;x++)if(state[x]===3)W.push(x)
  return W
}

// SM114a.103. Inflow, zero or multiple producers, and nontrivial or
// one-vertex cycles all refute complete replacement, not a root judgment.
function decide(n,ops,W,tick) {
  const inside=new Set(W),producer=Array(n),outside=[]
  const inputs=row=>row.slice(1,-1)
  tick(n+ops.length+1)
  let multiple
  for(const row of ops) {
    const v=row.at(-1)
    if(inside.has(v)) {
      if(inputs(row).some(x=>!inside.has(x)))return {proof:{kind:"inflow",record:row}}
    } else if(producer[v])multiple??=[producer[v],row]
    else producer[v]=row
  }
  if(multiple)return {proof:{kind:"multiple",records:multiple}}
  for(let v=0;v<n;v++)if(!inside.has(v)) {
    if(!producer[v])return {proof:{kind:"missing",vertex:v}}
    outside.push(v)
  }
  const uses=Array.from({length:n},()=>[]),need=new Int32Array(n),order=[]
  for(const v of outside) {
    for(const x of inputs(producer[v]))if(!inside.has(x)) {
      need[v]++
      uses[x].push(v)
    }
    if(need[v]===0)order.push(v)
  }
  for(let i=0;i<order.length;i++) {
    tick(1+uses[order[i]].length)
    for(const v of uses[order[i]])if(--need[v]===0)order.push(v)
  }
  if(order.length<outside.length) {
    // Every remaining vertex has an edge to another remaining vertex.
    // Omit the walk before the first repetition, and the repeated endpoint.
    const seen=new Map(),walk=[]
    let v=outside.find(x=>need[x]>0)
    while(!seen.has(v)) {
      tick()
      seen.set(v,walk.length)
      walk.push(v)
      v=inputs(producer[v]).find(x=>need[x]>0)
    }
    return {proof:{kind:"cycle",path:walk.slice(seen.get(v))}}
  }
  return {proof:{kind:"replace",order},producer}
}

function translate(t,Q,W,{proof,producer},tick) {
  const {ops,n}=Q
  const ids=new Int32Array(n).fill(-1)
  const names=[],I=[],s=[],compositions=[],terms=[]
  tick(n+ops.length+t.terms.length+1)
  for(const [i,v] of W.entries()) {
    names.push("v"+v)
    ids[v]=i
    terms.push(["name",i])
  }
  for(const row of ops) {
    const out=ids[row.at(-1)]
    // A recorded square of periodic inputs can itself lie outside W.
    // Such an operation belongs only in the representative term graph.
    if(out<0)continue
    const [op,x,y]=row
    if(op==="I") { I[ids[x]]=out;s[out]=ids[x] }
    else compositions.push([op,ids[x],ids[y],out])
  }
  for(const v of proof.order) {
    const [op,y,x]=producer[v]
    ids[v]=terms.length
    terms.push(op==="I"?["I",ids[y]]:["compose",op,ids[y],ids[x]])
  }
  // Keep one row for every original term. Name occurrences copy h_v,
  // while all other references point into the translated original DAG.
  for(const [op,x,y,z] of t.terms) {
    if(op==="name")terms.push([...terms[ids[Q.names[x]]]])
    else if(op==="compose")terms.push([op,x,n+y,n+z])
    else terms.push([op,n+x])
  }
  if(t.root!==t.terms.length-1)terms.push([...terms[n+t.root]])
  return {names,s,t:[...s],I,compositions,terms}
}

function request(input,options) {
  const opts=snapshot(options===undefined?{}:options,budget(32),16)
  check(opts&&typeof opts==="object"&&!Array.isArray(opts),"选项格式不符")
  const specified=Object.hasOwn(opts,"work")
  keys(opts,specified?["work"]:[])
  const work=specified?opts.work:ORBIT_DEFAULT_WORK
  check(nat(work)&&work<=ORBIT_MAX_WORK,"工作预算超出范围")
  const tick=budget(work),question=snapshot(input,tick,200000)
  check(question&&typeof question.mode==="string","缺少查询类别")
  const {mode}=question,compare=mode==="full"||mode==="ordinary"
  if(!compare&&!["replace","minimum","member"].includes(mode))
    throw new Fault("unsupported","不支持此类有限呈示查询")
  keys(question,compare?["mode","A","B"]:mode==="member"?["mode","A","prefix","block","step"]:["mode","A"])
  if(mode==="member") {
    const {prefix,block,step}=question
    check(Array.isArray(prefix)&&Array.isArray(block)&&block.length>0,"前段须为数组，周期块须为非空数组")
    check(nat(step),"步长须为非负整数")
    for(const part of [prefix,block])for(const k of part) {
      tick()
      check(nat(k)&&k>0,"轴列每项必须为正整数")
    }
  }
  return {work,tick,question,compare}
}

export function solveOrbitPresentation(input,options) {
  return attempt(()=>{
    const {work,tick,question,compare}=request(input,options)
    const replaceOnly=question.mode==="replace",replacements={},compiled={...question}
    let allowed=true
    // Validate both sides and both roots even if the first side is blocked.
    for(const label of compare?["A","B"]:["A"]) {
      const t=question[label],Q=presentation(t,label,replaceOnly,tick)
      const {E,P,n,ops}=Q,W=periodic(n,ops,tick)
      const result=decide(n,ops,W,tick)
      replacements[label]={E,P,W,proof:result.proof}
      if(result.proof.kind!=="replace")allowed=false
      else if(!replaceOnly)compiled[label]=translate(t,Q,W,result,tick)
    }
    const certificate={format,question,work,replacements,input:null}
    if(allowed&&!replaceOnly) {
      const r=solveOrbitInput(compiled,{work})
      if(!r.ok)return r.status==="exhausted"?r:
        {ok:false,status:"error",reason:"完整替换所得的根项未通过有限表检查"}
      certificate.input=r.certificate
    }
    const checked=verifyOrbitPresentation(input,certificate,options)
    if(!checked.ok)return checked.status==="exhausted"?checked:
      {ok:false,status:"error",reason:"有限呈示证书未通过独立核验"}
    return {...checked,status:checked.answer??"blocked",certificate}
  })
}

