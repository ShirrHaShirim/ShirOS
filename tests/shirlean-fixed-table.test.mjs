import test from 'node:test';
import assert from 'node:assert/strict';
import {check, replay} from '../src/shiros/apps/web/shirlean/index.mjs';
import {elaborate} from '../src/shiros/apps/web/shirlean/elaborate.mjs';
import {Budget, LIMITS} from '../src/shiros/apps/web/shirlean/core.mjs';
import {fixedTable} from '../src/shiros/apps/web/shirlean/fixed-table.mjs';

// Capture the exact presentation fragment at the final reflexive query. The
// preceding declarations, equations and every guard have gone through replay.
function capture(source,head='x') {
  const text = source+'\nprove '+head+'=='+head;
  const r = check(text);
  assert.ok(r.ok,JSON.stringify(r.issue));
  assert.ok(replay(text,r.certificate).ok);
  let last;
  const again = elaborate(text,(f,i) => {
    last = f;
    return r.certificate.answers[i];
  });
  assert.ok(again.ok,JSON.stringify(again.issue));
  assert.equal(last.left,last.right);
  assert.equal(last.D[last.left].name,head);
  return last;
}

// Literal implementation of 1.1.264 for small tables. Use sets of indices,
// exhaustive pairs of records and repeated sweeps of all five rules.
function naive(f) {
  const {D,H,G,B,J,M,N} = f;
  const E = D.map((_,i) => new Set([i])), P = D.map((_,i) => new Set([i]));
  let changed;
  function join(classes,a,b) {
    const first = classes[a], second = classes[b];
    if (first === second) return;
    changed = true;
    for (const i of second) {
      first.add(i);
      classes[i] = first;
    }
  }
  for (const [a,b] of [...H,...G]) join(E,a,b);
  do {
    changed = false;
    for (let i=0; i<D.length; i++) for (const j of E[i]) join(P,i,j);
    for (const [,s,t] of B) join(P,s,t);
    for (const [x,a,b] of B) for (const [y,c,d] of B) if (P[x].has(y)) {
      join(E,a,c);
      join(E,b,d);
    }
    for (const [x,a] of J) for (const [y,b] of J) if (E[x].has(y)) join(E,a,b);
    for (const [k,y,x,z] of M) for (const [j,v,u,w] of M) {
      if (k === j && E[y].has(v) && E[x].has(u)) join(E,z,w);
    }
  } while (changed);
  const classes = [...new Set(E)], parallel = [...new Set(P)];
  const terms = E.map(c => classes.indexOf(c));
  const groups = classes.map(c => parallel.indexOf(P[Math.min(...c)]));
  const faces = classes.map(c => {
    const point = Math.min(...c);
    const row = B.find(([i]) => P[point].has(i));
    return row ? [terms[row[1]],terms[row[2]]] : null;
  });
  const project = (rows,withAxis) => {
    const result = [];
    for (const row of [...rows].sort((a,b) => a.at(-1)-b.at(-1))) {
      const value = row.map((x,i) => withAxis && !i ? x : terms[x]);
      if (!result.some(a => a.every((x,i) => x === value[i]))) result.push(value);
    }
    return result;
  };
  return {
    names:N.map(([name,i]) => [name,terms[i]]),
    faces,groups,lifts:project(J,false),products:project(M,true),terms
  };
}

function table(source,head) {
  const f = capture(source,head);
  const got = fixedTable(f);
  assert.deepEqual(got,naive(f),source);
  return got;
}

const higher = [
  'let o=cell()', 'let p=identity(o)', 'let a=arrow(p,p)', 'let b=arrow(p,p)',
  'let m,n,r=cells()', 'assume compose(a,a,axis=2)==m',
  'assume compose(b,b,axis=2)==n', 'assume compose(a,a)==r'
].join('\n');

test('SM35.3 unknown faces are null and unrelated P classes have different numbers', () => {
  assert.deepEqual(table('let x,y,z=cells()'),{
    names:[['x',0],['y',1],['z',2]],faces:[null,null,null],
    groups:[0,1,2],lifts:[],products:[],terms:[0,1,2]
  });
  const chain = table('let x,y,z=cells()\nlet a=arrow(x,y)\nlet b=arrow(y,z)');
  assert.deepEqual(chain.faces,[null,null,null,[0,1],[1,2]]);
  assert.deepEqual(chain.groups,[0,0,0,1,2]);
  assert.deepEqual(chain.terms,[0,1,2,3,4,0,1,1,2]);
});

test('SM35.3 B propagates to every P mate without forcing equality of the mates', () => {
  const result = table([
    'let x,y=cells()', 'let h=arrow(x,y)', 'let a,b=cells()',
    'assume source(x)==a', 'assume target(x)==b'
  ].join('\n'));
  assert.deepEqual(result.faces,[[3,4],[3,4],[0,1],null,null]);
  assert.deepEqual(result.groups,[0,0,1,2,2]);
  assert.notEqual(result.terms[0],result.terms[1]);
  const sameFaces = table([
    'let x,y=cells()', 'assume source(x)==source(y)', 'assume target(x)==target(y)'
  ].join('\n'));
  assert.deepEqual(sameFaces.faces,[[2,3],[2,3],null,null]);
  // The converse of the face rule is not one of the generating rules for P.
  assert.deepEqual(sameFaces.groups,[0,1,2,2]);
});

test('SM35.3 do not stop at the reflexive query or identify two names just because their lifts occur', () => {
  const source = [
    'let x,y,z,u,v,w=cells()', 'assume u==identity(x)',
    'assume v==identity(y)', 'assume w==identity(z)'
  ].join('\n');
  const open = table(source);
  assert.equal(open.lifts.length,3);
  assert.equal(open.faces.length,6);
  const forced = table(source+'\nassume source(u)==source(v)\nassume source(v)==source(w)');
  assert.deepEqual(forced.names,[['x',0],['y',0],['z',0],['u',1],['v',1],['w',1]]);
  assert.deepEqual(forced.lifts,[[0,1]]);
  assert.deepEqual(forced.faces,[null,[0,0]]);
  assert.deepEqual(forced.groups,[0,1]);
});

test('SM35.3 preserve the original D order across derived lower-axis records', () => {
  const result = table(higher,'o');
  assert.deepEqual(result.lifts,[[0,6]]);
  assert.deepEqual(result.products,[[2,1,1,3],[2,2,2,4],[1,1,1,5],[1,6,6,7]]);
  assert.deepEqual(result.faces,[null,[6,6],[6,6],[7,7],[7,7],[6,6],[0,0],[0,0]]);
  const withoutAliases = table('let x=cell()\nlet p=identity(x)\ncheck compose(p,p)');
  assert.deepEqual(withoutAliases.terms,[0]);
  assert.deepEqual(withoutAliases.faces,[null]);
  assert.deepEqual(withoutAliases.products,[]);
  assert.deepEqual(withoutAliases.lifts,[]);
});

test('SM35.4 all ordered decompositions of one output survive, including distinct axes', () => {
  const folded = table([
    'let x=cell()', 'let a=arrow(x,x)', 'let b=arrow(x,x)', 'let z=arrow(x,x)',
    'assume compose(a,b)==z', 'assume compose(b,a)==z',
    'assume compose(a,a)==z', 'assume compose(b,b)==z'
  ].join('\n'));
  assert.deepEqual(folded.products,[[1,1,2,3],[1,2,1,3],[1,1,1,3],[1,2,2,3]]);
  const periodic = table([
    'let x,y=cells()', 'assume y==x', 'assume identity(y)==x',
    'assume compose(x,y,axis=3)==x'
  ].join('\n'));
  assert.deepEqual(periodic.names,[['x',0],['y',0]]);
  assert.deepEqual(periodic.faces,[[0,0]]);
  assert.deepEqual(periodic.groups,[0]);
  assert.deepEqual(periodic.lifts,[[0,0]]);
  assert.deepEqual(periodic.products,[[3,0,0,0],[2,0,0,0],[1,0,0,0]]);
  assert.ok(periodic.terms.every(i => i === 0));
});

function presentation(mask) {
  const base = [
    'let x,y,free=cells()', 'let p=identity(x)',
    'let a=arrow(p,p)', 'let b=arrow(p,p)', 'let c=arrow(p,p)',
    'let u,v=cells()', 'assume u==compose(a,b,axis=2)', 'assume v==compose(b,a,axis=2)'
  ];
  const choices = [
    'x==y', 'a==b', 'a==identity(p)', 'c==compose(a,b)',
    'compose(a,a)==compose(c,c)', 'identity(y)==p', 'compose(b,c,axis=2)==u'
  ];
  return base.concat(choices.flatMap((eq,i) => mask & (1<<i) ? ['assume '+eq] : [])).join('\n');
}

// The separation model has one extra point zero and gives that value to
// every missing face. Only this comparison deliberately forgets the holes.
function asModel({names,faces,lifts,products}) {
  const shift = row => row.map(i => i+1);
  return {
    names:names.map(([,i]) => i+1),
    faces:[[0,0],...faces.map(pair => pair ? shift(pair) : [0,0])],
    lifts:lifts.map(shift).sort(),
    products:products.map(([k,...args]) => [k,...shift(args)]).sort()
  };
}

test('1.1.264–266 independent all-pairs closure and ordinary separation agree on 128 presentations', () => {
  for (let mask=0; mask<128; mask++) {
    const source = presentation(mask);
    const t = table(source);
    const sep = check(source+'\nseparate(x,free)');
    assert.ok(sep.ok,JSON.stringify(sep.issue));
    const model = sep.rows.at(-1).checks.at(-1).model;
    assert.deepEqual(asModel(t),{
      ...model,lifts:[...model.lifts].sort(),products:[...model.products].sort()
    },'presentation mask '+mask);
  }
});

test('1.1.264 a late parallelism can propagate backwards across many passes', () => {
  const n = 10;
  const names = ['x','y'];
  const assumptions = [];
  for (let i=1; i<=n; i++) {
    names.push('p'+i,'q'+i);
    assumptions.push('assume source(p'+i+')=='+(i === 1 ? 'x' : 'p'+(i-1)),
      'assume source(q'+i+')=='+(i === 1 ? 'y' : 'q'+(i-1)));
  }
  const source = ['let '+names.join(',')+'=cells()',...assumptions,'let h=arrow(p'+n+',q'+n+')'].join('\n');
  const t = table(source);
  const values = Object.fromEntries(t.names);
  assert.equal(values.x,values.y);
  for (let i=1; i<n; i++) assert.equal(values['p'+i],values['q'+i]);
  assert.notEqual(values['p'+n],values['q'+n]);
  assert.equal(t.groups[values['p'+n]],t.groups[values['q'+n]]);
});

test('SM35.3 stable numbering ignores union order and retains no mutable maps across calls', () => {
  const f = capture(presentation(127));
  const expected = naive(f);
  const reversed = {...f};
  for (const key of ['B','G','H','J','M']) reversed[key] = [...f[key]].reverse();
  assert.deepEqual(fixedTable(reversed),expected);
  const first = fixedTable(f);
  first.names[0][0] = 'changed';
  first.terms[0] = 999;
  first.faces.find(Boolean)[0] = 999;
  first.groups.length = 0;
  first.products[0][0] = 999;
  first.lifts.length = 0;
  assert.deepEqual(fixedTable(f),expected);
});

test('SM35.3 partial tables use the caller work budget on the maximum supported axis', () => {
  const f = capture('let x=cell()\nassume identity(x)==x\nassume compose(x,x,axis='+LIMITS.axis+')==x');
  const budget = new Budget();
  const before = budget.left;
  const result = fixedTable({...f,budget});
  assert.ok(budget.left < before);
  assert.deepEqual(result.faces,[[0,0]]);
  assert.deepEqual(result.products,Array.from({length:LIMITS.axis},(_,i) => [LIMITS.axis-i,0,0,0]));
  assert.deepEqual(result.lifts,[[0,0]]);
  const short = new Budget();
  short.left = before-budget.left-1;
  assert.throws(() => fixedTable({...f,budget:short}),err => err.code === 'limit');
  assert.deepEqual(fixedTable(f),result);
});
