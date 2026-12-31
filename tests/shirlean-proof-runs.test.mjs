import test from 'node:test'
import assert from 'node:assert/strict'
import {catalog} from '../src/shiros/apps/web/shirlean/book-index.mjs'
import {check} from '../src/shiros/apps/web/shirlean/index.mjs'
import {replay} from '../src/shiros/apps/web/shirlean/replay.mjs'
import {deriveRuns,translateRuns} from '../src/shiros/apps/web/shirlean/proof-lines-runs-produce.mjs'
import {openRuns,replayRuns} from '../src/shiros/apps/web/shirlean/proof-lines-runs-replay.mjs'
import {replayRunProof} from '../src/shiros/apps/web/shirlean/proof-lines-runs-program.mjs'
import {describeRunStep,renderRunText} from '../src/shiros/apps/web/shirlean/proof-lines-runs-view.mjs'

const opt={lines:true,compact:true}
const s='cell x,y,z\ncheck x'
const gap='cell x\ntheorem T(b) {\nshow b==b by refl(b)\n}\ncell y,z\ncheck x'
const eq='cell x,y\nassume y==x\ncell t,v\nprove x==y'
function yes(r){assert.equal(r.ok,true,JSON.stringify(r.issue));return r}
function no(r,status='invalid'){
  assert.equal(r.ok,false)
  assert.equal(r.status,status)
  for(const k of ['answer','certificate','step'])assert(!Object.hasOwn(r,k))
}
function reject(c,changes){
  for(const f of changes){
    const d=structuredClone(c)
    f(d)
    no(replayRuns(c.source,d))
  }
}
function unwrap(c){
  const z=yes(openRuns(c.source,c))
  return {...c,format:'shirlean.lines/3',steps:Array.from({length:z.summary.steps},(_,i)=>z.step(i+1)),rows:c.rows.map((_,i)=>z.row(i))}
}

test('连续弱化逐个读取前提，公开的判断号和证书内的记录号分开',()=>{
  const c=yes(deriveRuns(s)).certificate
  const z=yes(openRuns(s,c))
  assert.deepEqual(c.steps[7],['weakTermSpan',3,[1,0],[3,6],['term',0]])
  assert.equal(z.summary.steps,9)
  assert.equal(z.end(0),0)
  assert.equal(z.end(8),9)
  assert.equal(z.record(8),8)
  assert.equal(z.record(9),8)
  assert.deepEqual(z.step(8),['weakTerm',2,[1,0],[3,4],['term',0]])
  assert.deepEqual(z.step(9),['weakTerm',3,[2,0],[8,6],['term',0]])
  assert.deepEqual(z.row(2),[2,2,'check',9,[9]])
  const a=z.step(8)
  a[2][0]=33;z.row(2)[4][0]=0;c.steps[7][2][1]=55;c.rows[2][4]=[]
  assert.deepEqual(z.step(8),['weakTerm',2,[1,0],[3,4],['term',0]])
  assert.deepEqual(z.row(2)[4],[9])
  for(const q of [0,-1,2.1,10,'1',NaN])assert.throws(()=>z.step(q))
  assert.throws(()=>z.end(9))
  assert.throws(()=>z.row(3))
})
test('两步分开存储也合法，单步不能冒充连续弱化',()=>{
  const c=yes(deriveRuns(s)).certificate
  const v=unwrap(c)
  v.format=c.format
  yes(replayRuns(s,v))
  assert.deepEqual(unwrap(v),unwrap(c))
  reject(v,[d=>d.steps[7][0]='weakTermSpan',d=>d.steps[8][0]='weakTermSpan'])
  reject(c,[
    d=>d.steps[7][1]=2,d=>d.steps[7][2][0]=2,d=>d.steps[7][2].push(0),
    d=>d.steps[7][3][0]=2,d=>d.steps[7][3][1]=4,d=>d.steps[7][3][0]=8,
    d=>d.steps[7][3][1]=0,d=>d.steps[7][4][1]=1,d=>d.steps[7][0]='weakTerm',
    d=>d.steps[7][0]='weakEqSpan',d=>d.steps[5][3][0]=2,d=>d.steps[0][2]=[0],
    d=>d.rows[1][3]=8,d=>d.rows[2][4][0]=9,d=>d.rows[2][3]=9
  ])
})
test('局部定理不计入全局声明链，行归属和空表所有者均受核验',()=>{
  const c=yes(deriveRuns(gap)).certificate
  const z=yes(openRuns(gap,c))
  assert.equal(z.summary.steps,13)
  assert.deepEqual(z.step(12),['weakTerm',4,[1,0],[3,8],['term',0]])
  assert.deepEqual(z.step(13),['weakTerm',5,[4,0],[12,10],['term',0]])
  reject(c,[d=>d.rows[4][3]++,d=>d.rows[5][3]++,d=>d.contexts[4][1]=3,
    d=>{d.steps[11][2][0]=3;d.steps[11][3][0]=6},d=>d.contexts[2][1]=0])
})
test('同余弱化保持顺序和引用，不把对称式与原式混同',()=>{
  const c=yes(deriveRuns(eq)).certificate
  const e=yes(openRuns(eq,c))
  assert.equal(e.summary.spans,3)
  assert.deepEqual(e.step(20),['weakEq',5,[4,1,0],[19,11],['eq',1,0]])
  assert.deepEqual(e.step(21),['symm',5,[1,0],[20],['eq',0,1]])
  reject(c,[d=>d.steps[14][3][0]=7,d=>d.steps[14][3][1]=9,
    d=>{d.steps[14][2]=[3,0,1];d.steps[14][4]=['eq',0,1]},
    d=>d.steps[15][3]=[14],d=>d.rows[4][4][2]=15])
})
test('旧逐行和压缩逐行各自回放，误用模式或改稿均被拒绝',()=>{
  for(const source of [s,gap,eq,'cell x\nprove x==x by symm(refl(x))','cell a,b\nseparate a != b']){
    const a=yes(check(source,{lines:true})),b=yes(check(source,opt))
    const fromNative=yes(translateRuns(source,yes(check(source)).certificate))
    assert.deepEqual(fromNative.certificate,b.certificate)
    assert.deepEqual(unwrap(b.certificate),a.certificate)
    for(const k of ['rows','basis','stats'])assert.deepEqual(a[k],b[k])
    yes(replay(source,b.certificate,opt))
    no(replay(source+' ',b.certificate,opt))
    no(replay(source,a.certificate,opt))
    no(replay(source,b.certificate,{lines:true}))
    no(replayRunProof(source,JSON.stringify(b.certificate).replace('{"format"','{"format":"","format"')))
  }
})
test('手写定理保留根规则和实例结构',()=>{
  const source='theorem T(a) {\nshow a==a by symm(refl(a))\n}\ncell x\nprove x==x by T(a=x)'
  const c=yes(deriveRuns(source)).certificate
  reject(c,[d=>{d.steps.pop();d.rows.at(-1)[3]--;d.rows.at(-1)[4].splice(-1,1,9)}])
})
test('查询按展开步定位，显示起止、当前表和两项实际前提',()=>{
  const c=yes(check(gap,opt)).certificate
  const k=yes(replayRunProof(gap,c,{...opt,step:12})).step
  assert.deepEqual([k.number,k.first,k.last,k.line,k.lastLine,k.record],[12,12,13,6,6,12])
  assert.deepEqual(k.span,{from:1,to:5,base:3,ok:10,previous:1,current:4})
  assert.deepEqual(k.premises.map(x=>x.number),[3,8])
  assert.match(describeRunStep(k),/Γ1 → Γ4/)
  assert.match(renderRunText(c),/K12–K13/)
  for(const step of [0,14,2.3,'8'])no(replayRunProof(gap,c,{...opt,step}))
})
test('工作上限、错误输入、未支持规则和未证明分列',()=>{
  const c=yes(deriveRuns(s)).certificate
  for(const work of [0,100000001]){
    no(deriveRuns(s,{work}))
    no(replayRuns(s,c,{work}))
  }
  no(deriveRuns(s,{work:1}),'exhausted')
  no(replayRuns(s,c,{work:1}),'exhausted')
  no(deriveRuns('cell x\nprove parallel(x,x,axis=0)'),'unsupported')
  no(deriveRuns('cell x,y\nprove x==y'),'unproved')
  no(deriveRuns('cell x,x'))
})
test('独立声明族跨过原记录上限，逐步判断数保持二次式',()=>{
  const n=368
  const names=Array.from({length:n},(_,i)=>'x'+i)
  const source='cell '+names.join(',')+'\n'+names.map(x=>'check '+x).join('\n')
  no(check(source,{lines:true}),'exhausted')
  const {summary,certificate}=yes(deriveRuns(source))
  assert.equal(summary.steps,(n+1)*(n+2)/2)
  assert.equal(summary.records,3*n)
  const z=yes(openRuns(source,certificate))
  assert.equal(z.end(summary.records),summary.steps)
  assert.equal(z.step(2*n+2)[0],'weakTerm')
})
test('PackedRun 原文通过 124279 个判断，按原稿绑定内部第十万步',()=>{
  const source=catalog.find(x=>x.id==='PackedRun').source
  const x=yes(check(source,{...opt,step:100000}))
  assert.equal(x.lineProof.steps,124279)
  assert.equal(x.lineProof.records,9400)
  assert.equal(x.lineProof.separated,1)
  assert.deepEqual([x.step.line,x.step.record,x.step.first,x.step.last],[325,5125,99924,100143])
  assert.deepEqual(x.step.raw,['weakEq',368,[367,305,26],[99999,5356],['eq',305,26]])
  const y=yes(replayRunProof(source,JSON.stringify(x.certificate),{...opt,step:100000}))
  assert.deepEqual(y.step,x.step)
  x.certificate.steps[5124][2][0]++
  no(replayRunProof(source,x.certificate,{...opt,step:100000}))
})
