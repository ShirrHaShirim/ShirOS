import test from 'node:test'
import assert from 'node:assert/strict'
import {check,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs'
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs'
import {describeBasis} from '../src/shiros/apps/web/shirlean/basis.mjs'
import {faceSpectrumDrafts as drafts} from '../src/shiros/apps/web/shirlean/face-spectrum-drafts.mjs'
import {parseFaceSpectrumSource as parse} from '../src/shiros/apps/web/shirlean/face-spectrum-source.mjs'
import {profileSource} from '../src/shiros/apps/web/shirlean/face-spectrum-profile-view.mjs'
import {verifyFaceSpectrum,verifyFaceSpectrumPath} from '../src/shiros/apps/web/shirlean/face-spectrum-replay.mjs'
import {solveFaceSpectrum,expandFaceSpectrum} from '../src/shiros/apps/web/shirlean/face-spectrum.mjs'

const clone=x=>JSON.parse(JSON.stringify(x))
function fails(r,status='invalid'){
  assert.equal(r.ok,false)
  assert.equal(r.status,status,JSON.stringify(r.issue))
  for(const k of ['claim','summary','answer','certificate','profile','stats'])assert.ok(!Object.hasOwn(r,k))
}
function valid(source,status){
  const r=check(source)
  assert.equal(r.status,status,JSON.stringify(r.issue))
  assert.equal(r.ok,true)
  assert.equal(r.judgment,'face-spectrum')
  const text=JSON.stringify(r.certificate)
  for(const data of [text,Buffer.from(text),r.certificate]){
    const v=replay(source,data)
    assert.equal(v.ok,true,v.issue?.message)
    assert.equal(v.status,status)
    assert.equal(v.summary,r.summary)
    assert.deepEqual(v.profile,r.profile)
  }
  assert.ok(describeBasis(r.basis).includes(r.claim))
  return r
}
const [profile,even,negative,target,source,mixed]=drafts.map(v=>v.source)
const base='faceSpectrum\ncell e : e -> e\nidentity(e) == e\ncompose(e,e) == e\n'
const one='state one same left [one] right [one]\nroot e in one\n'
const always='tail grow both same start=2 step=1\nroot e in grow\n'
const result=c=>c.answers[0]
function damage(r,fn){
  const copy=clone(r.certificate)
  fn(result(copy),copy)
  fails(replay(r.certificate.source,copy))
}
test('All workbench drafts replay as objects, UTF-8 and strict JSON; syntax survives formatting',()=>{
  const statuses=['verified','proved','insufficient','proved','insufficient','proved']
  for(const [i,{source:s}] of drafts.entries()){
    const r=valid(s,statuses[i])
    const pretty=formatSource(s)
    assert.equal(formatSource(pretty),pretty)
    assert.deepEqual(parse(pretty).question,parse(s).question)
    assert.equal(check(pretty).status,r.status)
    fails(replay(s+'# changed\n',r.certificate))
  }
})
test('The two first-axis contractions have distinct, nonreturning even and odd spectra',()=>{
  for(const [first,path,k,n] of [['left','right(2)',2,'a'],['right','left(4)',3,'b']]){
    const s=even.replace('left(0), right(2)',first+'(0), '+path)
    const r=valid(s,'proved')
    const {heads,terms}=result(r.certificate).expansion
    assert.deepEqual(r.faceSpectrum.axes.map(x=>x[0][1]),[1,k,k+2])
    assert.equal(terms[heads[0].main],'x')
    assert.deepEqual(heads[0].picks.map(t=>terms[t]),['y'])
    assert.deepEqual(heads[0].cells.map(t=>terms[t]),['a','b'])
    assert.equal(terms[heads[1].main],n)
    assert.equal(heads[1].cells.length,4*k-2)
    assert.equal(heads[2].cells.length,4*(k+2)-2)
  }
  for(const n of ['x','a','b'])valid(negative.replace('root x','root '+n),'insufficient')
})
test('Equal depth source and target slots do not have interchangeable second-axis continuations',()=>{
  const r=valid(target,'proved')
  assert.deepEqual(r.faceSpectrum.axes,[[['left',2]],[['left',1]],[['left',1]]])
  assert.equal(valid(source,'insufficient').answer,'no')
  damage(r,e=>e.expansion.address[0][1]=1)
  damage(r,e=>e.expansion.heads[1].main=e.expansion.heads[0].cells[1])
  damage(r,e=>e.proof.proof.nodes[0].children.reverse())
})
test('Separate candidates, actual head ordering and address continuity',()=>{
  const r=valid(mixed,'proved'),a=result(r.certificate)
  const [h,k]=a.expansion.heads
  assert.equal(h.picks.length,2)
  assert.equal(h.cells.length,8)
  assert.equal(k.main,h.cells[7])
  assert.equal(k.cells.length,14)
  damage(r,e=>e.expansion.heads[0].picks.pop())
  damage(r,e=>e.expansion.terms.push('e'))
  damage(r,e=>e.expansion.heads[0].cells.pop())
  damage(r,e=>e.expansion.heads.pop())
  damage(r,e=>{delete e.expansion})
  damage(r,e=>e.proof.question.rows[0].mode='same')
  const {question:q,address}=parse(mixed)
  assert.equal(verifyFaceSpectrum(q,a.proof).answer,'yes')
  assert.ok(verifyFaceSpectrumPath(q,a.proof,address,a.expansion).ok)
})
test('Rank descent is checked even with a matching negative conclusion; no path in a negative certificate',()=>{
  const r=valid(negative+'read [right(0)]\n','insufficient')
  assert.ok(!('expansion' in result(r.certificate)))
  damage(r,e=>e.proof.proof.nodes.forEach(n=>n.rank=1))
  damage(r,e=>e.proof.proof.nodes.length=0)
  damage(r,e=>e.proof.proof.nodes.push(clone(e.proof.proof.nodes[0])))
  damage(r,e=>e.expansion={})
  damage(r,e=>e.proof.answer='yes')
  assert.equal(valid(negative.replace('root x','root e'),'proved').answer,'yes')
})
test('Scope, source binding, missing lifts, forward references, syntax failures and unavailable rules',()=>{
  valid(base+one,'proved')
  valid('faceSpectrum\ncell e : e -> e\n'+one,'insufficient')
  valid('faceSpectrum\ncell α : β -> β\ncell β : β -> β\nstate s left [s]\nroot α in s\n','insufficient')
  const bad=[
    '', 'state one left []\nroot e in one',one+'read [left(1)]',one+'read [right(0)]\nread []',
    'state a same right [a]\nroot e in a','state a right [a] left [a]\nroot e in a',
    'state a left [a,a]\nroot e in a','state a left [b]\nroot e in a',
    'state a left [bad]\n'+one, 'tail a left start=1 step=1\n'+one,'tail a both sep start=2 step=0\n'+one,
    'cell e : e -> e\n'+one,'identity(e) == e\n'+one,'compose(e,e) == e\n'+one,
    'state a left [a]\ntail a right start=2 step=1\nroot e in a',
    'cell p : p -> p\nstate a left [a]\nroot compose(p,e) in a',
    'state s left [s]\nclassify e at e\n', 'classify e at e\nread []',
    'classify unknown at e','classify e at unknown','classify strange(e) at e',
    'root e in a','state a left [a]\nroot missing in a'
  ]
  for(const s of bad)fails(check(base+s))
  fails(check(base+one.replace('root e','root e @0 e')),'unsupported')
  fails(check(base+'cell p : p -> p\nclassify p at e'),'unsupported')
  fails(check('faceSpectrum\ncell e : e -> e\nclassify e at e'),'unsupported')
  fails(check(base+'cell p : e -> e\ncell a : p -> e\ncell b : e -> p\nclassify e at e'),'unsupported')
})
test('The same top requirement may be insufficient in one table and forced with one extra product',()=>{
  const s=base+'cell x : e -> e\ncell p : e -> e\ncell a : p -> e\ncell b : e -> p\ncompose(x,x) == p\n'
  const f='state start left [next]\nstate next right [next]\nroot x in start\n'
  valid(s+f,'insufficient')
  valid(s+'compose(a,b) == e\n'+f+'read [left(0), right(0)]\n','proved')
})
test('A requested physical path is distinct from the bounded tail strategy',()=>{
  const s=base+always.replace('step=1','step=9007199254740991')
  valid(s,'proved')
  valid(s+'read []','proved')
  const r=check(s+'read [left(1)]')
  fails(r,'exhausted')
  assert.match(r.issue.message,/完整谱正证书已通过/u)
  fails(check(s.replace('9007199254740991','9007199254740992')),'exhausted')
  fails(check(s+'read [left(3)]'))
  const q=parse(base+always).question,yes=solveFaceSpectrum(q).certificate
  const prefix=[['left',0],['right',2]],ext=prefix.concat([['left',4]])
  const a=expandFaceSpectrum(q,yes,prefix).expansion
  const b=expandFaceSpectrum(q,yes,ext).expansion
  assert.deepEqual(b.heads.slice(0,3),a.heads)
  assert.deepEqual(b.terms.slice(0,a.terms.length),a.terms)
})
test('The work budget is independent of mathematical failure',()=>{
  for(const s of [profile,negative,source,target,even,base+one]){
    const cert=check(s).certificate
    fails(check(s,{work:0}),'exhausted')
    fails(replay(s,cert,{work:0}),'exhausted')
    fails(check(s,{work:-1}))
    fails(replay(s,cert,{work:100000001}))
    assert.ok(replay(s,cert,{work:9000000}).ok)
  }
})
test('Strict wire profile rejects duplicate fields, noncanonical numbers, accessors and wrong bindings',()=>{
  const r=check(even),c=r.certificate,t=JSON.stringify(c)
  for(const v of [
    t.replace('"answers":','"\\u0061nswers":[],"answers":'),
    t.replace('"start":2','"start":2e0'),t.replace('"start":2','"start":2.0'),
    t.replace('"root":0','"root":-0'),t+'[]',Buffer.from([0xc1,0x80]),null,[],{},
    {...c,source:negative},{...c,format:'shirlean/2'}, {...c,answers:[]}
  ])fails(replay(even,v))
  assert.ok(replay(even,'\ufeff'+t).ok)
  let calls=0
  const hostile=clone(c)
  Object.defineProperty(hostile.answers[0],'proof',{enumerable:true,get(){calls++;return {}}})
  fails(replay(even,hostile))
  assert.equal(calls,0)
  const cycle=clone(c);cycle.answers[0].proof=cycle
  fails(replay(even,cycle))
  damage(r,e=>e.proof.proof.nodes[0].children.extra=0)
  damage(r,e=>e.proof.proof.nodes[0].picks.pop())
  damage(r,e=>e.kind='face-profile')
  damage(r,e=>e.syntax='shirlean.face-spectrum-source/2')
})
test('A profile is checked by a cover of rectangles and at most five probes',()=>{
  const r=valid(profile,'verified')
  assert.deepEqual(r.profile.m,[2,1,1])
  assert.equal(r.profile.tests.length,4)
  assert.equal(r.profile.table[2][0],1)
  assert.equal(r.profile.table[0][1],1)
  assert.equal(r.profile.table[2][1],0)
  damage(r,e=>e.tests.reverse())
  damage(r,e=>e.tests.pop())
  damage(r,e=>e.tests.push(e.tests[0]))
  damage(r,e=>e.tests[0].i=2)
  damage(r,e=>e.anchor='x')
  damage(r,e=>e.m[0]=3)
  damage(r,e=>e.tests[0].proof.answer=e.tests[0].proof.answer==='yes'?'no':'yes')
  damage(r,e=>e.tests[0].proof.proof.nodes.pop())
  assert.throws(()=>profileSource(profile,0,0))
  assert.throws(()=>profileSource(even,1,2))
})
test('Y.35w: each of the nineteen profiles on five names, independently tested at all eight coordinates',()=>{
  let profiles=0,total=0,max=0,questions=0,four=0
  for(let a=1;a<=3;a++)for(let b=0;b<=a;b++)for(let c=0;c<=b;c++){
    const expected=[a,b,c],corners=[]
    for(let i=0;i<3;i++)if(expected[i]>(expected[i+1]??0))corners.push([i,expected[i]-1])
    const src=[base.trimEnd(),'cell x : e -> e','cell y : e -> e','cell p : e -> e','cell a : p -> e']
    const candidates=corners.length===3?['e','x','y']:['e','y']
    const products=new Set()
    for(const [index,[i,j]] of corners.entries()){
      const z=candidates[index]
      if(i)products.add('compose('+z+',x) == '+(i===2?'e':'p'))
      if(j)products.add('compose(x,'+z+') == '+(j===2?'e':'p'))
    }
    const s=[...src,...products,'classify x at e',''].join('\n')
    const r=valid(s,'verified')
    assert.deepEqual(r.profile.m,expected)
    max=Math.max(max,r.profile.tests.length)
    questions+=r.profile.tests.length
    if(r.profile.tests.length===4)four++
    for(let i=0;i<3;i++)for(let j=0;j<3;j++){
      if(!i&&!j)continue
      const single=profileSource(s,i,j)
      const checkOne=check(single)
      assert.equal(checkOne.answer,j<expected[i]?'yes':'no',single)
      assert.equal(replay(single,checkOne.certificate).status,checkOne.status)
      total++
    }
    profiles++
  }
  assert.deepEqual([profiles,total,max,questions,four],[19,152,5,82,13])
})
test('Deep, multiline and commented source survives standalone replay',()=>{
  const s=base+one.replace('root e','root source(\n  identity(e, 50), # 甲\u2028 乙\n  50)')
  const r=valid(s,'proved')
  assert.ok(formatSource(s).includes('# 甲\u2028 乙'))
  assert.equal(r.faceSpectrum.root.last,r.faceSpectrum.root.line+2)
  const x=s.replace('root','classify').replace('in one','at e').replace('state one same left [one] right [one]\n','')
  assert.deepEqual(valid(x,'verified').profile.m,[3,3,3])
  assert.equal(check(profileSource(x,2,2)).status,'proved')
})
test('Line reader and dispatch agree on an empty instruction; candidate aliases are normalized consistently',()=>{
  const s=';   // empty\n; # ignored\n'+even.replaceAll('same','共用')
  valid(s,'proved')
  assert.deepEqual(parse(s).question,parse(even).question)
  assert.equal(check(formatSource(s)).status,'proved')
})

test('One table with fifteen original values realizes all nineteen profiles',()=>{
  const products=[
    ["y","x","e"],
    ["v0","x","e"],
    ["v1","x","e"],
    ["v2","x","e"],
    ["w0","x","e"],
    ["w1","x","e"],
    ["w2","x","e"],
    ["w3","x","e"],
    ["w4","x","e"],
    ["y","u0","e"],
    ["y","p","e"],
    ["y","u2","e"],
    ["y","w0","e"],
    ["y","w1","e"],
    ["y","w2","e"],
    ["y","w3","e"],
    ["y","w4","e"],
    ["u0","x","p"],
    ["y","v0","p"],
    ["v1","v1","p"],
    ["w1","w1","p"],
    ["v2","u2","e"],
    ["u2","v2","p"],
    ["w3","w2","e"],
    ["w2","w3","p"],
    ["v2","w4","e"],
    ["w4","v2","p"],
    ["w4","u2","e"],
    ["u2","w4","p"],
    ["e","x","x"],
    ["e","y","y"],
    ["e","w0","w0"]
  ]
  const examples=[
    ["x",[1,1,1]],
    ["y",[3,0,0]],
    ["u0",[2,1,1]],
    ["p",[2,2,1]],
    ["u2",[2,2,2]],
    ["v0",[3,1,0]],
    ["v1",[3,2,0]],
    ["v2",[3,3,0]],
    ["w0",[3,1,1]],
    ["w1",[3,2,1]],
    ["w2",[3,2,2]],
    ["w3",[3,3,1]],
    ["w4",[3,3,2]],
    ["e",[3,3,3]],
    ["compose(e, e, axis=2)",[1,0,0]],
    ["compose(p, x, axis=1)",[1,1,0]],
    ["compose(p, y, axis=1)",[2,0,0]],
    ["compose(p, w0, axis=1)",[2,1,0]],
    ["compose(p, p, axis=1)",[2,2,0]]
  ]
  const cells=["x","y","u0","p","u2","v0","v1","v2","w0","w1","w2","w3","w4"]
  const lines=[base.trimEnd(),...cells.map(x=>'cell '+x+' : e -> e'),'cell a : p -> e']
  for(const [y,x,z] of products)lines.push('compose('+y+', '+x+') == '+z)
  let yes=0,no=0,queries=0
  const found=new Set()
  for(const [term,expected] of examples){
    const s=lines.concat('classify '+term+' at e','').join('\n')
    const r=valid(s,'verified')
    assert.deepEqual(r.profile.m,expected)
    found.add(r.profile.m.join(''))
    queries+=r.profile.tests.length
    for(let i=0;i<3;i++)for(let j=0;j<3;j++){
      if(!i&&!j)continue
      const one=profileSource(s,i,j),report=check(one)
      assert.equal(report.answer,j<expected[i]?'yes':'no',one)
      assert.equal(replay(one,JSON.stringify(report.certificate)).status,report.status)
      if(report.answer==='yes')yes++
      else no++
    }
  }
  assert.deepEqual([found.size,yes,no,queries],[19,71,81,82])
})
test('Cell and state names have separate scopes, even for inherited property names',()=>{
  for(const x of ['__proto__','constructor','toString','cell','测试']){
    const s='faceSpectrum\ncell '+x+' : '+x+' -> '+x+'\nidentity('+x+') == '+x+
      '\ncompose('+x+', '+x+') == '+x+'\n'
    valid(s+'state '+x+' left ['+x+']\nroot '+x+' in '+x+'\n','proved')
    assert.deepEqual(valid(s+'classify '+x+' at '+x+'\n','verified').profile.m,[3,3,3])
  }
})

test('A single table realizes the inclusion order of all subsets of a finite list',()=>{
  // Build source independently from the presentation. Index the members
  // by 1,...,n. The chosen coordinate determines the number of right steps.
  let yes=0,no=0
  for(let n=1;n<=4;n++){
    const lines=[base.trimEnd()]
    for(let x=0;x<2**n;x++)lines.push('cell x'+x+' : e -> e')
    for(let i=1;i<=n;i++){
      lines.push('cell v'+i+' : e -> e',
        'cell a'+i+' : v'+i+' -> e','cell b'+i+' : e -> v'+i,
        'compose(a'+i+',b'+i+') == v'+(1+i%n))
      for(let x=0;x<2**n;x++)if(x&(1<<(i-1)))lines.push('compose(v'+i+',x'+x+') == v'+i)
    }
    lines.push('compose(v'+n+',e) == e')
    fails(check(lines.concat('classify x0 at e','').join('\n')),'unsupported')
    for(let i=1;i<=n;i++){
      const right=Array.from({length:n-i},(_,h)=>'state s'+h+' right [s'+(h+1)+']')
      const states=['state first left [s0]',...right,
        'state s'+(n-i)+' same left [up, up, up] right [up]','tail up left start=3 step=1']
      const path=['left(0)',...right.map(()=>'right(0)'),'left(2)']
      for(let x=0;x<2**n;x++){
        const s=lines.concat(states,'root x'+x+' in first','read ['+path.join(', ')+']','').join('\n')
        const expected=x&(1<<(i-1))?'yes':'no',r=check(s)
        assert.equal(r.answer,expected,JSON.stringify([n,i,x,r.issue]))
        assert.equal(replay(s,JSON.stringify(r.certificate)).status,r.status)
        if(expected==='yes'){
          assert.equal(r.faceSpectrum.axes.length,n-i+3)
          assert.deepEqual(r.faceSpectrum.axes.at(-2),[['left',2],['right',1]])
          yes++
        }else no++
      }
    }
  }
  assert.deepEqual([yes,no],[49,49])
})
