import test from 'node:test'
import assert from 'node:assert/strict'
import { checkForest } from '../src/shiros/apps/web/shirlean/forest-search.mjs'
import { replayForest } from '../src/shiros/apps/web/shirlean/forest-check.mjs'
import { replayReduction } from '../src/shiros/apps/web/shirlean/reduction-check.mjs'
const enc=JSON.stringify
const a='a', P=[a,a], T=[a,P,[P,P]], A=(source,input=a)=>({source,input}), b=A(0),z=[b,b]
const x=[[A(1,b),A(2,z)],z], y=[A(1,[z,z]),A(2,b)]
const request=(term,steps,templates=T,d=1)=>enc({d,templates,term,steps})
const verify=(q,expected)=>{
  const {certificate,...result}=checkForest(q)
  assert.equal(result.status,expected)
  assert(result.ok)
  assert.deepEqual(replayForest(q,enc(certificate)),result)
  if(expected==='proved') assert.deepEqual(replayReduction(q,enc(certificate)),result)
  return {certificate,...result}
}
test('same extrema and labels, different mixed step sets',()=>{
  for(let n=0;n<=16;n++)for(const term of [x,y]) {
    const exists=n>=7&&n<=14&&(term===y||![9,12].includes(n))
    const r=verify(request(term,n),exists?'proved':'refuted')
    if(term===x && n===9)assert.deepEqual([r.forest.rows,r.forest.edges],[127,591])
    if(term===x && n===12)assert.deepEqual([r.forest.rows,r.forest.edges],[141,635])
    if(exists)assert.equal(r.certificate.data.length,n)
  }
})
test('every outgoing choice is checked even when its target is repeated',()=>{
  const q=request([b,b],3)
  const {certificate:c}=verify(q,'refuted')
  assert.deepEqual(c.data,[[1,1],[2],[]])
  for(const data of [[[1],[2],[]],[[1,1],[1],[]],[[1,1],[2],[],[]],[[1,2],[3],[3],[]],[[1,1],[2]],[[],[],[]]])
    assert.equal(replayForest(q,enc({...c,data})).status,'invalid')
  const other=request([b,b],2)
  assert.equal(replayForest(other,enc({...c,source:other})).status,'invalid')
  verify(other,'proved')
})
test('mutation of each of the 1226 target indices and a reordered proof',()=>{
  let changed=0
  for(const n of [9,12]) {
    const q=request(x,n),{certificate:c}=verify(q,'refuted')
    for(const row of c.data)for(let j=0;j<row.length;j++) {
      const old=row[j]
      row[j]=(old+1)%c.data.length
      assert.equal(replayForest(q,enc(c)).status,'invalid')
      row[j]=old
      changed++
    }
    const row=c.data.find(r=>r[0]!==r[1]&&r.length>1)
    assert(row)
    ;[row[0],row[1]]=[row[1],row[0]]
    assert.equal(replayForest(q,enc(c)).status,'invalid')
  }
  assert.equal(changed,1226)
})
test('empty root and the last level have opposite requirements',()=>{
  assert.deepEqual(verify(request(a,0,[]),'proved').certificate.data,[])
  assert.deepEqual(verify(request(a,1,[]),'refuted').certificate.data,[[]])
  assert.deepEqual(verify(request(b,0),'refuted').certificate.data,[[]])
  assert.deepEqual(verify(request(b,1),'proved').certificate.data,[[]])
  const q=request(a,0,[]), wrong=verify(request(b,0),'refuted').certificate
  assert.equal(replayForest(q,enc({...wrong,source:q})).status,'invalid')
  const another=request(A(2,a),1,T,99)
  assert.deepEqual(verify(another,'proved').result,[P,P])
})
test('binding and syntax apply to mixed requests and proofs',()=>{
  const q=request(x,9),{certificate:c}=verify(q,'refuted')
  for(const v of [request(x,9,T,0),request(x,9,[a,A(0)]),request(A(3),0),q.replace('"d":1','"d":1,"d":1')])
    assert.equal(checkForest(v).status,'invalid')
  for(const v of [null,[],{...c,unexpected:true},{...c,source:q+' '},{...c,kind:'route'},{...c,format:'shirlean.forest/2'}])
    assert.equal(replayForest(q,enc(v)).status,'invalid')
  assert.equal(replayForest(q,enc(c).replace('"data":','"data":[],"\\u0064ata":')).status,'invalid')
  assert.equal(replayReduction(q,enc(c)).status,'invalid')
})
test('a resource ceiling is independent of truth',()=>{
  for(const n of [7,9]) {
    const q=request(x,n),r=checkForest(q)
    assert.equal(checkForest(q,{work:0}).status,'exhausted')
    assert.equal(replayForest(q,enc(r.certificate),{work:0}).status,'exhausted')
  }
  assert.equal(checkForest(request(b,10001)).status,'exhausted')
  assert.equal(checkForest(request(A(2,A(2,A(2,A(2,A(2,A(2,A(2,b))))))),20)).status,'exhausted')
  const q=request(x,9),c=verify(q,'refuted').certificate
  assert.equal(replayForest(q,enc({...c,data:Array(4097).fill([])})).status,'exhausted')
})

