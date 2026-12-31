import test from 'node:test'
import assert from 'node:assert/strict'
import {isOrbitSource as is, parseOrbitSource as parse, formatOrbitSource as format, orbitLocation as locate} from '../src/shiros/apps/web/shirlean/orbit-source.mjs'
import {solveOrbit as solve} from '../src/shiros/apps/web/shirlean/orbit.mjs'
import {verifyOrbit as verify} from '../src/shiros/apps/web/shirlean/orbit-verify.mjs'

const sparse = 'table Sparse closed {\n    phase 2\n    rank 0\n    row 0 = [1]\n    row 1 = [2]\n    row 2 = []\n}'
const empty = 'table Empty closed {\n    phase 0\n    rank 0\n    row 0 = []\n}'
const full = 'orbit full Sparse <= Empty\n\n'+sparse+'\n\n'+empty
const minimum = 'orbit minimum Sparse\n'+sparse
const member = 'orbit member Dense\ntable Dense closed {\n    phase 0\n    rank 0\n    row 0 = [1, 2]\n}\nsequence {\n    prefix [4]\n    block [4]\n    step 1\n}'

function check(source,expected) {
  const parsed=parse(source)
  const clean=format(source)
  assert.equal(format(clean),clean)
  assert.deepEqual(parse(clean).question,parsed.question)
  const result=solve(parsed.question)
  assert.equal(result.status,expected)
  const cert=JSON.parse(JSON.stringify(result.certificate))
  const replay=verify(parse(clean).question,cert)
  assert.equal(replay.status,'verified')
  assert.equal(replay.answer,expected)
  assert.deepEqual(replay.summary,result.summary)
  return result
}

function error(text,line,column,code='syntax') {
  for (const fn of [parse,format]) {
    assert.throws(()=>fn(text),e=>{
      assert.equal(e.name,'ShirLeanIssue')
      assert.equal(e.code,code)
      assert.equal(e.line,line)
      assert.equal(e.column,column)
      return true
    })
  }
}

test('orbit recognizer, physical locations and canonical text',()=>{
  for(const other of ['decide substitution X -> Y axes 0','eliminate graded','orbiting full A <= B',
    'name x\n'+full,'# orbit minimum A','# comment',{},null,true]) assert(!is(other))
  const raw='# comment\r\n -- note\r\n  orbit full Sparse<=Empty\r\n'+
    sparse.replace('row 1 = [2]','row 1=[  // here\n2]').replaceAll('\n','\r\n')+'\r\n'+empty
  assert(is(raw))
  const p=parse(raw)
  assert.equal(p.kind,'orbit')
  assert.equal(p.source,raw)
  assert.equal(p.first,3)
  assert.equal(p.line,3)
  assert.equal(p.raw,'  orbit full Sparse<=Empty')
  assert.equal(p.question,p.problem)
  assert.deepEqual(p.refs,{A:'Sparse',B:'Empty'})
  assert.deepEqual(p.question,{mode:'full',A:{rows:[[1],[2],[]],phase:2,rank:0},B:{rows:[[]],phase:0,rank:0}})
  assert.deepEqual(locate(p,{table:'A',field:'rows',index:1}),{line:8,column:5,last:9})
  assert.deepEqual(p.locations.A.axes[1][0],{line:9,column:1,last:9})
  assert.deepEqual(locate(p,{table:'__proto__',field:'rows',index:0}),p.locations.header)
  assert.equal(format(full),full)
  assert.match(format(raw),/row 1 = \[  \/\/ here\n        2\]/)
  check(raw,'no')
})

test('orbit full and ordinary distinguish the two empty families',()=>{
  const a=check(full,'no')
  assert.equal(a.summary.A.minimum,'3')
  assert.equal(a.summary.A.ordinaryEmpty,true)
  assert.equal(a.summary.A.fullEmpty,false)
  assert.deepEqual(a.summary.witness,{kind:'tree',root:'3',top:'4'})
  check(full.replace('full','ordinary'),'yes')
  check('orbit full Empty <= Sparse\n'+empty+'\n'+sparse,'yes')
  check('orbit minimum Empty\n'+empty,'no')
})

test('orbit rank, wrap-around, safety and missing squares',()=>{
  const p=minimum.replace('phase 2','phase 1').replace('rank 0','rank 2')
  assert.equal(check(p,'yes').summary.A.minimum,'5')
  const ring='orbit minimum Ring\ntable Ring closed {\nphase 0\nrank 0\nrow 0 = [2]\nrow 1 = [1]\n}'
  assert.equal(check(ring,'yes').summary.A.minimum,'2')
  const max='orbit minimum Max\ntable Max closed {\nphase 0\nrank 9007199254740991\nrow 0 = [1]\n}'
  assert.equal(check(max,'yes').summary.A.minimum,'9007199254740992')
  error(max.replace('0991','0992'),4,6,'limit')
  error(ring.replace('[1]','[]'),5,10)
  error(minimum.replace('row 0 = [1]','row 0 = []'),6,14)
  error(minimum.replace('row 1 = [2]','row 1 = [\n  3]'),7,3)
})

test('orbit member preserves the order and multiplicity of sequence terms',()=>{
  check(member,'yes')
  check(member.replace('prefix [4]','prefix []').replace('block [4]','block [1, 2]'),'no')
  const p=member.replace('prefix [4]','prefix [2, 1, 1]').replace('block [4]','block [2, 2, 1]').replace('step 1','step 0')
  const m=parse(p)
  assert.deepEqual(m.question.prefix,[2,1,1])
  assert.deepEqual(m.question.block,[2,2,1])
  assert.deepEqual(locate(m,{field:'block',index:1}),{line:9,column:15,last:9})
  check(p,'yes')
  error(member.replace('block [4]','block []'),9,12)
  error(member.replace('prefix [4]','prefix [0]'),8,13)
  error(member.replace('step 1','step -0'),10,10)
  error(member.replace('step 1','step 1.0'),10,11)
  error(member.replace('prefix [4]','prefix [1,]'),8,15)
})

test('orbit strict statement order, table type and diagnostics',()=>{
  error(minimum.replace('closed','raw'),2,14)
  error(minimum.replace('rank 0','rank -0'),4,10)
  error(minimum.replace('phase 2','phase 3'),3,11)
  error(minimum.replace('phase 2','phase 02'),3,11)
  error(minimum.replace('rank 0','phase 0'),4,5)
  error(minimum.replace('row 1','row 0'),6,9)
  error(minimum.replace('[1]','[1,1]'),5,16)
  error(minimum.replace('[1]','[2,1]'),5,16)
  error(minimum.replace('[1]','[true]'),5,14)
  error(minimum.replace('[1]','[[1]]'),5,14)
  error(minimum.replace('[1]','[1'),5,13)
  error(minimum.replace('[1]','[1];'),5,16)
  error(full.replace('<= Empty','<= Sparse'),1,22)
  error(full.replace('table Empty','table Other'),11,7)
  error(minimum+'\nsequence {',9,1)
  error('orbit minimum X\ntable X closed {\nphase 0\nrank 0\n}',5,1)
  error('',1,1)
  error(' '.repeat(65537),1,1,'limit')
  error('\n'.repeat(1000),1,1,'limit')
  error('orbit minimum '+'X'.repeat(97),1,15,'limit')
})

test('orbit replay binds the entire closed table, query, parameters and budget',()=>{
  const a=check(full,'no')
  for(const text of [full.replace('[2]','[]'),full.replace('phase 2','phase 1'),
    full.replace('rank 0','rank 3'),full.replace('full','ordinary')]) {
    assert.equal(verify(parse(text).question,a.certificate).status,'invalid')
  }
  const q=parse(full).question
  assert.equal(solve(q,{work:0}).status,'exhausted')
  assert.equal(verify(q,a.certificate,{work:1000000}).status,'invalid')
  const b=check(member,'yes')
  for(const text of [member.replace('step 1','step 2'),member.replace('prefix [4]','prefix []'),
    member.replace('block [4]','block [5]')]) {
    assert.equal(verify(parse(text).question,b.certificate).status,'invalid')
  }
})
