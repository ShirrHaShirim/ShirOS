import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'

const lib=new URL(import.meta.url.includes('/studio-tests/')?'../src/shiros/apps/web/shirlean/':'../src/shiros/apps/web/shirlean/',import.meta.url)
const {check,replay}=await import(new URL('index.mjs',lib))
const {formatTwist}=await import(new URL('twist-source.mjs',lib))
const show=JSON.stringify
const source=(d,phi,P=[],N=[],Q=[],T=[])=>['twist distance '+d,'phi '+show(phi),'first '+show(P)+' '+show(N),'second '+show(Q)+' '+show(T)].join('\n')
const one=source(1,[1,0,1],[2],[],[1]),zero=one.replace('distance 1','distance 0')
function accepted(r,d,u,v,yes=true){
  assert.equal(r.ok,true,show(r.issue))
  assert.equal(r.status,yes?'proved':'refuted')
  assert.equal(r.answer,yes?'yes':'no')
  const D=r.twist.distance
  assert.deepEqual([D.value,D.ab.u,D.ba.u],[d,u,v])
  assert.equal(D.ab.v+D.ba.v,d)
  assert.equal(D.ab.rows.length+D.ab.u,r.twist.A.length)
  assert.equal(D.ab.rows.length+D.ab.v,r.twist.B.length)
  assert.equal(D.ba.rows.length+D.ba.u,r.twist.B.length)
  assert.equal(D.ba.rows.length+D.ba.v,r.twist.A.length)
  return r.certificate
}
function reject(r,status='invalid',code='certificate'){
  assert.equal(r.ok,false)
  assert.equal(r.status,status,show(r.issue))
  assert.equal(r.issue.code,code,show(r.issue))
  for(const k of ['answer','certificate','twist'])assert.ok(!Object.hasOwn(r,k))
}
function verify(s,d,u,v,yes=true){
  const c=accepted(check(s),d,u,v,yes)
  for(const cert of [c,show(c),new TextEncoder().encode(show(c))])accepted(replay(s,cert),d,u,v,yes)
  return c
}
test('两个方向的证书分别求最少未配左位置数，给定值可证伪',()=>{
  const w=verify(one,1,0,1).answers[0].proof
  assert.deepEqual(w,verify(zero,1,0,1,false).answers[0].proof)
  assert.equal(check(one).twist.distance.ab.v,0)
  const c=verify(source(0,[1,0],[0],[],[1]),0,0,0)
  assert.equal(c.answers[0].proof.kind,'distance')
  verify(source(2,[0,1],[0],[],[1]),2,1,1)
  verify(source(1,[1,0,1],[2],[],[0]),1,0,1)
  verify(source(0,[0,1],[0,1],[1],[0]),0,0,0)
  verify(source(0,[]),0,0,0)
  verify(source(2,[0],[],[0,0]),2,0,2)
  verify(source(4,[0,1],[0,0],[1],[1,1],[0]),6,3,3,false)
  verify(source(2,[0,1],[1],[0],[0],[1]),4,2,2,false)
})
test('十进制目标、带负列的输入、可选分号和行注释',()=>{
  const s='// 距离\r\ntwist distance 1; # 两个方向\r\nphi [ 1,0, 1 ]\r\nfirst [] [1] // 负列\r\nsecond [] [2]'
  verify(s,1,0,1);verify(formatTwist(s),1,0,1)
  for(const n of ['','00','-1','1.5','1 2','+1','one'])reject(check(source(n,[1,0])), 'invalid','syntax')
  for(const s of [one.replace('first','left'),one.replace('[2] []','[2]'),one.replace('[2] []','[3] []')])reject(check(s),'invalid','syntax')
  verify(source('9999999999999999999999',[]),0,0,0,false)
})
test('漏验后继会误收的计数等式和删减过的最优性证书均被拒绝',()=>{
  const c=check(one).certificate
  for(const change of [
    w=>{w.ab={pairs:[],labels:[2]};w.value=2},
    w=>{w.value=0},w=>{w.value=-0},w=>{w.ab.labels=[0,1,1]},w=>{w.ab.labels=[3]},
    w=>{w.ab.labels=[1]},w=>{w.ba.labels=[0,1,2]},w=>{w.ba.labels=[]},
    w=>{w.ab.pairs=[[0,0,0]]},w=>{w.ab.pairs=[[0,0,2]]},w=>{w.ab.pairs=[[0,1,1]]},
    w=>{w.ab.pairs=[[-0,0,1]]},w=>{w.ab.pairs=[[0,0,1,0]]},w=>{w.ab.pairs=[]},
    w=>{w.ab.pairs=[[0,0,-1]]},w=>{w.ab.pairs=[null]},w=>{w.ba=undefined},
    w=>{w.kind='length'},w=>{w.ab.u=0},w=>{w.extra=1},w=>{w.ab=w.ba}
  ]){
    const z=structuredClone(c)
    change(z.answers[0].proof)
    reject(replay(one,z))
  }
  reject(replay(zero,c))
  const t=one.replace('distance 1','records')
  const old=check(t).certificate;old.source=one;reject(replay(one,old))
  const z=structuredClone(c);z.source=t;reject(replay(t,z))
})
test('配对使用独立位置，接受不同最优配对和非最短的合法次数',()=>{
  const s=source(0,[0],[0,0],[],[0,0]),c=check(s).certificate
  const w=c.answers[0].proof
  w.ab.pairs=[[1,0,3],[0,1,0]];w.ab.labels=[0]
  accepted(replay(s,c),0,0,0)
  for(const a of [[[0,0,0],[0,1,0]],[[1,0,3],[0,0,0]]]){
    w.ab.pairs=a;reject(replay(s,c))
  }
})
test('超限、尚未提交证书、空表和最大输入分别处理',()=>{
  const c=check(one).certificate
  reject(check(one,{work:1}),'exhausted','limit')
  reject(replay(one,c,{work:1}),'exhausted','limit')
  reject(replay(one,undefined),'undecided','undetermined')
  c.answers[0].proof.ab.pairs[0][2]=Number.MAX_SAFE_INTEGER
  reject(replay(one,c),'exhausted','limit')
  const phi=Array.from({length:128},(_,i)=>Math.min(i+1,127)),P=Array(128).fill(0),Q=Array(128).fill(127)
  verify(source(128,phi,P,[],Q),128,0,128)
  verify(source(256,[0,1],P,[],P.map(()=>1)),256,128,128)
  reject(check(source(0,phi,P,[],[],[1])),'exhausted','limit')
  reject(check(source(0,P.concat(0))),'exhausted','limit')
})
// Brute force assigns or skips each left position. Reachability uses closure,
// independent of orbit order, the greedy constructor and the certificate cut.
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
test('标记至三个，交叉列长至二，逐份与全部部分配对比较',()=>{
  let total=0
  for(let n=0;n<=3;n++){
    const lists=[...words(n,0),...words(n,1),...words(n,2)]
    for(const phi of words(n,n)){
      const R=matrix(phi)
      for(const A of lists)for(const B of lists){
        const u=minimum(R,A,B),v=minimum(R,B,A),d=u+v
        const a=total%(A.length+1),b=total%(B.length+1)
        const s=source(d+(total%2),phi,A.slice(0,a),B.slice(b),B.slice(0,b),A.slice(a))
        const c=accepted(check(s),d,u,v,total%2===0)
        accepted(replay(s,c),d,u,v,total%2===0)
        total++
      }
    }
  }
  assert.equal(total,1+9+4*49+27*169)
})
test('只加载重放模块时也能核验两个方向，拒绝错误封闭表',()=>{
  const code=[
    'import {registerHooks} from "node:module";import {readFileSync} from "node:fs";',
    'const base='+show(lib.href)+';',
    'registerHooks({load(u,c,n){if(/\\/(?:index|twist-check|search|ground-check|tree-search|program-check)\\.mjs$/.test(u))throw Error("blocked "+u);return n(u,c)}});',
    'const {replay}=await import(base+"replay.mjs");',
    'for(const [s,c,answer] of JSON.parse(readFileSync(0,"utf8"))){',
    'const r=replay(s,c);if(!r.ok||r.answer!==answer||r.twist.distance.value!==1)throw Error("replay "+s);',
    'c.answers[0].proof.ba.labels=[];if(replay(s,c).status!=="invalid")throw Error("forgery");}',
    'await import(base+"twist-check.mjs").then(()=>{throw Error("hook")},e=>{if(!e.message.startsWith("blocked "))throw e});'
  ].join('\n')
  const child=spawnSync(process.execPath,['--input-type=module','-e',code],{
    input:show([one,zero].map((s,i)=>[s,check(s).certificate,i?'no':'yes'])),encoding:'utf8'
  })
  assert.equal(child.status,0,child.stderr)
})
