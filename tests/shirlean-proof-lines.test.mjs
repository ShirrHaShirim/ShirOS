import test from 'node:test'
import assert from 'node:assert/strict'
import {check} from '../src/shiros/apps/web/shirlean/index.mjs'
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs'
import {describeBasis} from '../src/shiros/apps/web/shirlean/basis.mjs'
import {lineProofDrafts} from '../src/shiros/apps/web/shirlean/proof-lines-drafts.mjs'
import {replayLineProof} from '../src/shiros/apps/web/shirlean/proof-lines-program.mjs'
import {showLines} from '../src/shiros/apps/web/shirlean/proof-lines-display.mjs'
import {translateLines} from '../src/shiros/apps/web/shirlean/proof-lines-produce.mjs'

const mode={lines:true}
const invalid=r=>{assert.equal(r.ok,false);assert.equal(r.certificate,undefined);assert(!('answer' in r))}
const [base,axes,model,zero,library]=lineProofDrafts.map(d=>d.source)
function tamper(s,f){
  const c=structuredClone(check(s,mode).certificate)
  f(c)
  const result=replayLineProof(s,c)
  invalid(result)
  assert.equal(result.status,'invalid')
}
test('逐行选项与原检查共用同一原稿，旧证能展开，逐字回放',()=>{
  assert.equal(lineProofDrafts.length,5)
  for(const {source:s} of lineProofDrafts){
    const old=check(s),r=check(s,mode)
    assert(old.ok&&replay(s,old.certificate).ok)
    assert(r.ok&&r.status==='derived'&&r.judgment==='proof-lines')
    const c=r.certificate
    assert.equal(c.format,'shirlean.lines/3')
    assert.deepEqual(c,translateLines(s,old.certificate).certificate)
    assert.equal(r.stats.steps,c.steps.length)
    assert.equal(r.lineProof.contexts,c.contexts.length)
    assert.equal(r.basis.reduce((t,g)=>t+g.steps,0),r.stats.steps)
    const raw=JSON.stringify(c)
    for(const v of [replay(s,raw,mode),replayLineProof(s,c)]){
      assert(v.ok&&v.status==='verified')
      assert.equal(JSON.stringify(v.certificate),raw)
      assert.deepEqual(v.basis,r.basis)
    }
    invalid(replay(s,c))
    invalid(replay(s,old.certificate,mode))
    invalid(replayLineProof(s+' ',raw))
    invalid(replayLineProof(undefined,raw))
    const x=showLines(s,raw)
    assert(x.ok)
    assert(x.text.includes('K'+r.stats.steps+'  '))
    assert.equal(describeBasis(r.basis).includes('声明规则 · 空表'),true)
  }
})
test('空表、同余声明和逐次弱化按原表次序核验',()=>{
  const r=check(base,mode),c=r.certificate
  assert.deepEqual(c.steps[0],['empty',0,[],[],['ok']])
  assert.deepEqual(r.basis[0].conditions.map(g=>g.line),[2,4,4])
  assert.equal(c.steps.length,37)
  for(const f of [
    x=>x.steps[0][2].push(0),
    x=>x.steps[0][3].push(1),
    x=>x.steps.find(v=>v[0]==='extendEq')[3].reverse(),
    x=>x.steps.find(v=>v[0]==='weakTerm')[3].reverse(),
    x=>x.steps.find(v=>v[0]==='name')[1]++,
    x=>x.rows[1][3]--,
    x=>x.contexts[1][2]++,
    x=>x.terms[1][1]=x.terms[0][1]
  ])tamper(base,f)
})
test('轴号、接合、前提和手写定理的代入逐条绑定',()=>{
  tamper(axes,c=>c.steps.find(v=>v[0]==='form.M')[2][0]++)
  tamper(axes,c=>c.steps.find(v=>v[0]==='form.M')[3].reverse())
  tamper(axes,c=>c.steps.find(v=>v[0].startsWith('shallow.'))[2][1]=0)
  const s='theorem T(a) {\nshow a==a by symm(refl(a))\n}\ncell x\nprove x==x by T(a=x)'
  assert.equal(check(s,mode).stats.steps,10)
  tamper(s,c=>{c.steps.pop();c.rows.at(-1)[3]--;c.rows.at(-1)[4].splice(-1,1,9)})
})
test('分离表服从声明前缀，不能引用为同余',()=>{
  const r=check(model,mode)
  assert.equal(r.stats.separated,1)
  assert.equal(r.rows[1].separation,1)
  assert.equal(r.rows[3].separation,0)
  assert(r.basis[0].refs.some(x=>x.title==='有限部分表中的分离'))
  tamper(model,c=>c.separations[0][1]++)
  tamper(model,c=>c.separations[0][4].names.fill(0))
  tamper(model,c=>c.rows[2][4][2]=1)
  tamper(model,c=>c.steps.at(-1)[3][0]=0)
})
test('零阶复合须先核同余，未定义的零阶平行独立标出',()=>{
  const r=check(zero,mode)
  assert(r.ok&&!r.certificate.terms.some(t=>t[0]==='M'&&t[1]===0))
  assert(r.certificate.steps.some(t=>t[0]==='weakEq'))
  const s='cell x\nprove parallel(x,x,axis=0)'
  assert(check(s).ok)
  assert.equal(check(s,mode).status,'unsupported')
  assert.equal(check('cell x,y\ncheck compose(y,x,axis=0)',mode).status,'unproved')
})
test('外给原稿、重复键、数值字面量与容量分开核对',()=>{
  const c=check(base,mode).certificate,raw=JSON.stringify(c)
  for(const value of [raw.replace('"steps":','"st\\u0065ps":[],"steps":'),
    raw.replace('["empty",0','["empty",1e-399'),
    raw.replace('["empty",0','["empty",-0'),
    raw.replace('["empty",0','["empty",0.00000000000000000001'),'',null]){
    const v=replayLineProof(base,value)
    assert(v.status==='invalid')
    invalid(v)
  }
  for(const work of [0,-1,1.2,100000001]){
    assert.equal(check(base,{lines:true,work}).status,'invalid')
    assert.equal(replayLineProof(base,c,{lines:true,work}).status,'invalid')
  }
  for(const r of [check(base,{lines:true,work:1}),replayLineProof(base,raw,{lines:true,work:1}),
    replayLineProof(base,' '.repeat(8388609))]){
    invalid(r);assert.equal(r.status,'exhausted')
  }
})
test('基础库的局部表不借用用户的条件',()=>{
  const r=check(library,mode)
  assert(r.lineProof.libraryRows>0&&r.basis.some(x=>x.builtin))
  assert(r.certificate.contexts.filter(v=>v[0]==='empty').length>2)
  tamper(library,c=>c.contexts[1][1]=0)
  tamper(library,c=>c.rows[2][0]++)
})


test('局部块的结论和无义务的闭块行不能夹入全局证步',()=>{
  for(const formal of ['a','b']){
    const s='cell a\ntheorem T('+formal+') {\nshow '+formal+'=='+formal+' by refl('+formal+')\n}\nprove a==a by refl(a)'
    const c=check(s,mode).certificate
    assert.deepEqual(c.rows.map(r=>r[3]),[1,3,6,7,7,8])
    for(const i of [3,4])tamper(s,x=>{
      for(let j=i;j<=4;j++)x.rows[j][3]=8
    })
  }
})
test('同表也不许在一行的最后一个根之前插入后文专用的判断',()=>{
  const s='cell a\nprove a==a by refl(a)\ncheck source(a)'
  tamper(s,c=>{
    assert.deepEqual(c.rows[2],[2,2,'prove',4,[3,3,4]])
    ;[c.steps[3],c.steps[4]]=[c.steps[4],c.steps[3]]
    c.rows[2][3]=5
    c.rows[2][4][2]=5
    c.rows[3][4][0]=4
  })
})
test('本行内独立前提可以对调，后文仍可复用前面的结论',()=>{
  const s='cell a\nprove source(identity(a))==target(identity(a))\ncheck source(identity(a))'
  const c=check(s,mode).certificate
  const swap=n=>n===5?6:n===6?5:n
  assert.deepEqual(c.steps.slice(4,6).map(t=>t[0]),['form.s','form.t'])
  ;[c.steps[4],c.steps[5]]=[c.steps[5],c.steps[4]]
  for(const step of c.steps)step[3]=step[3].map(swap)
  for(const row of c.rows)row[4]=row[4].map(swap)
  assert.equal(c.rows.at(-1)[3],c.rows.at(-2)[3])
  assert.equal(replayLineProof(s,c).status,'verified')
})
test('自动计算的辅助判断归入第一处实际使用它的稿行',()=>{
  const s='let z = cell()\nlet u1 = identity(z)\nlet u2 = identity(u1)\nlet u3 = compose(u2, u2)\nlet u4 = compose(u2, u3)\nlet u5 = compose(u2, u4, axis=2)'
  const c=check(s,mode).certificate
  assert.deepEqual(c.rows.map(r=>r[3]),[1,3,4,5,12,17,51])
  assert.deepEqual(c,translateLines(s,check(s).certificate).certificate)
  let cutoff=0
  for(const [,,,end,roots] of c.rows){
    const pending=[...roots],seen=new Set()
    while(pending.length){
      const n=pending.pop()
      if(n<=cutoff||seen.has(n))continue
      seen.add(n); pending.push(...c.steps[n-1][3])
    }
    assert.equal(seen.size,end-cutoff)
    cutoff=end
  }
  assert.equal(replayLineProof(s,c).status,'verified')
})
