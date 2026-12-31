import test from 'node:test';
import assert from 'node:assert/strict';
import {createCommonSession} from '../src/shiros/apps/web/shirlean/common-weak.mjs';
import {admissionProblem} from '../src/shiros/apps/web/shirlean/common-admissions.mjs';
import {budget} from '../src/shiros/apps/web/shirlean/record-native.mjs';
import {eliminate} from '../src/shiros/apps/web/shirlean/record-index.mjs';
import {replayElimination} from '../src/shiros/apps/web/shirlean/record-replay.mjs';

const session=()=>createCommonSession(budget({}));
const bad=fn=>assert.throws(fn,e=>e.code==='weak');
function arrow(a,x,s,t) {
  a.assume(a.s(x),s);a.assume(a.t(x),t);
}
function setup() {
  const a=session(), [A,B,x,y,z,w]=['A','B','x','y','z','w'].map(a.name);
  arrow(a,x,A,B);
  for(const b of [y,z,w])arrow(a,b,B,A);
  return {a,A,B,x,y,z,w};
}
function certified(p) {
  const result=eliminate(p);
  assert.equal(result.ok,true,JSON.stringify(result.issue));
  const c=structuredClone(result.certificate);
  assert.equal(replayElimination(p,c).ok,true);
  return c;
}
// The seam of I(v) after I(u) requires the equality u=v itself.
function same(a,u,v) {return a.M(1,a.I(v),a.I(u))}

test('Common: no converse of parallelism, no weak associativity or units from admission',()=>{
  const {a,A,B,x,y,z,w}=setup();a.seal();
  const u=a.M(1,y,a.M(1,x,z)),v=a.M(1,a.M(1,y,x),z);
  const k=a.K('omegaK',1,[x,y,z]);
  const h=a.K('omegaH',1,[x,y,z]);
  const j=a.K('omegaJ',1,[x,y,z]);
  same(a,a.s(k),u);same(a,a.t(k),v);
  same(a,a.s(h),a.M(1,a.I(A),z));same(a,a.t(h),z);
  same(a,a.s(j),a.M(1,y,a.I(B)));same(a,a.t(j),y);
  bad(()=>same(a,u,v));
  bad(()=>same(a,a.s(h),z));bad(()=>same(a,a.s(j),y));
  bad(()=>same(a,y,z));bad(()=>same(a,A,B));
  bad(()=>a.K('omegaK',1,[x,y,x]));
  assert.throws(()=>a.K('omegaH',2,[x,y,z]),e=>e.code==='invalid');
  bad(()=>a.assume(y,w));bad(()=>a.name('later'));
  bad(()=>a.struct(x));bad(()=>a.struct(u));
  bad(()=>a.M(1,x,x));
  a.export([k,h,j]);
  const p=a.seeds(),c=certified(p);
  for(const index of [0,1,2]) {
    const broken=structuredClone(p);broken.symbols[index].strict='basic';
    assert.equal(eliminate(broken).ok,false);
    const mutation=structuredClone(c);
    mutation.admissions[index].strict.answers.length=0;
    assert.equal(replayElimination(p,mutation).ok,false);
  }
});

test('Common: coincident boundary records never identify distinct substitutions',()=>{
  const {a,x,y,z,w}=setup();a.seal();
  const f=a.K('omegaJ',1,[x,y,z]),g=a.K('omegaJ',1,[x,y,w]);
  assert.notEqual(f,g);
  same(a,a.s(f),a.s(g));same(a,a.t(f),a.t(g));
  bad(()=>same(a,f,g));
  const p=a.struct(f),q=a.struct(g);
  bad(()=>same(a,p.candidate,q.candidate));
  const rows=a.export([f,g,p.candidate,q.candidate]);
  assert.equal(new Set(rows.roots).size,4);
  assert.deepEqual(rows.symbols,[['omegaJ',1],['candidate',0]]);
  const {a:b,x:i,y:j,z:k,w:l}=setup();
  b.assume(k,l);b.seal();
  const h=b.K('omegaJ',1,[i,j,k]),m=b.K('omegaJ',1,[i,j,l]);
  assert.notEqual(h,m);same(b,h,m);
  same(b,b.struct(h).right,b.struct(m).right);
});

test('Common: both sides of a high-axis product retain order, strict equalities stay isolated',()=>{
  for(const k of [2,3,6,9]) {
    const a=session(), [x,y,p,q]=['x','y','p','q'].map(a.name);
    const face=(f,x,n)=>{for(let i=0;i<n;i++)x=f(x);return x};
    const sy=face(a.s,y,k),tx=face(a.t,x,k);
    a.assume(sy,tx);
    arrow(a,p,a.t(x),a.s(x));arrow(a,q,a.t(y),a.s(y));a.seal();
    const K=a.K('joinK',k,[x,y,p,q]),H=a.K('joinH',k,[x,y,p,q]);
    const z=a.M(k,y,x),r=a.M(k,q,p);
    const l1=a.M(1,r,z),l2=a.M(k,a.M(1,q,y),a.M(1,p,x));
    same(a,a.s(K),l1);same(a,a.t(K),l2);
    same(a,a.s(H),a.M(k,a.I(a.s(y)),a.I(a.s(x))));
    same(a,a.t(H),a.I(a.M(k-1,a.s(y),a.s(x))));
    bad(()=>same(a,l1,l2));bad(()=>same(a,a.s(H),a.t(H)));
    bad(()=>a.M(k,p,q));
    a.export([K,H]);const problem=a.seeds();certified(problem);
    for(const i of [0,1]) {
      const broken=structuredClone(problem);broken.symbols[i].strict='basic';
      assert.equal(eliminate(broken).ok,false);
    }
  }
});

test('Common: recursive admission uses the original argument and both exact boundaries',()=>{
  const a=session(),u=a.name('u');a.seal();
  let P=a.I(u);
  for(let i=0;i<24;i++) {
    const h=a.struct(P),{candidate:Q,left:L,right:R}=h;
    same(a,a.s(Q),a.t(P));same(a,a.t(Q),a.s(P));
    same(a,a.s(L),a.M(1,Q,P));same(a,a.t(L),a.I(a.s(P)));
    same(a,a.s(R),a.M(1,P,Q));same(a,a.t(R),a.I(a.t(P)));
    assert.deepEqual(a.struct(P),h);
    bad(()=>a.assertHead({main:P,candidate:Q,left:R,right:L}));
    P=i%2?L:R;
  }
  const dag=a.export([P]);
  assert.equal(dag.symbols.length,24);
  assert.equal(dag.terms.length,2);
  assert.deepEqual(dag.terms,[['name','u'],['K',23,[0]]]);
  dag.symbols.forEach(([kind,parent],j)=>{
    assert.equal(kind,j%2?'left':'right');assert.equal(parent,j?j-1:null);
  });
  const p=a.seeds(),c=certified(p);
  assert.equal(p.symbols.length,3);
  assert.equal(p.lines.filter(x=>x[0]==='base').length,4);
  for(const i of [1,2]) {
    const m=structuredClone(p);m.symbols[i].strict='basic';
    assert.equal(eliminate(m).ok,false);
  }
  const noReverse=structuredClone(p);noReverse.assumptions.pop();
  assert.equal(eliminate(noReverse).ok,false);
  const fake=structuredClone(c);fake.ground.answers.pop();
  assert.equal(replayElimination(p,fake).ok,false);
});

test('Common: export depends on the requested roots, not allocation order',()=>{
  function run(order) {
    const {a,x,y,z}=setup();a.seal();
    const index={};
    for(const kind of order)index[kind]=a.K(kind,1,[x,y,z]);
    const K=index.omegaK,H=index.omegaH;
    const r=a.struct(K);a.struct(H);
    const d=a.export([r.left,K,H,r.right,r.left]);
    const p=a.seeds();
    const editable=a.seeds();
    editable.symbols[0].conditions[0][0][0]='t';
    assert.deepEqual(p,a.seeds());
    assert.equal(d.roots[0],d.roots[4]);
    d.symbols[0][0]='changed';d.terms[0][1]='changed';
    const e=a.export([r.left,K,H,r.right,r.left]);
    assert.deepEqual(p,a.seeds());
    return [e,p];
  }
  const labels=['omegaH','omegaK','omegaJ'];
  assert.deepEqual(run(labels),run(labels.reverse()));
  const p=admissionProblem([]);certified(p);
});

test('Common: limits are separate from failed equalities',()=>{
  const a=createCommonSession(budget({work:2}));
  a.name('a');a.name('b');
  assert.throws(()=>a.name('c'),e=>e.code==='limit');
  const b=session(),x=b.name('x');b.seal();
  assert.throws(()=>b.M(129,x,x),e=>e.code==='limit');
  bad(()=>b.M(0,x,x));
});
