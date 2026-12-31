import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'

const lib=new URL(import.meta.url.includes('/studio-tests/')?'../src/shiros/apps/web/shirlean/':'../src/shiros/apps/web/shirlean/',import.meta.url)
const {check,replay}=await import(new URL('index.mjs',lib))
const {formatTwist}=await import(new URL('twist-source.mjs',lib))
const show=JSON.stringify
const src=(property,phi,psi,beta)=>['twist map '+property,'phi '+show(phi),'psi '+show(psi),'beta '+show(beta)].join('\n')
const chain=[1,2,2],fork=[1,1,1],identity=[0,1,2],flip=[2,1,0],swap=[1,0,2]
const keys=['nuLe','nuEq','distanceLe','distanceEq']
const yes=src('distanceEq',chain,chain,flip),no=src('distanceLe',chain,chain,swap)
function accepted(r,ok){
  assert.equal(r.ok,true,show(r.issue))
  assert.equal(r.status,ok?'proved':'refuted')
  assert.equal(r.answer,ok?'yes':'no')
  const p=r.certificate.answers[0].proof,m=r.twist.map
  assert.equal(p.kind,ok?'map-proof':'map-counter')
  if(ok){
    assert.equal(m.count,m.source.length**(m.distance?3:2))
    assert.equal(m.before,undefined)
  }else{
    assert.equal(m.source,undefined)
    assert.equal(m.before.value,m.before.ab.u+(m.before.ba?.u??0))
    assert.equal(m.after.value,m.after.ab.u+(m.after.ba?.u??0))
    assert.ok(m.equality?m.after.value!==m.before.value:m.after.value>m.before.value)
  }
  return r.certificate
}
function verify(s,ok){
  const c=accepted(check(s),ok)
  for(const copy of [c,show(c),new TextEncoder().encode(show(c))])
    assert.deepEqual(accepted(replay(s,copy),ok),c)
  return c
}
function reject(r,status='invalid',code='certificate'){
  assert.equal(r.ok,false)
  assert.equal(r.status,status,show(r.issue))
  assert.equal(r.issue.code,code,show(r.issue))
  for(const k of ['answer','certificate','twist'])assert.ok(!Object.hasOwn(r,k))
}
test('反序保持所有记录间的距离，正向最少未配数可以增加',()=>{
  for(const key of keys)verify(src(key,chain,chain,flip),key.startsWith('distance'))
  for(const key of keys)verify(src(key,chain,chain,identity),true)
  const m=check(src('nuLe',chain,chain,flip)).twist.map
  assert.deepEqual([m.before.value,m.after.value],[0,1])
  assert.deepEqual(m.M,m.L.map(x=>flip[x]))
  assert.deepEqual(m.N,m.R.map(x=>flip[x]))
})
test('单项距离全相同的两条链仍可能有二项对单项反例',()=>{
  for(const key of keys)verify(src(key,chain,chain,swap),false)
  const m=check(no).twist.map
  assert.deepEqual([m.L,m.R,m.M,m.N],[[0,2],[1],[1,2],[0]])
  assert.deepEqual([m.before.value,m.after.value],[1,2])
  const p=verify(yes,true).answers[0].proof
  assert.deepEqual(p.left,[[2,1],[1,1],[0,1]])
})
test('分叉的两枝可各有方向，互达点可合并，目标可另有标记',()=>{
  for(const key of keys){
    verify(src(key,fork,chain,identity),key==='distanceLe')
    verify(src(key,[1,0],[0],[0,0]),true)
    verify(src(key,[1,1],[1,1,2],[0,1]),true)
    verify(src(key,[0,1],[0],[0,0]),key.endsWith('Le'))
    verify(src(key,[],[],[]),true)
    verify(src(key,[],chain,[]),true)
    verify(src(key,[1,0,0],[1,1],[1,1,0]),true)
  }
  const m=check(src('nuEq',[0,1],[0],[0,0])).twist.map
  assert.deepEqual([m.before.value,m.after.value],[1,0])
})
test('解析、标记范围、beta 的定义域与注释保留',()=>{
  const s='// 映射\r\ntwist map nuLe; # 判断\r\n phi[1, 1];\r\npsi [ 0 ]\r\nbeta[0,0] -- 两项'
  const f=formatTwist(s)
  assert.ok(f.includes('beta [0, 0] -- 两项'))
  assert.equal(formatTwist(f),f)
  verify(s,true);verify(f,true)
  for(const s of [yes.replace('distanceEq',''),yes.replace('distanceEq','eq'),yes.replace('twist map','twist'),
    yes.replace('beta','psi'),yes.replace('psi','phi'),yes.replace('phi','psi'),yes+'\nbeta []',
    yes.replace('beta [2,1,0]','beta []'),yes.replace('beta [2,1,0]','beta [2,1,3]'),
    yes.split('\n').slice(0,2).join('\n'),yes.replace('psi [1,2,2]','psi [1,2,3]'),
    src('nuLe',[0],[],[0]),src('nuLe',[],[0],[0]),src('nuEq',[0],[0],[0,0])])
    reject(check(s),'invalid','syntax')
})
test('最小周期、首次进入时刻、全部轨道与原稿分别核对',()=>{
  const c=verify(yes,true)
  for(const f of [p=>p.left.pop(),p=>p.right.push([0,1]),p=>p.right[2]=[0,2],
    p=>p.left[0]=[0,1],p=>p.left[0]=[0,0],p=>p.left[1]=[1,1,0],p=>p.right[1]=[-0,1],
    p=>p.left[0]=[1,1],p=>p.right[0]=[2,2],p=>p.right[1]=[1,-1],p=>p.left[2]=null,
    p=>p.kind='map-counter',p=>p.answer=true]){
    const d=structuredClone(c)
    f(d.answers[0].proof)
    reject(replay(yes,d))
  }
  reject(replay(no,c))
  for(const s of [no,src('nuLe',chain,chain,flip),src('distanceEq',chain,chain,[0,1,1])]){
    const d=structuredClone(c)
    d.source=s
    reject(replay(s,d))
  }
  const one=src('nuEq',[1,0],[1,0],[0,1])
  const d=verify(one,true)
  d.answers[0].proof.right[0]=[1,1]
  reject(replay(one,d))
})
test('负证书独立重算像列、配对和封闭子表，严格区分不增和相等',()=>{
  const c=verify(no,false)
  for(const f of [p=>p.left[0]=5,p=>p.left.shift(),p=>p.left.push(0),p=>p.right=[],
    p=>p.right[0]=p.left[0],p=>p.left[1]=-0,p=>p.after.ab.labels=[],p=>p.before.ab.pairs=[],
    p=>p.after.ba.pairs=[],p=>p.before.value++,p=>p.after.value--,p=>p.after.ab.pairs=[[0,0,0]],
    p=>p.after.ab.labels.push(p.after.ab.labels[0]),p=>p.before.kind='map-proof',p=>p.extra=1,
    p=>p.before.ba=null,p=>p.after=structuredClone(p.before),p=>p.after.image=[0]]){
    const d=structuredClone(c)
    f(d.answers[0].proof)
    reject(replay(no,d))
  }
  for(const prefix of ['nu','distance']){
    const s=src(prefix+'Eq',[0,1],[0],[0,0]),d=verify(s,false)
    d.source=s.replace('Eq','Le')
    reject(replay(d.source,d))
  }
  const d=structuredClone(c)
  d.source=yes
  reject(replay(yes,d))
  const s=src('nuLe',chain,chain,flip)
  const e=verify(s,false)
  e.answers[0].proof.left.push(0)
  reject(replay(s,e))
  reject(replay(no,show(c).replace('"kind":"map-counter"','"kind":"map-counter","kind":"map-counter"')))
})
test('资源不足、未给证书与越界输入均无数学结论，允许 128 个标记',()=>{
  const id=Array.from({length:128},(_,i)=>i)
  const line=id.map(x=>Math.min(127,x+1))
  const s=src('distanceEq',line,line,id.toReversed()),c=accepted(check(s),true)
  assert.equal(replay(s,c).twist.map.count,128**3)
  reject(check(s,{work:100000}),'exhausted','limit')
  reject(replay(s,c,{work:100000}),'exhausted','limit')
  reject(replay(s,undefined),'undecided','undetermined')
  reject(check(src('nuEq',[...id,128],line,[...id,0])),'exhausted','limit')
  reject(check(src('nuEq',[],[...id,128],[])),'exhausted','limit')
  reject(check(no,{work:0}),'exhausted','limit')
  for(const key of ['nuEq','distanceEq'])verify(src(key,id,id,id.toReversed()),true)
})
function matrix(phi){
  const R=phi.map((y,i)=>phi.map((_,j)=>i===j||y===j))
  for(let k=0;k<R.length;k++)for(let i=0;i<R.length;i++)for(let j=0;j<R.length;j++)R[i][j]||=R[i][k]&&R[k][j]
  return R
}
function minimum(R,A,B,i=0,used=0){
  if(i===A.length)return 0
  let best=1+minimum(R,A,B,i+1,used)
  for(let j=0;j<B.length;j++)if(!(used&1<<j)&&R[A[i]][B[j]])best=Math.min(best,minimum(R,A,B,i+1,used|1<<j))
  return best
}
function* words(n,len){
  if(!len){yield [];return}
  for(const a of words(n,len-1))for(let i=0;i<n;i++)yield [...a,i]
}
function reference(phi,psi,beta,A,B){
  const M=A.map(x=>beta[x]),N=B.map(x=>beta[x])
  const u=minimum(phi,A,B),v=minimum(psi,M,N)
  const d=u+minimum(phi,B,A),e=v+minimum(psi,N,M)
  return [v<=u,v===u,e<=d,e===d]
}
function oracle(f,g,beta,lists){
  const ok=keys.map(()=>true)
  for(const A of lists)for(const B of lists){
    const row=reference(f,g,beta,A,B)
    for(let k=0;k<ok.length;k++)ok[k]&&=row[k]
  }
  return ok
}
test('小表的四个判断与长度至二的全部位置配对独立穷举相符',()=>{
  let cases=0
  for(let n=0;n<=3;n++)for(let m=0;m<=3;m++){
    if(n===3&&m===3)continue
    const lists=[...words(n,0),...words(n,1),...words(n,2)]
    for(const phi of words(n,n))for(const psi of words(m,m)){
      const a=matrix(phi),b=matrix(psi)
      for(const beta of words(m,n)){
        const ok=oracle(a,b,beta,lists)
        for(let k=0;k<4;k++){
          const s=src(keys[k],phi,psi,beta)
          const c=accepted(check(s),ok[k])
          accepted(replay(s,c),ok[k])
          cases++
        }
      }
    }
  }
  assert.equal(cases,4*(33+90+4*(1+16+243)+27*(1+32)))
})
test('在独立进程中禁止装入搜索模块后仍可重放两种证书',()=>{
  const code=[
    'import {registerHooks} from "node:module";import {readFileSync} from "node:fs";',
    'const base='+show(lib.href)+';',
    'registerHooks({load(u,c,n){if(/\\/(?:index|twist-check|search|ground-check|tree-search|program-check)\\.mjs$/.test(u))throw Error("blocked "+u);return n(u,c)}});',
    'const {replay}=await import(base+"replay.mjs");',
    'for(const [s,c,answer] of JSON.parse(readFileSync(0,"utf8"))){',
    'const r=replay(s,c);if(!r.ok||r.answer!==answer||!r.twist.map)throw Error("replay "+s);',
    'c.answers[0].proof.left=[];if(replay(s,c).status!=="invalid")throw Error("forgery");}',
    'await import(base+"twist-check.mjs").then(()=>{throw Error("hook")},e=>{if(!e.message.startsWith("blocked "))throw e});'
  ].join('\n')
  const data=[yes,no,src('nuLe',chain,chain,identity),src('nuEq',chain,chain,flip)]
  const child=spawnSync(process.execPath,['--input-type=module','-e',code],{
    input:show(data.map((s,i)=>[s,check(s).certificate,i%2?'no':'yes'])),encoding:'utf8'
  })
  assert.equal(child.status,0,child.stderr)
})
