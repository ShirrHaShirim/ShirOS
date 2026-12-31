import test from 'node:test';
import assert from 'node:assert/strict';
import {proveSpectrum,verifySpectrum,SPECTRUM_FORMAT,SPECTRUM_LIMITS}
  from '../src/shiros/apps/web/shirlean/spectrum-proof.mjs';

const copy = x => JSON.parse(JSON.stringify(x));
const mono = {root:0,states:[{left:[0]}]};
const high = {root:0,states:[{right:[0,0,0]}]};
const alternate = {root:0,states:[{left:[1]},{right:[0,0,0]}]};
const chain = n => ({root:0,states:Array.from({length:n},(_,i) =>
  i+1 === n ? {right:[i]} : {left:[i+1,i+1,i+1]})});
function success(r) {
  assert.equal(r.ok,true,r.error);
  return r;
}
function reject(r) {
  assert.equal(r.ok,false);
  assert.equal(typeof r.error,'string');
  assert.ok(r.error.length);
  assert.deepEqual(Object.keys(r).sort(),['error','ok']);
}
function roundtrip(spec) {
  const p = success(proveSpectrum(spec));
  assert.equal(p.certificate.format,SPECTRUM_FORMAT);
  assert.deepEqual(success(verifySpectrum(spec,copy(p.certificate))).summary,p.summary);
  return p;
}

// Independent synchronous implementation of the depth-n truncations.
// It has no dependency queue, numerical rank equations or certificate fields.
function truncations(spec) {
  const {states} = spec;
  const depths = states.map(() => [null,null]);
  let prev = states.map(() => [true,true]);
  for (let d = 1; d <= states.length+2; d++) {
    const next = states.map(row => {
      const ok = Object.values(row).every(side =>
        prev[side[0]][1] || (side.length > 1 && prev[side[1]][0]));
      return [ok,ok && Object.values(row).every(side => side.length > 1)];
    });
    for (const [i,[a,b]] of next.entries()) {
      if (!a && depths[i][0] === null) depths[i][0] = d;
      if (!b && depths[i][1] === null) depths[i][1] = d;
    }
    if (d === states.length+2) assert.deepEqual(next,prev);
    prev = next;
  }
  return depths;
}

test('first failure starts at depth one, and each specified side is mandatory',() => {
  const one = roundtrip(mono);
  assert.deepEqual(one.summary,{A:false,B:false,N:true,root:0,bound:2,
    depths:[[2,1]],choices:[null],failures:[['left','left']]});
  assert.deepEqual(roundtrip(high).summary.depths,[[null,null]]);
  const a = roundtrip(alternate).summary;
  assert.deepEqual(a.depths,[[null,1],[null,null]]);
  assert.deepEqual(a.choices,[{left:'B'},{right:'A'}]);
  assert.equal(a.A,true);
  assert.equal(a.B,false);
  const mixed = {root:0,states:[{left:[1],right:[0,1,1]},{left:[1,1,1]}]};
  assert.deepEqual(roundtrip(mixed).summary.choices[0],{left:'B',right:'A'});
  mixed.states[0].left=[0];
  assert.deepEqual(roundtrip(mixed).summary.depths[0],[2,1]);
  mixed.states[0].left=[1];
  mixed.states[0].right=[2,2,1];
  mixed.states.push({right:[2]});
  const r = roundtrip(mixed).summary;
  assert.deepEqual(r.depths[0],[3,1]);
  assert.deepEqual(r.failures[0],['right','left']);
});

test('only the first source face takes A, and only the top takes B',() => {
  const problem = slots => ({root:0,states:[
    {right:slots},{left:[1]},{left:[3]},{left:[3,3,3]}
  ]});
  // State 1 admits neither mark. State 2 admits only A. State 3 admits both.
  const good = roundtrip(problem([1,2,1,1,1])).summary;
  assert.equal(good.A && good.B,true);
  assert.deepEqual(good.choices[0],{right:'A'});
  for (const misplaced of [[1,1,2,1,1],[1,1,1,2,1],[1,1,1,1,2],[2,1,1,1,1]]) {
    const bad = roundtrip(problem(misplaced)).summary;
    assert.deepEqual(bad.depths[0],[3,3]);
  }
  const fromTop = roundtrip(problem([3,1,1])).summary;
  assert.deepEqual(fromTop.choices[0],{right:'B'});
  assert.deepEqual(roundtrip(problem([2])).summary.depths[0],[2,1]);
});

test('the sharp r+1 bound holds for every size up to 64 and at capacity',() => {
  for (const n of [...Array.from({length:64},(_,i) => i+1),SPECTRUM_LIMITS.states]) {
    const spec = chain(n);
    const r = roundtrip(spec).summary;
    assert.equal(r.bound,n+1);
    assert.equal(r.depths[0][0],n+1);
    for (let i = 0; i < n; i++) {
      assert.deepEqual(r.depths[i],[n-i+1,i === n-1 ? 1 : n-i+1]);
    }
    assert.deepEqual(r.depths,truncations(spec));
  }
});

test('all 14,400 two-state tables with any nonempty side set and axes 1 or 2',() => {
  const sides = [null,[0],[1]];
  for (let m = 0; m < 8; m++) sides.push([m&1,m>>1&1,m>>2&1]);
  const rows = [];
  for (const left of sides) for (const right of sides) if (left || right) {
    const row = {};
    if (left) row.left = left;
    if (right) row.right = right;
    rows.push(row);
  }
  let n = 0;
  for (const a of rows) for (const b of rows) {
    const spec = {root:n%2,states:[a,b]};
    const p = success(proveSpectrum(spec));
    const r = success(verifySpectrum(spec,p.certificate)).summary;
    assert.deepEqual(r.depths,truncations(spec));
    assert.equal(r.A,r.depths[spec.root][0] === null);
    assert.equal(r.B,r.depths[spec.root][1] === null);
    assert.equal(r.N,true);
    n++;
  }
  assert.equal(n,14400);
});

test('nonuniform spectra with many slots and repeated states agree with truncations',() => {
  let seed = 1729;
  function rand(n) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return Math.floor(seed*n/2**32);
  }
  for (let j = 0; j < 120; j++) {
    const n = 1+rand(35);
    const side = () => Array.from({length:rand(3) ? 2*rand(20)+1 : 1},() => rand(n));
    const states = Array.from({length:n},() =>
      rand(4) === 0 ? {right:side()} : rand(3) === 0 ? {left:side()} : {left:side(),right:side()});
    const spec = {root:rand(n),states};
    assert.deepEqual(roundtrip(spec).summary.depths,truncations(spec));
  }
  const n = SPECTRUM_LIMITS.states, k = SPECTRUM_LIMITS.axis;
  assert.ok(n >= 64 && k >= 20);
  const states = Array.from({length:n},(_,i) => ({
    left:Array(2*k-1).fill(i),right:Array(2*k-1).fill(n-1-i)
  }));
  const spec = {root:n-1,states};
  const {certificate,summary} = success(proveSpectrum(JSON.stringify(spec)));
  assert.equal(summary.A && summary.B && summary.N,true);
  assert.deepEqual(success(verifySpectrum(spec,JSON.stringify(certificate,null,2))).summary,summary);
});

test('no trust in root, input copy, irrelevant slots, unreachable rows or self-reported result',() => {
  const spec={root:1,states:[{left:[0]},{right:[0,1,0]}]};
  const {certificate:c,summary} = roundtrip(spec);
  assert.equal(summary.A,true);
  assert.deepEqual(c.spec,spec);
  for (const change of [
    x => x.format='wrong', x => x.summary=summary, x => x.A=true,
    x => x.spec.root=0, x => x.spec.states[1].right[2]=1,
    x => x.spec.states[0].left[0]=1, x => x.spec.states[1].shared=true,
    x => x.depths[0][0]=null, x => x.depths[0][0]=3, x => x.depths[1][0]=3,
    x => x.choices[1].right='B',x => x.choices[1].right='N',
    x => x.choices[1].left='A', x => x.choices[0]={left:'B'},
    x => x.failures[1][1]='right',x => x.failures[0][1]='right',
    x => x.failures[0][0]=null, x => x.choices.pop(), x => x.depths[1].push(null)
  ]) {
    const broken=copy(c);
    change(broken);
    reject(verifySpectrum(spec,broken));
  }
  const changed=copy(spec);
  changed.states[1].right[2]=1;
  reject(verifySpectrum(changed,c));
  reject(verifySpectrum({...spec,root:0},c));
  reject(verifySpectrum(changed,success(proveSpectrum(spec)).certificate));
  // Returned objects do not alias the supplied problem or each other.
  spec.states[1].right[0]=1;
  summary.depths[0][0]=null;
  summary.choices[1].right='B';
  assert.equal(c.spec.states[1].right[0],0);
  assert.equal(c.depths[0][0],2);
  assert.equal(c.choices[1].right,'A');
});

test('earliest side, all alternatives, genuine tied blockers and other valid choices',() => {
  const spec={root:0,states:[
    {left:[1,1,1],right:[1,2,1]},
    {left:[1],right:[1]},
    {left:[1,1,1]},
    {left:[3,3,3],right:[3,3,0]}
  ]};
  const {certificate:c} = roundtrip(spec);
  assert.deepEqual(c.depths,[[3,3],[2,1],[3,3],[null,null]]);
  assert.deepEqual(c.failures[0],['left','left']);
  // Row 3 is unreachable from the root. Its witness still has to be valid.
  const stray=copy(c);
  stray.choices[3].left='N';
  reject(verifySpectrum(spec,stray));
  c.failures[0][0]='right';
  reject(verifySpectrum(spec,c));
  c.failures[0][0]='left';
  c.failures[1]=['right','right'];
  c.choices[3].left='B';
  success(verifySpectrum(spec,c));
  c.depths[0]=[4,4];
  c.failures[0]=['right','right'];
  reject(verifySpectrum(spec,c));
  c.depths[0]=[2,2];
  c.failures[0]=['left','left'];
  reject(verifySpectrum(spec,c));
  // A finite rank cannot cite itself as the complete reason for failure.
  const forged=roundtrip(high).certificate;
  forged.depths=[[2,2]];
  forged.failures=[['right','right']];
  forged.choices=[null];
  reject(verifySpectrum(high,forged));
  const invented=roundtrip(mono).certificate;
  invented.depths=[[null,null]];
  invented.failures=[[null,null]];
  invented.choices=[{left:'B'}];
  reject(verifySpectrum(mono,invented));
});

test('refuse malformed inputs with one consistent error result',() => {
  const {states:max,axis:k,json:cap}=SPECTRUM_LIMITS;
  const good=roundtrip(mono).certificate;
  let accesses = 0;
  const getter = {get left(){accesses++;return [0];}};
  const hole=Array(1), extra=[0]; extra.foo=true;
  const cycle={};
  cycle.left=[cycle];
  for (const spec of [
    null,true,0,{},[],new Date(),Object.create(mono),{root:0}, {states:[{left:[0]}]},
    {root:-0,states:mono.states},{root:'0',states:mono.states},{root:1,states:mono.states},
    {root:0.5,states:mono.states},{...mono,mode:'shared'}, {root:0,states:[]},
    {root:0,states:Array(max+1).fill({left:[0]})},
    ...[null,[],{},getter,cycle,{left:[]},{right:null},{left:[0],right:[]},
      {left:[0],k:1},{left:[0],shared:false},{left:[0,0]},{right:[0,0,1]},
      {left:[-1]},{left:[-0]},{left:[0.1]},{left:[NaN]},{left:[Infinity]},
      {left:['0']},{left:[1n]},{left:[false]},{left:hole},{left:extra},
      {left:Array(2*k+1).fill(0)}].map(row=>({root:0,states:[row]})),
    ' ', ' '.repeat(cap+1), '{"root":0,"root":0,"states":[{"left":[0]}]}',
    '{"root":0,"states":[{"left":[0],"\\u006ceft":[0]}]}',
    '{"root":0,"states":[{"left":[0.000000000000000000000001]}]}',
    '{"root":0,"states":[{"left":[0e0]}]}','[[[[[[[0]]]]]]]'
  ]) {
    reject(proveSpectrum(spec));
    reject(verifySpectrum(spec,good));
  }
  assert.equal(accesses,0);
  for (const record of [null,[],true,'{',new Date(),Object.create(good),
    {...good,depths:[[0,1]]},{...good,depths:[['2',1]]},{...good,depths:[[2,NaN]]},
    {...good,depths:[[Infinity,1]]},{...good,choices:[{}]},{...good,failures:[[null]]},
    {...good,failures:[['left',Symbol()]]},{...good,depths:hole},
    {...good,get choices(){accesses++;return [null];}},
    JSON.stringify(good).replace('"format":','"format":"dup","format":')
  ]) reject(verifySpectrum(mono,record));
  assert.equal(accesses,0);
});

// Independent model-level check. Store integer level, current mark and all
// nontrailing pairs of SM11.20. A pair is two consecutive characters.
function cell(n,m,pairs='') {
  while (pairs.endsWith('00')) pairs=pairs.slice(0,-2);
  return {n,m,pairs};
}
function face(x,j=1,dir=0) {
  if (!j) return x;
  return cell(x.n-j,Number(x.pairs[2*(j-1)+dir] || 0),x.pairs.slice(2*j));
}
function arrow(x,y,m=0) {
  assert.equal(x.n,y.n);
  assert.equal(x.pairs,y.pairs);
  assert.ok(x.m >= y.m);
  return cell(x.n+1,m,String(x.m)+y.m+x.pairs);
}
function lift(x,k=1) {
  for (let j=0; j<k; j++) x=arrow(x,x);
  return x;
}
function defect(x) {
  return x.m===2 || face(x).m>face(x,1,1).m;
}
function labelOf(x) {
  const balanced=p=>/^(00|11)*$/u.test(p);
  if (x.m===0 && x.pairs.startsWith('10') && balanced(x.pairs.slice(2))) return 'B';
  assert.ok(balanced(x.pairs));
  return x.m===2?'A':'N';
}
function markedProduct() {
  const memo=new Map();
  function product(y,x,k) {
    const key=JSON.stringify([y,x,k]);
    if (memo.has(key)) return memo.get(key);
    assert.deepEqual(face(y,k),face(x,k,1));
    const out=k===1 ?
      arrow(face(x),face(y,1,1),Number(x.m===2 || y.m===2)) :
      arrow(product(face(y),face(x),k-1),product(face(y,1,1),face(x,1,1),k-1),2*Number(defect(x)||defect(y)));
    memo.set(key,out);
    return out;
  }
  return product;
}
function cylinder(product,x,y,direction,k,choice) {
  const left=direction==='left';
  const a=face(x,k,left?0:1);
  assert.deepEqual(face(y,k),face(x,k,1));
  assert.deepEqual(face(y,k,1),face(x,k));
  const U=left ? product(y,x,k) : product(x,y,k);
  const V=lift(a,k);
  const slots=Array(2*k-1);
  for(let j=1;j<k;j++) slots[2*j-1]=slots[2*j]=lift(a,k-j+1);
  if(choice==='A') {
    assert.ok(k>1);
    slots[1]=U;
  }
  // Check the two corrected ends of the top and of every face subcylinder.
  // Each check uses the very same deeper slots as every other subcylinder.
  for (let slot=0;slot<slots.length;slot++) {
    const depth=Math.ceil(slot/2),dir=slot && slot%2===0?1:0;
    let p=face(U,depth,dir),q=face(V,depth,dir);
    for(let j=k-1;j>depth;j--) {
      const axis=j-depth;
      p=product(lift(slots[2*j],axis-1),p,axis);
      q=product(q,lift(slots[2*j-1],axis-1),axis);
    }
    if (!slot) slots[0]=arrow(p,q,0);
    assert.deepEqual(face(slots[slot]),p);
    assert.deepEqual(face(slots[slot],1,1),q);
    const expected=slot===0 && choice==='B' ? 'B' : slot===1 && choice==='A' ? 'A' : 'N';
    assert.equal(labelOf(slots[slot]),expected);
  }
  return slots.length;
}

test('SM11.20–24 actual marked cells, all face slots and a single shared candidate on unequal axes',() => {
  const product=markedProduct();
  const roots=[cell(2,2),cell(-3,2,'110011'),cell(7,0,'10110011'),cell(2,0),cell(0,1,'110011')];
  const side=(k,choice) => {
    const slots=Array(2*k-1).fill(1);
    // State 1 is blocked under both marks. State 2 can always continue.
    if(k===1 || choice==='B') slots[0]=2;
    else slots[1]=2;
    return slots;
  };
  let checked=0;
  for (let k=1;k<=20;k++) for (const [left,right] of [[1,k],[k,1],[k,Math.max(2,k-1)]]) {
    for (const mode of ['A','B']) {
      const root={left:side(left,mode),right:side(right,mode==='A'?'B':'A')};
      const spec={root:0,states:[root,{left:[1]},{right:[2,2,2]}]};
      const {summary:s}=roundtrip(spec);
      assert.equal(s.A,true);
      assert.equal(s.B,Math.min(left,right)>1);
      for (const x of roots) {
        const mark=labelOf(x);
        if (!s[mark]) {
          assert.equal(mark,'B');
          assert.ok(face(x).m>face(x,1,1).m);
          continue;
        }
        const b=Math.min(left,right);
        const y=lift(face(x,b),b);
        assert.equal(labelOf(y),'N');
        for(const [direction,n] of [['left',left],['right',right]]) {
          const option=mark==='N' ? 'N' : s.choices[0][direction];
          checked+=cylinder(product,x,y,direction,n,option);
        }
      }
    }
  }
  assert.equal(checked,14372);
});
