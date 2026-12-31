import test from 'node:test'
import assert from 'node:assert/strict'
import {check,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs'
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs'
import {describeBasis} from '../src/shiros/apps/web/shirlean/basis.mjs'
import {recoveryDrafts} from '../src/shiros/apps/web/shirlean/zero-recovery-view.mjs'
const [two,axes,bad]=recoveryDrafts.map(d=>d.source)
const pair=(x,y,option='')=>'recoverZero'+option+'\nfirst '+x+'\nsecond '+y
const body=(k,x='a',y='a')=>'(I^'+k+'('+x+') @'+k+' I^'+k+'('+y+'))'
const wrap=(w,v)=>[...w].reduceRight((x,f)=>f+'('+x+')',v)
const code=(w,x,y)=>wrap(w,body(w.length,x,y))
function failure(r,status='invalid'){
  assert.equal(r.ok,false,r.summary)
  assert.equal(r.status,status,r.issue?.message)
  for(const k of ['answer','summary','certificate','claim','recovery','stats'])assert.ok(!Object.hasOwn(r,k))
}
function proved(s,original){
  const r=check(s)
  assert.equal(r.ok,true,r.issue?.message)
  assert.equal(r.judgment,'zero-recovery')
  assert.equal(r.status,original?'proved':'refuted',s)
  assert.equal(r.recovery.original,original)
  assert.equal(r.rows.filter(v=>v.goal===true).length,1)
  assert.match(describeBasis(r.basis),/按语法树/)
  const text=JSON.stringify(r.certificate)
  for(const data of [text,Buffer.from(text),r.certificate]){
    const q=replay(s,data)
    assert.equal(q.mode,'replay')
    assert.equal(q.status,r.status,q.issue?.message)
    assert.equal(q.summary,r.summary)
    assert.equal(JSON.stringify(q.recovery),JSON.stringify(r.recovery))
  }
  return r
}
function reject(s,change){
  const c=JSON.parse(JSON.stringify(check(s).certificate))
  change(c.answers[0].proof,c)
  failure(replay(s,c))
}
test('two separate occurrences may exchange the same two words',()=>{
  const r=proved(two,'((a @0 a) @2 (a @0 a))')
  assert.deepEqual(r.recovery.zeros.map(v=>[v.address,v.first,v.second]),[['1','s','t'],['2','t','s']])
  assert.deepEqual(r.certificate.answers[0].proof.record,
    [['@',2],['zero','s','t'],['name','a'],['name','a'],['zero','t','s'],['name','a'],['name','a']])
})
test('fixed axes are ordered, distinct, positive and apply at every occurrence',()=>{
  proved(axes,'(a @0 a)')
  proved(axes.replace('1 2','2 1'))
  proved(two.replace('recoverZero','recoverZero axes 1 2'))
  proved(pair('a','a',' axes 2 1'),'a')
  for(const args of ['1 1','2','1 0','0 1','a 2','1 2 3'])failure(check(pair('a','a',' axes '+args)))
})
test('no quotient by computable congruence or guard in syntax recovery',()=>{
  proved(pair(code('s','a','b'),code('t','a','b')),'(a @0 b)')
  proved(pair('s(I(a))','a'))
  proved(pair('s(I(b))','s(I(a))'))
  proved(pair('a @2 b','a @1 b'))
  proved(pair('a @1 b','a @1 b'),'(a @1 b)')
})
test('ordinary matching faces, compared before and after removal of the common prefix',()=>{
  const a=code('st','a','b'),b=code('ss','a','b')
  proved(pair(a,b),'(a @0 b)')
  proved(pair(wrap('tss',a),wrap('tss',b)),'t(s^2((a @0 b)))')
  proved(pair(a,a),'s(t((I^2(a) @2 I^2(b))))')
})
test('a nested pair with occurrence-specific axes, unequal words and interleaved positive operations',()=>{
  const x=code('sts',code('st','a','b'),'c @2 d')
  const y=code('st',code('ts','a','b'),'c @2 d')
  const s=pair('I('+x+')','I('+y+')')
  const r=proved(s,'I(((a @0 b) @0 (c @2 d)))')
  assert.deepEqual(r.recovery.zeros.map(z=>z.address),['1','1.1'])
})
test('source powers and aliases expand literally, including zero iteration',()=>{
  const s='// test\n;\nrecoverZero; // ok\nfirst(\n source(compose(identity(甲),identity(乙)))\n) \nsecond t(I(甲) ∘₁ I(s^0(乙))) // end'
  const t=formatSource(s)
  assert.match(t,/\/\/ ok/)
  assert.match(t,/\/\/ end/)
  assert.equal(formatSource(t),t)
  proved(t,'(甲 @0 乙)')
  proved(pair('I','I'),'I')
  proved(pair('__proto__','__proto__'),'__proto__')
})
test('fixed length 128 and safely rejected larger axes, expanded depths and work exhaustion',()=>{
  proved(pair('s^128'+body(128),'s^127'+body(127),' axes 128 127'),'(a @0 a)')
  for(const s of [pair('a @129 b','a'),pair('a','a',' axes 1 129'),pair('I^128(I^128(I^24(a)))','a')])
    failure(check(s),'exhausted')
  for(const s of [bad,two,axes]){
    failure(check(s,{work:1}),'exhausted')
    failure(replay(s,check(s).certificate,{work:1}),'exhausted')
    failure(check(s,{work:-1}))
  }
})
test('no raw zero in either representation, no calls or extra expressions',()=>{
  for(const s of [pair('a @0 a','a'),pair('a','compose(a,b,axis=0)'),pair('f(a)','f(a)'),
    pair('I^0(a @0 a)','a'),pair('a @1 b @2 c','a'),two+'\nfirst a','recoverZero\nfirst a',
    'recoverZero\nsecond a\nfirst a','recoverZero query\nfirst a\nsecond a'])failure(check(s))
})
test('short paths: empty word at a forced zero, missing lifts, and incompatible roots',()=>{
  for(const s of [pair('a',code('s')),pair(code('ss'),'I(a)'),pair('s(a @1 I(a))',code('t')),
    pair(code('ss'),'s(I(a) @1 a)'),pair('t(a)','s(a)'),pair('a @2 a','a @1 a')]){
    const r=proved(s)
    assert.deepEqual(r.recovery.path,[])
    assert.equal(r.recovery.address,'根')
    reject(s,p=>p.path.push(1))
  }
})
test('negative address names the precise position and may choose either actual conflict',()=>{
  const r=proved(bad)
  assert.equal(r.recovery.address,'2')
  assert.deepEqual(r.recovery.clash,{first:'a',second:'b',words:['',''],axes:[0,0]})
  const both=bad.replace('t(I(a)','t(I(b)')
  const c=proved(both).certificate
  c.answers[0].proof.path=[2]
  assert.equal(replay(both,c).status,'refuted')
  const s=pair('s('+code('ss','a','b')+')','s('+code('tt','a','c')+')')
  assert.deepEqual(proved(s).recovery.path,[1,2])
  for(const path of [[],[2],[1],[1,1],[1,2,1],[0],[1,3],['1',2]])reject(s,p=>p.path=path)
})
test('positive playback rejects altered names, input order, words and extra records',()=>{
  const s=pair(code('st','a','b'),code('tt','a','b'))
  proved(s,'(a @0 b)')
  for(const fn of [r=>r[0][1]='ts',r=>r[0][1]='',r=>r[0][2]='st',r=>r[0][2]='tX',
    r=>r[0][2]=['t','t'],r=>r[0]=['@',0],r=>r[0]=['s'],r=>r[0].push(0),
    r=>r[1][1]='c',r=>r.push(['name','b']),r=>r.pop(),r=>r.splice(1,2,r[2],r[1])])reject(s,p=>fn(p.record))
  reject(two,p=>p.record[0][1]=1)
  reject(two,p=>p.record[4]=p.record[1])
})
test('unsound paths and switching polarities are rejected',()=>{
  for(const q of [two,axes,pair('s(a)','s(a)'),pair('a','a')]){
    for(const path of [[],[1],[2],[1,1]])reject(q,(_,c)=>c.answers[0].proof={answer:'no',path})
  }
  reject(bad,(_,c)=>c.answers[0].proof=check(axes).certificate.answers[0].proof)
  reject(axes,p=>p.path=[])
  reject(bad,p=>p.record=[])
})
test('replay binds independently supplied source, syntax version, judgment and exact schema',()=>{
  const c=check(two).certificate
  failure(replay(two+'\n',c))
  failure(replay(two,check(bad).certificate))
  for(const f of [(_,v)=>v.format='bad',(_,v)=>v.answers[0].kind='judgments',
    (_,v)=>v.answers[0].syntax='old',(_,v)=>v.answers.push(v.answers[0]),
    p=>p.answer='maybe',p=>p.extra=0,p=>p.record[1]=null])reject(two,f)
  const txt=JSON.stringify(c)
  for(const q of [txt.replace('"yes"','"yes","answer":"yes"'),txt.replace('["@",2]','["@",2.0]'),
    txt+'{}',Buffer.from([0xc0,0x80]),txt.replace('"proof":','"__proto__":{},"proof":')])failure(replay(two,q))
})
test('accessors, shared mutable records and cycles never determine the answer',()=>{
  const c=check(two).certificate
  let called=false
  Object.defineProperty(c,'source',{get(){called=true;return two}})
  failure(replay(two,c))
  assert.equal(called,false)
  reject(bad,p=>p.path[0]=p)
  const r=check(two),copy=JSON.parse(JSON.stringify(r.certificate))
  const q=replay(two,copy)
  copy.answers[0].proof.record.length=0
  assert.equal(q.certificate.answers[0].proof.record.length,7)
})
test('all one-step words of lengths one through three recover the same ordered pair',()=>{
  const words=['s','t','ss','st','ts','tt','sss','sst','sts','stt','tss','tst','tts','ttt']
  for(const w of words)for(const z of words)if(w!==z){
    const x=code(w,'a','b')
    const q=check(pair(x,code(z,'a','b')))
    assert.equal(q.recovery?.original,'(a @0 b)')
    assert.equal(q.recovery.zeros[0].first,w)
    assert.equal(q.recovery.zeros[0].second,z)
    assert.equal(check(pair(x,code(z,'b','a'))).status,'refuted')
  }
})
