import {test} from 'node:test'
import assert from 'node:assert/strict'
import {check} from '../src/shiros/apps/web/shirlean/index.mjs'
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs'
import {judgmentDrafts} from '../src/shiros/apps/web/shirlean/judgment-drafts.mjs'
import {translateJudgments} from '../src/shiros/apps/web/shirlean/judgment-translate.mjs'
import {positiveTranslation} from '../src/shiros/apps/web/shirlean/judgment-positive.mjs'
import {verifyTranslation} from '../src/shiros/apps/web/shirlean/judgment-correspondence.mjs'
import {showAnalysis} from '../src/shiros/apps/web/shirlean/judgment-analysis.mjs'

const single='judgments zero\nok []\nok [a]\n[a]:formed(a)\n'
const ref=single+'[a]:a==a\n'
const five=ref+'[a]:formed(a @0 a)\n',six=five+'[a]:(a @0 a)==a\n'
const old=judgmentDrafts.find(r=>r.title==='判断列 · 零阶复合').source
const distinct=old.split('\n').slice(0,8).join('\n')+'\n[a]:a == a\n[a]:formed(a @0 a)\n[a]:(s(I(a)) @0 a) == (a @0 a)\n'
function reject(r,status='invalid'){
  assert.equal(r.ok,false)
  assert.equal(r.status,status,JSON.stringify(r.issue))
  for(const k of ['certificate','target','added','claim'])assert.ok(!Object.hasOwn(r,k))
}
function expand(source,k,options,record){
  const r=record?positiveTranslation(source,k,options,'basic',record):translateJudgments(source,options,'basic',k)
  assert.equal(r.ok,true,JSON.stringify(r.issue))
  assert.equal(r.status,'proved',r.summary)
  const {target,certificate:c}=r
  assert.equal(c.axis,k);assert.equal(r.axis,k)
  assert.equal(c.format,'shirlean.judgments.positive/1')
  assert.equal(c.ends.length,r.before)
  assert.equal(c.ends.at(-1),r.after)
  assert.ok(c.ends.every((p,i)=>i===0?p>=1:p>c.ends[i-1]))
  assert.equal(replay(source,c.from).status,'proved')
  assert.equal(replay(target,c.to).status,'proved')
  assert.equal(check(target).status,'proved')
  for(const v of [c,JSON.stringify(c)]){
    const verified=verifyTranslation(source,target,v)
    assert.equal(verified.ok,true,JSON.stringify(verified.issue))
    assert.equal(verified.after,r.after)
    assert.equal(verified.added,r.after-r.before)
  }
  return r
}
test('An arbitrary positive axis represents the formation and value of a zero composite',()=>{
  for(const k of [1,2,3,5,9,16,24]){
    const p=expand(five,k),q=expand(six,k)
    assert.equal(p.after,12*k+1)
    assert.equal(q.after,12*k+3)
    assert.deepEqual(q.certificate.ends,[1,2,3,4,12*k+1,12*k+3])
    assert.equal(q.certificate.to.steps.at(-1)[0],'trans')
    assert.equal(q.certificate.to.steps.at(-2)[0],'main.s')
  }
})
test('Equal translated images do not identify input occurrences',()=>{
  const s=five+'[a]:formed(I(a))\n[a]:formed(compose(I(a),I(a)))\n'
  assert.equal(check(s).status,'notDerivation')
  const t=five+'[a]:formed(I(a))\n[a]:formed(s(I(a)))\n[a]:s(I(a))==a\n[a]:formed(t(I(a)))\n[a]:t(I(a))==a\n[a]:a==t(I(a))\n[a]:s(I(a))==t(I(a))\n[a]:formed(I(a) @1 I(a))\n[a]:formed(s(I(a) @1 I(a)))\n'
  const r=expand(t,1)
  const lines=r.target.trim().split('\n')
  assert.equal(lines[r.certificate.ends[4]],lines.at(-1))
  assert.ok(r.certificate.ends[4]<r.after)
})
test('Right-value judgments travel through chained weakening and duplicate rows',()=>{
  const s=five+'ok [a,b]\n[a,b]:formed(a @0 a)\nok [a,b,c]\n[a,b,c]:formed(a @0 a)\n'+
    '[a,b]:formed(a)\n[a,b,c]:formed(a)\n[a,b,c]:(a @0 a)==a\n[a,b,c]:(a @0 a)==a\n'
  for(const k of [1,2,7]){
    const r=expand(s,k)
    const {ends,to}=r.certificate
    assert.equal(ends.length,13)
    assert.equal(to.steps.at(-1)[0],'weakEq')
    assert.equal(to.steps.at(-2)[0],'weakEq')
  }
})
test('A supplied congruence proof with a repeated formation is valid after expansion',()=>{
  const s=five+'ok [a,b]\n[a,b]:formed(a @0 a)\n[a,b]:a==a\n[a,b]:(a @0 a)==(a @0 a)\n'
  const p=check(s).certificate
  p.steps[8]=['cong.zero',[],[8,8,7,7]]
  const r=expand(s,1,{},p)
  assert.equal(r.after,17)
  assert.equal(r.certificate.to.steps.at(-1)[0],'refl')
  p.steps[8][2][3]=5
  reject(positiveTranslation(s,1,{},'basic',p))
})
test('Distinct composites with a common right input need both formations',()=>{
  for(const k of [1,2,4]){
    const r=expand(distinct,k)
    assert.equal(r.certificate.from.steps.at(-1)[0],'cong.zero')
    assert.equal(r.certificate.to.steps.at(-1)[0],'trans')
  }
})
test('Congruence transports both varying inputs and declarations',()=>{
  const c='[a,b,b==a]',q=single+'ok [a,b]\n[a,b]:formed(b)\n[a,b]:formed(a)\nok '+c+'\n'
  const p=q+['formed(b)','formed(a)','b==a','a==a','b==b','formed(b @0 b)','formed(a @0 a)','(b @0 b)==(a @0 a)'].map(t=>c+':'+t+'\n').join('')
  const s=p+'ok [a,b,b==a, (b @0 b)==(a @0 a)]\n[a,b,b==a, (b @0 b) == (a @0 a)] : (b @0 b) == (a @0 a)\n'
  for(const k of [1,2,3]){
    const r=expand(s,k)
    assert.equal(r.certificate.from.steps.at(-3)[0],'cong.zero')
    assert.equal(r.certificate.to.steps.at(-1)[0],'assumption')
  }
})
test('A written positive composite remains unchanged even when its two inputs include zero composites',()=>{
  const s=six+'[a]:formed(I(a @0 a))\n[a]:formed(s(I(a @0 a)))\n[a]:s(I(a @0 a))==(a @0 a)\n'+
    '[a]:formed(t(I(a @0 a)))\n[a]:t(I(a @0 a))==(a @0 a)\n[a]:(a @0 a)==t(I(a @0 a))\n'+
    '[a]:s(I(a @0 a))==t(I(a @0 a))\n[a]:formed(I(a @0 a) @1 I(a @0 a))\n'
  for(const k of [1,3]){
    const r=expand(s,k)
    assert.equal(r.certificate.to.steps.at(-1)[0],'form.M')
  }
})
test('Continued lines, annotations, semicolons and nested operators survive normalization',()=>{
  for(const t of ['compose(a @0 a,a,axis=0)','(a @0 a) ∘₀ a','compose(\na @0 a, # 内 @0\na,axis=0)','(\na @0 a\n) @0 a']){
    const s=('# 记录\n'+six+'[a]:formed('+t+'); // 末\u2028段\n[a] : '+t+' == a -- 结论\n').replaceAll('\n','\r\n')
    const r=expand(s,2)
    assert.deepEqual(r.target.match(/(?:#|--|\/\/)[^\r\n]*/gu),s.match(/(?:#|--|\/\/)[^\r\n]*/gu))
  }
})
test('Changing the axis, the row positions, the candidate, or the syntax of a protected context is rejected',()=>{
  const s=six,{target,certificate:p}=expand(s,2)
  for(const x of [0,-0,-1,1,3,129,2.5,'2',null,{}])reject(verifyTranslation(s,target,{...p,axis:x}))
  for(const changes of [q=>q.ends.pop(),q=>q.ends[2]=q.ends[1],q=>q.ends[4]--,q=>q.to.steps[8][2]=[8,8],
    q=>q.extra=1,q=>q.format='shirlean.judgments.translation/1',q=>q.from.steps[4][2][1]=2]){
    const copy=structuredClone(p);changes(copy)
    reject(verifyTranslation(s,target,copy))
  }
  reject(verifyTranslation(s+'#',target,p))
  reject(verifyTranslation(s,target+'#',p))
  const modified=target.replaceAll('[a]', '[b]').replaceAll(/\ba\b/g,'b')
  assert.equal(check(modified).status,'proved')
  reject(verifyTranslation(s,modified,{...p,to:check(modified).certificate}))
  const text=JSON.stringify(p)
  reject(verifyTranslation(s,target,'{"axis":2,'+text.slice(1)))
  reject(verifyTranslation(s,target,text.replace('"axis":2','"axis":2.0')))
  const hint=replay(s,text)
  assert.equal(hint.issue.code,'translation')
  const copy=showAnalysis(s,hint,text,{},'replay')
  assert.equal(copy.analysis.target,target)
  assert.equal(copy.analysis.axis,2)
})
test('Resource exhaustion and failure of a supplied source line never yield a translation',()=>{
  for(const k of [-1,0,2.3,'2',false,NaN,Infinity])reject(positiveTranslation(six,k))
  reject(positiveTranslation(six,129),'exhausted')
  reject(positiveTranslation(six,128),'exhausted')
  reject(positiveTranslation(old,2,{work:1}),'exhausted')
  reject(positiveTranslation(old,2,{},'direct'))
  reject(positiveTranslation(six.replace('zero','basic').replaceAll('@0','@1'),2))
  const failed=positiveTranslation(single+'[a]:formed(a @0 a)\n',3)
  assert.equal(failed.status,'notDerivation')
  assert.equal(failed.failed,4)
  assert.equal(failed.target,undefined)
  const a=expand(single,128)
  assert.equal(a.added,0)
  assert.equal(a.target,single.replace('zero','basic').replace('[a]:','[a] : '))
})
