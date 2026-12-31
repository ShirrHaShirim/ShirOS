// Finite ground records and the free extension. No imports or global mutable state.
export function check(ok, message = "数据格式不符") {
  if (!ok) throw new Fault("invalid", message)
}
export class Fault extends Error {
  constructor(status, reason) { super(reason); this.status = status }
}
export function budget(n = 2_000_000) {
  check(Number.isSafeInteger(n) && n >= 0, "预算格式不符")
  return (cost = 1) => {
    if ((n -= cost) < 0) throw new Fault("exhausted", "工作预算已耗尽")
  }
}
export const same = (a,b) => JSON.stringify(a) === JSON.stringify(b)
export const keys = (x, ks) => check(x && typeof x==="object" && !Array.isArray(x) &&
  same(Object.keys(x).sort(), [...ks].sort()), "字段不符")
export const nat = x => Number.isSafeInteger(x) && x >= 0
const unary = op => ["s","t","I"].includes(op)
export function shape(op, n) {
  check(unary(op) ? n===1 : nat(op) && op>=1 && n===2, "运算符或元数错误")
}
export function walk(t, names, act, tick) {
  tick()
  if (typeof t === "string") {
    check(names.has(t), "名字尚未声明")
    return names.get(t)
  }
  check(Array.isArray(t), "表达式格式不符")
  check(t.length===2 || t.length===3,"运算元数不符")
  const [op,...children] = t
  shape(op, children.length)
  return act(op, ...children.map(u => walk(u,names,act,tick)))
}
class DSU {
  constructor(n) { this.id = Array.from({length:n},(_,i)=>i); this.size=n }
  at(i) { while (i!==this.id[i]) { this.id[i] = this.id[this.id[i]]; i=this.id[i] } return i }
  join(a,b) {
    a=this.at(a); b=this.at(b)
    if (a!==b) { this.id[Math.max(a,b)]=Math.min(a,b); this.size-- }
  }
}
const tag = (k,a,b) => [k,a,b].join("/")
export function records(names, eqs, tick) {
  const vertices = new Map(), faces=[], ops=[], pairs=[], ids=new Map()
  function node(k,a,b) {
    tick()
    const key = tag(k,a,b)
    if (!vertices.has(key)) {
      if(vertices.size>=150000) throw new Fault("exhausted","顶点数超过限制")
      vertices.set(key, vertices.size)
    }
    return vertices.get(key)
  }
  names.forEach((name,i) => ids.set(name, node("name",i)))
  const done = new Set()
  const action = (k,a,b) => {
    const z=node(k,a,b)
    if (done.has(z)) return z
    if (typeof k==="number" && k>8192) throw new Fault("exhausted","轴号展开或记录规模超过限制")
    // Each binary step adds two operations and six face records.
    const count=typeof k==="number" ? 8*k : k==="I" ? 2 : 1
    if (faces.length+ops.length+count>300000) throw new Fault("exhausted","运算记录数超过限制")
    done.add(z)
    if (k==="s" || k==="t") faces.push([a,node("s",a),node("t",a)])
    else if (k==="I") { faces.push([z,a,a]); ops.push([k,z,a]) }
    else {
      tick(k)
      let ly=a, ry=a, lx=b, rx=b, left=z, right=z
      for (let j=k;j>=1;j--) {
        ops.push([j,left,ly,lx],[j,right,ry,rx])
        const Y=node("s",ly), T=node("t",ry), X=node("s",lx), U=node("t",rx)
        faces.push([ly,Y,T],[ry,Y,T],[lx,X,U],[rx,X,U])
        const S=j===1 ? X : node(j-1,Y,X), D=j===1 ? T : node(j-1,T,U)
        faces.push([left,S,D],[right,S,D])
        if (j===1) pairs.push([Y,U])
        ly=Y; ry=T; lx=X; rx=U; left=S; right=D
      }
    }
    return z
  }
  for (const eq of eqs) pairs.push(eq.map(t=>walk(t,ids,action,tick)))
  const n=vertices.size, P=new DSU(n), R=new DSU(n)
  for (const [a,b] of pairs) P.join(a,b)
  for (const [,a,b] of faces) R.join(a,b)
  while (true) {
    tick(n+faces.length+ops.length+1)
    const before=P.size+R.size, D=new Map(), O=new Map()
    for (let i=0;i<n;i++) R.join(i,P.at(i))
    for (const [i,a,b] of faces) {
      const j=R.at(i)
      if (D.has(j)) { const [u,v]=D.get(j); P.join(a,u); P.join(b,v) }
      else D.set(j,[a,b])
    }
    // Inputs may merge mid-scan. A new merge forces another full scan.
    for (const [k,z,...args] of ops) {
      const sig=tag(k,...args.map(a=>P.at(a)))
      if (O.has(sig)) P.join(z,O.get(sig))
      else O.set(sig,z)
    }
    if (before===P.size+R.size) break
  }
  const qs=new Map(), groups=[], members=new Map(), D=new Map(), O=new Map(), rules=[]
  for (let i=0;i<n;i++) if (P.at(i)===i) {
    const g=R.at(i), id=groups.length
    qs.set(i,id); groups.push(g)
    if (!members.has(g)) members.set(g,[])
    members.get(g).push(id)
  }
  const q=i=>qs.get(P.at(i))
  for (const [i,a,b] of faces) D.set(R.at(i),[q(a),q(b)])
  for (const [k,z,...args] of ops) {
    const inputs=args.map(q), sig=tag(k,...inputs)
    if (!O.has(sig)) rules.push([k,q(z),...inputs])
    O.set(sig,q(z))
  }
  return {ids:new Map([...ids].map(([k,v])=>[k,q(v)])), groups,members,D,O,rules, n, b:groups.length}
}
export function model(table,tick) {
  const {groups,D,O,b}=table, intern=new Map(O), nodes=Array(b).fill(null), memo=[new Map(),new Map()]
  function make(k,...args) {
    const key=tag(k,...args)
    if (!intern.has(key)) { tick(); if(nodes.length>=200000) throw new Fault("exhausted","正规式节点数超过限制"); intern.set(key,nodes.length); nodes.push([k,...args]) }
    return intern.get(key)
  }
  function fresh(g,j,d) {return make("f"+d,g,j)}
  function face(x,d) {
    tick()
    if (x<b) { const g=groups[x]; return D.has(g) ? D.get(g)[d] : fresh(g,1,d) }
    if (memo[d].has(x)) return memo[d].get(x)
    const [k,a,c]=nodes[x]
    const value= k==="I" ? a : typeof k==="string" ? fresh(a,c+1,d) :
      k===1 ? face(d===0 ? c : a,d) : make(k-1,face(a,d),face(c,d))
    memo[d].set(x,value)
    return value
  }
  function axis(k,a,c) {
    if(k>8192) throw new Fault("exhausted","轴号展开超过限制")
    let y=a,x=c
    for (let i=0;i<k;i++) { y=face(y,0); x=face(x,1) }
    return y===x ? make(k,a,c) : undefined
  }
  const action=(k,a,c) => {
    if(k==="s" || k==="t") return face(a,+(k==="t"))
    if(k==="I") return make("I",a)
    const z=axis(k,a,c)
    check(z!==undefined,"当前前缀无法推出复合的接合条件")
    return z
  }
  return {face, fresh, axis, action, nodes, evaluate:(t,env=table.ids)=>walk(t,env,action,tick)}
}
function compile(t,tick,table) {
  keys(t,["names","eqs"])
  const {names,eqs}=t
  check(Array.isArray(names) && Array.isArray(eqs),"呈示格式不符")
  tick(names.length+eqs.length)
  const env=new Map()
  let M=0, firstBinary, firstHigher
  const prior=[]
  let field="names", index=0
  try {
    for(const a of names) {
      check(typeof a==="string" && a.length>0 && !env.has(a),"名字必须是非空字符串且不能重复")
      env.set(a,0)
      index++
    }
    field="eqs"; index=0
    for (const eq of eqs) {
      check(Array.isArray(eq) && eq.length===2,"同余声明需要两端")
      let binary=false
      for (const term of eq) walk(term,env,k=>{
        if(typeof k==="number") {
          binary=true
          firstBinary??=index
          if(k>1) firstHigher??=index
          M=Math.max(M,k)
        }
        return 0
      },tick)
      if(binary) {
        const prefix=model(records(names,prior,tick),tick)
        for (const term of eq) prefix.evaluate(term)
      }
      prior.push(eq); index++
    }
  } catch(e) {
    if(table && e instanceof Fault) e.location={table,field,index}
    throw e
  }
  return {...records(names,eqs,tick),M,raw:t,firstBinary,firstHigher}
}
function outside(reason,table,index) {
  const error=new Fault("unsupported",reason)
  if(table) error.location={table,field:"eqs",index}
  throw error
}
export function prepare(p,tick) {
  keys(p,["X","Y","mode","limit"])
  const X=compile(p.X,tick,"X"), Y=compile(p.Y,tick,"Y")
  check(p.limit===null || nat(p.limit),"代表限度须为非负安全整数或 null")
  check(["unary","first"].includes(p.mode),"问题模式无效")
  if (p.mode==="unary" && Y.M>0) outside("一元目标的条件中不能出现复合","Y",Y.firstBinary)
  if (p.mode==="first" && ![0,1].includes(p.limit)) outside("任意目标仅支持代表限度 0 或 1")
  const r=Math.min(p.limit??Infinity,X.M+1)
  return {X,Y,r,tick,mode:p.mode}
}
export function accessible({X,r,tick}) {
  const C=new Map()
  for (const [a,x] of X.ids) if (!C.has(x)) C.set(x,a)
  while (true) {
    const old=C.size
    tick(old+X.rules.length+1)
    for(const [x,t] of C) X.D.get(X.groups[x])?.forEach((v,d)=>{
      if(!C.has(v)) C.set(v,[d?"t":"s",t])
    })
    for(const [k,z,...args] of X.rules)
      if((k==="I" || k<=r) && !C.has(z) && args.every(x=>C.has(x))) C.set(z,[k,...args.map(x=>C.get(x))])
    if (old===C.size) return C
  }
}
export function pack({Y,tick},env) {
  const rows=[], ids=new Map()
  function emit(t) {
    tick()
    if(ids.has(t)) return ids.get(t)
    const row=typeof t==="string" ? t : [t[0],...t.slice(1).map(emit)]
    ids.set(t,rows.length); rows.push(row)
    return ids.get(t)
  }
  const roots=[...Y.ids.values()].map(i=>emit(env.get(i)))
  return {rows,roots}
}
export function validate({X,Y,r,tick},proof,heightBound) {
  keys(proof,["rows","roots"])
  const {rows,roots}=proof
  check(Array.isArray(rows) && Array.isArray(roots) && roots.length===Y.ids.size,"代换根数或共享图格式错误")
  const N=model(X,tick), values=[], heights=[], env=new Map(), used=new Set()
  const total=i=>check(nat(i) && i<values.length,"共享图引用了无效或未生成的行号")
  for (const row of rows) {
    tick()
    if(typeof row==="string") { check(X.ids.has(row),"证书使用了未声明的源名"); values.push(X.ids.get(row)); heights.push(0); continue }
    check(Array.isArray(row),"共享图节点错误")
    check(row.length===2 || row.length===3,"证书节点元数不符")
    const [k,...indices]=row
    shape(k,indices.length); check(typeof k!=="number"||k<=r,"名字像超出允许轴号")
    indices.forEach(total)
    values.push(N.action(k,...indices.map(i=>values[i])))
    heights.push(1+Math.max(...indices.map(i=>heights[i])))
  }
  roots.forEach(total)
  if(heightBound!==undefined) {
    const limit=BigInt(heightBound)
    for(const root of roots) check(BigInt(heights[root])<=limit,"代表高度超出已声明界")
  }
  let j=0
  for(const a of Y.ids.keys()) { const root=roots[j++]; used.add(root); env.set(a,values[root]) }
  for (let i=rows.length-1;i>=0;i--) {
    check(used.has(i),"存在未使用的节点")
    if (Array.isArray(rows[i])) for (const x of rows[i].slice(1)) used.add(x)
  }
  for(const [a,b] of Y.raw.eqs) check(N.evaluate(a,env)===N.evaluate(b,env),"代入后目标同余不成立")
}

// Product/exponent criterion. The order is given by the first name of a component.
export function exponentParts(p,tick,ctx) {
  const first=p.mode==="exponent-first"
  check(p.limit===null,"指数问题不能另设代表限度")
  
  const {X,Y}=ctx
  if(first && X.M>1) outside("第一轴范畴的源表出现高轴","X",X.firstHigher)
  if(first && Y.M>1) outside("第一轴范畴的目标表出现高轴","Y",Y.firstHigher)
  const names=Y.raw.names, ids=new Map(names.map((a,i)=>[a,i])), d=new DSU(names.length), heads=[]
  for(const eq of Y.raw.eqs) {
    let h
    const merge=(k,a,b)=>{if(b!==undefined) d.join(a,b); return a}
    for(const t of eq) {
      const x=walk(t,ids,merge,tick)
      if(h===undefined) h=x
      else d.join(h,x)
    }
    heads.push(h)
  }
  const parts=new Map()
  names.forEach((a,i)=>{
    const h=d.at(i)
    if(!parts.has(h)) parts.set(h,{names:[],eqs:[]})
    parts.get(h).names.push(a)
  })
  heads.forEach((h,i)=>parts.get(d.at(h)).eqs.push(Y.raw.eqs[i]))
  return [...parts.values()].map(t=>({...ctx,Y:compile(t,tick)}))
}
export const isExp=p=>["exponent-first","exponent-unary"].includes(p?.mode)
