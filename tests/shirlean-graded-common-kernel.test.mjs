import test from 'node:test';
import assert from 'node:assert/strict';
import {budget} from '../src/shiros/apps/web/shirlean/record-native.mjs';
import {eliminate,shiftGrading} from '../src/shiros/apps/web/shirlean/record-index.mjs';
import {replayElimination} from '../src/shiros/apps/web/shirlean/record-replay.mjs';
import {createCommonSession} from '../src/shiros/apps/web/shirlean/common-weak.mjs';
import {gradedAdmissions} from '../src/shiros/apps/web/shirlean/common-graded-admissions.mjs';
import {replayGradedGround} from '../src/shiros/apps/web/shirlean/common-graded-ground.mjs';
import {check} from '../src/shiros/apps/web/shirlean/ground-check.mjs';

const typed=()=>createCommonSession(budget({}),true);
const fails=run=>assert.throws(run,e=>e.name==='ShirLeanIssue');
const exact=(a,v,u)=>a.M(1,a.I(v),a.I(u));
function certify(a) {
  const p=a.seeds();
  const r=eliminate(p);
  assert(r.ok,JSON.stringify(r.issue));
  assert.equal(p.mode,'graded');
  assert.equal(r.certificate.format,'shirlean-record/graded/3');
  assert(replayElimination(p,structuredClone(r.certificate)).ok);
  return [p,r.certificate];
}

test('graded common / input sorts and the finite native equalities are both replayed',()=>{
  function actual(body,entries) {
    const source='// common graded dims '+entries.map(([,d])=>d).join(',')+'\n'+body;
    const r=check(source);
    assert(r.ok,JSON.stringify(r.issue));
    return [source,r.certificate,new Map(entries)];
  }
  const good=actual('let a, b = cells()\nlet x = arrow(a, b)\nlet z = identity(target(source(a, times=0), times=0), times=0)\ncheck compose(a, z, axis=0)\nprove source(x) == a',
    [['a',0],['b',0],['x',1]]);
  const replay=a=>replayGradedGround(...a,budget({}));
  assert(replay(good).ok);
  const forged=structuredClone(good);forged[1].answers.pop();
  fails(()=>replay(forged));
  const different=structuredClone(good);different[2].set('a',1);
  fails(()=>replay(different));
  // These are valid ungraded programs; their actual original derivations
  // must fail the added grade check, including an unused local alias.
  for(const s of ['let w = source(a)','assume identity(a) == a',
    'let x = arrow(a, a)','check compose(a, a, axis=1)']) {
    const rows=[['a',0]];
    if(s.includes('arrow'))rows.push(['x',2]);
    const q=actual('let a = cell()\n'+(s.startsWith('check')?'assume identity(a) == a\n':'')+s+'\ncheck a',rows);
    fails(()=>replay(q));
  }
});

test('graded common / zero-dimensional source of an identity uses no zero-dimensional comparison',()=>{
  const a=typed(),u=a.name('u',0),v=a.name('v',0);
  fails(()=>a.s(u));fails(()=>a.t(v));fails(()=>a.M(1,u,u));
  fails(()=>a.assume(a.I(u),u));fails(()=>a.name('u',1));
  const big=a.name('big',Number.MAX_SAFE_INTEGER);
  assert.throws(()=>a.I(big),e=>e.code==='limit');
  a.seal();
  const P=a.I(u),h=a.struct(P),Q=a.I(a.t(P));
  assert.equal(h.candidate,Q);
  assert.equal(a.dim(Q),1);assert.equal(a.dim(h.left),2);assert.equal(a.dim(h.right),2);
  a.assertHead({main:P,...h});
  const dag=a.export([Q,h.left,h.right]);
  assert.deepEqual(dag.symbols,[['left',null,0],['right',null,0]]);
  const [p,c]=certify(a);
  assert.deepEqual(c.admissions.map(x=>x.level),[1,1]);
  assert(shiftGrading(p,c,3).ok);
  fails(()=>gradedAdmissions([['candidate',null,0]],budget({})));
  const broken=structuredClone(c);broken.grading.symbols[0].endpoint=0;
  assert(!replayElimination(p,broken).ok);
});

test('graded common / each instantiation layer gets a separate family and proof',()=>{
  function series(order) {
    const a=typed(),x=a.name('x',0),y=a.I(x),z=a.I(y);a.seal();
    const terms=[x,y,z],heads=[];
    for(const i of order) {
      const P=a.I(terms[i]),h=a.struct(P);
      heads[i]=[h.candidate,h.left,h.right];
      a.assertHead({main:P,...h});
      const next=a.struct(h.left);
      heads[i].push(next.candidate,next.left,next.right);
      a.assertHead({main:h.left,...next});
    }
    const dag=a.export(heads.flat());
    return {a,dag};
  }
  const {a,dag}=series([0,1,2]),later=series([2,0,1]);
  assert.deepEqual(dag,later.dag);
  assert.deepEqual(a.seeds(),later.a.seeds());
  assert.deepEqual(dag.symbols.filter(([k,p])=>k==='candidate'&&p===null).map(x=>x[2]),[1,2]);
  assert.deepEqual(dag.roots.map(i=>dag.dims[i]),[1,2,2,2,3,3,2,3,3,3,4,4,3,4,4,4,5,5]);
  const [p,c]=certify(a);
  assert.deepEqual(new Set(c.admissions.map(v=>v.level)),new Set([1,2,3,4]));
  const changed=structuredClone(p);
  const child=changed.symbols.find(d=>d.admit);
  child.dims[0]++;
  assert(!eliminate(changed).ok);
  const bad=structuredClone(p);bad.symbols.find(d=>d.admit).admit.refs.pop();
  assert(!eliminate(bad).ok);
  const wrong=structuredClone(c);
  wrong.admissions.find(d=>d.level>1).level=1;
  assert(!replayElimination(p,wrong).ok);
});

test('graded common / axis boundary, clauses and shifted input dimensions',()=>{
  for(const axis of [1,2,3,4,8,12]) {
    const a=typed();let x=a.name('a',0);
    for(let i=0;i<axis;i++)x=a.I(x);
    a.seal();
    const args=[x,x,x,x];
    const k=a.K('joinK',axis,args),h=a.K('joinH',axis,args);
    assert.equal(a.dim(k),axis+1);assert.equal(a.dim(h),axis+1);
    const a1=a.struct(k);assert.equal(a.dim(a1.left),axis+2);
    const dag=a.export([a1.left]);
    assert(!dag.symbols.some(row=>row[0]==='joinH'));
    const [p,c]=certify(a);
    // joinH and the other contraction are certified even though the
    // queried address itself uses neither of them.
    assert.equal(c.admissions.length,5);
    assert(c.grading.symbols.every(g=>g.inputs.every(d=>d===axis)));
    const tooLow=structuredClone(p);tooLow.symbols.forEach(s=>s.dims.fill(axis-1));
    assert(!eliminate(tooLow).ok);
    const weakOnly=structuredClone(p);weakOnly.symbols.filter(s=>s.arity===4&&!s.admit).forEach(s=>s.strict='basic');
    assert(!eliminate(weakOnly).ok);
    assert(shiftGrading(p,c,2).ok);
  }
});

test('graded common / no substitution of an equation for an admitted comparison',()=>{
  const a=typed(),A=a.name('A',0),B=a.name('B',0);
  const [x,y,z,w]=['x','y','z','w'].map(v=>a.name(v,1));
  function arrow(v,s,t){a.assume(a.s(v),s);a.assume(a.t(v),t)}
  arrow(x,A,B);for(const v of [y,z,w])arrow(v,B,A);a.seal();
  const k=a.K('omegaK',1,[x,y,z]);
  const f=a.K('omegaJ',1,[x,y,z]),g=a.K('omegaJ',1,[x,y,w]);
  exact(a,a.s(f),a.s(g));exact(a,a.t(f),a.t(g));
  fails(()=>exact(a,f,g));fails(()=>exact(a,a.s(k),a.t(k)));
  fails(()=>a.K('omegaK',1,[x,y,x]));
  fails(()=>a.K('omegaH',1,[x,y,a.I(z)]));
  a.export([f,g,k]);certify(a);
});

test('graded common / a rejected level cannot reserve another comparison number',()=>{
  const a=typed(),x=a.name('x',Number.MAX_SAFE_INTEGER-1),y=a.name('y',0);
  a.seal();
  const over=()=>a.struct(a.I(x)),limited=e=>e.name==='ShirLeanIssue'&&e.code==='limit';
  assert.throws(over,limited);
  const h=a.struct(a.I(y));
  a.assertHead({main:a.I(y),...h});
  assert.throws(over,limited);
  assert.deepEqual(a.export([h.left,h.right]).symbols,[['left',null,0],['right',null,0]]);
  assert.throws(()=>gradedAdmissions([['left',null,0]],budget({work:1})),limited);
});
