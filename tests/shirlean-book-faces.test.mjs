import test from 'node:test'
import assert from 'node:assert/strict'
import {check,replay,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs'
import {catalog} from '../src/shiros/apps/web/shirlean/book-index.mjs'
const input=new Map(catalog.map(q=>[q.id,q]))
function audit(id,changes){
  const {source}=input.get(id)
  const run=check(source)
  assert.equal(run.ok,true,JSON.stringify(run.issue))
  const cert=JSON.parse(JSON.stringify(run.certificate))
  assert.equal(replay(source,cert).ok,true)
  const del=structuredClone(cert);del.answers.pop()
  assert.equal(replay(source,del).ok,false,'short proof '+id)
  assert.equal(replay(source+' ',cert).ok,false,'whitespace accepted '+id)
  assert.equal(replay(input.get(id==='CorePartial'?'CoreFaces':'CorePartial').source,cert).ok,false)
  assert.equal(check(formatSource(source)).ok,true)
  for (const [from,to] of changes) {
    const other=source.replace(from,to)
    assert.notEqual(source,other,from)
    const res=check(other)
    assert.equal(res.ok,false,[id,from,to].join(' '))
    assert.ok(!['limit','syntax'].includes(res.issue.code),JSON.stringify(res.issue))
    assert.equal(replay(other,cert).ok,false)
  }
}
test('All book IDs are unique, and labels agree with the downloadable files',()=>{
  assert.equal(catalog.length,input.size)
  const stable=new Set()
  for(const q of catalog){
    assert.equal(q.id+'.shir',q.file)
    assert.match(q.id,/^[A-Za-z][-\w]*$/)
    assert.ok(!stable.has(q.id.toLowerCase()))
    stable.add(q.id.toLowerCase())
    assert.ok(q.scope.trim() && q.title.trim() && q.targets.length)
    assert.ok(!q.source.includes('\r') && !q.source.includes('\uFEFF'))
    assert.ok(['instance','separate','rule','classification'].includes(q.level),q.level)
  }
})
test('1.1.13–20, the matching j faces do not assert a comparison or strict lifting',()=>{
  audit('CoreFaces',[
    ['source(p,j+d) == source(x,j+d)','source(p,j+d) == source(y,j+d)'],
    ['target(U) == compose(g,f)','target(U) == compose(f,g)'],
    ['let h = arrow(U,V)','let h = arrow(V,U)'],
    ['separate(U,V)','prove U == V'],
    ['noArrow(U,V)','let requested = findArrow(U,V)']
  ])
})
test('1.1.30, restriction of the source equality requires its seam',()=>{
  audit('CorePartial',[
    ['show u == source(x,k)','show u == x'],
    ['assume source(y,3) == target(x,3)',''],
    ['separate(x,a)','prove x == a']
  ])
})
test('SM97.4–8, independent side witnesses and the two corrected faces',()=>{
  audit('TwoWitnesses',[
    ['assume compose(alpha, alpha, axis=2) == o',''],
    ['assume compose(beta, beta, axis=2) == o',''],
    ['noArrow(o, p)','let requested = findArrow(o, p)'],
    ['let beta = arrow(q, o)','let beta = arrow(p, o)']
  ])
  audit('SeparateAxes',[
    ['let beta = y','let beta = x'],
    ['let beta = y','let beta = o'],
    ['assume compose(y, y, axis=2) == o',''],
    ['R = node(beta, axis=1','R = node(alpha, axis=1']
  ])
  audit('markedPair',[
    ['left=[O,O,W]','left=[O,O,O]'],
    ['right=[O,O,W]','right=[O,W,O]']
  ])
})
test('SM107, contraction is compatible with the two distinct absorbing positions',()=>{
  audit('CoreAbsorb',[
    ['[w,c,o]','[o,c,o]'],
    ['[w,c,o]','[w,o,o]'],
    ['separate(a,d)','prove a == d'],
    ['noArrow(c,o)','let requested = findArrow(c,o)']
  ])
})

test('SM99, both deepest contractions and both upper corrections have checked endpoints',()=>{
  audit('TailSquare',[
    ['assume source(l) == target(l)',''],
    ['assume source(r) == target(r)',''],
    ['[identity(d),d,o,o,o]','[identity(c),d,o,o,o]'],
    ['[identity(d),d,o,o,o]','[identity(d),o,d,o,o]']
  ])
})
test('A query can report no old witness, while a binding requires a witness',()=>{
  const src=input.get('CoreFaces').source.replace('noArrow(U,V)','findArrow(U,V)')
  const run=check(src)
  assert.equal(run.ok,true)
  assert.ok(run.stats.excluded>=3)
  assert.equal(replay(src,run.certificate).ok,true)
})
