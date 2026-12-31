import {test} from 'node:test'
import assert from 'node:assert/strict'
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs'
import {showAnalysis} from '../src/shiros/apps/web/shirlean/judgment-analysis.mjs'
import {searchJudgmentMinimum as search} from '../src/shiros/apps/web/shirlean/judgment-minimum-check.mjs'
import {verifyJudgmentMinimum as verify} from '../src/shiros/apps/web/shirlean/judgment-minimum-replay.mjs'
import {verifyJudgments} from '../src/shiros/apps/web/shirlean/judgment-replay.mjs'

const [basic,direct,zero,expected]=[
  "judgments basic\nok []\nok [a]\n[a] : formed(a)\n[a] : a == a\nok [a,b]\n[a,b] : a == a\n",
  "judgments direct\nok []\nok [a]\nok [a,b]\n[a,b] : formed(a)\n[a,b] : a == a\n",
  "judgments zero\nok []\nok [a]\n[a] : formed(a)\n[a] : a == a\n[a] : formed(a @0 a)\nok [a,b]\n[a,b] : formed(a)\n[a,b] : formed(a @0 a)\n[a,b] : (a @0 a) == a\n",
  "judgments zero\nok []\nok [a]\n[a] : formed(a)\n[a] : a == a\n[a] : formed(a @0 a)\n[a] : compose(a, a, axis=0) == a\nok [a,b]\n[a,b] : (a @0 a) == a"
]
function fields(r){
  return [r.status,r.excludedThrough+1,r.length,r.bound,r.within]
}
function accepted(source,opts,tuple,resource='complete'){
  const r=search(source,opts)
  assert.equal(r.ok,true,JSON.stringify(r.issue))
  assert.deepEqual(fields(r),tuple)
  assert.equal(r.resource,resource)
  const c=r.certificate,file=JSON.stringify(c)
  assert.equal(c.format,'shirlean.judgments.minimum/2')
  assert.equal(c.upper.source,source)
  assert.equal(c.proof.source,r.candidate)
  assert.deepEqual(Object.keys(c).sort(),['bound','format','negative','proof','status','upper'])
  assert.equal(r.before,c.upper.steps.length)
  assert.equal(c.proof.steps.length,r.length)
  assert.equal(c.negative.layers.length-1,r.excludedThrough)
  for(const result of [verify(source,c),verify(source,file),replay(source,file)]){
    assert.equal(result.ok,true,JSON.stringify(result.issue))
    assert.deepEqual(fields(result),tuple)
    for(const key of ['resource','issue','stats','maxStates'])assert.ok(!Object.hasOwn(result,key))
  }
  return r
}
function reject(result,status='invalid'){
  assert.equal(result.ok,false)
  assert.equal(result.status,status,JSON.stringify(result.issue))
  for(const key of ['claim','summary','candidate','within','excludedThrough'])assert.ok(!Object.hasOwn(result,key))
}
function damage(f){
  const c=structuredClone(sample)
  f(c)
  reject(verify(basic,c))
  reject(replay(basic,JSON.stringify(c)))
}
const sample=search(basic,{bound:5}).certificate

test('Minimum: a shortest derivation can still exceed the requested bound',()=>{
  accepted(basic,{},['minimum',6,6,6,true])
  const r=accepted(basic,{bound:5},['minimum',6,6,5,false])
  assert.equal(r.calculus,'basic')
  assert.match(r.summary,/最短推导有 6 个判断/)
  assert.match(r.summary,/不超过 5/)
})
test('Minimum: exclude up to the requested length, including zero',()=>{
  accepted(basic,{bound:4},['excluded',5,6,4,false])
  accepted(basic,{bound:0},['excluded',1,6,0,false])
  accepted('judgments basic\nok []\n',{bound:0},['minimum',1,1,0,false])
})
test('Minimum: exhausting the state budget separates unknown from already feasible',()=>{
  const r=accepted(basic,{bound:5,maxStates:0},['partial',5,6,5,'unknown'],'exhausted')
  assert.equal(r.maxStates,0)
  assert.match(r.issue.message,/状态数上限/)
  accepted(basic,{maxStates:0},['partial',5,6,6,true],'exhausted')
})
test('Minimum: a lower bound can certify the direct proof before search',()=>{
  const r=accepted(direct,{maxStates:0},['minimum',5,5,5,true])
  assert.equal(r.calculus,'direct')
})
test('Minimum: replace two weakening steps with weakening a zero value',()=>{
  const r=accepted(zero,{},['minimum',8,8,9,true])
  assert.equal(r.calculus,'zero')
  assert.equal(r.candidate,expected)
  assert.equal(r.certificate.proof.steps.at(-1)[0],'weakEq')
  assert.equal(verifyJudgments(r.candidate,r.certificate.proof).ok,true)
})
test('Minimum: ordinary failures carry the first bad judgment, not a lower bound',()=>{
  const gap=direct.replace('judgments direct','judgments basic')
  const r=search(gap)
  reject(r,'notDerivation')
  assert.equal(r.record.failed,4)
  assert.equal(verifyJudgments(gap,r.record).ok,true)
})
test('Minimum: invalid options, work exhaustion and incomplete replays are distinct',()=>{
  for(const options of [{bound:7},{bound:-0},{maxStates:'0'},{work:0},{work:1.5},{maxStates:-1},{states:3},null,[],{work:100000001}]){
    reject(search(basic,options))
  }
  let read=false
  reject(search(basic,{get bound(){read=true;return 1}}))
  assert.equal(read,false)
  reject(search(basic,{work:1}),'exhausted')
  reject(verify(basic,sample,{work:1}),'exhausted')
  reject(replay(basic,JSON.stringify(sample),{work:1}),'exhausted')
})
test('Minimum: reject stale drafts and different final contexts, goals or calculi',()=>{
  for(const s of [basic+'\n',direct,zero])reject(verify(s,sample))
  for(const s of [basic.split('ok [a,b]')[0],direct,basic.replaceAll('b]','c]'),basic.replace('[a,b] : a == a','[a,b] : formed(a)')]){
    const found=search(s)
    assert.ok(found.ok,JSON.stringify(found.issue))
    damage(c=>c.proof=found.certificate.proof)
  }
})
test('Minimum: replay checks premises in both derivations even when their goals match',()=>{
  for(const side of ['upper','proof']){
    damage(c=>c[side].steps[1][2]=[2])
    damage(c=>c[side].steps.at(-1)[2].reverse())
    damage(c=>c[side].steps[2][0]='direct.name')
  }
})
test('Minimum: reject a missing required successor and corrupt dictionaries',()=>{
  damage(c=>c.negative.layers[1]=[])
  damage(c=>c.negative.layers[3].pop())
  damage(c=>c.negative.goals[0]=[0,'term',100])
  damage(c=>c.negative.layers[2][0]=[0,0])
  damage(c=>c.negative.terms[0]=['s',20])
})
test('Minimum: derive the reported status anew and reject extra fields and duplicate JSON keys',()=>{
  damage(c=>c.status='partial')
  damage(c=>c.bound=4)
  damage(c=>c.within=true)
  const bad='{"status":"minimum",'+JSON.stringify(sample).slice(1)
  reject(verify(basic,bad))
  reject(replay(basic,bad))
})
test('Minimum: a valid partial certificate survives replay without a claim of exhaustion',()=>{
  const r=search(basic,{bound:5,maxStates:0})
  const f=JSON.stringify(r.certificate)
  const produced=showAnalysis(basic,r,undefined,undefined,'minimum')
  const opened=showAnalysis(basic,replay(basic,f),f,undefined,'replay')
  assert.equal(produced.analysis.resource,'exhausted')
  assert.equal(produced.analysis.maxStates,0)
  assert.equal(opened.analysis.resource,undefined)
  for(const x of [produced,opened]){
    assert.equal(x.status,'proved')
    assert.equal(x.rows.length,6)
    assert.equal(x.analysis.status,'partial')
    assert.equal(x.analysis.within,'unknown')
    assert.deepEqual(x.certificate,r.certificate)
  }
})
test('Minimum: legacy proofs replay their own lower bound, independently of a stronger modern search',()=>{
  const c={"format":"shirlean.judgments.minimum/1","status":"partial","bound":4,"upper":{"format":"shirlean.judgments/1","source":"judgments direct\nok []\nok [a]\nok [a, b]\n[a, b] : formed(a)\n","steps":[["empty",[],[]],["extendName",[],[1]],["extendName",[],[2]],["direct.name",[0],[3]]],"failed":0},"proof":{"format":"shirlean.judgments/1","source":"judgments direct\nok []\nok [a]\nok [a, b]\n[a, b] : formed(a)\n","steps":[["empty",[],[]],["extendName",[],[1]],["extendName",[],[2]],["direct.name",[0],[3]]],"failed":0},"negative":{"terms":[],"goals":[[0,"ok"],[1,"ok"]],"layers":[[[]],[[0]],[[0,1]]]}}
  const s=c.upper.source
  for(const v of [verify(s,c),replay(s,JSON.stringify(c))]){
    assert.equal(v.ok,true)
    assert.deepEqual(fields(v),['partial',3,4,4,true])
  }
  accepted(s,{maxStates:0},['minimum',4,4,4,true])
  c.status='minimum'
  reject(verify(s,c))
})
