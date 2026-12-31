import test from 'node:test'
import assert from 'node:assert/strict'
import {budget} from '../src/shiros/apps/web/shirlean/record-native.mjs'
import {createCommonSession} from '../src/shiros/apps/web/shirlean/common-weak.mjs'
import {replayLazyAdmissions} from '../src/shiros/apps/web/shirlean/lazy-admission-replay.mjs'

// The empty presentation has exactly one block and no marker. This fixture
// is written directly in the record grammar and has no builder dependency.
function empty() {
  const format='shirlean-record/graded/3'
  const problem={mode:'graded',names:[],dims:[],assumptions:[],symbols:[],lines:[],goal:['ok']}
  const grading={names:[],records:[],comparisons:[],rows:[],symbols:[],goal:null}
  const ground={format:format+'/empty',source:'',answers:[]}
  const block={format,problem,grading,ground,comparisons:[],records:[],trace:[],admissions:[]}
  return {format:'shirlean/common-candidate/lazy-graded-admission/1',
    grading:{symbols:[]},admissions:[],trace:[],blocks:[block]}
}
function replay(rows,certificate,work) {
  const spend=budget(work===undefined?{}:{work})
  return replayLazyAdmissions({spend,admissionSymbols:()=>rows},certificate)
}

test('graded admissions replay snapshots the exact empty initial block and accounts for its last unit',()=>{
  const c=empty(),cost=JSON.stringify(c.blocks[0]).length+1
  const r=replay([],c,cost)
  assert.deepEqual(r,{ok:true,status:'proved',certificate:c})
  assert.equal(replay([],c,cost-1).status,'limit')
  c.blocks[0].ground.source='.'
  assert.deepEqual(r.certificate,empty())
  assert.equal(replay([],c).status,'invalid')
  for(const alter of [
    c=>c.blocks.pop(),c=>c.blocks.push(c.blocks[0]),c=>c.grading.symbols.push({}),
    c=>c.trace.push([]),c=>c.admissions.push({}),c=>c.blocks[0].problem.names.push('P'),
    c=>c.blocks[0].ground.answers.push({}),c=>c.blocks[0].grading.rows.push(0),
    c=>c.blocks[0].grading.goal=1,c=>c.format+='.',c=>c.extra=true
  ]) {
    const x=empty()
    alter(x)
    assert.equal(replay([],x).status,'invalid')
  }
  let called=false
  Object.defineProperty(c,'blocks',{get(){called=true;return []}})
  assert.equal(replay([],c).status,'invalid')
  assert.equal(called,false)
})

test('a hidden family omitted from the output DAG still requires complete admission',()=>{
  const s=createCommonSession(budget({}),true),a=s.name('A',0)
  s.seal()
  assert.equal(replayLazyAdmissions(s,empty()).status,'invalid')
  s.export([a])
  assert.equal(replayLazyAdmissions(s,empty()).status,'proved')
  const P=s.I(a),Q=s.struct(P).candidate
  assert.equal(Q,s.I(s.t(P)))
  assert.deepEqual(s.export([a]).symbols,[])
  assert.deepEqual(s.admissionSymbols(),[['left',null,0],['right',null,0]])
  const taken=s.admissionSymbols()
  taken[0][2]=1
  assert.equal(s.admissionSymbols()[0][2],0)
  assert.equal(replayLazyAdmissions(s,empty()).status,'invalid')
})

test('graded marker forest checks original context, branches and safe dimensions before the proposed table',()=>{
  const a=['omegaK',1,1],q=['candidate',0,1],l=['left',0,1],r=['right',0,1]
  const c=empty()
  for(const rows of [[a,a],[a,q,l,r,r],[q],[a,q,r],[a,l,r],[a,q,l],[a,q,l,['right',0,2]],
    [['candidate',null,0]],[['joinK',2,1]],[['omegaH',2,2]],[['left',null,0]],
    [['left',null,0],['right',null,0],['left',1,0],['right',1,0]]]) {
    const result=replay(rows,c)
    assert.equal(result.status,'invalid')
    assert.doesNotMatch(result.issue.message,/局部证明索引/)
  }
  const m=Number.MAX_SAFE_INTEGER
  for(const rows of [[['omegaK',1,m]],[['left',null,m-1]],Array(1601).fill(a)])
    assert.equal(replay(rows,c).status,'limit')
  // A legal forest reaches the certificate comparison, where the missing
  // marker rows are caught. The dimensions include the last safe output.
  for(const rows of [[a,q,l,r],[['omegaK',1,m-1]],[['left',null,0],['right',null,0]]])
    assert.match(replay(rows,c).issue.message,/局部证明索引/)
})

