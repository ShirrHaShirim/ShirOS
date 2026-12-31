import {accessible} from "./finite-axis-data.mjs"

// Groups are connected by all face pairs, including those whose predecessor
// lies off the cycle. Thus the variables on a cycle have no free component.
export function unaryContext(ctx) {
  const {X,Y,r,tick}=ctx, C=accessible(ctx), letters=[...C.keys()]
  const succ=new Map(), cycles=[], seen=new Set(), lifts=new Map()
  for(const [g,[a]] of Y.D) succ.set(g,Y.groups[a])
  for(const [,v,u] of Y.rules) lifts.set(Y.groups[v],[v,u])
  for(const g of Y.members.keys()) {
    let h=g
    const path=[], loc=new Map()
    while (h!==undefined && !seen.has(h)) {
      tick(); seen.add(h); loc.set(h,path.length); path.push(h); h=succ.get(h)
    }
    if(loc.has(h)) cycles.push(path.slice(loc.get(h)))
  }
  const rules=X.rules.filter(([k,,a,b])=>typeof k==="number" && k<r && C.has(a)&&C.has(b))
  const labels=[...new Set(rules.map(([k])=>k))]
  const arcs=[]
  for(const [x,t] of C) {
    const pair=X.D.get(X.groups[x]); if(pair) arcs.push([...pair,t])
  }
  return {...ctx,C,letters,cycles,succ,lifts,rules,labels,arcs}
}
export function seed(U,cycle,x) {
  const {X,Y,tick,lifts}=U, fixed=new Map()
  function bind(i,v) {
    if(fixed.has(i) && fixed.get(i)!==v) return false
    fixed.set(i,v); return true
  }
  bind(Y.D.get(cycle[0])[0],x)
  for(let j=1;j<=cycle.length;j++) {
    tick()
    const g=cycle[j%cycle.length], [a,b]=Y.D.get(g), [old]=Y.D.get(cycle[j-1])
    const pair=X.D.get(X.groups[fixed.get(old)])
    if(!pair) return "fresh"
    if(!bind(a,pair[0]) || !bind(b,pair[1])) return "cycle"
    if(lifts.has(g)) {
      const [v,u]=lifts.get(g), z=X.O.get(["I",fixed.get(u),undefined].join("/"))
      if (z===undefined) return "lift"
      if(!bind(v,z)) return "collision"
    }
  }
  tick(fixed.size)
  for(const [i,v] of fixed) {
    const [a,b]=Y.D.get(Y.groups[i]), row=X.D.get(X.groups[v])
    if(!row || row[0]!==fixed.get(a) || row[1]!==fixed.get(b)) return "boundary"
  }
  // These scans recur for each seed, including seeds ruled out by an edge.
  tick(cycle.length+U.succ.size)
  const active=new Set(cycle), free=[]
  for (const g of cycle) {
    const members=Y.members.get(g)
    tick(members.length)
    for (const i of members) if (!fixed.has(i)) free.push(i)
  }
  const edges=[]
  for(const [h,g] of U.succ) if (active.has(g)) {
    const [a,b]=Y.D.get(h)
    if(a!==b) edges.push([a,b,h])
  }
  return {fixed,free,edges,index:new Map(free.map((i,j)=>[i,j]))}
}
export const code=(a,b)=>a+"/"+b
export function* closureRules(U,has) {
  const {letters,arcs,r,rules,tick}=U
  for (const a of letters) yield [a,a,"id"]
  for (const [a,b,t] of arcs) yield [a,b,"direct",t]
  if (r===0) return
  for (const a of letters) for(const b of letters) {
    tick()
    if (has(a,b)) for (const c of letters) {
      tick()
      if(has(b,c)) yield [a,c,"transitive",b]
    }
  }
  for(const [k,a,u,v] of rules) for(const [j,b,w,z] of rules) {
    tick()
    if(k===j && has(u,w) && has(v,z)) yield [a,b,"pair",k,u,w,v,z]
  }
}
// A state is [profiles,edges]. Each non-null profile is [incoming,outgoing].
// Edges record only the needed directions between free variables.
export function aligned(s) { return s[0].map(x=>x===null?0:1).join("") }
// The rightmost coordinate varies fastest. Reject an empty factor before
// touching any earlier product. Charge both the scan and each complete row.
export function* roots(U,left) {
  const profiles=left[0], n=profiles.length, {labels,letters,tick}=U
  tick(n+1)
  if (!labels.length && profiles.some(p=>p!==null)) return
  const pos=Array(n).fill(0)
  for (;;) {
    tick(n+1)
    const row=Array(n)
    for (let i=0;i<n;i++) {
      const j=pos[i]
      row[i]=profiles[i]===null ? (j===0 ? null : letters[j-1]) : labels[j]
    }
    yield row
    let i=n-1
    for (;i>=0;i--) {
      const size=profiles[i]===null ? letters.length+1 : labels.length
      if (++pos[i]<size) break
      pos[i]=0
    }
    if (i<0) return
  }
}
export function combine(U,P,has,left,right,root) {
  const {rules,letters,tick}=U, profiles=[], arcs=[]
  const [lp,le]=left, [rp,re]=right
  tick(P.edges.length+root.length+1)
  for (let i=0;i<root.length;i++) {
    const k=root[i]
    if(k===null) { profiles.push(null); continue }
    if(lp[i]===null) {
      tick(letters.length)
      profiles.push([letters.filter(a=>has(a,k)),letters.filter(b=>has(k,b))])
    } else {
      const incoming=new Set(),outgoing=new Set()
      for(const [j,c,a,b] of rules) {
        tick()
        if(k!==j) continue
        for (const x of letters) {
          tick()
          if(has(x,c) && lp[i][0].includes(a) && rp[i][0].includes(b)) incoming.add(x)
          if(has(c,x) && lp[i][1].includes(a) && rp[i][1].includes(b)) outgoing.add(x)
        }
      }
      profiles.push([[...incoming],[...outgoing]])
    }
  }
  for(let e=0;e<P.edges.length;e++) {
    const [a,b]=P.edges[e], i=P.index.get(a),j=P.index.get(b)
    if(!profiles[i] || !profiles[j]) continue
    const via=U.r===0 ? has(root[i],root[j]) : profiles[i][1].some(c=>profiles[j][0].includes(c))
    if(via || (root[i]===root[j] && lp[i] && lp[j] && le.includes(e) && re.includes(e))) arcs.push(e)
  }
  return [profiles,arcs]
}
export function accepts(P,has,[profiles,arcs]) {
  if (profiles.includes(null)) return false
  return P.edges.every(([a,b],e)=>{
    const x=P.fixed.get(a), y=P.fixed.get(b)
    if (x!==undefined && y!==undefined) return has(x,y)
    if (x!==undefined) return profiles[P.index.get(b)][0].includes(x)
    if (y!==undefined) return profiles[P.index.get(a)][1].includes(y)
    return arcs.includes(e)
  })
}
export function covers(upper,lower) {
  const contains=(a,b)=>b.every(x=>a.includes(x))
  return contains(upper[1],lower[1]) && lower[0].every((row,i)=>{
    const u=upper[0][i]
    return row===null ? u===null : u!==null && contains(u[0],row[0]) && contains(u[1],row[1])
  })
}
