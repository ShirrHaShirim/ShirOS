import test from "node:test"
import assert from "node:assert/strict"
import {solveOrbit,ORBIT_DEFAULT_WORK,ORBIT_MAX_WORK} from "../src/shiros/apps/web/shirlean/orbit.mjs"
import {verifyOrbit} from "../src/shiros/apps/web/shirlean/orbit-verify.mjs"

const cases=[
  {"id":"no-square","problem":{"mode":"minimum","A":{"rows":[[]],"phase":0,"rank":0}},"status":"no"},
  {"id":"gap","problem":{"mode":"minimum","A":{"rows":[[1],[2],[]],"phase":2,"rank":0}},"status":"yes","axis":"3"},
  {"id":"rank-wrap","problem":{"mode":"minimum","A":{"rows":[[1],[2],[]],"phase":1,"rank":2}},"status":"yes","axis":"5"},
  {"id":"derived-above-safe","problem":{"mode":"minimum","A":{"rows":[[1]],"phase":0,"rank":9007199254740991}},"status":"yes","axis":"9007199254740992"},
  {"id":"vacuous-full","problem":{"mode":"full","A":{"rows":[[]],"phase":0,"rank":0},"B":{"rows":[[1],[2],[]],"phase":2,"rank":0}},"status":"yes"},
  {"id":"sparse-full","problem":{"mode":"full","A":{"rows":[[1],[2],[]],"phase":2,"rank":0},"B":{"rows":[[]],"phase":0,"rank":0}},"status":"no"},
  {"id":"sparse-ordinary","problem":{"mode":"ordinary","A":{"rows":[[1],[2],[]],"phase":2,"rank":0},"B":{"rows":[[]],"phase":0,"rank":0}},"status":"yes"},
  {"id":"sparse-rhs","problem":{"mode":"ordinary","A":{"rows":[[1]],"phase":0,"rank":0},"B":{"rows":[[1],[2],[]],"phase":2,"rank":0}},"status":"no"},
  {"id":"rank-masked","problem":{"mode":"full","A":{"rows":[[1],[2],[]],"phase":2,"rank":0},"B":{"rows":[[1],[],[]],"phase":2,"rank":2}},"status":"yes"},
  {"id":"rank-different","problem":{"mode":"full","A":{"rows":[[1],[2],[]],"phase":2,"rank":0},"B":{"rows":[[1],[],[]],"phase":2,"rank":3}},"status":"no"},
  {"id":"aligned","problem":{"mode":"full","A":{"rows":[[1,2],[1],[1,2],[1]],"phase":1,"rank":0},"B":{"rows":[[1],[1,2],[1],[1,2],[1],[1,2]],"phase":0,"rank":0}},"status":"yes"},
  {"id":"aligned-ordinary","problem":{"mode":"ordinary","A":{"rows":[[1,2],[1],[1,2],[1]],"phase":1,"rank":0},"B":{"rows":[[1],[1,2],[1],[1,2],[1],[1,2]],"phase":0,"rank":0}},"status":"yes"},
  {"id":"shifted","problem":{"mode":"full","A":{"rows":[[1,2],[1],[1,2],[1]],"phase":1,"rank":0},"B":{"rows":[[1],[1,2],[1],[1,2],[1],[1,2]],"phase":1,"rank":0}},"status":"no"},
  {"id":"right-minimum","problem":{"mode":"ordinary","A":{"rows":[[1,2],[1],[1,2],[1]],"phase":1,"rank":0},"B":{"rows":[[1],[1,2],[1],[1],[1],[1,2]],"phase":0,"rank":0}},"status":"no"},
  {"id":"coprime","problem":{"mode":"full","A":{"rows":[[1],[1],[1,2]],"phase":0,"rank":0},"B":{"rows":[[1],[1,2],[1,2],[1,2]],"phase":0,"rank":0}},"status":"no"},
  {"id":"at-top","problem":{"mode":"full","A":{"rows":[[1,2]],"phase":0,"rank":0},"B":{"rows":[[1]],"phase":0,"rank":0}},"status":"no"},
  {"id":"b-zero-gap","problem":{"mode":"full","A":{"rows":[[1,2],[],[1]],"phase":0,"rank":0},"B":{"rows":[[1],[],[1]],"phase":0,"rank":0}},"status":"no"},
  {"id":"b-nonzero","problem":{"mode":"full","A":{"rows":[[1],[1,2],[1]],"phase":0,"rank":0},"B":{"rows":[[1],[1],[1]],"phase":0,"rank":0}},"status":"no"},
  {"id":"unbounded-u","problem":{"mode":"ordinary","A":{"rows":[[1,2],[1]],"phase":1,"rank":9007199254740990},"B":{"rows":[[1]],"phase":0,"rank":0}},"status":"no"},
  {"id":"ordinary-empty","problem":{"mode":"member","A":{"rows":[[1],[2],[]],"phase":2,"rank":0},"prefix":[],"block":[1],"step":1},"status":"no"},
  {"id":"finite-phase","problem":{"mode":"member","A":{"rows":[[1,2],[1],[1]],"phase":0,"rank":0},"prefix":[2],"block":[1],"step":0},"status":"yes"},
  {"id":"finite-phase-shifted","problem":{"mode":"member","A":{"rows":[[1,2],[1],[1]],"phase":1,"rank":0},"prefix":[2],"block":[1],"step":0},"status":"no"},
  {"id":"partial-window","problem":{"mode":"member","A":{"rows":[[1,2],[1,2],[1]],"phase":0,"rank":0},"prefix":[2,2],"block":[1],"step":0},"status":"yes"},
  {"id":"bounded-uniform-min","problem":{"mode":"member","A":{"rows":[[1,2],[1],[1]],"phase":0,"rank":0},"prefix":[],"block":[2,1],"step":0},"status":"no"},
  {"id":"bounded-yes","problem":{"mode":"member","A":{"rows":[[1,2]],"phase":0,"rank":0},"prefix":[2],"block":[1,2],"step":0},"status":"yes"},
  {"id":"positive-rank-bounded","problem":{"mode":"member","A":{"rows":[[1,2]],"phase":0,"rank":1},"prefix":[],"block":[2],"step":0},"status":"no"},
  {"id":"positive-rank-ok","problem":{"mode":"member","A":{"rows":[[1]],"phase":0,"rank":2},"prefix":[],"block":[3],"step":1},"status":"yes"},
  {"id":"prefix-transfer","problem":{"mode":"member","A":{"rows":[[1,2]],"phase":0,"rank":0},"prefix":[4],"block":[3],"step":1},"status":"no"},
  {"id":"prefix-boundary","problem":{"mode":"member","A":{"rows":[[1,2]],"phase":0,"rank":0},"prefix":[4],"block":[4],"step":1},"status":"yes"},
  {"id":"slow-growth","problem":{"mode":"member","A":{"rows":[[1,2]],"phase":0,"rank":0},"prefix":[],"block":[1,2],"step":1},"status":"no"},
  {"id":"eventual-failure","problem":{"mode":"member","A":{"rows":[[1,2]],"phase":0,"rank":0},"prefix":[],"block":[2,1],"step":2},"status":"no"},
  {"id":"wrap-failure","problem":{"mode":"member","A":{"rows":[[1,2]],"phase":0,"rank":0},"prefix":[],"block":[1,4],"step":2},"status":"no"},
  {"id":"wrap-boundary","problem":{"mode":"member","A":{"rows":[[1,2]],"phase":0,"rank":0},"prefix":[],"block":[1,3],"step":2},"status":"yes"},
  {"id":"large-step","problem":{"mode":"member","A":{"rows":[[1]],"phase":0,"rank":0},"prefix":[],"block":[9007199254740991],"step":9007199254740991},"status":"yes"},
  {"id":"nonmultiple","problem":{"mode":"member","A":{"rows":[[1],[1],[1],[1],[1]],"phase":0,"rank":0},"prefix":[],"block":[1,2,3],"step":3},"status":"yes"},
  {"id":"bad-phase","problem":{"mode":"minimum","A":{"rows":[[1]],"phase":1,"rank":0}},"status":"invalid"},
  {"id":"bad-rank","problem":{"mode":"minimum","A":{"rows":[[1]],"phase":0,"rank":-1}},"status":"invalid"},
  {"id":"zero-period","problem":{"mode":"minimum","A":{"rows":[],"phase":0,"rank":0}},"status":"invalid"},
  {"id":"missing-face","problem":{"mode":"minimum","A":{"rows":[[2],[]],"phase":0,"rank":0}},"status":"invalid"},
  {"id":"unordered-row","problem":{"mode":"minimum","A":{"rows":[[2,1]],"phase":0,"rank":0}},"status":"invalid"},
  {"id":"repeated-axis","problem":{"mode":"minimum","A":{"rows":[[1,1]],"phase":0,"rank":0}},"status":"invalid"},
  {"id":"empty-block","problem":{"mode":"member","A":{"rows":[[1]],"phase":0,"rank":0},"prefix":[],"block":[],"step":1},"status":"invalid"},
  {"id":"axis-zero","problem":{"mode":"member","A":{"rows":[[1]],"phase":0,"rank":0},"prefix":[0],"block":[1],"step":0},"status":"invalid"},
  {"id":"step-negative","problem":{"mode":"member","A":{"rows":[[1]],"phase":0,"rank":0},"prefix":[],"block":[1],"step":-1},"status":"invalid"}
]

const clone=x=>JSON.parse(JSON.stringify(x))
const fixture=id=>clone(cases.find(x=>x.id===id).problem)
function fail(res,status="invalid") {
  assert.equal(res.status,status)
  assert.equal(res.ok,false)
  assert.equal(typeof res.reason,"string")
  assert.ok(!Object.hasOwn(res,"answer")&&!Object.hasOwn(res,"certificate"))
}
function run(problem,status,options) {
  const r=solveOrbit(problem,options)
  if(r.status!==status) assert.fail(JSON.stringify({problem,r,status}))
  if(!["yes","no"].includes(status)) { fail(r,status); return r }
  assert.equal(r.ok,true)
  const v=verifyOrbit(problem,clone(r.certificate),options)
  assert.equal(v.status,"verified")
  assert.equal(v.answer,status)
  assert.deepEqual(v.summary,r.summary)
  assert.equal(r.certificate.work,options?.work??ORBIT_DEFAULT_WORK)
  return r
}
test("Orbit: independent specification cases",()=>{
  assert.equal(cases.length,44)
  for(const {problem,status,axis} of cases) {
    const r=run(problem,status)
    if(axis) assert.equal(r.summary.A.minimum,axis)
  }
})
test("Empty ordinary family does not imply empty full family",()=>{
  const p=fixture("sparse-full")
  const r=run(p,"no")
  assert.equal(r.summary.A.ordinaryEmpty,true)
  assert.equal(r.summary.A.fullEmpty,false)
  assert.equal(r.summary.B.fullEmpty,true)
  assert.equal(r.summary.witness.kind,"tree")
  run({...p,mode:"ordinary"},"yes")
  const T=run(fixture("b-zero-gap"),"no")
  assert.deepEqual(T.summary.witness,{kind:"tree",root:"2",top:"2"})
})
test("Changed answers, bound input, budgets and replayed counterexamples",()=>{
  const mutations={
    gap:c=>c.proof.axis="4",
    "no-square":c=>c.proof.kind="minimum",
    aligned:c=>c.proof.cuts[0]++,
    "sparse-full":c=>c.proof.root="03",
    "right-minimum":c=>c.proof.l="0",
    "at-top":c=>c.proof.top="4",
    "sparse-ordinary":c=>c.proof.cuts=[],
    "ordinary-empty":c=>c.proof.phase=0,
    "prefix-transfer":c=>c.proof.index=2,
    "eventual-failure":c=>c.proof.to=c.proof.from,
    "bounded-uniform-min":c=>c.proof.index=1,
    "wrap-boundary":c=>c.proof.rank="4",
    "positive-rank-bounded":c=>c.proof.rank="0"
  }
  for(const [id,change] of Object.entries(mutations)) {
    const p=fixture(id),c=solveOrbit(p).certificate
    const altered=clone(c); change(altered)
    fail(verifyOrbit(p,altered))
    fail(verifyOrbit(p,{...c,answer:c.answer==="yes"?"no":"yes"}))
    fail(verifyOrbit(p,{...c,work:20}))
    fail(verifyOrbit(p,{...c,format:"other"}))
    fail(verifyOrbit(p,{...c,proof:{...c.proof,extra:1}}))
    fail(verifyOrbit({...p,A:{...p.A,rank:p.A.rank+1}},c))
  }
  const p=fixture("aligned"),c=solveOrbit(p).certificate
  assert.equal(verifyOrbit({A:p.A,B:p.B,mode:p.mode},c).ok,true)
  fail(verifyOrbit({...p,mode:"ordinary"},c))
  fail(verifyOrbit(p,c,{work:ORBIT_DEFAULT_WORK-1}))
  fail(verifyOrbit(p,c,{work:1}),"exhausted")
  fail(solveOrbit(p,{work:0}),"exhausted")
  fail(solveOrbit(p,{work:ORBIT_MAX_WORK+1}))
  fail(solveOrbit(p,{work:-0}))
  fail(solveOrbit(p,{mode:"full"}))
  fail(solveOrbit({...p,mode:"other"}),"unsupported")
  const unchanged=clone(c)
  p.A.rows[0].pop()
  fail(verifyOrbit(p,c)); assert.deepEqual(c,unchanged)
})
test("Reject invalid input snapshots, sparse arrays and accessors",()=>{
  for(const rank of [-0,NaN,1n,Number.MAX_SAFE_INTEGER+1,undefined,false,null,1.5]) {
    const p=fixture("gap"); p.A.rank=rank; fail(solveOrbit(p))
  }
  const p=fixture("gap"), c=solveOrbit(p).certificate
  const q=clone(p); q.A.rows[0].length=3; fail(solveOrbit(q))
  const t=clone(p); t.A.rows[0].fake=true; fail(solveOrbit(t))
  const s=clone(p); s.A=s; fail(solveOrbit(s))
  let fired=false
  Object.defineProperty(c.proof,"axis",{get(){fired=true;return "3"}})
  fail(verifyOrbit(p,c))
  assert.equal(fired,false)
  const extra=clone(p); extra.A.rows[0].push("1")
  assert.deepEqual(solveOrbit(extra).location,{table:"A",field:"rows",index:0})
})

const mod=(x,p)=>(x%p+p)%p
function* tuples(n,letters,x=[]) {
  if(!n) {yield x;return}
  for(const k of letters) yield* tuples(n-1,letters,[...x,k])
}
function closed(h) {
  const rows=h.map(()=>[])
  for(let i=0;i<h.length;i++) for(let k=1;k<=h[i];k++) rows[(i+k-1)%h.length].push(k)
  return rows.map(row=>row.sort((a,b)=>a-b))
}
// Literal raw transfer at the root or an individual layer position, SM114.18.
function advance(rows,i,r,k) {
  const row=j=>rows[mod(j,rows.length)]
  if(k<=r || !row(i-k+1).includes(1)) return null
  const all=(v,lo,hi)=>{
    for(let x=lo;x<=hi;x++) if(!row(v).includes(x)) return false
    return true
  }
  let b=r
  while(!all(i-b,1,k-b)) b++
  const out=[[i+1,b?b+1:0]]
  for(let j=1;j<k;j++) {
    const f=i+1-j
    if(j===b) out.push([f,Number(b===r || !all(f,2,k-b+1))],[f,Number(!all(f,2,k-b))])
    else out.push([f,j<b?b+1-j:0],[f,j<b?b+1-j:0])
  }
  return out
}
function raw(T,k,t) {
  const w=advance(T.rows,T.phase,T.rank,k)
  return !!w && !!advance(T.rows,w[0][0],w[0][1],t)
}
function prefixOK(A,axes) {
  let states=[[A.phase,A.rank]]
  for(const k of axes) {
    const next=new Map()
    for(const [i,r] of states) {
      const out=advance(A.rows,i,r,k)
      if(!out) return false
      for(const [j,s] of out) {
        const f=mod(j,A.rows.length)
        next.set(f+"/"+s,[f,s])
      }
    }
    states=[...next.values()]
  }
  return true
}
test("Small periods checked against raw two-level requirements and extended ordinary probes",()=>{
  const all=[]
  for(let p=1;p<=3;p++) for(const h of tuples(p,[0,1,2])) for(let r=0;r<=1;r++)
    all.push({rows:closed(h),phase:(r+h[0])%p,rank:r})
  // For these periods the common period is at most 6, t<=3, alpha<=2.
  // All root probes (u+l, top<=u+2) therefore lie in this finite box.
  const masks=all.map(A=>{
    let f=0n,o=0n
    for(let k=1;k<=11;k++) for(let t=1;t<=11;t++) f=f*2n+BigInt(raw(A,k,t))
    for(let u=0;u<=8;u++) for(let l=1;l<=2;l++)
      o=o*2n+BigInt(prefixOK(A,[u+l,u+2,u+3,u+4]))
    return {full:f,ordinary:o}
  })
  for(let i=0;i<all.length;i++) for(let j=0;j<all.length;j++) for(const mode of ["full","ordinary"]) {
    const p={mode,A:all[i],B:all[j]}
    const expected=(masks[i][mode]&~masks[j][mode])===0n?"yes":"no"
    const s=solveOrbit(p)
    if(s.status!==expected) assert.fail(JSON.stringify({p,s,expected}))
    if(expected==="no") {
      const w=s.summary.witness
      if(mode==="full") {
        assert.ok(raw(p.A,+w.root,+w.top))
        assert.ok(!raw(p.B,+w.root,+w.top))
      } else {
        const axes=[+w.u+(+w.l),+w.u+2,+w.u+3,+w.u+4]
        assert.ok(prefixOK(p.A,axes)&&!prefixOK(p.B,axes))
      }
    }
  }
})
test("Finite prefix transfer for short differential-periodic sequences",()=>{
  const tables=[[[1]],[[1,2]],[[1,2],[1],[1]],[[1],[1,2],[1,2,3]]]
  for(const rows of tables) for(let phase=0;phase<rows.length;phase++) for(const rank of [0,1])
    for(const block of tuples(2,[1,2,3])) for(const step of [0,1,2,3]) {
      const A={phase,rank,rows}
      const p={mode:"member",A,prefix:[2],block,step}
      const axes=[2,...Array.from({length:14},(_,i)=>block[i%2]+step*Math.floor(i/2))]
      const answer=prefixOK(A,axes)?"yes":"no"
      const s=solveOrbit(p)
      if(s.status!==answer) assert.fail(JSON.stringify({p,s,answer}))
    }
})
test("Long coprime periods do not require the product table",()=>{
  const A={rows:Array.from({length:1009},()=>[1]),phase:1008,rank:Number.MAX_SAFE_INTEGER}
  const B={rows:Array.from({length:1013},()=>[1]),phase:0,rank:0}
  const p={mode:"full",A,B}
  const r=run(p,"yes",{work:100000})
  assert.deepEqual(r.certificate.proof.cuts,[1])
  A.rows[29].push(2)
  const s=run(p,"no",{work:100000})
  assert.ok(BigInt(s.summary.witness.root)>BigInt(Number.MAX_SAFE_INTEGER))
})
test("A failed prefix has an exact rank, independent of bounded or growing tails",()=>{
  for(const step of [0,1]) {
    const p={mode:"member",A:{phase:0,rank:0,rows:[[1]]},prefix:[4,3],block:[10],step}
    const s=run(p,"no")
    assert.deepEqual(s.certificate.proof,{kind:"prefix",index:1,rank:"4"})
    const changed=clone(s.certificate)
    changed.proof.rank="3"
    fail(verifyOrbit(p,changed))
    changed.proof.rank="04"
    fail(verifyOrbit(p,changed))
  }
})
test("The original square rows, and not only their initial segments, bind the certificate",()=>{
  const p=fixture("gap"), q=clone(p)
  q.A.rows[1]=[]
  const a=run(p,"yes"), b=run(q,"yes")
  assert.deepEqual(a.summary.A,b.summary.A)
  fail(verifyOrbit(p,b.certificate)); fail(verifyOrbit(q,a.certificate))
  const s=fixture("sparse-full"), r=run(s,"no")
  // Root 3, top 7 is legal in the sparse table but not the stipulated least top.
  r.certificate.proof.top="7"
  fail(verifyOrbit(s,r.certificate))
})
