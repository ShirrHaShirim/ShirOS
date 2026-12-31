import test from 'node:test';
import assert from 'node:assert/strict';
import {generateCommon} from '../src/shiros/apps/web/shirlean/common-produce.mjs';

// This free term algebra tests the exact syntax produced by the reader. It
// deliberately does not decide weak equality or check the source presentation.
function syntax() {
  const seen = new Map(), terms = [], checks = [];
  function put(tag,...args) {
    const key = [tag,...args].join(':');
    if (!seen.has(key)) {
      seen.set(key,terms.length);
      terms.push([tag,...args]);
    }
    return seen.get(key);
  }
  const name = label => put(label), I = a => put('I',a);
  const M = (k,y,x) => put('M'+k,y,x), K = (kind,k,args) => put(kind+k,...args);
  const bar = a => put('bar',a);
  const session = {
    M,I,K, spend(){},
    struct(a) { return {candidate:bar(a),left:put('left',a),right:put('right',a)}; },
    assertHead(h) { checks.push(h); },
    export(roots) {
      const map = new Map(), rows = [];
      function visit(i) {
        if (!map.has(i)) {
          const [tag,...args] = terms[i];
          const row = [tag,...args.map(visit)];
          map.set(i,rows.length);
          rows.push(row);
        }
        return map.get(i);
      }
      return {roots:roots.map(visit),terms:rows};
    }
  };
  const x = name('x'), y = name('y'), z = name('z'), u = name('u');
  const leaf = main => ({main,candidate:null,left:null,right:null});
  function loop(label) {
    const v = leaf(name(label));
    v.candidate = name(label+'Inv'); v.left = v.right = v;
    return v;
  }
  const L = loop('L'), R = loop('R'), S = loop('S');
  const base = {main:x,candidate:y,left:L,right:R};
  const other = {main:x,candidate:u,left:loop('otherL'),right:loop('otherR')};
  function run(operation,n,addresses=[''],more={}) {
    const r = generateCommon(session,{operation,n,addresses,x,y,z,u,L,R,base,other,S,...more});
    const rows = r.readings.map(({address,...row}) => {
      const local = [];
      for (const [tag,...args] of r.dag.terms) local.push(put(tag,...args.map(j=>local[j])));
      return Object.fromEntries(Object.entries(row).map(([key,j])=>[key,local[j]]));
    });
    return {r,rows};
  }
  return {x,y,z,u,L,R,S,base,other,session,checks,run,leaf,loop,I,M,K,put,bar,
    f:(y,x)=>M(1,y,x), g:(y,x)=>M(2,y,x)};
}

test('Phi zero and exact output numbering, restrictions and repeated addresses',()=>{
  const {run,x,y,z,L,R,I,f,g,K} = syntax();
  const [J,H,A] = ['omegaJ','omegaH','omegaK'].map(k=>K(k,1,[x,y,z]));
  const P = f(J,g(I(y),R.main)), Q = f(H,f(g(L.main,I(z)),A));
  const h = {main:x,candidate:f(y,f(x,z)),left:f(L.main,g(P,I(x))),right:f(R.main,g(I(x),Q))};
  const a = run('common',0,['R','','L','L']);
  assert.deepEqual(a.rows,[{main:h.right},h,{main:h.left},{main:h.left}]);
  assert.deepEqual(a.r.readings.flatMap(({address,...row})=>Object.values(row)),a.r.dag.roots);
  assert.equal(a.r.depth,1);
  const b = run('common',2,['L','R','','L']);
  assert.deepEqual(b.rows[2],h);
  assert.equal(b.rows[0].main,h.left);
  assert.equal(b.rows[1].main,h.right);
  assert.deepEqual(b.rows[0],b.rows[3]);
  assert.deepEqual(run('common',-1).rows,[{main:x}]);
});

test('keepLeft and keepRight use only the opposite reverse at depth one',()=>{
  const {run,x,y,z,L,R,I,f,g,K,bar,leaf} = syntax();
  const [J,H,A] = ['omegaJ','omegaH','omegaK'].map(k=>K(k,1,[x,y,z]));
  const P = f(J,g(I(y),R.main)), Q = f(H,f(g(L.main,I(z)),A));
  const p = f(g(bar(I(y)),R.candidate),bar(J));
  const q = f(f(bar(A),g(L.candidate,bar(I(z)))),bar(H));
  const l = leaf(L.main), r = leaf(R.main);
  const reverse = v=>({...leaf(v.main),candidate:v.candidate});
  assert.deepEqual(run('keepLeft',0,[''],{L:l,R:reverse(R)}).rows,
    [{main:x,candidate:y,left:L.main,right:f(R.main,g(I(x),f(Q,p)))}]);
  assert.deepEqual(run('keepRight',0,[''],{L:reverse(L),R:r}).rows,
    [{main:x,candidate:z,left:f(L.main,g(f(P,q),I(x))),right:R.main}]);
  for (const op of ['keepLeft','keepRight'])
    assert.throws(()=>run(op,0,[''],{L:l,R:r}),{code:'insufficient'});
});

test('literal shared main with different input witnesses never merges two leaves',()=>{
  const {run,L,R,x,y,z,I,f,g,K,bar} = syntax();
  const other = {...R,main:L.main};
  const h = run('common',1,['L','R'],{R:other}).rows;
  const [J,H,A] = ['omegaJ','omegaH','omegaK'].map(k=>K(k,1,[x,y,z]));
  const p = f(g(bar(I(y)),R.candidate),bar(J));
  const q = f(f(bar(A),g(L.candidate,bar(I(z)))),bar(H));
  assert.equal(h[0].candidate,f(g(p,bar(I(x))),L.candidate));
  assert.equal(h[1].candidate,f(g(bar(I(x)),q),R.candidate));
});

test('left and right contractions use different permutations at axis one and higher axes',()=>{
  const {run,x,y,z,L,R,I,f,g,M,K,bar,put} = syntax();
  const J=K('omegaJ',1,[x,y,z]), Iy=I(y);
  const P=f(J,g(Iy,R.main)), p=f(g(bar(Iy),R.candidate),bar(J));
  const X=g(P,I(x)), b=g(p,bar(I(x)));
  const h=run('common',1,['L']).rows[0];
  const a=L.main,q=L.candidate;
  const k = (op,i,...args)=>K('join'+op,i,args);
  const lift=(i,c,d,m,n,C,D)=>f(k('H',i,c,d,m,n),f(M(i+1,D,C),k('K',i,c,d,m,n)));
  const along = (c,d,m,n,C,D)=>f(C,f(k('H',1,c,d,m,n),
    f(g(g(I(m),D),I(c)),k('K',1,c,d,m,n))));
  const A=g(Iy,R.main), B=g(bar(Iy),R.candidate);
  const Al=lift(2,R.main,Iy,R.candidate,bar(Iy),R.left.main,put('left',Iy));
  const Ar=lift(2,R.candidate,bar(Iy),R.main,Iy,R.right.main,put('right',Iy));
  const Pl=along(A,J,B,bar(J),Al,put('left',J));
  const Pr=along(bar(J),B,J,A,put('right',J),Ar);
  const Xl=lift(2,I(x),P,bar(I(x)),p,put('left',I(x)),Pl);
  const Xr=lift(2,bar(I(x)),p,I(x),P,put('right',I(x)),Pr);
  assert.equal(h.left,along(X,a,b,q,Xl,L.left.main));
  assert.equal(h.right,along(q,b,a,X,L.right.main,Xr));
});

test('transport uses one S and compare uses other.left with base.right',()=>{
  const {run,x,y,u,base,other,S,I,f,g,K,bar} = syntax();
  const L=other.left.main, R=base.right.main;
  assert.deepEqual(run('transport',0).rows,[{main:x,candidate:u,
    left:f(base.left.main,g(S.main,I(x))),right:f(R,g(I(x),S.main))}]);
  const [J,H,A]=['omegaJ','omegaH','omegaK'].map(k=>K(k,1,[x,u,y]));
  const P=f(J,g(I(u),R)), Q=f(H,f(g(L,I(y)),A));
  const p=f(g(bar(I(u)),base.right.candidate),bar(J));
  const q=f(f(bar(A),g(other.left.candidate,bar(I(y)))),bar(H));
  assert.deepEqual(run('compare',0).rows,[{main:f(Q,p)}]);
  const head=run('compare',1).rows[0];
  assert.equal(head.main,f(Q,p));
  assert.equal(head.candidate,f(P,q));
});

test('deep retained branch remains lazy and depth bounds are enforced',()=>{
  const {run,L,R,checks,leaf}=syntax();
  const path='L'.repeat(128);
  const r = run('keepLeft',128,[path],{R:{...leaf(R.main),candidate:R.candidate}});
  assert.equal(r.rows[0].main,L.main);
  assert.equal(checks.length,2);
  for (const address of ['LX','L\n','LL']) assert.throws(()=>run('common',0,[address]),{code:'syntax'});
  assert.throws(()=>run('compare',-1),{code:'syntax'});
  assert.throws(()=>run('common',1,['R'],{L:leaf(L.main)}),{code:'insufficient'});
});

test('comparison flips the first direction only and uses both original roots literally',()=>{
  const {run,base,other,loop,x,u,y}=syntax();
  const fork = name => ({...loop(name),left:loop(name+'L'),right:loop(name+'R')});
  const right = fork('r'), left = fork('l');
  const trees = {base:{...base,right},other:{...other,left}};
  const {r} = run('compare',1,[''],trees);
  const names = id => {
    const [tag,...args] = r.dag.terms[id];
    return args.length ? args.flatMap(names) : [tag];
  };
  const h = r.readings[0];
  assert.deepEqual(names(h.left).filter(n=>/^[rl][LR]$/.test(n)).sort(),['lL','rR']);
  assert.deepEqual(names(h.right).filter(n=>/^[rl][LR]$/.test(n)).sort(),['lR','rL']);
  for (const bad of [{...base,main:u},{...base,candidate:x}]) {
    assert.throws(()=>run('transport',0,[''],{base:bad}),{code:'syntax'});
  }
  assert.throws(()=>run('compare',0,[''],{other:{...other,candidate:y}}),{code:'syntax'});
});
