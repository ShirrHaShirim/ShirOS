import test from 'node:test';
import assert from 'node:assert/strict';
import {routeCounterexample, verifyRouteModel} from '../src/shiros/apps/web/shirlean/route-model.mjs';

const path = (start, ...steps) => ({start, steps});
const clone = value => JSON.parse(JSON.stringify(value));
const here = (...steps) => path('o', ...steps);
const use = change => {
  const s = routeCounterexample();
  change(s);
  return verifyRouteModel(s);
};
function reject(result, pattern) {
  assert.deepEqual(Object.keys(result), ['ok','error']);
  assert.equal(result.ok,false);
  assert.equal(typeof result.error,'string');
  assert.match(result.error,pattern ?? /./);
}

test('SM78. The three equations hold and x differs from the empty path', () => {
  const input = routeCounterexample();
  const snapshot = clone(input);
  const expected = {
    ok:true, degree:5, vertices:1, edges:2, relations:3, start:'o', end:'o',
    leftImage:[1,0,3,2,4], rightImage:[0,1,2,3,4],
    witness:{point:0, left:1, right:0}
  };
  const out = verifyRouteModel(input);
  assert.deepEqual(out, expected);
  assert.deepEqual(input,snapshot);
  out.leftImage[0] = 42;
  input.edges[0].image[0] = 0;
  assert.deepEqual(routeCounterexample(),snapshot);
  assert.deepEqual(verifyRouteModel(snapshot),expected);
});

test('Walking xy from the left gives a five-cycle, and yx has a different image', () => {
  const r = use(s=>{s.left=here('x','y');s.right=here('y','x')});
  assert.equal(r.ok,true);
  assert.deepEqual(r.leftImage,[1,2,3,4,0]);
  assert.deepEqual(r.rightImage,[3,0,4,2,1]);
  assert.deepEqual(r.witness,{point:0,left:1,right:3});
  const v=use(s=>{s.left=here('-y','-x')});
  assert.deepEqual(v.leftImage,[4,0,1,2,3]);
});

function triangle() {
  return {
    degree:3,vertices:['甲','乙','丙'],
    edges:[
      {id:'e',from:'甲',to:'乙',image:[1,2,0]},
      {id:'f',from:'丙',to:'乙',image:[0,2,1]},
      {id:'g',from:'甲',to:'丙',image:[2,1,0]},
      {id:'h',from:'甲',to:'丙',image:[2,0,1]}
    ],
    relations:[
      {left:path('甲','e','-f'),right:path('甲','g')},
      {left:path('丙','f','-e'),right:path('丙','-g')},
      {left:path('甲','e','-e'),right:path('甲')},
      {left:path('乙','-e','e'),right:path('乙')}
    ],
    left:path('甲','e','-f'),right:path('甲','h')
  };
}

test('Non-loop endpoints and inverse traversal work on a three-vertex graph',()=>{
  const out=verifyRouteModel(triangle());
  assert.deepEqual(out,{
    ok:true,degree:3,vertices:3,edges:4,relations:4,start:'甲',end:'丙',
    leftImage:[2,1,0],rightImage:[2,0,1],witness:{point:1,left:1,right:0}
  });
  const s=triangle();
  s.relations=[];
  assert.equal(verifyRouteModel(s).ok,true);
  s.right=path('甲','g');
  reject(verifyRouteModel(s),/未能分离/);
});

test('Equal permutation images cannot repair mismatched endpoints or a broken seam',()=>{
  for (const [edit, message] of [
    [s=>s.left=path('甲','e','f'),/不相接/],
    [s=>s.left=path('乙','e'),/不相接/],
    [s=>s.left=path('乙','-f'),/同起讫/],
    [s=>s.right=path('甲','e'),/同起讫/],
    [s=>s.relations.push({left:path('甲'),right:path('乙')}),/同起讫/],
    [s=>s.relations.push({left:path('甲','g'),right:path('丙','-g')}),/同起讫/],
    [s=>s.right=path('丁'),/未声明的顶点/],
    [s=>s.relations[0].left=path('甲','e','-missing'),/未声明的边/]
  ]) {
    const input=triangle();
    edit(input);
    reject(verifyRouteModel(input),message);
  }
});

test('Every relation is checked, even ones disjoint from the two goals',()=>{
  for (let i=0;i<3;i++) reject(use(s=>{s.relations[i].left.steps.pop()}),new RegExp('第 '+(i+1)+' 条关系'));
  reject(use(s=>{s.relations.push({left:here('y'),right:here()})}),/第 4 条关系/);
  reject(use(s=>{s.right=here('-x')}),/未能分离/);
  reject(use(s=>{s.left=here('x','x')}),/未能分离/);
  reject(use(s=>{s.left=here('-y','x','-x','y')}),/未能分离/);
  reject(use(s=>{s.left=here('x','y');s.right=here();s.relations.push({left:here('x','y'),right:here('y','x')})}),/第 4 条关系/);
});

test('Validate the whole graph and every array, including unused data',()=>{
  for (const edit of [
    s=>s.vertices.push('o'),
    s=>s.vertices.push(''),
    s=>s.vertices.push(' o'),
    s=>s.vertices.push('t\nu'),
    s=>s.vertices.push('\ud800'),
    s=>s.edges.push({...s.edges[0]}),
    s=>s.edges.push({...s.edges[0],id:'o'}),
    s=>s.edges.push({...s.edges[0],id:'-x'}),
    s=>s.edges.push({...s.edges[0],id:'w',from:'z'}),
    s=>s.edges.push({...s.edges[0],id:'w',to:'z'}),
    s=>s.edges.push({...s.edges[0],id:'w',image:[0,0,1,2,3]}),
    s=>s.edges[0].image=[0,1,2,3],
    s=>s.edges[0].image=[0,1,2,3,5],
    s=>s.edges[0].image=[0,1,2,3,-1],
    s=>s.edges[0].image=[0,1,2,3,3.14],
    s=>s.edges[0].image=[0,1,2,3,NaN],
    s=>s.edges[0].image=[0,1,2,3,'4'],
    s=>s.edges[0].image=new Uint16Array(s.edges[0].image),
    s=>delete s.edges[1].image[0],
    s=>delete s.relations[0],
    s=>s.edges.extra=true,
    s=>s.edges[0].color='red',
    s=>s.relations[0].claimedEqual=true,
    s=>s.left.steps[0]='--x',
    s=>s.left.steps[0]='-',
    s=>s.left.steps[0]=null,
    s=>s.left.steps[0]='x ',
    s=>s.left.steps[0]='X',
    s=>s.left.steps[0]='-X',
    s=>s.left.steps[0]='',
    s=>s.left.steps=null,
    s=>delete s.left.start,
    s=>s.left.end='o',
    s=>s.right=Object.create(s.right),
    s=>s.right=undefined,
    s=>s.relations=null,
    s=>s.vertices=[],
    s=>s.vertices='o',
    s=>s.ok=true
  ]) reject(use(edit));
  for(const invalid of [null,undefined,{},false,42,'',[],1n,Symbol(),()=>{},new Date()])
    reject(verifyRouteModel(invalid));
  for(const degree of [0,-1,0.5,'5',NaN,Infinity,Number.MAX_SAFE_INTEGER])
    reject(use(s=>{s.degree=degree}));
});

test('Only own data fields are read, with no invocation of accessors',()=>{
  let calls=0;
  for (const prepare of [
    s=>[s,'left'],s=>[s.edges[0],'image'],s=>[s.edges[0].image,1],
    s=>[s.relations,0],s=>[s.left.steps,0]
  ]) {
    const input=routeCounterexample();
    const [obj,key]=prepare(input);
    Object.defineProperty(obj,key,{get(){calls++;throw Error('unexpected read')},enumerable:true});
    reject(verifyRouteModel(input));
  }
  assert.equal(calls,0);
  const revoked=Proxy.revocable({},{});
  revoked.revoke();
  reject(verifyRouteModel(revoked.proxy));
  const throwing=new Proxy({}, {ownKeys(){throw revoked.proxy}});
  reject(verifyRouteModel(throwing));
  const cyclic=routeCounterexample();
  cyclic.left=cyclic;
  reject(verifyRouteModel(cyclic));
});

test('Names are data, with no implicit use of object properties',()=>{
  const input={degree:2,vertices:['constructor'],edges:[
    {id:'__proto__',from:'constructor',to:'constructor',image:[1,0]}
  ],relations:[],left:path('constructor','-__proto__'),right:path('constructor')};
  assert.equal(verifyRouteModel(Object.freeze(input)).ok,true);
  reject(verifyRouteModel({...input,left:path('constructor','toString')}),/未声明的边/);
});

test('Limits reject excessive lengths and total work before running long walks',()=>{
  reject(use(s=>{s.degree=513}),/512/);
  reject(use(s=>{s.vertices=Array(4097).fill('o')}),/上限/);
  reject(use(s=>{s.edges=Array(4097).fill(s.edges[0])}),/上限/);
  reject(use(s=>{s.relations=Array(2049).fill(s.relations[0])}),/上限/);
  reject(use(s=>{s.vertices.push('z'.repeat(129))}),/128/);
  reject(use(s=>{s.left.steps=new Array(2**32-1)}),/上限/);
  reject(use(s=>{s.left.steps=Array(65536).fill('x')}),/合计/);
  const wide=routeCounterexample();
  wide.degree=512;
  wide.edges=wide.edges.map(e=>({...e,image:Array.from({length:512},(_,i)=>e.image[i]??i)}));
  assert.equal(verifyRouteModel(wide).ok,true);
  wide.left.steps=Array(8193).fill('x');
  reject(verifyRouteModel(wide),/工作上限/);
});

test('Independent pointwise evaluation for all signed two-letter words through length four',()=>{
  const input=routeCounterexample();
  const [x,y]=input.edges.map(e=>e.image);
  const queue=[[]];
  for(let i=0;i<queue.length;i++){
    const word=queue[i];
    if(word.length<4)for(const step of ['x','-x','y','-y'])queue.push([...word,step]);
    const actual=verifyRouteModel({...input,left:here(...word)});
    const expected=[0,1,2,3,4].map(initial=>word.reduce((v,step)=>{
      const image=step.endsWith('x')?x:y;
      return step.startsWith('-')?image.indexOf(v):image[v];
    },initial));
    const index=expected.findIndex((v,i)=>v!==i);
    if(index<0)reject(actual,/未能分离/);
    else {
      assert.equal(actual.ok,true);
      assert.deepEqual(actual.leftImage,expected);
      assert.equal(actual.witness.point,index);
    }
  }
  assert.equal(queue.length,341);
});

// This independent finite calculation illustrates the all-axis construction in RouteModel.md.
// Entries are permutations. Tail equality is literal, and the retained tail is not multiplied.
test('Shallow and deep faces keep a nontrivial common tail on every tested axis',()=>{
  const [x,y] = routeCounterexample().edges.map(e=>e.image);
  const unit = [0,1,2,3,4];
  const times = (p,q)=>p.map(v=>q[v]);
  const face = (u,n=1)=>u.slice(n);
  const lift = u=>[unit,...u];
  const C = (j,later,earlier)=>{
    assert.deepEqual(face(later,j),face(earlier,j));
    return [...earlier.slice(0,j).map((p,k)=>times(p,later[k])),...face(earlier,j)];
  };
  for(let j=1;j<=12;j++){
    const tail=[x,y,unit,unit];
    const earlier=[...Array.from({length:j},(_,i)=>i%2?y:x),...tail];
    const later=[...Array.from({length:j},(_,i)=>i%2?x:y),...tail];
    const value=C(j,later,earlier);
    assert.deepEqual(value[0],[1,2,3,4,0]);
    assert.deepEqual(face(value,j),tail);
    assert.deepEqual(face(lift(value)),value);
    for(let k=1;k<j;k++)
      assert.deepEqual(face(value,k),C(j-k,face(later,k),face(earlier,k)));
    const mismatch=later.slice();
    mismatch[j]=y;
    assert.throws(()=>C(j,mismatch,earlier),assert.AssertionError);
  }
});
