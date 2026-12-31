import test from 'node:test'
import assert from 'node:assert/strict'
import {check,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs'
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs'
import {checkAxisGoal} from '../src/shiros/apps/web/shirlean/single-axis-check.mjs'
import {axisGoalDrafts,lookupAxisStep} from '../src/shiros/apps/web/shirlean/single-axis-view.mjs'
import {materializeAxisConstruction as full} from '../src/shiros/apps/web/shirlean/single-axis-replay-v2.mjs'
const [small,large]=axisGoalDrafts.map(x=>x.source)
const basic=small.replace('axis-goal','judgments')
const equation=(k,w)=>'axis-goal basic\n[a] : '+[...w].reduceRight((t,d)=>d+'^1('+t+')','(I^'+k+'(a) @'+k+' I^'+k+'(a))')+' == a'
function failure(r,s='invalid'){
  assert.equal(r.ok,false)
  assert.equal(r.status,s,r.issue?.message)
  for(const k of ['claim','answer','expanded','certificate','construction','record','minimumRows'])assert.ok(!Object.hasOwn(r,k))
}
function valid(s,r=check(s)){
  assert.equal(r.judgment,'axis-construction')
  assert.equal(r.ok,true,r.issue?.message)
  assert.equal(r.status,'proved')
  assert.equal(r.certificate.rows,r.stats.steps)
  assert.equal(r.construction.rows,r.stats.steps)
  assert.equal(r.construction.blocks,r.certificate.blocks.length)
  assert.equal(r.certificate.source,s)
  assert.equal(r.certificate.format,'shirlean.axis-construction/1')
  assert.ok(!r.calculated&&!r.minimumRows)
  for(const data of [r.certificate,JSON.stringify(r.certificate)]){
    const a=replay(s,data)
    assert.equal(a.mode,'replay')
    assert.equal(a.status,'proved',a.issue?.message)
    assert.equal(a.summary,r.summary)
    assert.deepEqual(a.construction,r.construction)
  }
  return r
}
test('goal in the file menu: inspect every materialized premise by actual position',()=>{
  const r=valid(small),p=r.certificate,lookup=lookupAxisStep(p)
  assert.deepEqual(r.construction.rows,318)
  assert.equal(r.construction.terms,155)
  assert.equal(r.construction.blocks,35)
  assert.equal(lookup(1).rule,'empty')
  assert.equal(lookup(264).rule,'form.M')
  assert.deepEqual(lookup(264).args,[24])
  assert.deepEqual(lookup(318).premises,[315,317])
  for(const i of [-1,0,319,1.5,NaN,'1'])assert.equal(lookup(i),null)
  const v=full(small,p)
  assert.ok(v.ok,v.issue?.message)
  assert.equal(replay(v.expanded,v.record).status,'proved')
  for(const [i,[rule,,premises]] of v.record.steps.entries()){
    const z=lookup(i+1)
    assert.equal(z.rule,rule)
    assert.deepEqual(z.premises,premises)
    assert.ok(z.premises.every(k=>k>0&&k<=i))
  }
})
test('ordinary goal input stays a one-line list until a derivation is requested or replayed',()=>{
  assert.equal(check(basic).status,'notDerivation')
  for(const [at,n] of [[0,411],[1,320],[3,318],[4,318],[undefined,318]]){
    const r=valid(basic,checkAxisGoal(basic,{},at))
    assert.equal(r.stats.steps,n)
    assert.equal(full(basic,r.certificate).record.steps.length,n)
  }
  failure(checkAxisGoal(basic,{},24))
  failure(checkAxisGoal(equation(1,'s'),{},0),'unsupported')
})
test('axis 4096: the 23 blocks are verified, ordinary output has a separate capacity limit',()=>{
  const r=valid(large)
  assert.equal(r.construction.rows,49163)
  assert.equal(r.construction.blocks,23)
  assert.equal(r.construction.axis,4096)
  assert.ok(JSON.stringify(r.certificate).length<1500)
  failure(full(large,r.certificate),'exhausted')
  const step=lookupAxisStep(r.certificate)
  assert.deepEqual(step(11*4096).args,[4096])
  assert.equal(step(49163).rule,'trans')
  assert.equal(step(49164),null)
  failure(replay(large,r.certificate,{work:1000}),'exhausted')
  failure(check(large,{work:1000}),'exhausted')
})
test('forming versus evaluating, zero faces and positive powers with separate lexer limits',()=>{
  const term='axis-goal basic\n[a] : formed((I^1(a) @1 I^1(a)))'
  for(const s of [term,term+'\n']){
    const r=valid(s)
    assert.equal(r.stats.steps,11)
    assert.equal(formatSource(s),s)
    failure(replay(s+'\n',r.certificate))
  }
  for(const n of [128,129,255,256,257]){
    const s=term.replace('formed(','formed(t^'+n+'(')+')'
    const r=valid(s)
    assert.equal(r.stats.steps,11+n)
    const v=full(s,r.certificate)
    assert.equal(replay(v.expanded,v.record).stats.steps,11+n)
  }
  failure(check(large.replace('s^1','s^2')),'unsupported')
  failure(check(large.replace('I^4096','I^4095')),'unsupported')
  failure(check(large.replace('s^1','s^01')))
  failure(check(large+'\n'))
  failure(check(term.replaceAll('^1','^32769').replace('@1','@32769')),'exhausted')
})
test('all boundary words up through length seven, reverify each small derivation in the ordinary kernel',()=>{
  let count=0
  for(let k=1;k<=7;k++)for(let i=0;i<2**k;i++){
    const w=i.toString(2).padStart(k,'0').replaceAll('0','s').replaceAll('1','t')
    const s=equation(k,w),r=check(s)
    assert.equal(r.status,'proved',w)
    assert.ok(r.stats.steps<=16*k-1||k===3)
    const v=full(s,r.certificate)
    assert.ok(v.ok,v.issue?.message)
    assert.equal(v.record.steps.length,r.stats.steps)
    assert.equal(replay(v.expanded,v.record).status,'proved')
    count++
  }
  assert.equal(count,254)
})
test('independent interpreter accepts a longer valid proof and rejects a false minimum or source',()=>{
  const s=equation(3,'stt')
  const p=valid(s,checkAxisGoal(s,{},0)).certificate
  assert.notEqual(p.rows,check(s).certificate.rows)
  failure(replay(s,{...p,minimumRows:p.rows}))
  failure(replay(s,{...p,format:'shirlean.judgments/1'}))
  const t=equation(3,'tss')
  failure(replay(t,{...p,source:t}))
  failure(replay(s,JSON.stringify(p).replace('"rows":','"r\\u006fws":1,"rows":')))
  failure(replay(s,JSON.stringify(p).replace('"rows":'+p.rows,'"rows":'+p.rows+'.0')))
  failure(replay(s,JSON.stringify(p).replace('"blocks":','"__proto__":{}, "blocks":')))
  failure(replay(s,{...p,rows:p.rows-1}))
  failure(replay(s,{...p,rows:p.rows+1}))
})
test('replay rejects an unformed composite, an affirmative self-reference and reversed boundary directions',()=>{
  const base=check(small).certificate
  for(const fn of [
    blocks=>blocks[0][1][0][2].push(1),
    blocks=>blocks[0][1][1][2][0]=2,
    blocks=>blocks[1][1][0][2][0]=[3,'+',2],
    blocks=>blocks[1][1][0][2][0]=[3,'-',1],
    blocks=>blocks.flatMap(b=>b[1]).find(r=>r[0]==='form.M')[1][0]=23,
    blocks=>blocks.flatMap(b=>b[1]).find(r=>r[0]==='main.s')[0]='main.t',
    blocks=>blocks.flatMap(b=>b[1]).find(r=>r[0]==='shallow.t')[0]='shallow.s',
    blocks=>blocks.flatMap(b=>b[1]).find(r=>r[0]==='identity.s')[0]='identity.t'
  ]){
    const p=structuredClone(base)
    fn(p.blocks)
    failure(replay(small,p))
    failure(full(small,p))
  }
})
test('copy of the checked record, malformed arrays and limits are independent of decoding direction',()=>{
  const p=check(large).certificate
  const a=replay(large,p)
  p.blocks.length=0
  assert.equal(a.certificate.blocks.length,23)
  const copy=structuredClone(a.certificate)
  let read=false
  Object.defineProperty(copy,'rows',{get(){read=true;return 49163}})
  failure(replay(large,copy))
  assert.equal(read,false)
  failure(replay(large,{...p,rows:400001}),'exhausted')
  failure(replay(large,{...p,blocks:[[1,Array(33).fill(['empty',[],[]])]]}),'exhausted')
})
