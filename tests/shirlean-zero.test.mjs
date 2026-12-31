import {test} from 'node:test'
import assert from 'node:assert/strict'
import {check,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs'
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs'
import {translateJudgments} from '../src/shiros/apps/web/shirlean/judgment-translate.mjs'
import {verifyTranslation} from '../src/shiros/apps/web/shirlean/judgment-correspondence.mjs'
import {judgmentDrafts} from '../src/shiros/apps/web/shirlean/judgment-drafts.mjs'

const name='judgments zero\nok []\nok [a]\n[a] : formed(a)\n'
const reflexive=name+'[a] : a == a\n'
const five=reflexive+'[a] : formed(a @0 a)\n'
const eighth=judgmentDrafts.find(x=>x.source.startsWith('judgments zero')).source
const proof=(s,first=0)=>{
  const r=check(s)
  assert.equal(r.ok,true,JSON.stringify(r))
  assert.equal(r.failed,first,r.summary)
  assert.equal(r.status,first?'notDerivation':'proved')
  assert.equal(replay(s,JSON.stringify(r.certificate)).status,r.status)
  return r.certificate
}
function impaired(r,status='invalid'){
  assert.equal(r.ok,false,JSON.stringify(r).slice(0,200))
  assert.equal(r.status,status)
  for(const k of ['steps','target','certificate','claim'])assert.ok(!Object.hasOwn(r,k))
}
function convert(s,calc='basic'){
  const r=translateJudgments(s,undefined,calc)
  assert.equal(r.ok,true,JSON.stringify(r.issue))
  assert.equal(r.status,'proved',r.summary)
  assert.equal(r.to,calc)
  assert.equal(r.before,r.after)
  assert.equal(r.added,0)
  const v=verifyTranslation(s,r.target,JSON.stringify(r.certificate))
  assert.equal(v.ok,true,JSON.stringify(v))
  assert.deepEqual(v.certificate.ends,[...Array(v.before)].map((_,i)=>i+1))
  return r
}

test('Z14: formation cites 3,3,4 before erasure and 2 after erasure',()=>{
  for(const calc of ['basic','direct'])impaired(check(five.replace('zero',calc)),'unsupported')
  assert.equal(proof(five).steps[4][0],'form.zero')
  const a=convert(five)
  assert.deepEqual(a.certificate.from.steps[4],['form.zero',[],[3,3,4]])
  assert.deepEqual(a.certificate.to.steps[4],['name',[],[2]])
  const lifted=convert(a.target,'zero')
  assert.deepEqual(lifted.certificate.from.steps,lifted.certificate.to.steps)
  const too=structuredClone(a.certificate)
  too.to.steps[4]=['name',[],[3,3,4]]
  impaired(verifyTranslation(five,a.target,too))
  impaired(translateJudgments(five,undefined,'direct'))
  impaired(translateJudgments(a.target,undefined,'basic'))
})
test('Z08: value uses exactly the formed composite and the actual right input',()=>{
  const p=proof(eighth)
  assert.deepEqual(p.steps.slice(6),[['form.zero',[],[3,5,6]],['value.zero',[],[7,3]]])
  const a=convert(eighth)
  assert.deepEqual(a.certificate.to.steps[7],['refl',[],[3]])
  for(const step of [['main.s',[],[3,5,7,7,3]],['main.t',[],[3,5,7,7,5]],
      ['value.zero',[],[7,5]],['value.zero',[],[3,5,7,7,3]],['value.zero',[],[3,7]]]){
    const bad=structuredClone(p);bad.steps[7]=step
    impaired(replay(eighth,bad))
  }
  const bad=structuredClone(a.certificate)
  bad.to.steps[7]=['refl',[],[7]]
  // The replacement is a valid proof in its own right, but not the
  // transported proof of Z03. An alignment-only check would accept it.
  assert.equal(replay(a.target,bad.to).status,'proved')
  impaired(verifyTranslation(eighth,a.target,bad))
})
test('Zero premises are not supplied by erasing the row, even in an equation declaration',()=>{
  proof(name+'[a] : formed(b @0 a)',4)
  proof(name+'[a] : formed(a @0 a)',4)
  proof(reflexive+'[a] : (a @0 a) == a',5)
  proof(name+'ok [a,(b @0 a) == a]',4)
  const missing=eighth.replace('[a] : s(I(a)) == a','[a] : a == a')
  proof(missing,7)
  const x=translateJudgments(missing)
  assert.equal(x.status,'notDerivation')
  assert.ok(!Object.hasOwn(x,'target'))
  impaired(replay(five,proof(reflexive)))
  impaired(check(five,{work:1}),'exhausted')
  impaired(translateJudgments(eighth,{work:1}),'exhausted')
})
test('Nested, repeated, unary and collapsed-table occurrences retain the written order',()=>{
  const u='(a @0 a)',f='[a] : ',ctx='[a, '+u+' == a]'
  const text=five+f+u+' == a\nok '+ctx+'\n'+ctx+' : '+u+' == a\n'+
    f+'formed(I('+u+'))\n'+f+'formed(I(a))\n'+f+'I('+u+') == I(a)\n'+
    'ok [a,a == a]\n[a, a == a] : a == a\n'
  const a=convert(text)
  assert.equal(a.after,13)
  const t=check(a.target)
  assert.equal(t.rows[6].statement.split('　')[1].replace(/[() ]/gu,''),t.rows[11].statement.split('　')[1].replace(/[() ]/gu,''))
  const b=a.certificate
  const mismatch=a.target.replaceAll('a','q').replace('bqsic','basic')
  impaired(verifyTranslation(text,mismatch,{...b,to:proof(mismatch)}))
  impaired(verifyTranslation(text,a.target,b.from))
})
test('Zero congruence reuses the second equality, with separate input and composite positions',()=>{
  const s=eighth.split('\n').slice(0,8).join('\n')+'\n[a]:a == a\n[a]:formed(a @0 a)\n[a]:(s(I(a)) @0 a) == (a @0 a)\n'
  const p=proof(s)
  assert.deepEqual(p.steps.at(-1),['cong.zero',[],[6,8,7,9]])
  const a=convert(s)
  assert.deepEqual(a.certificate.to.steps.at(-1),a.certificate.to.steps[7])
  for(const step of [['cong.M',[],[6,8,7,9]],['cong.zero',[],[8,6,7,9]]]){
    const bad=structuredClone(p);bad.steps[9]=step
    impaired(replay(s,bad))
  }
})
test('Positive-axis boundary equations never generate a shallow composite with axis zero',()=>{
  const c='[a,s(a)==t(a)]'
  const s=name+'[a]:formed(s(a))\n[a]:formed(t(a))\nok '+c+'\n'+
    ['formed(a)','formed(s(a))','formed(t(a))','s(a)==t(a)','formed(a @1 a)',
      'formed(s(a @1 a))','s(a)==s(a)','formed(s(a) @0 s(a))','s(a @1 a)==(s(a) @0 s(a))']
      .map(x=>c+' : '+x).join('\n')
  const p=proof(s,15)
  p.steps.push(['shallow.s',[],[7,7,11,12,14]]);p.failed=0
  impaired(replay(s,p))
})
test('Z16: recursive examples through seven revisions and all repeated rows',()=>{
  let x='a',s=name
  for(let i=0;i<=7;i++){
    const r=convert(s)
    assert.equal(r.after,3+i+i)
    assert.ok(!r.target.includes('@0'))
    assert.deepEqual(r.certificate.to.steps.at(-1),['name',[],[2]])
    s+='[a] : '+x+' == '+x+'\n'
    x='('+x+' @0 '+x+')'
    s+='[a] : formed('+x+')\n'
  }
})
test('Erasure preserves comments on multiline and nested terms, both syntaxes and CRLF',()=>{
  const a=reflexive+'[a] : formed(compose(a, a, axis=0))\n[a] : (a @0 a) == a\n'
  for(const t of ['compose(a @0 a,a,axis=0)','(a @0 a) ∘₀ a','compose(\na @0 a, # @0 remains\na,axis=0)','(\na @0 a\n) @0 a']){
    const s=(a+'[a] : formed('+t+') // done\n[a] : '+t+' == a # ok\n').replaceAll('\n','\r\n')
    const r=convert(s)
    for(const marker of ['# @0 remains','// done','# ok'])
      assert.equal(r.target.split(marker).length,s.split(marker).length)
    assert.equal(check(formatSource(r.target)).status,'proved')
    assert.equal(check(formatSource(s)).status,'proved')
  }
})
test('Zero-to-basic transport fixes every judgment, not just the final one',()=>{
  const t=convert(eighth)
  const a=t.target.replace('[a] : formed(I(a))','[a] : formed(t(a))')
  impaired(verifyTranslation(eighth,a,t.certificate))
  const extra=t.target.trimEnd()+'\n[a] : a == a\n'
  impaired(verifyTranslation(eighth,extra,{...t.certificate,to:proof(extra),ends:[1,2,3,4,5,6,7,9]}))
  const neg=proof(eighth);neg.steps.pop();neg.failed=8
  impaired(replay(eighth,neg))
})

test('A Unicode separator inside a comment does not end a physical line',()=>{
  for(const sep of ['\u2028','\u2029']){
    const comment='// a b'+sep+'c # keep the beginning'
    const source=reflexive+'[a] : formed(   '+comment+'\n  a @0 a   # 二\n) --三\n'
    const r=convert(source)
    assert.ok(r.target.includes(comment+'\n'))
    assert.match(r.target,/# 二\n.*--三/u)
  }
})
