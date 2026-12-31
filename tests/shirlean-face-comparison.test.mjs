import test from 'node:test'
import assert from 'node:assert/strict'
import {check,formatSource} from '../src/shiros/apps/web/shirlean/index.mjs'
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs'
import {describeBasis} from '../src/shiros/apps/web/shirlean/basis.mjs'
import {separateFaceComparison as separate} from '../src/shiros/apps/web/shirlean/face-comparison-export.mjs'
import {parseFaceComparisonSource as parse,parseFaceSpectrumSource as read} from '../src/shiros/apps/web/shirlean/face-spectrum-source.mjs'
import {searchFaceDelaySource as find} from '../src/shiros/apps/web/shirlean/face-delay-check.mjs'
import {sharpPair} from '../src/shiros/apps/web/shirlean/face-delay-examples.mjs'
import {faceComparisonDrafts as drafts,fiveRows,terminalExample} from '../src/shiros/apps/web/shirlean/face-comparison-drafts.mjs'
import {verifyFaceComparison} from '../src/shiros/apps/web/shirlean/face-comparison-replay.mjs'
const [no,yes]=drafts.map(x=>x.source)
const clone=x=>JSON.parse(JSON.stringify(x))
function fail(r,status='invalid'){
  assert.equal(r.ok,false,JSON.stringify(r.issue))
  assert.equal(r.status,status,r.issue?.message)
  for(const k of ['answer','certificate','stats','left','right','claim','summary'])
    assert.ok(!Object.hasOwn(r,k),k)
}
function valid(s,status){
  const r=check(s)
  assert.equal(r.ok,true,r.issue?.message)
  assert.equal(r.status,status)
  assert.equal(r.judgment,'face-comparison')
  assert.equal(r.rows.filter(x=>x.judgment===r.judgment).length,1)
  const text=JSON.stringify(r.certificate)
  for(const data of [r.certificate,text,Buffer.from(text)]){
    const v=replay(s,data)
    assert.equal(v.status,r.status,v.issue?.message)
    assert.equal(v.answer,r.answer)
    assert.equal(v.summary,r.summary)
    assert.equal(v.mode,'replay')
  }
  assert.match(describeBasis(r.basis),/从左表到右表/)
  return r
}
test('faceComparison compares truncations in the given direction',()=>{
  const a=valid(no,'refuted'),b=valid(yes,'proved')
  assert.equal(a.faceComparison.height,2)
  assert.equal(a.answer,'no')
  assert.equal(b.answer,'yes')
  const x=parse(no).question,y=parse(yes).question
  assert.deepEqual(x.left,y.right)
  assert.deepEqual(y.left,x.right)
  assert.equal(verifyFaceComparison(y,a.certificate.answers[0].proof).ok,false)
  for(const s of [no,yes])assert.equal(formatSource(s),s)
  fail(separate(yes,b.certificate),'unsupported')
})
test('a common separator can be read in the two v2 source verifiers',()=>{
  const cert=check(no).certificate
  const pair=separate(no,Buffer.from(JSON.stringify(cert)))
  assert.equal(pair.ok,true,pair.issue?.message)
  assert.equal(pair.height,2)
  const a=pair.left,b=pair.right,x=read(a.source).question,y=read(b.source).question
  for(const field of ['root','rows','tails'])assert.deepEqual(x[field],y[field])
  for(const [data,expected] of [[a,'proved'],[b,'insufficient']]){
    const r=replay(data.source,data.certificate)
    assert.equal(r.status,expected,r.issue?.message)
    assert.equal(check(data.source).status,expected)
  }
  const at=check(a.source+'read [left(2), right(0)]\n')
  assert.equal(at.stats.heads,3)
  assert.equal(replay(at.certificate.source,at.certificate).status,'proved')
  fail(replay(a.source,b.certificate))
  fail(replay(no,a.certificate))
})
test('comparison input namespaces, comments, identifiers and multiline roots',()=>{
  const split=no.indexOf('\nright\n')
  const s='# 两表\n; // terminator\n'+no.slice(0,split)
    .replace('e @1 e','compose(\n e, # after\n e)')+no.slice(split)
    .replaceAll(/\be\b/gu,'甲').replaceAll(/\bp\b/gu,'乙').replace('甲 @1 甲','甲 ∘₁ 甲')
  const a=valid(s,'refuted')
  const t=formatSource(s)
  assert.deepEqual(parse(t).question,parse(s).question)
  const result=separate(s,a.certificate)
  assert.ok(result.ok,result.issue?.message)
  assert.match(result.right.source,/root 甲 ∘₁ 甲/)
  fail(replay(t,a.certificate))
  fail(check(no.replace('right\n','right\ncell y : x -> e\n')))
  fail(check(no.replaceAll('e @1 e','identity(e) @0 e')),'unsupported')
})
test('comparison requires two complete presentations with one anchored root each',()=>{
  for(const s of [no.replace('left','right'),no.replace('right','left'),
    no.replace('left',''),no.replace('right',''),no+'left\n',no+'read []',
    no.replace('via p','via e'),no.replace('at e','at p'),no.replace('at e','at x'),
    no.replace('via p','via x'),no.replace('root','classify'),no.replace('root','state q right [q]\nroot'),
    no.replace('identity(e) == e',''),no.replace('compose(p, e) == e',''),
    no.replace('root','root e at e via p\nroot'),no.replace('via p','via p in q'),
    no.replace('root e @1 e','root q'),no.replace('root e @1 e','root f(e)'),
    no.replace('cell p','cell e'),no.replace('identity(e)','identity(e) == e\nidentity(e)')])fail(check(s))
  const r=check(no.replace('via p','via x'))
  assert.equal(r.issue.line,8)
})
test('comparison proof, direction, dictionary, closed rows and layer ranks are checked again',()=>{
  for(const s of [no,yes]){
    const c=check(s).certificate
    const flip=s===no?yes:no
    fail(replay(flip,c))
    fail(replay(s+'#\n',c))
    fail(replay(s,JSON.stringify(c).replace('{"format":','{"format":"shirlean/1","format":')))
    for(const edit of [
      t=>t.answers.push(t.answers[0]),
      t=>t.answers[0].extra=true,
      t=>t.answers[0].syntax+='1',
      t=>t.answers[0].kind='face-spectrum',
      t=>t.answers[0].proof.answer=s===no?'yes':'no',
      t=>t.answers[0].proof.question=parse(flip).question,
      ...(s===no?[
        t=>t.answers[0].proof.proof.height++,
        t=>t.answers[0].proof.proof.nodes.at(-1).head.left.reverse(),
        t=>t.answers[0].proof.proof.nodes.at(-1).reject=[],
        t=>t.answers[0].proof.proof.nodes.at(-1).head.left[0]=999,
        t=>t.answers[0].proof.proof.nodes[0].r++,
        t=>t.answers[0].proof.proof.nodes.at(-1).picks=[]
      ]:[
        t=>t.answers[0].proof.proof.F=[],
        t=>t.answers[0].proof.proof.G[0][0]=0,
        t=>t.answers[0].proof.proof.left.pop(),
        t=>t.answers[0].proof.proof.right[0][2]='notThere'
      ])]){
      const v=clone(c);edit(v)
      fail(replay(s,v))
      fail(separate(s,v))
    }
  }
})
test('comparison exhaustion and malformed work limits do not prove either direction',()=>{
  for(const s of [no,yes]){
    const c=check(s).certificate
    for(const work of [0,1,15]){
      fail(check(s,{work}),'exhausted')
      fail(replay(s,c,{work}),'exhausted')
      fail(separate(s,c,{work}),'exhausted')
    }
    for(const opts of [{work:-1},{work:1e9},{work:true},{extra:1}]){
      fail(check(s,opts));fail(replay(s,c,opts))
    }
    fail(replay(s,' '.repeat(8388609)),'exhausted')
    fail(replay(s,new TextEncoder().encode('not JSON')))
    const dirty=Object.defineProperty(clone(c),'source',{get(){throw Error('do not call')}})
    fail(replay(s,dirty))
  }
})

const [sharp,back]=drafts.slice(2).map(x=>x.source)
test('mutual inclusion at every finite depth and a separate five-row obstruction',()=>{
  for(const [s,x] of [[sharp,false],[back,true]]){
    assert.deepEqual(parse(s).question,sharpPair(x))
    const r=valid(s,'proved')
    assert.deepEqual([r.faceComparison.first,r.faceComparison.higher],[27,7])
    assert.equal(formatSource(s),s)
  }
  const c=fiveRows()
  const a=replay(sharp,JSON.stringify(c))
  assert.equal(a.ok,true,a.issue?.message)
  assert.equal(a.judgment,'face-delay')
  assert.equal(a.answer,'unbounded')
  assert.equal(a.status,'refuted')
  const {g,root,rank,width}=a.faceComparison
  assert.deepEqual([g,root,rank,width],[1,4,3,2])
  const b=replay(sharp,Buffer.from(JSON.stringify(a.certificate)))
  assert.deepEqual(a,b)
  assert.match(describeBasis(b.basis),/终止检验/)
  fail(replay(back,c))
  fail(replay(sharp+'# test',a.certificate))
  fail(separate(sharp,a.certificate),'unsupported')
})
test('separate changes to stop, step, ranks, candidate groups and root exclusions are detected',()=>{
  for(const edit of [
    x=>x.rows[4].deny=[[],[]],
    x=>x.rows[4].stop[0].refs[0]=4,
    x=>x.rows[0].rank=0,
    x=>x.rows[4].step.head.left[0][1]=2,
    x=>x.rows[0].step.picks[0]=['C','e'],
    x=>x.rows[0].stop.at(-1).head.mode='sep',
    x=>x.rows[0].deny[1].push(['C','a0']),
    x=>x.rows[0].stop[0].input=['T',1,'x'],
    x=>x.width=3,
    x=>x.root=1,
    x=>x.question.left.table.J[1]='e',
    x=>x.rows[3].stop[1].head.right=[1],
    x=>x.format='shirlean.face-comparison-certificate/1',
    x=>x.answer='unbounded'
  ]){
    const c=clone(fiveRows())
    edit(c)
    fail(replay(sharp,c))
  }
  fail(replay(sharp,JSON.stringify(fiveRows()).replace('"width":2','"width":2,"width":2')))
})
test('root candidates in the two continuations on the 9- and 14-value tables',()=>{
  for(const h of [2,3,4,7,14]){
    for(const side of ['left','right'])for(const i of [0,1]){
      const source=terminalExample(h,i,side)
      const r=check(source)
      assert.equal(r.status,'proved',r.issue?.message)
      const entry=r.certificate.answers[0]
      const {heads,terms}=entry.expansion
      assert.equal(heads.length,h)
      const expected=['v',...Array(h-2).fill('b'),'c'].map(x=>side==='left'?x:x+i)
      assert.deepEqual(heads.map(node=>terms[node.picks[0]]),expected)
      assert.equal(entry.proof.question.rows.at(-1).right.length,1+2*i)
      assert.equal(replay(source,r.certificate).status,'proved')
    }
  }
})
test('bounded obstruction search is general and never yields a positive uniform bound on failure',()=>{
  for(const s of [sharp,no,sharp.replaceAll(/\bv0\b/gu,'左').replaceAll(/\bv1\b/gu,'另一个')]){
    const r=find(s)
    assert.equal(r.answer,'unbounded',r.issue?.message)
    assert.equal(replay(s,JSON.stringify(r.certificate)).answer,'unbounded')
    fail(replay(s,r.certificate,{work:1}),'exhausted')
  }
  for(const opts of [{width:1},{maxAxis:1}])fail(find(sharp,opts),'undetermined')
  fail(find(back),'undetermined')
  fail(find(yes),'undetermined')
  fail(find(no,{work:0}),'exhausted')
  fail(find(no,{maxAxis:8193}),'exhausted')
  for(const o of [{maxAxis:0},{width:-1},{extra:1},{work:-0}])fail(find(no,o))
})
import {verifyFaceDelayObstruction} from '../src/shiros/apps/web/shirlean/face-delay-obstruction.mjs'
import {searchFaceDelayObstruction} from '../src/shiros/apps/web/shirlean/face-delay-search.mjs'
test('raising the shared work limit cannot reduce the verification allowance',()=>{
  const question=sharpPair(),c=clone(fiveRows())
  c.rows[4].deny[1]=[]
  c.rows[0].stop[3].input=['C','e','e','e',['e','v']]
  function rising(verify,from,to,expected) {
    let reached=false
    for(let work=from;work<=to;work++){
      const r=verify({work})
      if(work<expected){
        assert.equal(r.status,'exhausted',work+' '+r.reason)
        assert.ok(!('answer' in r)&&!('certificate' in r))
      }else{
        assert.equal(r.answer,'unbounded',work+' '+r.reason)
        reached=true
      }
    }
    assert.ok(reached)
  }
  rising(o=>verifyFaceDelayObstruction(question,c,o),5964,5988,5978)
  rising(o=>verifyFaceDelayObstruction(question,fiveRows(),o),6187,6193,6190)
  rising(o=>searchFaceDelayObstruction(question,o),403760,403765,403763)
})

test('four address readings at the default boundary and two independent resource limits',()=>{
  for(const side of ['left','right']) for(const index of [0,1]){
    const source=terminalExample(566,index,side)
    const r=check(source)
    assert.equal(r.status,'proved',r.issue?.message)
    assert.equal(r.stats.heads,566)
    assert.equal(replay(source,r.certificate).status,'proved')
  }
  const at=terminalExample(567,1,'right')
  assert.equal(at.split('\n').length,601)
  fail(check(at),'exhausted')
  const v=check(at,{work:8000000})
  assert.equal(v.status,'proved')
  assert.equal(replay(at,v.certificate,{work:8000000}).status,'proved')
  const beyond=terminalExample(1000,1,'right')
  assert.equal(beyond.split('\n').length,1034)
  fail(check(beyond,{work:8000000}),'exhausted')
})