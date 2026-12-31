import test from "node:test"
import assert from "node:assert/strict"
import {solveFiniteAxis as solve,FINITE_AXIS_DEFAULT_WORK,FINITE_AXIS_MAX_WORK} from "../src/shiros/apps/web/shirlean/finite-axis.mjs"
import {verifyFiniteAxis as verify} from "../src/shiros/apps/web/shirlean/finite-axis-verify.mjs"

const unary=(X,Y,limit=null)=>({X,Y,mode:"unary",limit})
const first=(X,Y,limit=1)=>({X,Y,mode:"first",limit})
const exp=(X,Y,mode="exponent-unary")=>({X,Y,mode,limit:null})
const empty={names:[],eqs:[]}, free={names:["x"],eqs:[]}
const loop=x=>[[["s",x],"o"],[["t",x],"o"]]
const target={names:["a","f"],eqs:[[["s","a"],"a"],[["t","a"],"a"],[["s","f"],"a"],[["t","f"],["I","a"]]]}
const clone=x=>JSON.parse(JSON.stringify(x))
function run(p,answer,options) {
  const result=solve(p,options)
  assert.deepEqual([result.ok,result.status,result.answer],[true,answer,answer],JSON.stringify(result))
  const certificate=clone(result.certificate)
  assert.deepEqual(verify(p,certificate,options),{ok:true,status:"verified",answer,bounds:result.bounds,components:result.components})
  assert.equal(certificate.work,options?.work??FINITE_AXIS_DEFAULT_WORK)
  assert.deepEqual(certificate.question,p)
  assert.notEqual(result.certificate.question,p)
  const dag=answer==="yes"?certificate.proof:certificate.proof.mapping
  if(dag?.rows) {
    const h=[]
    for(const t of dag.rows) h.push(typeof t==="string"?0:1+Math.max(...t.slice(1).map(i=>h[i])))
    const limit=BigInt(result.bounds.heights[certificate.proof.component??0].height)
    for(const i of dag.roots) assert.ok(BigInt(h[i])<=limit)
  }
  return result
}
function failure(v,status="invalid") {
  assert.equal(v.ok,false)
  assert.equal(v.status,status,JSON.stringify(v))
  assert.equal(typeof v.reason,"string")
  assert.ok(!Object.hasOwn(v,"answer") && !Object.hasOwn(v,"certificate"))
}
function tamper(p,result,...mutations) {
  for(const mutate of mutations) {
    const c=clone(result.certificate)
    mutate(c)
    failure(verify(p,c))
  }
}
function sharp(m,extra=false) {
  if(!m) return {names:["o","b","g","h"],eqs:[...loop("o"),...loop("b"),[["s","g"],"o"],[["t","g"],"b"],[["s","h"],"b"],[["t","h"],["I","o"]]]}
  const eqs=[...loop("o"),...loop("b"),...loop("c"),[["s","g"],"b"],[["t","g"],"c"]]
  for(let j=1;j<m;j++) eqs.push([[j,"o","o"],"o"])
  eqs.push([[m,"b","b"],"o"],[[m,"c","c"],["I","o"]])
  if(extra) eqs.push([[m+1,"g","g"],[m+1,"g","g"]])
  return {names:["o","b","c","g"],eqs}
}
test("T2, T23–25: all representative caps, including exposed but inaccessible higher-axis leaves",()=>{
  for(let m=0;m<=8;m++) for(const extra of (m?[false,true]:[false])) {
    const X=sharp(m,extra), M=m+Number(extra)
    for(const r of [null,...Array.from({length:m+3},(_,j)=>j)]) {
      const answer=r===null||r>m?"yes":"no"
      const res=run(unary(X,target,r),answer)
      assert.equal(res.bounds.sourceAxis,M)
      assert.equal(res.bounds.representativeAxis,Math.min(r??Infinity,M+1))
      assert.equal(res.bounds.heights[0].kind,"U7")
      if(r===0 || r===1) assert.equal(run(first(X,target,r),answer).bounds.heights[0].kind,"F7")
    }
  }
})
test("Finite-axis modes, empty presentations, and connected components",()=>{
  run(unary(empty,empty),"yes")
  run(first(empty,free),"no")
  run(unary(empty,free),"no")
  assert.deepEqual(run(exp(empty,empty),"yes").components,[])
  assert.deepEqual(run(exp(empty,free),"yes").components,[["x"]])
  const Y={names:["a","z","b"],eqs:[[["s","a"],"a"],["a","b"]]}
  run(unary(free,Y),"no")
  const mixed=exp(free,Y), r=run(mixed,"no")
  assert.deepEqual(r.components,[["a","b"],["z"]])
  assert.equal(r.certificate.proof.component,1)
  tamper(mixed,r,c=>c.proof.component=0,c=>c.proof.component=2,c=>c.proof.mapping.roots=[])
  const p=exp(sharp(1),target,"exponent-first"), q=run(p,"yes")
  tamper(p,q,c=>c.proof.all.pop(),c=>c.proof.all[0].trace.pop())
  run(exp(sharp(1),target),"no")
  run(unary({names:["__proto__","toString","s"],eqs:[]},free),"yes")
})
function pivot(common) {
  const X={names:["o","e","x","y","r","w","g","h"],
    eqs:[...["o","e","x","y","r","w"].flatMap(loop),[["I","o"],"e"],
      [["s","g"],"x"],[["t","g"],"r"],[["s","h"],"y"],[["t","h"],common?"r":"w"],
      [[1,"x","x"],"o"],[[1,"y","y"],"e"]]}
  const Y={names:["a","q","p","f","g","h"],
    eqs:[[["s","a"],"a"],[["t","a"],"a"],[["s","f"],"a"],[["t","f"],"q"],
      [["s","g"],["I","a"]],[["t","g"],"p"],[["s","h"],"p"],[["t","h"],"q"]]}
  return unary(X,Y)
}
test("Simultaneous unknown trees and closed rejection cover",()=>{
  const p=pivot(true),r=run(p,"yes")
  assert.ok(r.certificate.proof.rows.some(row=>row[0]===2))
  tamper(p,r,c=>c.answer="no",c=>c.proof.rows[0]="unknown",c=>c.proof.rows[0]=["I",0],
    c=>c.proof.roots.pop(),c=>c.proof.roots[0]=-1,c=>c.proof.rows.push("o"),
    c=>c.proof.rows.find(row=>row[0]===2)[0]=3,c=>c.proof.rows[0]="g")
  run({...p,limit:1},"no")
  const n=pivot(false),z=run(n,"no")
  const cover=c=>c.proof.rejected.find(x=>x.cover).cover
  assert.ok(cover(z.certificate).length>10)
  tamper(n,z,c=>c.proof.upper.length=0,c=>c.proof.cycle=-1,c=>c.proof.rejected.pop(),
    c=>cover(c).pop(),c=>cover(c).shift(),c=>cover(c)[0][1].push(4321),
    c=>cover(c)[1][0].pop(),c=>c.proof.rejected[0]="edge")
})
test("First-axis branch coverage and high-axis originals",()=>{
  const p=first(sharp(1),target),r=run(p,"no")
  tamper(p,r,c=>c.proof.trace.pop(),c=>c.proof.trace.push(null),c=>c.proof.trace[0]="descent")
  const X={names:["o"],eqs:loop("o")},Y={names:["o"],eqs:[...loop("o"),[["s",[2,"o","o"]],[1,"o","o"]]]}
  run(first(X,Y,0),"yes")
  const f=solve(unary(X,Y))
  failure(f,"unsupported")
  assert.deepEqual(f.location,{table:"Y",field:"eqs",index:2})
  failure(solve(exp(X,Y,"exponent-first")),"unsupported")
  failure(solve(first(X,Y,2)),"unsupported")
})
test("Bound source, scope, work, heights and version",()=>{
  const p=unary(sharp(1),target),r=run(p,"yes")
  tamper(p,r,c=>c.format+="x",c=>c.work++,c=>c.answer="yes!",c=>c.question.limit=2,
    c=>c.question.mode="first",c=>c.question.X.eqs.reverse(),c=>c.bounds.representativeAxis++,
    c=>c.bounds.heights[0].height="999",c=>c.proof.unchecked=true,c=>c.arbitrary=true)
  failure(verify({...p,limit:2},r.certificate))
  failure(verify(p,r.certificate,{work:FINITE_AXIS_DEFAULT_WORK+1}))
  assert.equal(verify({mode:p.mode,limit:null,X:p.X,Y:p.Y},r.certificate).ok,true)
  const opts={work:400000}
  const c=run(p,"yes",opts).certificate
  failure(verify(p,c))
  failure(verify(p,c,{work:0}),"exhausted")
  failure(solve(p,{work:0}),"exhausted")
  failure(solve(p,{work:FINITE_AXIS_MAX_WORK+1}))
  failure(solve(p,{work:null}))
  failure(solve(p,{work:1,unused:true}))
  failure(solve(p,{work:-0}))
  failure(solve({X:{names:["o"],eqs:[...loop("o"),[[10000000,"o","o"],"o"]]},Y:target,mode:"unary",limit:null}),"exhausted")
  const copy=clone(r.certificate)
  r.bounds.heights[0].height="bad"
  assert.deepEqual(r.certificate,copy)
})
test("Prefix failure and non-JSON values cannot acquire proof status",()=>{
  const X={names:["x"],eqs:[[[1,"x","x"],"x"],[["s","x"],["t","x"]]]}
  const error=solve(first(X,target))
  failure(error)
  assert.deepEqual(error.location,{table:"X",field:"eqs",index:0})
  failure(solve(first({names:["a","a"],eqs:[]},target)))
  failure(solve(first({names:["a"],eqs:[["q","a"]]},target)))
  failure(solve(unary(free,empty,-0)))
  failure(solve(unary(free,empty,NaN)))
  failure(solve(unary(free,empty,1n)))
  const q=unary(free,free), circular=clone(q)
  circular.X=circular
  failure(solve(circular))
  const c=run(q,"yes").certificate
  const sparse=clone(c); delete sparse.proof.rows[0]
  failure(verify(q,sparse))
  let fired=false
  Object.defineProperty(c,"work",{get(){fired=true; return FINITE_AXIS_DEFAULT_WORK}})
  failure(verify(q,c))
  assert.equal(fired,false)
})
test("First and unary fragments agree with independent height models",()=>{
  const chars=["s","t","I"],words=["",...chars,...chars.flatMap(a=>chars.map(b=>a+b))]
  const apply=(w,a)=>[...w].reduce((t,k)=>[k,t],a)
  const delta=(w,h=0,min=-Infinity)=>[...w].reduce((x,k)=>k==="I"?x+1:Math.max(min,x-1),h)
  const loopSource={names:["o"],eqs:loop("o")}
  for(const [i,w] of words.entries()) for(const z of words.slice(i)) {
    const Y={names:["a"],eqs:[[apply(w,"a"),apply(z,"a")]]}
    for(const X of [free,loopSource]) {
      const yes=X===free ? delta(w)===delta(z) : [0,1,2].some(h=>delta(w,h,0)===delta(z,h,0))
      for(const cap of [0,1]) for(const mode of [first,unary]) run(mode(X,Y,cap),yes?"yes":"no")
    }
  }
  const terms=["a","b"].flatMap(a=>words.slice(0,4).map(w=>[apply(w,a),a,delta(w)]))
  const pairs=terms.flatMap((v,i)=>terms.slice(i+1).map(w=>[v,w]))
  for(const [i,A] of pairs.entries()) for(const B of pairs.slice(i+1)) {
    const eqs=[A,B],Y={names:["a","b"],eqs:eqs.map(eq=>eq.map(v=>v[0]))}
    const yes=[-2,-1,0,1,2].some(d=>eqs.every(([a,b])=>
      (a[1]==="a"?d:0)+a[2]===(b[1]==="a"?d:0)+b[2]))
    for(const cap of [0,1]) for(const mode of [first,unary]) run(mode(free,Y,cap),yes?"yes":"no")
  }
})
test("Direct edges at limit zero, and balanced composition of longer paths",()=>{
  const Y={names:["a","p","q","u","v","w"],eqs:[
    [["s","a"],"a"],[["t","a"],"a"],[["s","u"],"a"],[["t","u"],"p"],
    [["s","v"],"p"],[["t","v"],"q"],[["s","w"],"q"],[["t","w"],["I","a"]]]}
  for(let n=1;n<=5;n++) {
    const names=["o","e"],eqs=[...loop("o"),...loop("e"),[["I","o"],"e"]]
    for(let i=1;i<n;i++) {names.push("p"+i);eqs.push(...loop("p"+i))}
    for(let i=0;i<n;i++) {
      names.push("g"+i)
      eqs.push([["s","g"+i],i?"p"+i:"o"],[["t","g"+i],i+1<n?"p"+(i+1):"e"])
    }
    const X={names,eqs}
    for(const r of [0,1]) {
      run(unary(X,Y,r),r===1||n<=3?"yes":"no")
      run(first(X,target,r),r===1||n===1?"yes":"no")
    }
  }
})
test("F7 and U7 check heights of actual representatives, including valid but oversized witnesses",()=>{
  for(const mode of [unary,first]) {
    const p=mode(free,free),result=run(p,"yes")
    const n=Number(result.bounds.heights[0].height)
    assert.ok(n>=1 && n<10)
    const c=clone(result.certificate)
    c.proof={rows:["x"],roots:[n]}
    for(let i=0;i<n;i++) c.proof.rows.push(["I",i])
    assert.equal(verify(p,c).ok,true)
    c.proof.rows.push(["I",n]); c.proof.roots[0]++
    const rejected=verify(p,c)
    failure(rejected)
    assert.match(rejected.reason,/高度/)
  }
})

import {roots as rootRows} from "../src/shiros/apps/web/shirlean/finite-axis-unary.mjs"
import {budget as rowBudget} from "../src/shiros/apps/web/shirlean/finite-axis-data.mjs"

test("A missing label stops the entire product before any prefix is enumerated",()=>{
  let touches=0
  const letters=new Proxy([1,2],{get(...args){touches++;return Reflect.get(...args)}})
  for (const i of [0,1,7,4096]) {
    const profiles=Array(i).fill(null).concat([ [[],[]] ],null)
    const U={letters,labels:[],tick:rowBudget(profiles.length+1)}
    assert.deepEqual([...rootRows(U,[profiles,[]])],[])
    assert.equal(touches,0)
  }
})

test("Mixed root products match an independent ordered expansion including arity zero",()=>{
  for(const letters of [[],[0],[2,0]]) for(const labels of [[],[1],[2,1]]) {
    for(let n=0;n<=5;n++) for(let mask=0;mask<1<<n;mask++) {
      const profiles=Array.from({length:n},(_,i)=>mask>>i&1 ? [[],[]]:null)
      let all=[[]]
      for(const profile of profiles) {
        const choices=profile===null ? [null,...letters]:labels
        all=all.flatMap(row=>choices.map(x=>[...row,x]))
      }
      const seq=[...rootRows({letters,labels,tick:rowBudget()},[profiles,[]])]
      assert.deepEqual(seq,all)
    }
  }
})

test("A wide root tuple is stack independent and its expansion consumes the supplied work",()=>{
  const n=16000, profiles=Array(n).fill(null)
  const one={labels:[],letters:[],tick:rowBudget(2*(n+1))}
  assert.deepEqual([...rootRows(one,[profiles,[]])],[profiles])
  const seq=rootRows({labels:[],letters:[0],tick:rowBudget(2*(n+1))},[profiles,[]])
  assert.deepEqual(seq.next().value,profiles)
  assert.throws(()=>seq.next(),e=>e.status==="exhausted")
  const shallow=rootRows({labels:[],letters:[],tick:rowBudget(n)},[profiles,[]])
  assert.throws(()=>shallow.next(),e=>e.status==="exhausted")
})

import {seed as rootSeed} from "../src/shiros/apps/web/shirlean/finite-axis-unary.mjs"
test("A seed charges fixed variables, cycle members and off-cycle edges before scanning them",()=>{
  const sizes=[0,1,32,1024]
  for(const n of sizes) {
    const members=[0,...Array.from({length:n},(_,i)=>i+1)]
    const D=new Map([[0,[0,0]]]), succ=new Map([[0,0]])
    for(let i=1;i<=n;i++) { D.set(i,[0,i]); succ.set(i,0) }
    const group={groups:[0],D,members:new Map([[0,members]])}
    const U={X:group,Y:group,succ,lifts:new Map()}
    const expected=1+1+1+succ.size+members.length
    const P=rootSeed({...U,tick:rowBudget(expected)},[0],0)
    assert.deepEqual(P.free,members.slice(1))
    assert.equal(P.edges.length,n)
    assert.throws(()=>rootSeed({...U,tick:rowBudget(expected-1)},[0],0),e=>e.status==="exhausted")
  }
})
