import test from 'node:test'
import assert from 'node:assert/strict'
import {check,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs'
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs'
import {describeBasis} from '../src/shiros/apps/web/shirlean/basis.mjs'
import {judgmentDrafts} from '../src/shiros/apps/web/shirlean/judgment-drafts.mjs'
import {verifyJudgments} from '../src/shiros/apps/web/shirlean/judgment-replay.mjs'
import {verifyTranslation} from '../src/shiros/apps/web/shirlean/judgment-correspondence.mjs'
import {translateJudgments} from '../src/shiros/apps/web/shirlean/judgment-translate.mjs'

const [direct,basic,gap,repeat]=judgmentDrafts.map(d=>d.source)
function rejected(r,status='invalid'){
  assert.equal(r.ok,false,JSON.stringify(r.issue))
  assert.equal(r.status,status,JSON.stringify(r.issue))
  for(const key of ['certificate','failed','claim','target','stats'])assert.ok(!Object.hasOwn(r,key))
}
function confirm(s,failed=0){
  const r=check(s)
  assert.equal(r.ok,true,JSON.stringify(r.issue))
  assert.equal(r.failed,failed,r.summary)
  assert.equal(r.status,failed?'notDerivation':'proved')
  assert.equal(r.judgment,'judgments')
  const c=r.certificate
  for(const data of [c,JSON.stringify(c)]){
    const v=replay(s,data)
    assert.equal(v.ok,true,JSON.stringify(v.issue))
    assert.equal(v.status,r.status)
    assert.equal(v.failed,failed)
    assert.equal(v.summary,r.summary)
  }
  assert.ok(describeBasis(r.basis).includes(r.claim))
  return c
}
function converted(source){
  const r=translateJudgments(source)
  assert.equal(r.ok,true,JSON.stringify(r.issue))
  assert.equal(r.status,'proved',r.summary)
  const {target,certificate:c}=r
  const t=verifyTranslation(source,target,JSON.stringify(c))
  assert.equal(t.ok,true,JSON.stringify(t.issue))
  assert.notEqual(t.from,t.to)
  assert.equal(t.before,c.ends.length)
  assert.equal(t.after,c.ends.at(-1))
  assert.equal(t.added,r.added)
  assert.equal(replay(target,c.to).status,'proved')
  return r
}
test('judgments: weakens a formation using (4,3), two occurrences may cite one premise',()=>{
  assert.deepEqual(confirm(direct).steps.at(-1),['direct.name',[0],[3]])
  assert.deepEqual(confirm(basic).steps.at(-1),['weakTerm',[],[4,3]])
  assert.deepEqual(confirm(repeat).steps.slice(-2),[['extendEq',[],[2,3,3]],['assumption',[],[4]]])
  const g=confirm(gap,4)
  assert.equal(g.steps.length,3)
  assert.match(check(gap).summary,/\[a\] : formed\(a\)/)
  confirm(gap+'[a] : formed(a)\n[a,b] : formed(a)\n',4)
  const h=translateJudgments(gap)
  assert.equal(h.status,'notDerivation')
  assert.equal(h.target,undefined)
  assert.equal(converted(direct).target,basic)
})
test('judgments: malformed columns, unavailable features and exhausted budgets have no verdict',()=>{
  for(const t of ['', '[]', 'ok [a,a)]', 'ok [s(a)]', 'ok [s^0(a)]', '[a] : a == a == a', 'ok []\nbad']){
    rejected(check('judgments basic\n'+t))
  }
  for(const t of ['ok [compose(b,a,axis=0) == x]', '[a] : formed(x @0 a)', '[a] : formed(f(a))',
    'ok [a]\n[a] : parallel(a,a)', 'ok []\n[a] : formed(I^0(compose(x,x,0)))'])
    rejected(check('judgments direct\n'+t),'unsupported')
  rejected(check('judgments unknown\nok []'),'unsupported')
  rejected(check(direct,{work:0}))
  rejected(check(gap,{work:1}),'exhausted')
  rejected(replay(direct,confirm(direct),{work:2}),'exhausted')
  rejected(translateJudgments(direct,{work:2}),'exhausted')
  rejected(check(direct+'[a] : formed(s^129(a))\n'),'exhausted')
  rejected(check('judgments direct\nok []\n'+'ok [a]\n'.repeat(1000)),'exhausted')
  confirm('judgments basic\nok [a]',1)
  confirm('judgments direct\nok []\nok [a]\nok [a,a]',3)
  confirm('judgments direct\nok []\nok [a]\n[a]: formed(a)\nok [a,b==a]',4)
  confirm('judgments basic\nok []\nok [a]\n[a]: formed(b)',3)
  confirm('judgments direct\nok []\nok []\nok [a]\nok [b]\n[a]: formed(a)\n[b]: formed(a)',6)
})
test('judgments: avoid implicit binding of future or missing premises and extra wire fields',()=>{
  function tamper(s,edit){
    const v=structuredClone(check(s).certificate)
    edit(v)
    rejected(replay(s,v))
  }
  for(const bad of [0,5,6,-1,2.1,{},null,'4',-0,NaN]){
    tamper(basic,c=>{c.steps[4][2][0]=bad})
  }
  tamper(basic,c=>{c.steps[4][2].reverse()})
  tamper(repeat,c=>{c.steps[3][2].pop()})
  tamper(direct,c=>{c.steps[3][1][0]=1})
  tamper(direct,c=>{c.steps[3][1].length=0})
  tamper(direct,c=>{c.steps[3][0]='name'})
  tamper(direct,c=>{c.steps.pop();c.failed=4})
  tamper(gap,c=>{c.failed=3;c.steps.pop()})
  tamper(gap,c=>{c.failed=0})
  tamper(gap,c=>{c.steps.push(['weakTerm',[],[3,3]]);c.failed=0})
  tamper(direct,c=>{c.unverified='proved'})
  tamper(direct,c=>{c.steps[0].splice(2,1)})
  tamper(direct,c=>{Object.defineProperty(c.steps[1],1,{get(){throw Error('not evaluated')}})})
  const c=confirm(direct),wire=JSON.stringify(c)
  for(const bad of ['{"failed":0,'+wire.slice(1),wire.replace('"failed":0','"failed":0.0'),
    wire.replace('"failed":0','"failed":-0'),wire.replace('"failed":0','"failed":0,"fail\\u0065d":0')])
    rejected(replay(direct,bad))
  rejected(replay(direct+'\n',c))
  rejected(verifyJudgments(undefined,c))
  rejected(replay(direct,c.steps))
})
test('judgments: choose the earliest witness, accept a different legitimate record, preserve indexes',()=>{
  const s='judgments direct\nok []\nok [a]\n[a]: a↓\nok [a,a==a]\n[a,a==a]: a↓\nok [a,a==a,a==a]\n[a,a==a,a==a]: a == a'
  const c=confirm(s)
  assert.deepEqual(c.steps[6],['direct.assumption',[1],[6]])
  const other=structuredClone(c)
  other.steps[6][1][0]=2
  assert.equal(replay(s,other).status,'proved')
  other.steps[6][1][0]=0
  rejected(replay(s,other))
  const d=confirm(direct+'[a,b]: formed(a)\n[a,b]: a == a\n')
  assert.deepEqual(d.steps[5],['refl',[],[4]])
  d.steps[5][2]=[5]
  assert.equal(replay(d.source,d).status,'proved')
  const p=converted(s)
  assert.equal(p.certificate.to.steps.at(-1)[0],'assumption')
  assert.equal(p.added,0)
  const forced=converted(s.replaceAll('a,a==a,a==a','a,a==a,b'))
  assert.ok(forced.certificate.to.steps.some(([k])=>k==='weakEq'))
  converted(p.target)
})
test('judgments: raw names, nested forms, zero iterations and physical line numbers',()=>{
  const s='# 头\njudgments basic\nok [\n]\nok [甲]\n[甲] : formed(甲)\n[甲] : s^0(甲)↓\n[甲] : I(甲)↓\n[甲] : s(I(甲))↓\n[甲] : source(identity(甲)) ≡ 甲'
  const v=confirm(s)
  assert.equal(check(s).rows[0].last,4)
  assert.equal(check(s).rows[1].line,5)
  assert.deepEqual(v.steps.at(-1),['identity.s',[],[3,6,3]])
  assert.equal(formatSource(s),s)
  confirm(formatSource(s.slice(s.indexOf('judgments'))))
  confirm(s+'\n[甲]: 甲 == s(I(甲))')
  confirm(s.replace('source(identity(甲)) ≡ 甲','甲 ≡ source(identity(甲))'),7)
  confirm('judgments basic\nok []\nok [__proto__]\n[__proto__]: formed(__proto__)')
  confirm('judgments basic\nok []\nok [a]\n[a]: a↓\n[a]: I(a)↓\n[a]: t(I(a))↓\n[a]: t(I(a)) == a')
})

test('judgments: an empty statement is skipped, the last physical line may end at EOF',()=>{
  for(const empty of [';',';  -- skip','; // skip',';# skip','  ; '])confirm(empty+'\n'+direct)
  const exact='judgments basic'+'\nok []'.repeat(999)
  const r=converted(exact)
  assert.equal(r.after,999)
  assert.equal(formatSource(exact),exact)
  assert.equal(r.target,exact.replace('basic','direct'))
  const ctx=[],list=['judgments direct','ok []']
  for(const a of 'abcdefgh'){ctx.push(a);list.push('ok ['+ctx+']')}
  const compact=list.join('\n')+'\n[a,b,c,d,e,f,g,h]:h↓'.repeat(550)
  assert.equal(formatSource(compact),compact)
  assert.equal(converted(compact).added,0)
  const commented='// direct\n    judgments   direct // do not replace this direct\nok []\n'+
    'ok [a]\nok [a,b]\n[a,  // middle\n b] : a↓'
  const t=converted(commented)
  assert.match(t.target,/judgments   basic \/\/ do not replace this direct/)
  assert.match(t.target,/\/\/ middle/)
  assert.equal(t.added,1)
  const s=exact.replace('ok []','ok [a]')
  confirm(s,1)
})
function high(){
  const lines=['judgments direct','ok []','ok [x]','ok [x,y]']
  let text='x,y'
  const form=(...a)=>a.forEach(t=>lines.push('['+text+'] : formed('+t+')'))
  const eq=(a,b)=>lines.push('['+text+'] : '+a+' == '+b)
  const closure=()=>{
    form('x','y','s(y)','t(x)','s(x)','t(y)','s^2(y)','t^2(x)','t(s(x))','s(t(y))')
  }
  for(const pair of ['s^2(y)==t^2(x)','s^2(y)==t(s(x))','s(t(y))==t^2(x)']){
    closure()
    text+=','+pair
    lines.push('ok ['+text+']')
  }
  closure()
  eq('s^2(y)','t^2(x)')
  eq('s^2(y)','t(s(x))')
  eq('s(t(y))','t^2(x)')
  const c='(y @2 x)'
  form(c,'s('+c+')','t('+c+')','s^2('+c+')','t^2('+c+')',
    's^2(x)','t^2(y)','(s(y) @1 s(x))','(t(y) @1 t(x))')
  eq('s('+c+')','s(y) @1 s(x)')
  eq('t('+c+')','t(y) @1 t(x)')
  eq('s^2('+c+')','s^2(x)')
  eq('t^2('+c+')','t^2(y)')
  eq('s^2(y)','s(t(y))')
  eq('t^2(x)','t(s(x))')
  return lines.join('\n')
}
test('judgments: same-direction iterates, main and shallow equations on both sides',()=>{
  const s=high(),p=confirm(s)
  assert.deepEqual(p.steps.slice(-6).map(v=>v[0]),['shallow.s','shallow.t','main.s','main.t','globe.s','globe.t'])
  for(const [i,step] of p.steps.entries()){
    if(!['shallow.s','main.t','form.M','globe.s'].includes(step[0]))continue
    const q=structuredClone(p)
    q.steps[i][2].reverse()
    rejected(replay(s,q))
    const cut=structuredClone(p)
    cut.steps.length=i;cut.failed=i+1
    rejected(replay(s,cut))
  }
  const row=s.split('\n').at(-1).split(' : ')[0]+' : '
  confirm(s+'\n'+row+'s^2(y @2 x) == s^2(y)',p.steps.length+1)
  confirm(s+'\n'+row+'t^2(y @2 x) == t^2(x)',p.steps.length+1)
  const longer='\n'+row+'formed(s^3(y @2 x))\n'+row+'formed(s^3(x))\n'+row+'s^3(y @2 x) == s^3(x)'
  assert.equal(confirm(s+longer).steps.at(-1)[0],'cong.s')
  const shorter=s.split('\n').filter(line=>!line.includes('s^2((y @2 x)) == s^2(x)')).join('\n')
  confirm(shorter+longer,p.steps.length+2)
  confirm(formatSource(s))
  const r=converted(s)
  converted(r.target)
})
test('judgments: transitivity, primary equations and unary and binary congruence',()=>{
  const plain='judgments direct\nok []\nok [a]\nok [a,b]\nok [a,b,c]\n'
  const e='[a,b,c] : formed(a)\n[a,b,c] : formed(b)\nok [a,b,c,a==b]\n'+
    '[a,b,c,a==b] : formed(b)\n[a,b,c,a==b] : formed(c)\nok [a,b,c,a==b,b==c]\n'
  const ctx='[a,b,c,a==b,b==c] : '
  const t=plain+e+ctx+'a==b\n'+ctx+'b==c\n'+ctx+'a==c'
  const p=confirm(t)
  assert.deepEqual(p.steps.at(-1),['trans',[],[11,12]])
  confirm(t.replace('b==c\n'+ctx+'a==c','b==c\n'+ctx+'c==a'),13)
  const sym=confirm(t+'\n'+ctx+'c==a')
  assert.deepEqual(sym.steps.at(-1),['symm',[],[13]])
  const again=structuredClone(p)
  again.steps.at(-1)[2].reverse()
  rejected(replay(t,again))
  for(const d of ['s','t','I']){
    const v=t+'\n'+ctx+'a↓\n'+ctx+'c↓\n'+ctx+d+'(a)↓\n'+ctx+d+'(c)↓\n'+ctx+d+'(a)=='+d+'(c)'
    const u=confirm(v)
    assert.deepEqual(u.steps.at(-1),['cong.'+d,[],[13,16,17]])
    confirm(v.replace(ctx+d+'(c)↓\n',''),17)
  }
  let text=t+'\n'+ctx+'a↓\n'+ctx+'b↓\n'+ctx+'c↓',table='a,b,c,a==b,b==c'
  for(const [a,b] of [['a','b'],['b','c']]){
    const v='\n['+table+'] : '
    text+=v+a+'↓'+v+b+'↓'+v+'s('+a+')↓'+v+'t('+b+')↓'
    table+=',s('+a+')==t('+b+')'
    text+='\nok ['+table+']'
  }
  const z='\n['+table+'] : '
  const src=text+z+['a↓','b↓','c↓','a==b','b==c','s(a)==t(b)','s(b)==t(c)','(a @1 b)↓','(b @1 c)↓','(a @1 b)==(b @1 c)'].join(z)
  const cert=confirm(src)
  const [kind,,refs]=cert.steps.at(-1)
  assert.equal(kind,'cong.M')
  assert.equal(refs.length,4)
  assert.equal(refs[1],refs[0]+1)
  ;[refs[0],refs[1]]=[refs[1],refs[0]]
  rejected(replay(src,cert))
  converted(src)
})
test('judgments: independent comparison includes contexts, occurrences and literal syntax',()=>{
  const s=direct+'[a,b] : formed(a)\n',r=converted(s)
  assert.deepEqual(r.certificate.ends,[1,2,3,5,6])
  for(const ends of [[1,2,3,5],[1,2,3,5,5],[1,2,3,4,6],[2,3,4,5,6],[1,2,3,5,7]])
    rejected(verifyTranslation(s,r.target,{...r.certificate,ends}))
  rejected(verifyTranslation(s,r.target+' ',r.certificate))
  const alt=r.target.replace(/\ba\b/gu,'z'),data=confirm(alt)
  rejected(verifyTranslation(s,alt,{...r.certificate,to:data}))
  rejected(verifyTranslation(s,s,{...r.certificate,to:confirm(s),ends:[1,2,3,4,5]}))
  const u=basic+'[a,b]: s(a)↓\n',v=converted(u)
  const w=v.target.replace('s(a)','t(a)')
  rejected(verifyTranslation(u,w,{...v.certificate,to:confirm(w)}))
  rejected(verifyTranslation(u,v.target,{...v.certificate,extra:1}))
  rejected(verifyTranslation(u,v.target,v.certificate,{work:1}),'exhausted')
  rejected(verifyTranslation(u,v.target,'{"ends":[],'+JSON.stringify(v.certificate).slice(1)))
})

test('judgments: both quadratic bounds on order-preserving translation are attained',()=>{
  for(let n=1;n<=35;n++){
    const k=Math.floor((n-1)/3),q=n-1-k
    const v=['judgments direct','ok []'],ctx=[]
    for(let j=1;j<=q;j++){ctx.push('a'+j);v.push('ok ['+ctx+']')}
    for(let j=1;j<=k;j++)v.push('['+ctx+'] : formed(a'+j+')')
    const r=converted(v.join('\n'))
    assert.equal(r.before,n)
    assert.equal(r.added,k*q-k*(k+1)/2)
    assert.equal(r.added,Math.floor((2*n-3)**2/24))
    if(n<3)continue
    const d=Math.floor((n-1)/4),s=n-3-2*d
    const z=['judgments basic','ok []','ok [a]','[a]: a↓']
    let c='a',u='a'
    for(let j=1;j<=s;++j){u='s^'+j+'(a)';z.push('[a]: '+u+'↓')}
    for(let j=1;j<=d;++j){c+=',b'+j;z.push('ok ['+c+']','['+c+']: '+u+'↓')}
    const t=converted(z.join('\n'))
    assert.equal(t.before,n)
    assert.equal(t.added,d*s)
    assert.equal(t.added,Math.floor((n-3)**2/8))
  }
})
