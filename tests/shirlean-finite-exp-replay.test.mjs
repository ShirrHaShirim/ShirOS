import {replayFiniteExp as verify} from '../src/shiros/apps/web/shirlean/finite-exp-replay.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'

const name=i=>['name',i],eq=(i,j)=>['eq',i,j]
function data() {
  return {format:'shirlean.finite-exp/2',
    question:{names:['x','y'],terms:[name(0),name(1),['I',0],['I',1]],
      declarations:[name(0),name(1),eq(2,3)],root:null},
    graph:{size:4,N:[0,1],B:[[2,0,0],[3,1,1]],J:[[0,2],[1,3]],M:[],G:[],H:[[2,3,3]]},
    proof:{kind:'counterexample',merges:[[2,3,'H',0],[0,1,'arg',0,1,1]],groups:[0,0,2,2],
      active:[1,1,1,1],height:[1,1,2,2],pivot:0,
      witness:{L:0,dag:[['e'],['K',0],['I',1]],values:[1,1,2,2],images:[1,1],nonbasic:0}}}
}
const play=(x,options)=>verify(x.question,x,options)
function good(c){
  const r=play(c)
  assert.deepEqual(r,{ok:true,status:c.proof.kind,certificate:c})
  assert.notEqual(r.certificate,c)
}
function deny(c,mutations) {
  for(const f of mutations) {
    const b=structuredClone(c)
    f(b.proof.merges,b.proof,b)
    assert.notDeepEqual(b,c,String(f))
    const r=verify(c.question,b)
    assert.equal(r.status,'invalid',String(f))
    assert.equal(r.ok,false)
    assert.equal(r.certificate,undefined)
  }
}
test('a merge needs prior equal outputs and the literal records, not later class representatives',()=>{
  const c=data()
  good(c)
  deny(c,[m=>m.reverse(),m=>m.pop(),m=>m.push(m[0]),m=>m[1][5]=2,m=>m[1][3]=1,
    m=>m[1][1]=3,m=>m[1][2]='source',m=>m[0][3]='0',m=>m[0].push(0),
    (_,p)=>p.groups[2]=0,(_,p)=>p.active.fill(0),(_,p)=>p.height[2]=3,
    (_,p)=>p.pivot=2,(_,p)=>p.witness.dag[2][1]=0,(_,p)=>p.witness.nonbasic=1,
    (_,p)=>p.witness.values[3]=0,(_,p)=>p.witness.images[1]=0,
    (_,p,c)=>c.graph.H[0][2]++,(_,p,c)=>c.question.names.reverse(),(_,p,c)=>c.format='shirlean.finite-exp/1'])
  c.proof.merges[1]=[0,1,'face',0,1,2]
  good(c)
  deny(c,[m=>m[1][5]=0,m=>m[1][5]=3,m=>m[1][4]=0,m=>m.reverse()])
})

test('a cycle can mix operation and face edges, with distinct groups in the current quotient',()=>{
  const c=data()
  c.question.declarations.splice(2,1,eq(2,1),eq(3,0))
  c.graph.H=[[2,1,3],[3,0,4]]
  const prefix=[[2,1,'H',0],[3,0,'H',1]]
  c.proof={kind:'eliminated',merges:[...prefix,[2,4,'cycle',[['O',0,1],['B',1,2]]],[0,4,'zeroArg',0,1]]}
  good(c)
  deny(c,[m=>m[2][3].pop(),m=>m[2][3].push(...m[2][3]),m=>m[2][3].reverse(),
    m=>m[2][3][0][2]=2,m=>m[2][3][1][1]=0,m=>m[2][3][0][0]='M',m=>m[2][0]=1,
    m=>m[2][3]=[],m=>m[3][4]=2,m=>m[3][0]=3,m=>m.pop(),m=>m[2]=[3,4,'zeroOut',1],
    m=>m[3]=[3,4,'cycle',[['O',1,1],['B',0,1]]],(_,p)=>p.extra=1])
  c.proof.merges=[prefix[1],prefix[0],[3,4,'cycle',[['B',1,2],['O',0,1]]],[1,4,'zeroFace',1,2]]
  good(c)
  deny(c,[m=>m[3][4]=3,m=>m[3][3]=0,m=>m[2][1]=1])
})

function square() {
  return {format:'shirlean.finite-exp/2',
    question:{names:['x','y'],terms:[name(0),name(1),['s',0],['t',0],['compose',1,0,0]],
      declarations:[name(0),name(1),eq(2,3),eq(1,4)],root:null},
    graph:{size:5,N:[0,1],B:[[0,2,3],[0,2,3],[0,2,3],[0,2,3],[4,2,3]],
      J:[],M:[[1,0,0,4]],G:[[2,3,4]],H:[[2,3,3],[1,4,4]]},
    proof:{kind:'counterexample',merges:[[2,3,'G',0],[1,4,'H',1]],groups:[0,1,2,2,1],
      active:[1,1,1,1,1],height:[2,3,1,1,3],pivot:0,
      witness:{L:1,dag:[['e'],['K',0],[1,1,1]],values:[1,2,0,0,2],images:[1,2],nonbasic:0}}}
}
test('a legal first-level witness cannot justify arbitrary additional zero groups',()=>{
  const c=square()
  good(c)
  deny(c,[m=>m[0][3]=1,m=>m[0][1]=4,(_,p)=>p.witness.dag[2][0]=2,
    (_,p)=>{p.active=[1,1,0,0,1];p.height=[1,2,0,0,2]},
    (_,p)=>{p.merges=[];p.groups=[0,1,2,3,4]},
    (_,p,c)=>c.graph.G.pop()])
  c.question.declarations.push(eq(0,2))
  c.graph.H.push([0,2,5])
  c.proof={kind:'eliminated',merges:[...c.proof.merges,[0,2,'H',2],[0,5,'cycle',[['B',0,1]]],[4,5,'zeroOut',0]]}
  good(c)
  deny(c,[m=>m[4][0]=1,m=>m[4][3]=1,m=>m.splice(3,1),m=>m[4].push(1)])
})
test('root clash forces zero before any argument can be dropped',()=>{
  const c=square()
  c.question.terms.push(['I',0])
  c.question.declarations.push(eq(1,5))
  c.graph.size++
  c.graph.B.push([5,0,0]);c.graph.J.push([0,5]);c.graph.H.push([1,5,5])
  c.proof={kind:'eliminated',merges:[...c.proof.merges,[1,5,'H',2],[5,6,'clash',0,1],
    [0,6,'zeroArg',1,2],[2,6,'zeroFace',0,1]]}
  good(c)
  deny(c,[m=>m[3][0]=4,m=>m[3][4]=0,m=>m[3][3]=1,m=>m[3]=[0,0,'arg',0,1,1],
    m=>m[4][4]=3,m=>m[5][0]=3,m=>m.splice(2,1),m=>m[3]=[4,6,'zeroOut',1]])
})
test('empty target, issue boundaries, immutable JSON snapshot and exact work threshold',()=>{
  const c={format:'shirlean.finite-exp/2',question:{names:[],terms:[],declarations:[],root:null},
    graph:{size:0,N:[],B:[],J:[],M:[],G:[],H:[]},proof:{kind:'eliminated',merges:[]}}
  good(c)
  deny(c,[m=>m.push([0,0,'H',0]),(_,p)=>p.kind='counterexample'])
  const x=data()
  let lo=0,hi=100000000
  assert.equal(play(x,{work:hi}).ok,true)
  while(hi-lo>1){
    const w=Math.floor((lo+hi)/2),r=play(x,{work:w})
    if(r.ok)hi=w
    else{assert.equal(r.status,'resourceLimit');lo=w}
  }
  assert.equal(play(x,{work:hi}).ok,true)
  for(const work of [0,lo]){
    const r=play(x,{work})
    assert.equal(r.status,'resourceLimit')
    assert.equal(r.certificate,undefined)
  }
  for(const work of [-1,-0,0.5,100000001,'1',NaN,Infinity,null])assert.equal(play(x,{work}).status,'invalid')
  const malformed=data()
  let read=false
  Object.defineProperty(malformed.proof,'merges',{get(){read=true;return []}})
  assert.equal(play(malformed).status,'invalid')
  assert.equal(read,false)
  const deep=data()
  for(let i=0;i<25;i++)deep.proof=[deep.proof]
  assert.equal(play(deep).status,'resourceLimit')
  const later=square()
  later.question.declarations.splice(2,2,eq(1,4),eq(2,3))
  assert.equal(play(later).issue.stage,'presentation')
})

