import assert from 'node:assert/strict'
import {isFiniteAxisSource as is, parseFiniteAxisSource as parse,
  formatFiniteAxisSource as format, finiteAxisLocation as locate} from '../src/shiros/apps/web/shirlean/finite-axis-source.mjs'
import {solveFiniteAxis as solve} from '../src/shiros/apps/web/shirlean/finite-axis.mjs'
import {verifyFiniteAxis as verify} from '../src/shiros/apps/web/shirlean/finite-axis-verify.mjs'

const base="decide substitution Path -> Goal axes 0\n\nsource Path {\n    name o, b, g, h\n    assume s(o) == o\n    assume t(o) == o\n    assume s(b) == o\n    assume t(b) == o\n    assume s(g) == o\n    assume t(g) == b\n    assume s(h) == b\n    assume t(h) == identity(o)\n}\n\ntarget Goal {\n    name a, f\n    assume s(a) == a\n    assume t(a) == a\n    assume s(f) == a\n    assume t(f) == identity(a)\n}"
const bad="decide substitution X -> Y axes 1\n\nsource X {\n    name o\n    assume compose(o, o) == o\n    assume s(o) == o\n    assume t(o) == o\n}\n\ntarget Y {\n    name a\n}"
const mixed="decide exponent Mixed ^ Free in first\n\nsource Free {\n    name x\n}\n\ntarget Mixed {\n    name a, b\n    assume s(b) == b\n}"
const outside="decide substitution Free -> Composite axes all\n\nsource Free {\n    name x\n}\n\ntarget Composite {\n    name z\n    assume compose(identity(z), identity(z)) == identity(z)\n}"
assert(is('# goal\n'+base))
assert(!is('eliminate bottomless'))
assert(!is('name x\n'+base))
const all=base.replace('axes 0','axes all')
const first=base.replace('axes 0','axes 1')
for (const [source,expect] of [[base,'no'], [all,'yes'], [first,'yes'], [mixed,'no']]) {
  const sourceText=source.replaceAll(' == ','==').replaceAll('identity(','I(').replaceAll('\n','\r\n')
  const {question}=parse(sourceText)
  const normalized=format(sourceText)
  assert.equal(format(normalized),normalized)
  const reread=parse(normalized)
  assert.deepEqual(reread.question,question)
  const result=solve(question)
  assert.equal(result.status,expect)
  const proof=JSON.parse(JSON.stringify(result.certificate))
  assert.equal(verify(reread.question,proof).answer,expect)
}
const m=parse(mixed)
assert.deepEqual(m.refs,{X:'Free',Y:'Mixed'})
assert.deepEqual(solve(m.question).components,[['a'],['b']])
const valid=solve(parse(all).question)
assert(!verify(parse(first).question,valid.certificate).ok)
assert(!verify(parse(all.replace('axes all','axes 2')).question,valid.certificate).ok)
assert.equal(solve(parse(all).question,{work:0}).status,'exhausted')
assert.equal(solve(parse(outside).question).status,'unsupported')
const ast=parse(bad), failure=solve(ast.question)
assert.equal(failure.status,'invalid')
assert.deepEqual(locate(ast,failure.location),{line:5,column:5,last:5})
assert.throws(()=>parse(base.replace('name a, f','name a, a')),
  e=>e.name==='ShirLeanIssue' && e.code==='syntax' && e.column===13)
console.log('finite-axis source integration passed')
