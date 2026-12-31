import {model,accessible,Fault} from "./finite-axis-data.mjs"

// Each partial assignment uses old leaf IDs, new leaf IDs, or -1,-2,... for
// distinct nonleaf values in order of first occurrence. Only equalities matter.
export function firstContext(ctx) {
  const {X,Y,r,tick}=ctx, N=model(X,tick), C=accessible(ctx), terms=new Map(C)
  if (X.b+2*(X.members.size-X.D.size)*Y.b>120000) throw new Fault("exhausted","候选叶数超过限制")
  const leaves=[...X.groups.keys()], arcs=new Map(), rev=new Map()
  for(const g of X.members.keys()) if(!X.D.has(g)) {
    const x=X.members.get(g).find(v=>C.has(v))
    let prev=C.get(x)
    for(let h=1;h<=Y.b;h++) {
      const a=N.fresh(g,h,0), b=N.fresh(g,h,1)
      leaves.push(a,b)
      if (x!==undefined) {
        arcs.set(a+"/"+b,prev)
        terms.set(a,["s",prev]); terms.set(b,["t",prev])
        prev=terms.get(a)
      }
    }
  }
  for(const [v,t] of C) {
    const pair=X.D.get(X.groups[v]); if (!pair) continue
    const [a,b]=pair
    if(!rev.has(a)) rev.set(a,[])
    rev.get(a).push([b,t])
  }
  let pathNodes=0
  function compose(ts,lo,hi) {
    if(++pathNodes>600000) throw new Fault("exhausted","路径见证规模超过限制")
    tick()
    if (hi===lo+1) return ts[lo]
    const mid=Math.floor((lo+hi)/2)
    return [1,compose(ts,mid,hi),compose(ts,lo,mid)]
  }
  for(const start of C.keys()) {
    const prev=new Map([[start,null]]), queue=[start]
    for(const u of queue) for(const [v,t] of rev.get(u)??[]) {
      tick()
      if(prev.has(v)) continue
      prev.set(v,[u,t])
      if(r) queue.push(v)
      if (arcs.size>=120000) throw new Fault("exhausted","面路径数超过限制")
      const path=[]
      for (let h=v;h!==start;h=prev.get(h)[0]) { tick(); path.push(prev.get(h)[1]) }
      arcs.set(start+"/"+v,compose(path.reverse(),0,path.length))
    }
  }
  const names=new Set(Y.ids.values()), faces=[], order=[...Y.groups.keys()], score=order.map(()=>0)
  for (const i of order) {
    const pair=Y.D.get(Y.groups[i]); if (pair) faces.push([i,...pair])
  }
  for (const row of [...faces,...Y.rules.map(t=>t.slice(1))]) for (const i of row) score[i]++
  order.sort((i,j)=>Number(names.has(j))-Number(names.has(i)) || score[j]-score[i] || i-j)
  return {X,Y,r,tick,N,names,order,faces,terms,arcs,leaves}
}
export function* choices({leaves,tick},prefix) {
  yield* leaves
  let m=0
  for (const t of prefix) {tick(); m=Math.min(m,t)}
  for(let h=-1;h>=m-1;h--) yield h
}
export function inspect(F,prefix) {
  const {X,Y,r,tick,N,names,order,faces,terms,arcs}=F
  tick(prefix.length+faces.length+Y.rules.length+1)
  const q=new Map(prefix.map((v,i)=>[order[i],v]))
  const deps=new Map(), outputs=new Map(), given=new Map(), req=new Set()
  const sig=new Map(), result=new Map()
  for (const [i,v] of q) {
    if (v<0) deps.set(v,new Set())
    if (names.has(i)) req.add(v)
  }
  for (const [i,a,b] of faces) if (q.has(i)) {
    const v=q.get(i), endpoints=[q.get(a),q.get(b)]
    if(v>=0) {
      if (endpoints.some((x,d)=> x!==undefined && N.face(v,d)!==x)) return "face"
    } else {
      if(!given.has(v)) given.set(v,[])
      const current=given.get(v)
      for (let d=0;d<2;d++) {
        const x=endpoints[d]
        if (x===undefined) continue
        if (current[d]!==undefined && current[d]!==x) return "faces"
        current[d]=x
        if(x<0) deps.get(v).add(x)
      }
    }
  }
  for (const [k,z,...args] of Y.rules) if (q.has(z)) {
    const v=q.get(z), inputs=args.map(i=>q.get(i))
    if(v>=0) {
      if(v>=X.b || inputs.some(i=>i<0 || i>=X.b)) return "leaf"
    } else {
      for(const x of inputs) if(x<0) deps.get(v).add(x)
    }
    if(inputs.includes(undefined)) continue
    const key=[k,inputs[0],inputs[1]].join("/")
    const actual=X.O.get(key)
    if (actual!==undefined || v>=0) {
      if (v!==actual) return "operation"
    } else {
      if (sig.has(v) && sig.get(v)!==key) return "root"
      if (result.has(key) && result.get(key)!==v) return "function"
      sig.set(v,key); result.set(key,v); outputs.set(v,[k,...inputs])
    }
  }
  const sorted=[]
  while (deps.size) {
    tick(deps.size)
    const v=[...deps].find(([,s])=>s.size===0)?.[0]
    if(v===undefined) return "descent"
    sorted.push(v); deps.delete(v)
    for(const s of deps.values()) s.delete(v)
  }
  const full=prefix.length===order.length
  for(let i=sorted.length-1;i>=0;i--) {
    const v=sorted[i]
    if(full && !outputs.has(v)) req.add(v)
    if(!req.has(v)) continue
    if(outputs.has(v)) {
      const [k,...args]=outputs.get(v)
      if(k!=="I" && k>r) return "limit"
      for(const x of args) req.add(x)
    }
    for(const x of given.get(v)??[]) if(x!==undefined) req.add(x)
  }
  for(const v of req) if (v>=0 && !terms.has(v)) return "access"
  if(!full) return null
  for(const v of sorted) if(!outputs.has(v) && given.has(v)) {
    const [a,b]=given.get(v)
    if(a!==b && !arcs.has(a+"/"+b)) return "path"
  }
  return {sorted,req,q,outputs,given}
}
export function buildFirst(F,plan) {
  const {sorted,req,q,outputs,given}=plan
  const ts=new Map(F.terms)
  for (const v of sorted) if (req.has(v)) {
    if(outputs.has(v)) {
      const [k,...args]=outputs.get(v)
      ts.set(v,[k,...args.map(x=>ts.get(x))])
    } else if (!given.has(v)) ts.set(v,F.X.raw.names[0])
    else {
      const [a,b]=given.get(v)
      ts.set(v,a===b ? ["I",ts.get(a)] : F.arcs.get(a+"/"+b))
    }
  }
  return new Map([...F.names].map(i=>[i,ts.get(q.get(i))]))
}
