import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkReduction } from '../src/shiros/apps/web/shirlean/reduction-search.mjs'
import { replayReduction } from '../src/shiros/apps/web/shirlean/reduction-check.mjs'

const s = JSON.stringify
const B = (x,y)=>[x,y]
const A = (input,source=0)=>({source,input})
const a='a', two=B(a,a), three=B(two,a)
function repeat(n,term=a,source=0) {
  while(n-->0)term=A(term,source)
  return term
}
const make=(steps,term=repeat(3),templates=[three],d=2)=>s({d,templates,term,steps})
const proof=(source,data,kind='route')=>s({format:'shirlean.reduction/1',source,kind,data})
const run=(source,expected)=>{
  const {certificate,...result}=checkReduction(source)
  assert.equal(result.status,expected)
  assert.equal(result.ok,true)
  const verified=replayReduction(source,s(certificate))
  assert.deepEqual(verified,result)
  return {certificate,...result}
}

test('all lengths for three iterations of a ternary template',()=>{
  for(let n=0;n<=15;n++) {
    const incl=n>=3 && n<=13 && n%2===1
    const q=make(n), r=run(q,incl?'proved':'refuted')
    if(incl) {
      assert.equal(r.stats.leaves,27)
      assert.equal(r.stats.nodes,53)
      assert.equal(r.stats.steps,n)
      assert.equal(r.certificate.data.length,n)
      assert.equal(r.certificate.kind,'route')
      assert.deepEqual(r.result,checkReduction(make(3)).result)
    } else {
      const reason=n<3?'below':n>13?'above':'gap'
      assert.deepEqual(r.bounds,{lower:'3',upper:'13',reason})
      assert.equal(r.certificate.kind,'excluded')
    }
  }
})
test('root address, both ordered sides, and the two unary operators',()=>{
  const q=make(3,repeat(2),[two],1)
  assert.deepEqual(run(q,'proved').certificate.data,[[],[1],[2]])
  const uq=make(2,repeat(2),[two],1)
  assert.deepEqual(run(uq,'proved').certificate.data,[[1,1],[]])
  assert.equal(replayReduction(q,proof(q,[[],[2],[1]])).status,'proved')
  for(const route of [[[],[1],[1]],[[],[2],[2]],[[1],[],[]],[[],[1]],[[1,2],[],[]],[[],[1],[3]]])
    assert.equal(replayReduction(q,proof(q,route)).status,'invalid')
  const bad=replayReduction(uq,proof(uq,[[],[1]]))
  assert.equal(bad.status,'invalid')
  assert.equal(bad.detail.reason,'incomplete')
})
test('zero steps, identity template and a sum of subterms',()=>{
  assert.deepEqual(run(make(0,two,[]),'proved').result,two)
  assert.equal(run(make(1,two,[]),'refuted').bounds.upper,'0')
  assert.deepEqual(run(make(4,repeat(4),[a],Number.MAX_SAFE_INTEGER),'proved').result,a)
  const sum=B(A(repeat(2),1),A(A(a,1)))
  for (let n=4;n<=10;n++) {
    const got=run(make(n,sum,[three,a]),[5,7,9].includes(n)?'proved':'refuted')
    if(got.bounds) assert.equal(got.bounds.upper,'9')
    else assert.equal(got.stats.leaves,12)
  }
})
test('negative certificates require both exact bounds and the right reason',()=>{
  for(const n of [2,4,14]) {
    const q=make(n), obj=run(q,'refuted').bounds
    for(const change of [{lower:'03'},{lower:3},{upper:'12'},{extra:0},{reason:obj.reason==='above'?'below':'above'}])
      assert.equal(replayReduction(q,proof(q,{...obj,...change},'excluded')).status,'invalid')
  }
  const q=make(7)
  for(const reason of ['below','gap','above',null])
    assert.equal(replayReduction(q,proof(q,{lower:'3',upper:'13',reason},'excluded')).status,'invalid')
})
test('domains of the progression test and the address verifier are distinct',()=>{
  const q=make(1,A(a),[two,three],1)
  assert.equal(checkReduction(q).status,'unsupported')
  assert.equal(replayReduction(q,proof(q,[[]])).status,'proved')
  const neg=make(0,A(a),[two,three],1)
  assert.equal(replayReduction(neg,proof(neg,{lower:'1',upper:'1',reason:'below'},'excluded')).status,'unsupported')
  const both=make(3,A(A(a,1)),[two,three],1)
  assert.equal(checkReduction(both).status,'unsupported')
  assert.deepEqual(replayReduction(both,proof(both,[[],[2],[1]])).result,[three,three])
})
test('large multiplicities, exact bounds, and a large endpoint',()=>{
  const many=(n)=>n?B(many(n-1),many(n-1)):a
  const q=make(0,repeat(12),[many(6)],63)
  assert.equal(run(q,'refuted').bounds.upper,String((64n**12n-1n)/63n))
  const heavy=make(18,repeat(18),[two],1)
  const x=checkReduction(heavy)
  assert.equal(x.status,'exhausted')
  assert.equal(x.detail.reason,'nodes')
  assert.equal(run(make(17,repeat(18),[two],1),'refuted').bounds.lower,'18')
})
test('source binding, strict JSON and proof envelope',()=>{
  const q=make(5), obj=run(q,'proved').certificate
  assert.equal(replayReduction(q+'\n',s(obj)).status,'invalid')
  assert.equal(replayReduction('\ufeff'+q,s(obj)).status,'invalid')
  assert.equal(run('\ufeff'+q,'proved').certificate.source,'\ufeff'+q)
  for(const invalid of [{...obj,format:'shirlean.reduction/2'},{...obj,kind:'forged'},{...obj,extra:true},null,[]])
    assert.equal(replayReduction(q,s(invalid)).status,'invalid')
  for (const body of ['"steps":5,"\\u0073teps":5','"steps":-0','"steps":5e0','"steps":5.0','"steps":9007199254740992','"steps":5,"__proto__":{}'])
    assert.equal(checkReduction(q.replace('"steps":5',body)).status,'invalid')
  assert.equal(replayReduction(q,s(obj).replace('"data":','"data":[],"data":')).status,'invalid')
  assert.equal(replayReduction(q,s(obj).replace('"data":','"data":null,"\\u0064ata":')).status,'invalid')
})
test('malformed data invalidate the term even for a negative proof',()=>{
  for (const q of [make(2,[]),make(2,A(a,1)),make(2,A(a,-1)),make(2,[a,a,a]),make(2,A(a),[A(a)]),
    make(2,A(a),[a],0),make(2,A(a),[a],-2),make(2,{...A(a),extra:42}),make(2,a,[null]),make(2,'b')]) {
    assert.equal(checkReduction(q).status,'invalid')
    assert.equal(replayReduction(q,proof(q,{lower:'0',upper:'0',reason:'above'},'excluded')).status,'invalid')
  }
})
test('work, depth and step limits never refute a request',()=>{
  for (const [n,status] of [[7,'proved'],[4,'refuted']]) {
    const q=make(n), out=run(q,status)
    assert.equal(checkReduction(q,{work:0}).status,'exhausted')
    assert.equal(replayReduction(q,s(out.certificate),{work:0}).status,'exhausted')
    assert.equal(replayReduction(q,s(out.certificate),{work:-1}).status,'invalid')
  }
  assert.equal(checkReduction(make(100001)).status,'exhausted')
  assert.equal(checkReduction(make(1,repeat(26))).status,'exhausted')
})

