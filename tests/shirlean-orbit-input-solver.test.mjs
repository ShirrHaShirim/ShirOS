import test from "node:test"
import assert from "node:assert/strict"
import {solveOrbitInput as solve,ORBIT_INPUT_DEFAULT_WORK,ORBIT_INPUT_MAX_WORK} from "../src/shiros/apps/web/shirlean/orbit-input.mjs"
import {verifyOrbitInput as verify} from "../src/shiros/apps/web/shirlean/orbit-input-verify.mjs"
import {verifyOrbit} from "../src/shiros/apps/web/shirlean/orbit-verify.mjs"

const clone=x=>JSON.parse(JSON.stringify(x))
const minimum=A=>({mode:"minimum",A})
const pair=(mode,A,B)=>({mode,A,B})
const member=(A,block,step=0,prefix=[])=>({mode:"member",A,block,step,prefix})
const N=i=>["name",i],M=(k,y,x)=>["compose",k,y,x],U=(op,x)=>[op,x]
const answerOf=b=>b?"yes":"no"
const mod=(i,p)=>(i%p+p)%p
const failure=(r,status="invalid")=>{
  assert.deepEqual([r.ok,r.status,"answer" in r,"certificate" in r,"summary" in r],[false,status,false,false,false],JSON.stringify(r))
  assert.equal(typeof r.reason,"string")
}
function run(q,expected,options) {
  const r=solve(q,options)
  if(!r.ok||r.answer!==expected||r.status!==expected)
    assert.fail(JSON.stringify({expected,status:r.status,reason:r.reason,location:r.location,answer:r.answer,terms:q.A?.terms?.length}))
  const c=clone(r.certificate)
  assert.equal(c.format,"shirlean.orbit-input/1")
  assert.equal(c.work,options?.work??ORBIT_INPUT_DEFAULT_WORK)
  assert.deepEqual(c.question,q)
  assert.notEqual(r.certificate.question,q)
  assert.deepEqual(c.extraction,r.extraction)
  assert.deepEqual(c.orbit.question,r.reduced)
  assert.deepEqual(verify(q,c,options),{ok:true,status:"verified",answer:expected,summary:r.summary,reduced:r.reduced,extraction:r.extraction})
  assert.deepEqual(verifyOrbit(r.reduced,c.orbit,options),{ok:true,status:"verified",answer:expected,summary:r.summary})
  return r
}
function cycle(D,terms=[N(0)]){
  const n=D.length,names=D.map((_,i)=>"a"+i)
  const I=names.map((_,i)=>(i+1)%n),s=names.map((_,i)=>(i+n-1)%n),compositions=[]
  for(let a=0;a<n;a++)for(let k=1;k<=D[a];k++){
    const x=(a+k-1)%n
    compositions.push([k,x,x,x])
  }
  return {names,s,t:s.slice(),I,compositions:compositions.reverse(),terms}
}

// Independent small oracle. Elements are integers. Fresh values are ordered
// trees. Take one face at a time, without ranks, diagonal bounds or interning.
function literal(A) {
  const vals=[],trace=[]
  const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y)
  function product(k,y,x) {
    if(typeof y==="number"&&typeof x==="number") {
      const found=A.compositions.find(([i,b,a])=>i===k&&b===y&&a===x)
      if(found)return found[3]
    }
    return [k,y,x]
  }
  function face(x) {
    if(typeof x==="number")return A.s[x]
    if(x[0]==="I")return x[1]
    if(x[0]===1)return face(x[2])
    return product(x[0]-1,face(x[1]),face(x[2]))
  }
  function drop(x,k){while(k--) x=face(x);return x}
  for(const [i,[op,a,b,c]] of A.terms.entries()){
    let v
    if(op==="name")v=a
    else if(op==="I")v=typeof vals[a]==="number"?A.I[vals[a]]:["I",vals[a]]
    else if(op==="compose"){
      if(!same(drop(vals[b],a),drop(vals[c],a)))return {invalid:i}
      v=a?product(a,vals[b],vals[c]):vals[c]
    }else v=face(vals[a])
    vals.push(v)
    let x=v,r=0
    while(typeof x!=="number"){x=face(x);r++}
    for(let j=0;j<r;j++)x=A.I[x]
    trace.push([x,r])
  }
  const [root,rank]=trace.at(-1),part=[root]
  for(let x=A.I[root];x!==root;x=A.I[x])part.push(x)
  const start=part.indexOf(Math.min(...part)),cycle=part.slice(start).concat(part.slice(0,start))
  const rows=cycle.map(a=>A.compositions.filter(row=>row[1]===a).map(row=>row[0]).sort((x,y)=>x-y))
  const phase=cycle.indexOf(root), alpha=rows.map(row=>{let h=0;while(row.includes(h+1))h++;return h})
  let theta=Infinity
  for(let j=rank;j<rank+cycle.length;j++) if(alpha[mod(phase-j,cycle.length)]>0){theta=j;break}
  return {extraction:{cycle,trace},reduced:{rows,phase,rank},alpha,theta}
}
function compareLiteral(A) {
  const expected=literal(A)
  if("invalid"in expected){
    const r=solve(minimum(A)); failure(r)
    assert.equal(r.location?.index,expected.invalid)
    return false
  }
  const r=run(minimum(A),answerOf(Number.isFinite(expected.theta)))
  assert.deepEqual(r.extraction.A,expected.extraction)
  assert.deepEqual(r.reduced.A,expected.reduced)
  assert.equal(r.summary.A.minimum,Number.isFinite(expected.theta)?String(expected.theta+1):null)
  return true
}

test("SM114a.8: the interface example and the root cycle among unrelated names",()=>{
  const A=cycle([2,0,0],[N(1),M(3,0,0)])
  const r=run(minimum(A),"yes")
  assert.deepEqual(r.extraction.A,{cycle:[0,1,2],trace:[[1,0],[1,3]]})
  assert.deepEqual(r.reduced.A,{rows:[[1],[2],[]],phase:1,rank:3})
  assert.equal(r.summary.A.minimum,"5")
  const W={names:["__proto__","constructor","s","I","0","e"],I:[4,3,5,1,2,0],
    s:[5,3,4,1,0,2],t:[5,3,4,1,0,2],compositions:[[2,4,4,4],[1,1,1,1],[1,0,0,0]],
    terms:[N(3),M(1,0,0),N(4),M(2,2,2),M(1,2,2),U("I",4),U("s",5),M(0,6,4),M(3,7,2)]}
  const z=run(minimum(W),"yes")
  assert.deepEqual(z.extraction.A,{cycle:[0,4,2,5],trace:[[3,0],[3,1],[4,0],[4,0],[4,1],[2,2],[4,1],[4,1],[4,3]]})
  assert.deepEqual(z.reduced.A,{rows:[[1],[2],[],[]],phase:1,rank:3})
  assert.equal(z.summary.A.minimum,"6")
  compareLiteral(W)
})

test("Same phase and same first return do not suffice for zero-axis equality or a positive seam",()=>{
  const prefix=[N(0),M(1,0,0),M(1,1,0),U("I",1),U("I",2)]
  for(const bad of [M(0,1,2),M(1,3,4)]) {
    const W=cycle([0],[...prefix,bad,N(0)])
    assert.equal(compareLiteral(W),false)
    const r=solve(pair("full",cycle([0]),W));failure(r)
    assert.equal(r.location.table,"B");assert.equal(r.location.index,prefix.length)
  }
  const W=cycle([0],[...prefix,M(2,3,4),U("s",3),M(0,1,6)])
  assert.equal(compareLiteral(W),true)
  const a=run(minimum(W),"no")
  assert.deepEqual(a.extraction.A.trace,[[0,0],[0,1],[0,1],[0,2],[0,2],[0,2],[0,1],[0,1]])
  const separate={names:["a","b"],s:[0,1],t:[0,1],I:[0,1],compositions:[],terms:[N(0),N(1),M(Number.MAX_SAFE_INTEGER,0,1)]}
  failure(solve(minimum(separate)))
})

test("Direct normalization of square, lift, face and composition words on 120 closed tables",()=>{
  let count=0
  for(let p=1;p<=4;p++) for(let value=0;value<3**p;value++){
    const D=Array.from({length:p},(_,i)=>Math.floor(value/3**i)%3),terms=[]
    for(let a=0;a<p;a++){
      const v=terms.push(N(a))-1
      for(let k=1;k<=5;k++){
        const j=terms.push(M(k,v,v))-1
        terms.push(U("s",j),U("t",j),M(0,j+1,j+2),U("I",j),U("s",j+4),M(0,j,j+5))
        terms.push(M(k,j,v),M(k,v,j),M(1,j,j))
      }
    }
    assert.equal(compareLiteral(cycle(D,terms)),true)
    count++
  }
  assert.equal(count,120)
})


test("All small binary seams at a prescribed depth agree with actual term equality",()=>{
  let formed=0,unformed=0
  for(const D of [[0],[1],[2,0],[1,2,1]]){
    const base=[N(0),M(1,0,0),M(1,0,1),M(1,1,0),M(2,0,0),M(3,0,0),U("I",4),U("I",5),U("s",5)]
    for(let a=0;a<base.length;a++)for(let b=0;b<base.length;b++)for(let k=0;k<=3;k++) {
      const A=cycle(D,[...base,M(k,a,b)])
      if(compareLiteral(A))formed++
      else unformed++
    }
  }
  assert.equal(formed+unformed,1296)
  assert.ok(formed>0&&unformed>0)
})

test("The full and ordinary inclusions distinguish an empty spectrum family from an empty sequence family",()=>{
  const sparse=cycle([2,0,0],[N(2)]),empty=cycle([0]),dense=cycle([1])
  assert.equal(run(pair("full",sparse,empty),"no").summary.witness.kind,"tree")
  run(pair("ordinary",sparse,empty),"yes")
  run(pair("full",empty,dense),"yes")
  assert.equal(run(pair("ordinary",dense,sparse),"no").summary.witness.kind,"sequence")
  const family=[]
  for(const D of [[0],[2],[1,0],[2,1],[1,2,0],[1,1,1],[3,2,1]]){
    for(let i=0;i<D.length;i++){
      const A=cycle(D,[N(i),M(i+1,0,0)])
      family.push([A,literal(A)])
    }
  }
  // Compare each position over a common period directly, with no grouping by gcd.
  for(const [A,a] of family)for(const [B,b] of family){
    const p=a.alpha.length,q=b.alpha.length
    let below=true
    for(let i=0;i<p*q;i++) if(a.alpha[(a.reduced.phase+i)%p]>b.alpha[(b.reduced.phase+i)%q])below=false
    const full=a.theta===Infinity||(below&&b.theta<=a.theta)
    const ordinary=a.alpha.includes(0)||(below&&b.reduced.rank<=a.reduced.rank)
    run(pair("full",A,B),answerOf(full))
    run(pair("ordinary",A,B),answerOf(ordinary))
  }
})

test("Membership in an ordinary sequence family uses the extracted return, all phases, prefix and tail",()=>{
  const W=cycle([1],[N(0),M(3,0,0)])
  assert.equal(run(minimum(W),"yes").summary.A.minimum,"3")
  run(member(W,[3],1),"yes")
  run(member(W,[2],1),"no")
  run(member(W,[3],0),"no")
  run(member(W,[3,4],1),"no")
  run(member(W,[4],1,[3]),"yes")
  run(member(W,[3],1,[3]),"no")
  run(member(cycle([1,0]),[1],1),"no")
  run(member(cycle([2]),[1,2],0,[2]),"yes")
  run(member(cycle([2]),[1,3],2),"yes")
  run(member(cycle([2]),[1,4],2),"no")
})

test("An absent square can form a new value, while a listed square determines a value in the table",()=>{
  const terms=[N(0),M(2,0,0)]
  const x=run(minimum(cycle([1],terms)),"yes")
  const y=run(minimum(cycle([2],terms)),"yes")
  assert.deepEqual([x.reduced.A.rank,x.summary.A.minimum],[1,"2"])
  assert.deepEqual([y.reduced.A.rank,y.summary.A.minimum],[0,"1"])
  // The same ordinate can be a gap in a row but have a later recorded square.
  const gap=cycle([2,0],[N(1),M(1,0,0),M(2,0,0)])
  const z=run(minimum(gap),"yes")
  assert.deepEqual(z.extraction.A.trace,[[1,0],[1,1],[1,0]])
  assert.deepEqual(z.reduced.A.rows,[[1],[2]])
})

test("Largest safe axes, derived big integers, non-root overflows, and deep shared expressions",()=>{
  const k=Number.MAX_SAFE_INTEGER
  const high=cycle([1,0],[N(1),M(k,0,0)])
  const r=run(minimum(high),"yes")
  assert.equal(r.reduced.A.rank,k)
  assert.equal(r.summary.A.minimum,"9007199254740992")
  const follow=clone(high)
  follow.terms.push(M(1,1,1),U("t",2),U("s",1),M(0,3,4))
  assert.equal(run(minimum(follow),"yes").reduced.A.rank,k-1)
  const overflow=clone(high)
  overflow.terms.push(U("I",1),N(0))
  const stopped=solve(minimum(overflow))
  failure(stopped,"exhausted")
  assert.equal(stopped.location.field,"terms")
  assert.equal(stopped.location.index,2)
  const D=cycle([0],[N(0),M(7,0,0)])
  for(let i=1;i<=6000;i++)D.terms.push(M(2,i,i))
  D.terms.push(U("s",6001))
  assert.equal(run(minimum(D),"no").reduced.A.rank,6)
})

test("A detached certificate binds every table, trace row, query and budget",()=>{
  const q=pair("ordinary",cycle([1]),cycle([2,0,0],[N(1),N(0)]))
  const r=run(q,"no")
  const changes=[
    c=>c.format+="x",c=>c.work++,c=>c.answer="yes",
    c=>c.question.B.names[1]+="x",c=>c.question.A.s[0]=1,
    c=>c.question.B.compositions.reverse(),c=>c.question.B.terms[0]=N(0),
    c=>c.extraction.B.trace[0][1]++,c=>c.extraction.B.trace[0][0]=0,
    c=>c.extraction.B.cycle.reverse(),c=>c.extraction.A.trace.pop(),
    c=>c.orbit.question.A.rank++,c=>c.orbit.answer="yes",c=>c.orbit.proof.l="20"
  ]
  for(const change of changes){
    const c=clone(r.certificate);change(c)
    failure(verify(q,c))
  }
  // Here any nonnegative u with l=1 separates the two families.
  const alternate=clone(r.certificate)
  alternate.orbit.proof.u="20"
  assert.equal(verify(q,alternate).answer,"no")
  const archived=clone(r.certificate)
  r.extraction.A.trace[0][1]++;r.reduced.A.rows[0].pop();q.A.names[0]="changed"
  assert.deepEqual(r.certificate,archived)
  failure(verify(q,archived))
  const c=run(minimum(cycle([1])),"yes",{work:4096}).certificate
  failure(verify(c.question,c))
  failure(verify(c.question,c,{work:0}),"exhausted")
  assert.equal(ORBIT_INPUT_DEFAULT_WORK,2_000_000)
  assert.equal(ORBIT_INPUT_MAX_WORK,100_000_000)
})

test("Malformed finite data, missing faces, invalid operands and resource limits have no mathematical verdict",()=>{
  const legal=cycle([2,0])
  for(const change of [
    A=>A.names[1]=A.names[0],A=>A.names[0]="",A=>A.I[1]=1,A=>A.s[1]=1,A=>A.t.pop(),
    A=>A.compositions.pop(),A=>A.compositions.push([1,0,0,0]),A=>A.compositions[0][0]=0,
    A=>A.compositions[0][2]=0,A=>A.compositions[0][3]=0,A=>A.compositions[0][0]=Number.MAX_SAFE_INTEGER,
    A=>A.terms=[],A=>A.terms.push(["name",2]),A=>A.terms.push(["I",1]),A=>A.terms.push(["I",0,0]),
    A=>A.terms.push(M(-1,0,0)),A=>A.terms.push(M(1,0,2)),A=>A.terms.push(["x",0]),
    A=>A.terms.push(M(-0,0,0)),A=>A.terms.push(M(1.5,0,0)),A=>A.terms.push(M(2**53,0,0)),
    A=>A.terms.push(A.terms),A=>delete A.s[0],A=>A.extra=true
  ]){
    const A=clone(legal);change(A);failure(solve(minimum(A)))
  }
  const long=clone(legal);long.names[0]="a".repeat(97)
  failure(solve(minimum(long)),"exhausted")
  failure(solve(minimum(legal),{work:0}),"exhausted")
  failure(solve(minimum(legal),{work:ORBIT_INPUT_MAX_WORK+1}))
  failure(solve(minimum(legal),{work:8,extra:true}))
  failure(solve({mode:"other",A:legal}),"unsupported")
  failure(solve(member(legal,[])))
  failure(solve(member(legal,[1],-1)))
  failure(solve(member(legal,[0])))
  failure(solve({...minimum(legal),B:legal}))
  let accessed=false
  const plain=clone(legal)
  Object.defineProperty(plain,"s",{get(){accessed=true;return [1,0]}})
  failure(solve(minimum(plain)))
  assert.equal(accessed,false)
})

