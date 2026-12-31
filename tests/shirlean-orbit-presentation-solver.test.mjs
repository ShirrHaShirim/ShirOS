import test from "node:test"
import assert from "node:assert/strict"
import {solveOrbitPresentation as solve} from "../src/shiros/apps/web/shirlean/orbit-presentation.mjs"
import {verifyOrbitPresentation as verify} from "../src/shiros/apps/web/shirlean/orbit-presentation-verify.mjs"
import {verifyOrbitInput} from "../src/shiros/apps/web/shirlean/orbit-input-verify.mjs"

const I=x=>["I",x],s=x=>["s",x],t=x=>["t",x],M=(y,x,k=1)=>["compose",k,y,x]
function table(names,eqs,goal=null) {
  const terms=[],declarations=names.map((_,i)=>["name",i])
  function emit(x) {
    const r=typeof x==="string"?["name",names.indexOf(x)]:
      x.length===2?[x[0],emit(x[1])]:["compose",x[1],emit(x[2]),emit(x[3])]
    terms.push(r)
    return terms.length-1
  }
  for(const [a,b]of eqs)declarations.push(["eq",emit(a),emit(b)])
  const root=goal===null?null:emit(goal)
  return {names,terms,declarations,root}
}
const loop=[I("e"),"e"],square=[M("e","e"),"e"],fresh=["x",M("e","e")]
const simple=goal=>table(["e","x"],[loop,fresh],goal)
const inside=goal=>table(["e"],[loop,square],goal)
const sparse=()=>table(["a","b"],[[I("a"),"b"],[I("b"),"a"],[M("a","a"),"a"]],"a")
const empty=()=>table(["e"],[loop],"e")
const rankTwo=()=>table(["e","x"],[loop,square,["x",M("e","e",2)]],I("x"))
const isolated=goal=>table(["e","x"],[loop],goal)
function fail(r,status="invalid") {
  assert.equal(r.ok,false,JSON.stringify(r))
  assert.equal(r.status,status,r.reason)
  assert.ok(!Object.hasOwn(r,"answer")&&!Object.hasOwn(r,"certificate"))
}
function run(q,status) {
  const original=structuredClone(q)
  const r=solve(q)
  assert.deepEqual(q,original)
  assert.equal(r.ok,true,JSON.stringify(r))
  assert.equal(r.status,status)
  if(status==="blocked")assert.ok(!Object.hasOwn(r,"answer"))
  else assert.equal(r.answer,status)
  const cert=JSON.parse(JSON.stringify(r.certificate))
  const v=verify(original,cert)
  assert.equal(v.ok,true,JSON.stringify(v))
  assert.equal(v.status,status==="blocked"?"blocked":"verified")
  assert.deepEqual({...v,status,certificate:cert},r)
  if(q.mode==="replace"||status==="blocked") {
    assert.equal(cert.input,null)
    for(const field of ["compiled","extraction","summary","reduced"])assert.equal(r[field],null)
  } else {
    const inner=verifyOrbitInput(r.compiled,cert.input)
    assert.ok(inner.ok)
    assert.equal(inner.answer,r.answer)
    assert.deepEqual(inner.extraction,r.extraction)
  }
  return r
}

test("SM114a.105 · two periodic inputs can produce a value outside the replacement table",()=>{
  const a=run({mode:"replace",A:simple(null)},"yes").replacements.A
  assert.deepEqual(a.E,[0,1,0,1,0,0])
  assert.deepEqual(a.W,[0])
  assert.deepEqual(a.vertices,[0,1])
  assert.deepEqual(a.operations,[["I",0,0],[1,0,0,1]])
  assert.deepEqual(a.proof,{kind:"replace",order:[1]})
  assert.deepEqual(a.table,{names:["v0"],s:[0],t:[0],I:[0],compositions:[],terms:[["name",0],M(0,0)]})
  const r=run({mode:"minimum",A:simple("x")},"no")
  assert.deepEqual(r.reduced.A,{rows:[[]],phase:0,rank:1})
  assert.equal(r.summary.A.minimum,null)
  assert.deepEqual(r.compiled.A.terms.at(-1),M(0,0))
})

test("SM114a.106–109 · four independent obstructions never imply root denial",()=>{
  const rows=[
    ["inflow",["e","x"],[loop,fresh,[M("x","e"),"e"],[M("e","x"),"e"]]],
    ["multiple",["e","x","u"],[loop,fresh,["u",M("x","e")],["u",M("e","x")]]],
    ["cycle",["e","x"],[loop,[s("x"),"e"],[t("x"),"e"],[M("x","e"),"x"]]],
    ["missing",["e","x"],[loop]]
  ]
  for(const [kind,names,eqs]of rows) {
    const proof=run({mode:"replace",A:table(names,eqs)},"no").replacements.A.proof
    assert.equal(proof.kind,kind)
    const result=run({mode:"minimum",A:table(names,eqs,"e")},"blocked")
    assert.deepEqual(result.replacements.A.proof,proof)
    assert.equal(result.replacements.A.table,null)
    if(kind==="cycle")assert.deepEqual(proof.path,[1])
    if(kind==="multiple")assert.deepEqual(proof.records,[[1,1,0,2],[1,0,1,2]])
  }
  const A=table(["e","x","y"],[loop,[s("x"),"e"],[t("x"),"e"],[s("y"),"e"],[t("y"),"e"],
    [M("y","e"),"x"],[M("x","e"),"y"]])
  const proof=run({mode:"replace",A},"no").replacements.A.proof
  assert.equal(proof.kind,"cycle")
  assert.deepEqual(new Set(proof.path),new Set([1,2]))
  run({mode:"replace",A:table(["a"],[])},"no")
})

test("A blocked side cannot hide an unformed peer, invalid root or malformed sequence",()=>{
  const bad=table(["a"],[],M("a","a"))
  for(const mode of ["full","ordinary"]) {
    for(const [A,B] of [[isolated("e"),inside("e")],[inside("e"),isolated("e")],[isolated("e"),isolated("e")]]) {
      const r=run({mode,A,B},"blocked")
      assert.deepEqual(Object.keys(r.replacements),["A","B"])
    }
    const invalid=solve({mode,A:isolated("e"),B:bad})
    fail(invalid)
    assert.equal(invalid.location.table,"B")
    fail(solve({mode,A:bad,B:isolated("e")}))
  }
  fail(solve({mode:"minimum",A:bad}))
  for(const sequence of [{prefix:[0],block:[1],step:1},{prefix:[],block:[],step:1},{prefix:[],block:[2],step:-1}])
    fail(solve({mode:"member",A:isolated("e"),...sequence}))
  run({mode:"member",A:isolated("e"),prefix:[],block:[1],step:0},"blocked")
})

test("The translated root determines all four spectrum judgments",()=>{
  const q=rankTwo(),r=run({mode:"minimum",A:q},"yes")
  assert.equal(r.summary.A.minimum,"3")
  assert.deepEqual(r.reduced.A,{rows:[[1]],phase:0,rank:2})
  run({mode:"member",A:q,prefix:[3],block:[4],step:1},"yes")
  run({mode:"member",A:q,prefix:[2],block:[4],step:1},"no")
  const p=run({mode:"full",A:sparse(),B:empty()},"no")
  assert.equal(p.summary.A.fullEmpty,false)
  assert.equal(p.summary.A.ordinaryEmpty,true)
  run({mode:"ordinary",A:sparse(),B:empty()},"yes")
  run({mode:"full",A:q,B:inside("e")},"yes")
  run({mode:"ordinary",A:inside("e"),B:q},"no")
})

test("SM114a.99 · roots and aliases cannot contribute assumptions or periodic records",()=>{
  const A={names:["e"],terms:[["name",0],I(0),M(0,0)],declarations:[["name",0],["eq",1,0],["let",2]],root:0}
  const r=run({mode:"minimum",A},"no")
  assert.deepEqual(r.replacements.A.operations,[["I",0,0]])
  assert.deepEqual(r.compiled.A.terms,[["name",0],["name",0],I(1),M(1,1),["name",0]])
  assert.deepEqual(r.extraction.A.trace.slice(-2),[[0,1],[0,0]])
  run({mode:"replace",A:{...A,root:null}},"yes")
  const bad={...A,declarations:[["name",0],["let",2],["eq",1,0]]}
  const result=solve({mode:"minimum",A:bad})
  fail(result)
  assert.equal(result.location.index,2)
  fail(solve({mode:"replace",A:table(["e"],[square,loop])}))
  fail(solve({mode:"replace",A:{...A,root:null,declarations:[["name",0],["eq",1,0]]}}))
})

test("Both positive and zero axes check the actual seam in the declaration prefix",()=>{
  const x=M("e","e"),y=M(x,"e")
  for(const invalid of [M(x,y,0),M(I(x),I(y),1)])
    fail(solve({mode:"minimum",A:table(["e"],[loop],invalid)}))
  for(const valid of [M(x,x,0),M(I(x),I(y),2)])run({mode:"minimum",A:table(["e"],[loop],valid)},"no")
  const A=table(["e","b"],[loop,["e","b"],[M("e","b",0),"b"]],"b")
  const r=run({mode:"minimum",A},"no")
  assert.deepEqual(r.replacements.A.operations,[["I",0,0]])
  const premature={...A,declarations:[...A.declarations.slice(0,3),A.declarations[4],A.declarations[3]]}
  fail(solve({mode:"minimum",A:premature}))
})

test("Only E forms vertices. A parallel pair identifies its recorded faces and can force new operations",()=>{
  const A=table(["a","b","z","x","y"],[[s("z"),"a"],[t("z"),"b"],[s("a"),"x"],[s("b"),"y"]])
  const a=run({mode:"replace",A},"no").replacements.A
  assert.notEqual(a.E[0],a.E[1])
  assert.equal(a.P[0],a.P[1])
  assert.equal(a.E[3],a.E[4])
  const G=table(["a","b","u","v"],[[I("a"),"a"],[I("b"),"b"],[M("a","a"),"u"],[M("b","b"),"v"],["a","b"]])
  const p=run({mode:"replace",A:G},"yes").replacements.A
  assert.deepEqual(p.vertices,[0,0,1,1])
  assert.deepEqual(p.operations,[["I",0,0],[1,0,0,1]])
  assert.deepEqual(p.proof.order,[1])
})

test("All lower-axis operations and every periodic component survive substitution",()=>{
  const A=table(["a","b","c","d"],[[I("a"),"b"],[I("b"),"c"],[I("c"),"a"],[I("d"),"d"],[M("c","c",3),"c"]],"c")
  const r=run({mode:"minimum",A},"yes")
  assert.deepEqual(r.replacements.A.W,[0,1,2,3])
  assert.deepEqual(r.compiled.A.s,[2,0,1,3])
  assert.deepEqual(r.compiled.A.compositions,[[3,2,2,2],[2,1,1,1],[1,0,0,0]])
  assert.deepEqual(r.extraction.A.cycle,[0,1,2])
  assert.deepEqual(r.reduced.A,{rows:[[1],[2],[3]],phase:2,rank:0})
})


test("The declaration order, every name and the actual root bind the certificate",()=>{
  const q={mode:"minimum",A:rankTwo()},r=run(q,"yes")
  for(const alter of [
    c=>c.work++,c=>c.question.A.root=0,c=>c.question.A.declarations.reverse(),
    c=>c.replacements.A.E[0]++,c=>c.replacements.A.P[0]++,c=>c.replacements.A.W.pop(),
    c=>c.replacements.A.proof.order.push(0),c=>c.input.question.A.names[0]="other",
    c=>c.input.extraction.A.trace.at(-1)[1]++,c=>c.input.orbit.answer="no",
    c=>delete c.input,c=>c.extra=true
  ]) {
    const c=structuredClone(r.certificate)
    alter(c);fail(verify(q,c))
  }
  const bad={mode:"minimum",A:isolated("e")}
  const blocked=run(bad,"blocked").certificate
  blocked.input=r.certificate.input
  fail(verify(bad,blocked))
  const other={mode:"replace",A:table(["e","x","y"],[loop,fresh,["y",I("x")]])}
  const c=run(other,"yes").certificate
  c.replacements.A.proof.order.reverse()
  fail(verify(other,c))
  const two={mode:"replace",A:table(["e","x","y"],[loop,fresh,["y",M("e","e",2)]])}
  const positive=run(two,"yes").certificate
  positive.replacements.A.proof.order.reverse()
  assert.equal(verify(two,positive).answer,"yes")
})

test("Depth, size, malformed declarations and budget failures carry no spectral answer",()=>{
  const q={mode:"minimum",A:inside("e")}
  fail(solve(q,{work:0}),"exhausted")
  fail(solve(q,{work:100000001}))
  fail(solve(q,{work:-1}))
  fail(solve(q,{work:-0}))
  fail(solve(q,{max:1}))
  fail(solve({mode:"other",A:q.A}),"unsupported")
  for(const change of [
    a=>a.names.push("e"),a=>a.names.pop(),a=>a.names.push("unintroduced"),
    a=>a.declarations.unshift(["let",0]),a=>a.declarations.push(["name",0]),
    a=>a.terms[0]=["s",0],a=>a.terms.push(["name",0]),a=>a.root=null,
    a=>a.terms[0]=["name",1],a=>a.terms[0]=["name",-0],a=>a.extra=0,
    a=>a.terms[0]=["other",0],a=>a.terms[0]=["name",0,0]
  ]) {
    const a=structuredClone(q.A);change(a)
    fail(solve({...q,A:a}))
  }
  fail(solve({mode:"replace",A:q.A}))
  fail(solve({mode:"replace",A:table(["a".repeat(97)],[])}),"exhausted")
  for(const k of [1500,8193,Number.MAX_SAFE_INTEGER])
    fail(solve({mode:"minimum",A:inside(M("e","e",k))}),"exhausted")
  for(const op of ["s","compose"]) {
    const A={names:["e"],terms:[["name",0],I(0)],declarations:[["name",0],["eq",1,0]],root:1}
    for(let i=1;i<512;i++) {
      if(i===511)run({mode:"minimum",A},"no")
      A.terms.push(op==="s"?s(i):M(i,i,0))
      A.root++
    }
    fail(solve({mode:"minimum",A}),"exhausted")
  }
  let reads=0
  const input=structuredClone(q)
  Object.defineProperty(input,"A",{enumerable:true,get(){reads++;return q.A}})
  fail(solve(input))
  assert.equal(reads,0)
  const cyclic=structuredClone(q);cyclic.A.terms.push(cyclic)
  fail(solve(cyclic))
  run({mode:"replace",A:table(["__proto__","constructor"],[[I("__proto__"),"constructor"],[I("constructor"),"__proto__"]])},"yes")
})

