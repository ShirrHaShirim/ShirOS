import test from 'node:test'
import assert from 'node:assert/strict'
import {isOrbitInputSource as is,parseOrbitInputSource as parse,formatOrbitInputSource as format,
  orbitInputLocation as locate} from '../src/shiros/apps/web/shirlean/orbit-input-source.mjs'
import {isOrbitSource} from '../src/shiros/apps/web/shirlean/orbit-source.mjs'
import {solveOrbitInput as solve} from '../src/shiros/apps/web/shirlean/orbit-input.mjs'
import {verifyOrbitInput as verify} from '../src/shiros/apps/web/shirlean/orbit-input-verify.mjs'

const header='orbitInput minimum T'
const head='table T {\n    name e\n    s(e) = e\n    t(e) = e\n    identity(e) = e\n'
const base=header+'\n'+head+'    compose(e, e) = e\n    root e\n}'
const pair='orbitInput minimum Pair\n\ntable Pair {\n    name a, b, e\n    s(a) = b\n    t(a) = b\n    identity(a) = b\n    s(b) = a\n    t(b) = a\n    identity(b) = a\n    s(e) = e\n    t(e) = e\n    identity(e) = e\n    compose(b, b, axis=2) = b\n    compose(a, a) = a\n    let w = compose(b, b)\n    root identity(w)\n}'
const member=base.replace('minimum','member')+'\nsequence {\n    prefix []\n    block [2, 3]\n    step 2\n}'

function checked(text,expected) {
  const ast=parse(text)
  const clean=format(text)
  assert.equal(format(clean),clean)
  const again=parse(clean)
  assert.deepEqual(again.question,ast.question)
  const result=solve(ast.question)
  assert.equal(result.status,expected)
  const proof=JSON.parse(JSON.stringify(result.certificate))
  const replay=verify(again.question,proof)
  assert.equal(replay.status,'verified')
  assert.equal(replay.answer,expected)
  assert.deepEqual(replay.reduced,result.reduced)
  assert.deepEqual(replay.extraction,result.extraction)
  return result
}
function fail(source,line,column,code='syntax') {
  for (const read of [parse,format]) {
    assert.throws(()=>read(source),error=>{
      assert.equal(error.name,'ShirLeanIssue')
      assert.equal(error.code,code)
      assert.equal(error.line,line)
      assert.equal(error.column,column)
      return true
    })
  }
}

test('orbitInput is distinct from closed orbit tables and ordinary instructions',()=>{
  assert(is(pair))
  assert(!isOrbitSource(pair))
  for(const other of ['orbit minimum T','orbitInput2 minimum T','eliminate graded',
    'name x\n'+pair,'# orbitInput minimum T',false,'',{},null]) assert(!is(other))
  const s='// first\r\n  -- second\r\n  '+base.replaceAll('\n','\r\n')
  const p=parse(s)
  assert.equal(p.kind,'orbit-input')
  assert.equal(p.source,s)
  assert.equal(p.raw,'  '+header)
  assert.equal(p.line,3)
  assert.equal(p.first,3)
  assert.equal(p.question,p.problem)
  assert.deepEqual(p.refs,{A:'T'})
  assert.deepEqual(p.question,{mode:'minimum',A:{
    names:['e'],s:[0],t:[0],I:[0],compositions:[[1,0,0,0]],terms:[['name',0]]
  }})
  fail('orbit minimum T',1,1)
  fail(base.replace('T {','T closed {'),2,9)
  fail(base.replace('minimum T','minimum Empty'),2,7)
  fail(base.replace('minimum T','full T <= T'),1,22)
  fail(base.replace('minimum T','full T <= U'),9,2)
  fail(base+'\nroot e',10,1)
})

test('orbitInput source positions cover elements, records, terms, multiline calls and aliases',()=>{
  const p=parse(pair)
  assert.deepEqual(p.question.A.s,[1,0,2])
  assert.deepEqual(p.question.A.compositions,[[2,1,1,1],[1,0,0,0]])
  assert.deepEqual(p.question.A.terms,[['name',1],['name',1],['compose',1,0,1],['I',2]])
  assert.deepEqual(locate(p,{table:'A',field:'names',index:1}),{line:4,column:13,last:4})
  assert.deepEqual(locate(p,{table:'A',field:'t',index:1}),{line:9,column:5,last:9})
  assert.deepEqual(locate(p,{table:'A',field:'compositions',index:0,subindex:0}),{line:14,column:24,last:14})
  assert.deepEqual(locate(p,{table:'A',field:'terms',index:2}),{line:16,column:13,last:16})
  assert.deepEqual(locate(p,{table:'A',field:'terms',index:2,subindex:3}),{line:16,column:24,last:16})
  assert.deepEqual(locate(p,{table:'__proto__',field:'names',index:0}),p.locations.header)
  const multiline=pair.replace('identity(w)','I (compose(  # known\n  w,w,axis = 0))')
  const q=parse(multiline)
  assert.deepEqual(locate(q,{table:'A',field:'terms',index:3}),{line:17,column:13,last:18})
  assert.deepEqual(q.question.A.terms.slice(-2),[['compose',0,2,2],['I',3]])
  assert.match(format(multiline),/identity\(compose\(  # known\n        w, w, axis=0\)\)/)
  checked(multiline,'yes')
})

test('orbitInput the last term is the root, including an earlier alias',()=>{
  const original=checked(pair,'yes')
  assert.deepEqual(original.reduced.A,{phase:0,rank:2,rows:[[1],[2]]})
  assert.equal(original.summary.A.minimum,'3')
  assert.deepEqual(original.extraction.A.cycle,[0,1])
  assert.deepEqual(original.extraction.A.trace,[[1,0],[1,0],[1,1],[0,2]])
  const older=pair.replace('root identity(w)','let unused = e\n    root w')
  assert.deepEqual(parse(older).question.A.terms.at(-1),['compose',1,0,1])
  assert.deepEqual(checked(older,'yes').reduced.A,{phase:1,rank:1,rows:[[1],[2]]})
  const empty=checked(pair.replace('root identity(w)','root e'),'no')
  assert.deepEqual(empty.extraction.A.cycle,[2])
  assert.equal(empty.summary.A.minimum,null)
  const long=base.replace('root e','root target(source(identity(e, 2), times=2))')
  assert.deepEqual(parse(long).question.A.terms,[['name',0],['I',0],['I',1],['s',2],['s',3],['t',4]])
  checked(long,'yes')
})

test('orbitInput all four query forms preserve ordering and the binding of a replay',()=>{
  const right='table U {\n name e\n s(e)=e\nt(e)=e\nI(e)=e\nroot e\n}'
  const both=base.replace('minimum T','full T <= U')+'\n'+right
  const negative=checked(both,'no')
  checked(both.replace('full','ordinary'),'no')
  checked(both.replace('I(e)=e','I(e)=e\ncompose(e,e)=e'),'yes')
  checked(member,'yes')
  const seq=member.replace('step 2','step 1')
  checked(seq,'no')
  const parsed=parse(member.replace('prefix []','prefix [2, 1, 1]').replace('[2, 3]','[2, 2, 1]'))
  assert.deepEqual(parsed.question.prefix,[2,1,1])
  assert.deepEqual(parsed.question.block,[2,2,1])
  assert.equal(locate(parsed,{field:'block',index:1}).line,12)
  for (const t of [both.replace('full','ordinary'),both.replace('root e','root identity(e)'),
    both.replace('compose(e, e) = e\n','')]) {
    assert.equal(verify(parse(t).question,negative.certificate).status,'invalid')
  }
  assert.equal(verify(parse(both).question,negative.certificate,{work:1000000}).status,'invalid')
  assert.equal(solve(parse(both).question,{work:0}).status,'exhausted')
})

test('orbitInput misplaced declarations, ill-typed entries and size bounds',()=>{
  fail(base.replace('name e','name e, e'),3,13)
  fail(base.replace('s(e) = e','s(e) = y'),4,12)
  fail(base.replace('s(e) = e','s(e) == e'),4,10)
  fail(base.replace('s(e) = e','s(e) = identity(e)'),4,12)
  fail(base.replace('    t(e) = e\n',''),3,10)
  fail(base.replace('    t(e) = e','    s(e) = e'),5,7)
  fail(base.replace('    t(e) = e','    name z'),5,5)
  fail(base.replace('e, e)','e, e, axis=0)'),7,24)
  fail(base.replace('root e','compose(e,e)=e\n root e'),8,5)
  fail(base.replace('root e','root missing'),8,10)
  fail(base.replace('root e','let e = e\nroot e'),8,9)
  fail(base.replace('root e','let x = t(x)\nroot x'),8,15)
  fail(base.replace('root e','root s(e, times=0)'),8,21)
  fail(base.replace('root e','root s(e, 9007199254740991)'),8,15,'limit')
  fail(base.replace('root e','root s(e, 9007199254740992)'),8,15,'limit')
  fail(base.replace('root e','root s(e, -0)'),8,15)
  fail(base.replace('root e','root s(e);'),8,14)
  fail(base.replace('root e','root s(e'),8,11)
  fail(base.replace('root e','root process(e)'),8,10)
  fail(base.replace('root e','root {"name":0}'),8,11)
  fail(member.replace('block [2, 3]','block []'),12,12)
  fail(member.replace('step 2','step -0'),13,10)
  fail('\n'.repeat(1000),1,1,'limit')
  fail(' '.repeat(65537),1,1,'limit')
  fail('orbitInput minimum '+'a'.repeat(97),1,20,'limit')
})

test('orbitInput checks the whole table and actual seams even outside the selected cycle',()=>{
  for (const [text,field,line] of [
    [pair.replace('s(e) = e','s(e) = b'),'s',11],
    [pair.replace('    compose(a, a) = a\n',''),'compositions',14],
    [pair.replace('axis=2) = b','axis=2) = a'),'compositions',14],
    [pair.replace('root identity(w)','root compose(a,b)'),'terms',17],
    [pair.replace('root identity(w)','root compose(a,b,axis=0)'),'terms',17],
    [pair.replace('let w = compose(b, b)','let w = compose(a, b)').replace('root identity(w)','root e'),'terms',16]
  ]) {
    const ast=parse(text),r=solve(ast.question)
    assert.equal(r.status,'invalid')
    assert.equal(r.location.field,field)
    assert.equal(locate(ast,r.location).line,line)
    assert(!('answer' in r))
  }
  // q and h share phase and return count. They have different roots.
  const diff=base.replace('root e','let q = compose(e,e,axis=2)\n    let h = compose(q,q)\n    root compose(q,h,axis=0)')
  assert.equal(solve(parse(diff).question).status,'invalid')
  checked(diff.replace('axis=0','axis=1'),'yes')
})
