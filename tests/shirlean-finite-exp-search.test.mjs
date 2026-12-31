import {searchFiniteExp} from '../src/shiros/apps/web/shirlean/finite-exp-search.mjs'
import {checkFiniteExp} from '../src/shiros/apps/web/shirlean/finite-exp-check.mjs'
import {replayFiniteExp} from '../src/shiros/apps/web/shirlean/finite-exp-replay.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
const q=(names,terms=[],conditions=[])=>({names:[...names],terms,root:null,
  declarations:[...[...names].map((_,i)=>['name',i]),...conditions.map(([a,b])=>['eq',a,b])]})
const n=i=>['name',i],op=(k,a,b)=>['compose',k,a,b]
const split=q('abc',[n(0),n(1),n(2),['t',0],['s',1],['s',0],['t',1],op(1,0,1)],[[3,0],[4,1],[5,6],[7,2]])
const clash=q('a',[n(0),['s',0],['t',0],op(1,0,0),['I',0]],[[1,2],[3,4]])
function proof(src,kind) {
  const r=checkFiniteExp(src)
  assert.equal(r.status,kind,JSON.stringify(r.issue))
  assert.ok(r.ok)
  const c=JSON.parse(JSON.stringify(r.certificate))
  assert.deepEqual(r,searchFiniteExp(src))
  assert.deepEqual(r,replayFiniteExp(src,c))
  return c
}
function refuse(r,why='invalid'){
  assert.equal(r.status,why)
  assert.equal(r.ok,false)
  assert.ok(!Object.hasOwn(r,'certificate'))
}

test('finite exp / empty target, a free name, and successive identities',()=>{
  const z=proof(q(''),'eliminated')
  assert.deepEqual(z.proof.merges,[])
  const u=proof(q('a'),'counterexample')
  assert.deepEqual(u.proof.witness,{L:0,dag:[['e'],['K',0]],values:[1],images:[1],nonbasic:0})
  const lifted=proof(q('abc',[n(0),n(1),n(2),['I',0],['I',1]],[[3,1],[4,2]]),'counterexample')
  assert.deepEqual(lifted.proof.witness.dag,[['e'],['K',0],['I',1],['I',2]])
  assert.deepEqual(lifted.proof.witness.images,[1,2,3])
})

test('finite exp / closure under faces, competing operations, zero propagation',()=>{
  const sq=q('a',[n(0),['s',0],['t',0],op(1,0,0)],[[1,2],[3,0]])
  for(const [src,kind]of [[sq,'cycle'],[clash,'clash'],[split,'zeroOut']]){
    const c=proof(src,'eliminated')
    assert.equal(c.proof.merges.length,c.graph.size)
    const node=c.proof.merges.find(r=>r[2]===kind);assert.ok(node)
    if(kind==='cycle')node[3]=[]
    if(kind==='clash')node[3]=node[4]
    if(kind==='zeroOut')node[3]=-1
    refuse(replayFiniteExp(src,c))
  }
})

test('finite exp / high axes generate both faces and every lower record',()=>{
  for(const k of [1,2,3,12,128]){
    const terms=[n(0),n(1),n(2)]
    let a=0,b=1
    for(let i=0;i<k;i++){a=terms.push(['s',a])-1;b=terms.push(['t',b])-1}
    const index=terms.push(op(k,0,1))-1
    const src=q('abc',terms,[[a,b],[index,2]])
    const c=proof(src,'counterexample')
    assert.equal(c.graph.M.length,2*k-1)
    assert.equal(c.proof.witness.L,k)
    const {images,dag}=c.proof.witness
    assert.deepEqual(dag[images[2]],[k,images[0],images[1]])
    for(const mutate of [
      v=>v.graph.G.pop(),v=>v.graph.M.pop(),v=>v.graph.H[0][2]++,
      v=>v.proof.witness.dag[2][1]++,v=>v.proof.witness.nonbasic++,
      v=>v.proof.height[0]++,v=>v.proof.witness.images[2]=0
    ]){
      const bad=structuredClone(c);mutate(bad)
      refuse(replayFiniteExp(src,bad))
    }
  }
})

test('finite exp / declarations are checked in order including unused aliases and axis zero',()=>{
  const terms=[n(0),n(1),op(0,0,1)]
  const src=q('ab',terms,[[0,1],[1,2]])
  const c=proof(src,'counterexample');assert.equal(c.graph.M.length,0)
  const wrong=structuredClone(src);wrong.declarations.splice(2,0,['let',2])
  refuse(checkFiniteExp(wrong));refuse(replayFiniteExp(wrong,c))
  const alias=q('a',[n(0),['I',0]]);alias.declarations.push(['let',1])
  assert.equal(proof(alias,'counterexample').graph.size,1)
  alias.declarations.pop();refuse(checkFiniteExp(alias))
  const before=q('a',[n(0),['s',0],['t',0],op(1,0,0)],[[3,0],[1,2]])
  refuse(checkFiniteExp(before))
})

test('finite exp / exhaustion does not provide either mathematical answer',()=>{
  const c=proof(split,'eliminated')
  for(const work of [0,1,5]){
    refuse(searchFiniteExp(split,{work}),'resourceLimit')
    refuse(replayFiniteExp(split,c,{work}),'resourceLimit')
    refuse(checkFiniteExp(split,{work}),'resourceLimit')
  }
  refuse(checkFiniteExp(q('a',[n(0),op(8193,0,0)],[[1,0]])),'resourceLimit')
  for(const work of [-1,0.5,100000001])refuse(searchFiniteExp(split,{work}))
  const trap=q('a');let calls=0
  Object.defineProperty(trap,'terms',{enumerable:true,get(){calls++;return []}})
  refuse(searchFiniteExp(trap));assert.equal(calls,0)
  refuse(checkFiniteExp({...split,root:2}))
})

test('finite exp / detailed cycle, root propagation and the version boundary',()=>{
  const pair=q('ab',[n(0),n(1),['s',0],['t',1]],[[2,1],[3,0]])
  const c=proof(pair,'eliminated')
  assert.equal(c.format,'shirlean.finite-exp/2')
  const where=c.proof.merges.findIndex(r=>r[2]==='cycle')
  const cycle=c.proof.merges[where][3]
  assert.equal(cycle.length,2)
  for(const change of [
    p=>p.format='shirlean.finite-exp/1',p=>p.proof.merges.splice(where,1),
    p=>p.proof.merges[where][3][0][2]=3,p=>p.proof.merges[where][3].reverse(),
    p=>p.proof.merges.reverse(),p=>p.proof.merges[where][3].push(...cycle),
    p=>p.proof.merges[where][3][0][0]='O'
  ]){
    const bad=structuredClone(c);change(bad);refuse(replayFiniteExp(pair,bad))
  }
})

test('finite exp / maximal positive coloring and actual term values are distinct data',()=>{
  const {proof:p}=proof(q('abc'),'counterexample')
  assert.deepEqual(p.merges,[])
  assert.deepEqual(p.groups,[0,1,2])
  assert.deepEqual(p.active,[1,1,1])
  assert.deepEqual(p.witness.images,[1,0,0])
})

test('finite exp / origin of each forced argument and derived seam is local',()=>{
  const rows=[n(0),n(1),['s',0],['t',0],['s',1],['t',1],op(1,0,0),op(1,1,1)]
  const pair=q('ab',rows,[[2,3],[4,5],[2,4],[6,7]])
  const c=proof(pair,'counterexample')
  const step=c.proof.merges.find(r=>r[2]==='arg')
  assert.ok(step);assert.equal(c.proof.groups[0],c.proof.groups[1])
  step[5]=0;refuse(replayFiniteExp(pair,c))
  const another=q('a',[n(0),['I',0],op(1,1,1)],[[2,2]])
  const d=proof(another,'counterexample')
  assert.ok(d.proof.merges.some(r=>r[2]==='G'))
  d.proof.merges.find(r=>r[2]==='G')[3]++
  refuse(replayFiniteExp(another,d))
})
