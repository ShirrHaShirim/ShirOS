import test from 'node:test';
import assert from 'node:assert/strict';
import {check, replay, formatSource} from '../src/shiros/apps/web/shirlean/index.mjs';
import {elaborate} from '../src/shiros/apps/web/shirlean/elaborate.mjs';

// Outcomes describe both questions. Equality always supplies an identity.
const same = 'equal', directed = 'arrow', apart = 'apart', invalid = 'unformed';
const free = 'let x=cell()';
const parallel = 'let x,y=cells()\nlet f=arrow(x,y)';
const partial = 'let x,y,z=cells()\nassume identity(x)==y\nassume identity(y)==z';
const cycle = [
  'let a,b,c=cells()', 'assume source(a)==b', 'assume source(b)==c', 'assume source(c)==a'
].join('\n');
const ring = [
  'let a,b,c=cells()', 'assume identity(a)==b', 'assume identity(b)==c', 'assume identity(c)==a'
].join('\n');
const line = 'let x,y,z=cells()\nlet a=arrow(x,y)\nlet b=arrow(y,z)';
const loops = [
  'let o=cell()', 'assume identity(o)==o',
  ...['a','b','c','u','v','m','n'].map(x => 'let '+x+'=arrow(o,o)')
].join('\n');
const product = loops+'\nlet f=arrow(a,u)\nlet g=arrow(b,v)';
const crossing = [
  loops, 'let f=arrow(a,b)', 'let g=arrow(c,v)',
  'assume compose(b,b)==m', 'assume compose(c,c,axis=2)==n', 'let h=arrow(m,n)'
].join('\n');
const cases = [
  ['two free source depths',free,'kr','source(x,k)','source(x,r)',
    ({k,r}) => k === r ? same : apart],
  ['two free opposite faces',free,'kr','source(x,k)','target(x,r)',
    ({k,r}) => k === r ? directed : apart],
  ['reverse free faces',free,'kr','target(x,k)','source(x,r)',() => apart],
  ['different unrecorded classes','let x,y=cells()','kr','source(x,k)','source(y,r)',() => apart],
  ['parallel names share their unrecorded tail',parallel,'kr','source(x,k)','source(y,r)',
    ({k,r}) => k === r ? same : apart],
  ['a recorded face enters a fresh tail',parallel,'kr','source(f,k)','target(y,r)',
    ({k,r}) => k === r+1 ? directed : apart],
  ['a finite lift chain enters a new tail',partial,'kr','identity(x,k)','identity(z,r)',
    ({k,r}) => k === r+2 ? same : apart],
  ['peel a lift into either type of tail',partial,'krd','source(identity(x,k),r)','identity(y,d)',
    ({k,r,d}) => k === r+d+1 ? same : apart],
  ['opposite faces through new lifts',free,'kr','source(identity(x,k),r)','target(identity(x,k),r)',
    ({k,r}) => k >= r ? same : directed],
  ['a new lift does not transport an old arrow',parallel,'kr','source(identity(x,k),r)','target(identity(y,k),r)',
    ({k,r}) => k <= r ? directed : apart],
  ['different fresh lifts on one missing tail',free,'kr','identity(source(x,k),r)','identity(source(x,r),k)',
    ({k,r}) => k === r ? same : apart],
  ['old directed cycle of faces',cycle,'kr','source(a,k)','source(a,r)',
    ({k,r}) => (k-r)%3 === 0 ? same : apart],
  ['opposite periodic faces',cycle,'kr','source(a,k)','target(a,r)',
    ({k,r}) => (k-r)%3 === 0 ? directed : apart],
  ['periodic lift and descending face',ring,'kr','identity(a,k)','source(a,r)',
    ({k,r}) => (k+r)%3 === 0 ? same : apart],
  ['positive affine arguments',ring,'kr','identity(a,k+k+1)','source(a,r+r+2)',
    ({k,r}) => (2*k+2*r+3)%3 === 0 ? same : apart],
  ['two signed offsets with equal endpoints',ring,'krd','source(identity(a,k),r)','target(a,d)',
    ({k,r,d}) => (k+d-r)%3 === 0 ? same : apart],
  ['zero-axis equality guard',cycle,'kr','compose(source(a,k),source(a,r),axis=0)','source(a,r)',
    ({k,r}) => (k-r)%3 === 0 ? same : invalid],
  ['periodic seam both ways',ring,'krd','compose(identity(a,k),identity(a,r),axis=d)',
    'compose(identity(a,r),identity(a,k),axis=d)',({k,r}) => (k-r)%3 === 0 ? same : invalid],
  ['face below a principal layer',ring,'kr','source(compose(a,a,axis=k),r)','source(a,r)',
    ({k,r}) => r >= k ? same : apart],
  ['an old shallow product with a periodic input',ring+'\nlet u=cell()\nassume compose(a,a,axis=2)==u','kr',
    'source(compose(a,a,axis=k),r)','source(u)',({k,r}) => k === r+1 && r%3 === 1 ? same : apart],
  ['a composite of two new lifts',free,'krd','source(compose(identity(x,k),identity(x,k),axis=r),d)',
    'source(identity(x,k),d)',({k,r,d}) => r > k ? invalid : d >= r ? same : apart],
  ['only the right-hand guard can fail',free,'kr','identity(x,k)','compose(identity(x,k),identity(x,k),axis=r)',
    ({k,r}) => r > k ? invalid : apart],
  ['two distinct new lifts have one common seam',line,'krd','source(compose(identity(b,k),identity(a,r),axis=d),k)',
    'compose(b,a)',({k,r,d}) => k === r && d === k+1 ? same : invalid],
  ['direct product path at the same axis',product,'kr','compose(b,a,axis=k)','compose(v,u,axis=r)',
    ({k,r}) => k === r ? directed : apart],
  ['product path in the wrong direction',product,'kr','compose(v,u,axis=k)','compose(b,a,axis=r)',() => apart],
  ['one factor stays fixed',product,'kr','compose(b,a,axis=k)','compose(b,u,axis=r)',
    ({k,r}) => k === r ? directed : apart],
  ['cross an old table on two different axes',crossing,'kr','compose(a,a,axis=k)','compose(v,v,axis=r)',
    ({k,r}) => k === 1 && r === 2 ? directed : apart],
  ['cross via two decompositions of one old value',crossing.replace('let h=arrow(m,n)','assume m==n'),'kr',
    'compose(a,a,axis=k)','compose(v,v,axis=r)',({k,r}) => k === 1 && r === 2 ? directed : apart],
  ['old table on the right only',crossing,'k','compose(a,a,axis=k)','n',
    ({k}) => k === 1 ? directed : apart],
  ['old table on the left only',crossing,'r','m','compose(v,v,axis=r)',
    ({r}) => r === 2 ? directed : apart]
];
function* points(axes,values,index=0,p={}) {
  if (index === axes.length) {yield p; return;}
  for (const x of values) yield* points(axes,values,index+1,{...p,[axes[index]]:x});
}
function specialize(expr,params) {
  return expr.replace(/(?<=[,=])(?:[krd]|[0-9]+)(?:\+(?:[krd]|[0-9]+))*(?=\))/g,
    span => span.split('+').reduce((n,x) => n+(params[x] ?? Number(x)),0));
}

const transient = 'let x=cell()\nassume source(x,8)==source(x,3)';
const returned = (k,r,offset) => k === r || (k >= offset && r >= offset && (k-r)%5 === 0);
cases.push(
  ['source orbit has a transient',transient,'kr','source(x,k)','source(x,r)',
    ({k,r}) => returned(k,r,3) ? same : apart],
  ['target orbit starts one step later',transient,'kr','target(x,k)','target(x,r)',
    ({k,r}) => returned(k,r,4) ? same : apart],
  ['an old source has two different target successors',transient,'kr','source(x,k)','target(x,r)',
    ({k,r}) => returned(k,r,3) ? directed : apart],
  ['the side of a fresh face can change',free,'krd','source(target(x,k),r)','source(x,d)',
    ({k,r,d}) => k+r === d ? same : apart],
  ['a new lift joins an existing lift segment',partial,'krd','identity(identity(x,k),r)','identity(x,d)',
    ({k,r,d}) => k+r === d ? same : apart],
  ['a periodic product sees its old decomposition',ring+'\nlet u=cell()\nassume compose(a,a,axis=2)==u',
    'kr','compose(identity(a,k),identity(a,k),axis=r)','u',
    ({k,r}) => k%3 === 0 && r === 2 ? same : apart],
  ['an outer face does not erase an unformed child',line,'kr',
    'target(compose(identity(b,k),identity(a,k),axis=r),r)','target(b)',
    ({k,r}) => r === k+1 ? same : invalid],
  ['two new roots with incompatible axes',product,'kr','compose(b,a,axis=k+k)','compose(v,u,axis=r+r+1)',
    () => apart],
  ['a shallow product reaches two fresh factors',product,'krd',
    'source(compose(identity(b,k),identity(a,k),axis=k+r),d)','compose(v,u,axis=r)',
    ({k,d}) => k === d ? directed : apart]
);

const collapsed = 'let x=cell()\nassume identity(x)==x\nassume compose(x,x,axis=3)==x';
cases.push(
  ['an outer root imposes a second guard',product,'kr',
    'compose(compose(b,a,axis=k),c,axis=r)','compose(compose(v,u,axis=k),c,axis=r)',
    ({k,r}) => r >= k ? directed : invalid],
  ['an old lower product can rescue the outer guard',product+'\nassume compose(o,o)==o','kr',
    'compose(compose(b,a,axis=k),c,axis=r)','compose(compose(v,u,axis=k),c,axis=r)',
    ({k,r}) => r+1 >= k ? directed : invalid],
  ['a dropped operand must still be formed',free,'krd',
    'target(compose(identity(x,r),compose(identity(x,k),identity(x,k),axis=d),axis=r),r)','x',
    ({k,r,d}) => k === r && d <= k ? same : invalid],
  ['nested roots change axes only in the old table',crossing,'krd',
    'compose(compose(a,a,axis=k),o,axis=d)','compose(compose(v,v,axis=r),o,axis=d)',
    ({k,r,d}) => Math.max(k,r)>d+1 ? invalid : k===1 && r===2 ? directed : apart],
  ['one output has three old axis decompositions',collapsed,'kr',
    'compose(x,x,axis=k)','compose(x,x,axis=r)',({k,r}) => k === r || Math.max(k,r) <= 3 ? same : apart]
);

const longTail = 'let x=cell()\nassume source(x,21)==source(x,4)';
const orbit17 = [
  ['source through a shifted 17-cycle',longTail,'k','source(x,k)','source(x,4)',
    ({k}) => k >= 4 && (k-4)%17 === 0 ? same : apart],
  ['last nonperiodic target',longTail,'k','target(x,k)','target(x,4)',
    ({k}) => k === 4 ? same : apart],
  ['first periodic target',longTail,'k','target(x,k)','target(x,5)',
    ({k}) => k >= 5 && (k-5)%17 === 0 ? same : apart],
  ['an edge from every return to the old target',longTail,'k','source(x,k)','target(x,4)',
    ({k}) => k >= 4 && (k-4)%17 === 0 ? directed : apart]
];
cases.push(...orbit17);
const sign = n => n < 0 ? -1 : n > 0 ? 1 : 0;
const residue = (x,m) => ((x%m)+m)%m;
const key = vector => vector.join(',');

// Independent high-bit-first check of the entire partition. Write each
// affine form as C + v, where C is its value at all ones and v reads n-1.
// Once |v| > B >= sum |a_i|, every continuation stays on that side of B.
// Taking B >= |C| also fixes the final sign. Residues require no clipping.
function highFirst(scan) {
  const tests = scan.tests.map(({op,expr,mod}) => {
    const c = expr.reduce((a,b) => a+b,0), coeff = expr.slice(1);
    const cap = 1+Math.max(Math.abs(c),coeff.reduce((s,a) => s+Math.abs(a),0));
    const step = op === 'mod' ? v => residue(v,mod) : v => Math.max(-cap,Math.min(v,cap));
    const end = op === 'mod' ? v => residue(c+v,mod) : v => sign(c+v);
    return {coeff,step,end};
  });
  const weights = Array.from({length:1<<scan.params.length},(_,bits) => tests.map(t =>
    t.coeff.reduce((v,a,j) => bits & (1<<j) ? v+a : v,0)));
  const queue = [tests.map(() => 0)];
  const seen = new Set([key(queue[0])]), outputs = new Set();
  for (const q of queue) {
    outputs.add(key(q.map((v,i) => tests[i].end(v))));
    for (const w of weights) {
      const next = q.map((v,i) => tests[i].step(2*v+w[i]));
      const id = key(next);
      if (!seen.has(id)) {
        seen.add(id);
        queue.push(next);
      }
    }
  }
  return outputs;
}

function at(scan,p) {
  return scan.tests.map(({op,expr,mod}) => {
    let v = BigInt(expr[0]);
    for (const [i,name] of scan.params.entries()) v += BigInt(expr[i+1])*BigInt(p[name]);
    return op === 'mod' ? Number(residue(v,BigInt(mod))) : sign(v);
  });
}
function indexScan(scan,axes,kind) {
  assert.deepEqual(scan.params,[...axes]);
  assert.equal(scan.kind,kind);
  assert.ok(Number.isSafeInteger(scan.states) && scan.states >= scan.branches.length);
  for (const {op,expr,mod,label} of scan.tests) {
    assert.ok(['sign','mod'].includes(op));
    assert.equal(expr.length,axes.length+1);
    assert.ok(expr.every(Number.isSafeInteger));
    assert.ok(Number.isSafeInteger(mod) && (op === 'sign' ? mod === 0 : mod > 0));
    assert.equal(typeof label,'string');
  }
  const index = new Map();
  for (const branch of scan.branches) {
    assert.equal(branch.values.length,scan.tests.length);
    assert.equal(branch.example.length,axes.length);
    for (const n of branch.example) {
      assert.equal(typeof n,'string');
      assert.match(n,/^[1-9]\d*$/);
    }
    const sample = Object.fromEntries(scan.params.map((name,i) => [name,branch.example[i]]));
    assert.deepEqual(at(scan,sample),branch.values);
    assert.ok(!index.has(key(branch.values)),'duplicate answer vector');
    index.set(key(branch.values),branch.outcome);
  }
  assert.deepEqual(new Set(index.keys()),highFirst(scan));
  return p => {
    const id = key(at(scan,p));
    assert.ok(index.has(id),'missing vector '+id);
    return index.get(id);
  };
}
const kinds = ['classify','classifyArrow'];
function statement(axes,a,b,kind) {
  return 'scan('+[...axes].join(',')+') {\n  '+kind+'('+a+','+b+')\n}';
}
function compile([title,ctx,axes,a,b]) {
  const text = [ctx,...kinds.map(kind => statement(axes,a,b,kind))].join('\n');
  const result = check(text);
  assert.ok(result.ok,title+'\n'+text+'\n'+JSON.stringify(result.issue));
  const again = replay(text,JSON.parse(JSON.stringify(result.certificate)));
  assert.ok(again.ok,title+' '+JSON.stringify(again.issue));
  const scans = r => r.rows.filter(row => row.scan).map(row => row.scan);
  assert.deepEqual(scans(again),scans(result));
  const pair = scans(result);
  assert.equal(pair.length,2,title);
  return pair.map((scan,i) => indexScan(scan,axes,kinds[i]));
}
function outcomeAt(selectors,p) {
  const [eq,arrow] = selectors.map(select => select(p));
  assert.ok(['equal','distinct','unformed'].includes(eq));
  assert.ok(['yes','no','unformed'].includes(arrow));
  assert.equal(eq === 'unformed',arrow === 'unformed');
  if (eq === 'unformed') return invalid;
  if (eq === 'equal') {
    assert.equal(arrow,'yes');
    return same;
  }
  return arrow === 'yes' ? directed : apart;
}

function direct(ctx,a,b,p) {
  const args = '('+specialize(a,p)+','+specialize(b,p)+')';
  const eq = check(ctx+'\ncompare'+args), arrow = check(ctx+'\nfindArrow'+args);
  if (!eq.ok || !arrow.ok) {
    assert.equal(eq.issue?.code,'unformed',args);
    assert.equal(arrow.issue?.code,'unformed',args);
    return invalid;
  }
  const yes = arrow.rows.at(-1).arrowProof.found;
  if (eq.rows.at(-1).state === 'proved') {
    assert.ok(yes);
    return same;
  }
  assert.equal(eq.rows.at(-1).state,'separated');
  return yes ? directed : apart;
}

test('SM96 independent high-first enumeration and closed forms for 48 fixed-context queries', () => {
  let count = 0;
  for (const input of cases) {
    const [name,ctx,axes,a,b,predict] = input;
    const selectors = compile(input);
    const grid = ctx === longTail ? Array.from({length:128},(_,i) => i+1)
      : axes.length === 3 ? [1,2,3,4,5] : [1,2,3,4,5,6,7,8];
    const seen = new Set();
    for (const p of points(axes,grid)) {
      const answer = outcomeAt(selectors,p);
      const message = name+' '+JSON.stringify(p);
      assert.equal(answer,predict(p),message);
      // At least one ordinary concrete query for every outcome of each expression.
      if (!seen.has(answer)) assert.equal(answer,direct(ctx,a,b,p),message);
      seen.add(answer);
      count++;
    }
  }
  assert.equal(cases.length,48);
  assert.equal(count,3826);
});

test('SM96 exact signs and residues beyond any concrete axis and safe integer limit', () => {
  const n = (1n<<260n)+17n;
  const eq = compile(['free faces',free,'kr','source(x,k)','source(x,r)']);
  const mod = compile(['three-cycle',cycle,'kr','source(a,k)','source(a,r)']);
  const tail = compile(['lift offset',partial,'kr','identity(x,k)','identity(z,r)']);
  const pair = compile(['coordinatewise',product,'kr','compose(b,a,axis=k)','compose(v,u,axis=r)']);
  for (const delta of [-3n,-2n,-1n,0n,1n,2n,3n]) {
    const p = {k:n+delta,r:n};
    assert.equal(outcomeAt(eq,p),delta === 0n ? same : apart);
    assert.equal(outcomeAt(mod,p),delta%3n === 0n ? same : apart);
    assert.equal(outcomeAt(tail,p),delta === 2n ? same : apart);
    assert.equal(outcomeAt(pair,p),delta === 0n ? directed : apart);
  }
  const a = 'identity(source(x,128),128)';
  const far = compile(['first failure at 129',free,'k','identity(source('+a+',k),k)',a]);
  for (const k of [1n,127n,128n,129n,n]) assert.equal(outcomeAt(far,{k}),k <= 128n ? same : apart);
});

test('SM96 an old alias can be a new root, and zero iterations leave it unchanged', () => {
  const ctx = [free,'let a=identity(x,2)','let b=source(a)','let u=compose(a,a,axis=2)'].join('\n');
  const alias = compile(['alias',ctx,'k','compose(a,a,axis=k)','u']);
  const face = compile(['alias face',ctx,'k','source(u,k)','source(a,k)']);
  const peel = compile(['peel alias',ctx,'k','source(b,k)','source(x,k)']);
  const zero = compile(['zero width',ctx,'k','identity(source(u,0),0)','u']);
  for (const k of [1,2,3,9]) {
    assert.equal(outcomeAt(alias,{k}),k === 1 ? apart : k === 2 ? same : invalid);
    assert.equal(outcomeAt(face,{k}),k === 1 ? apart : same);
    assert.equal(outcomeAt(peel,{k}),apart);
    assert.equal(outcomeAt(zero,{k}),same);
  }
});

test('SM96 a scan sees precisely the equations already present in the ordered source', () => {
  const query = statement('k','x','y','classifyArrow');
  const equal = statement('k','x','y','classify');
  const source = [
    'let x,y=cells()', query, 'let f=arrow(x,y)', query, equal,
    'assume x==y', equal, 'prove x==y'
  ].join('\n');
  const r = check(source);
  assert.ok(r.ok,JSON.stringify(r.issue));
  assert.ok(replay(source,r.certificate).ok);
  assert.equal(r.stats.conditions,3);
  assert.equal(r.stats.scans,4);
  const scans = r.rows.filter(q => q.scan).map(q => q.scan);
  assert.equal(scans.length,4);
  assert.deepEqual(scans.map(q => q.branches[0].outcome),['no','yes','distinct','equal']);
  for (const scan of scans) {
    assert.deepEqual(scan.tests,[]);
    assert.equal(scan.branches.length,1);
    assert.deepEqual(scan.branches[0].values,[]);
  }
  assert.equal(r.rows.at(-1).kind,'prove');
  const five = compile(['five parameters',free,'krduv','x','x']);
  assert.equal(outcomeAt(five,{k:1,r:2,d:3,u:4,v:5}),same);
});

function rejected(source,code) {
  const r = check(source);
  assert.equal(r.ok,false,source);
  assert.equal(r.issue.code,code,JSON.stringify(r.issue));
  assert.ok(!r.certificate);
  return r;
}

test('SM96 the fixed table is rebuilt on replay and no branch or following judgment can be omitted', () => {
  const text = [
    cycle,
    statement('kr','source(a,k)','target(a,r)','classifyArrow'),
    statement('kr','compose(identity(a,k),identity(a,k),axis=r)','a','classify'),
    'prove a==a'
  ].join('\n');
  const r = check(text);
  assert.ok(r.ok,JSON.stringify(r.issue));
  assert.ok(replay(text,r.certificate).ok);
  const entries = r.certificate.answers;
  assert.deepEqual(entries.slice(0,2).map(e => e.kind),['scan','scan']);
  assert.ok(entries[0].partition.tests.some(t => t.op === 'mod'));
  const failure = entries[1].partition.branches.findIndex(b => b.outcome === 'unformed');
  assert.ok(failure >= 0);
  for (const change of [
    c => { c.answers.splice(0,1); },
    c => { c.answers[0] = {kind:'scan'}; },
    c => { c.answers[0].partition.kind = 'classify'; },
    c => { c.answers[0].partition.params.reverse(); },
    c => { c.answers[0].partition.states++; },
    c => { c.answers[0].partition.tests.find(t => t.op === 'mod').mod++; },
    c => { c.answers[0].partition.tests[0].expr[0]++; },
    c => { c.answers[0].partition.branches[0].values[0]++; },
    c => { c.answers[0].partition.branches[0].example[0] = '0'; },
    c => { c.answers[0].partition.branches.find(b => b.outcome === 'no').outcome = 'yes'; },
    c => { c.answers[1].partition.branches.splice(failure,1); },
    c => { c.answers[1].partition.branches[failure].outcome = 'distinct'; },
    c => { c.answers[1].partition.branches[failure].axis = 'k'; },
    c => { c.answers[1].partition.branches.push(c.answers[1].partition.branches[0]); },
    c => { c.answers.push(c.answers[0]); },
    c => { c.answers.pop(); },
    c => { c.source = text.replace('target(a,r)','source(a,r)'); },
    c => { c.source = text.replace('prove a==a','prove a==b'); },
    c => { c.source = text.replace('\nprove a==a',''); }
  ]) {
    const c = structuredClone(r.certificate);
    change(c);
    const wrong = replay(c.source,c);
    assert.equal(wrong.ok,false,String(change));
    assert.equal(wrong.issue.code,'certificate',JSON.stringify(wrong.issue));
  }
  const withoutTail = text.replace('\nprove a==a','');
  const standalone = elaborate(withoutTail,() => assert.fail('a scan asked the ordinary solver for evidence'));
  assert.ok(standalone.ok,JSON.stringify(standalone.issue));
  assert.deepEqual(standalone.certificate.answers,entries.slice(0,2));
  assert.ok(replay(withoutTail,standalone.certificate).ok);
});

test('SM96 scan checks both trees and forbids missing context, collisions, nested blocks and extra rows', () => {
  const pre = free+'\n', query = statement('kr','source(x,k)','source(x,r)','classify');
  const simple = statement('k','x','x','classify');
  rejected(simple,'scan');
  rejected(pre+statement('','x','x','classify'),'scan');
  rejected(pre+statement('kk','x','x','classify'),'scan');
  rejected(pre+statement('kx','x','x','classify'),'scan');
  rejected(pre+'let a=identity(x)\n'+statement('ka','x','x','classify'),'scan');
  rejected(pre+statement(['axis'],'x','x','classify'),'scan');
  rejected(pre+statement('k','compose(x,x,axis=k)','missing','classify'),'scan');
  rejected(pre+statement('k','missing','compose(x,x,axis=k)','classifyArrow'),'scan');
  rejected(pre+query.replace('k,r','k'),'syntax');
  rejected(pre+'scan(k) {\n}','presentation');
  rejected(pre+simple.replace('\n}','\nclassifyArrow(x,x)\n}'),'presentation');
  rejected(pre+simple.replace('classify(x,x)','let y=x'),'syntax');
  rejected(pre+simple.replace('classify(x,x)','prove x==x'),'syntax');
  rejected('theorem T(x) {\n'+query+'\nshow x==x\n}','syntax');
  rejected(pre+simple.slice(0,-1),'syntax');
  rejected(pre+query+'\nprove x==identity(x)','distinct');
});

test('SM96 reader width, number of reachable answer vectors and arrow table size have distinct limits', () => {
  rejected(free+'\n'+statement('krduvw','x','x','classify'),'limit');
  // Two independent residues have 17*17 attainable answer vectors.
  const periodic = free+'\nassume source(x,17)==x\n'+statement('kr','source(x,k)','source(x,r)','classify');
  const many = rejected(periodic,'limit');
  assert.match(many.issue.message,/分区/);
  const names = Array.from({length:181},(_,i) => 'q'+i).join(',');
  const large = rejected('let '+names+'=cells()\n'+statement('k','q0','q1','classifyArrow'),'limit');
  assert.match(large.issue.message,/分解表/);
});

test('SM96 formatting round-trips multiline affine queries and following statements', () => {
  const source = [
    ring, 'scan(k,r) {', 'classify(', 'identity(a,k+k+1),', 'source(a,r+r+2))', '}',
    'scan(k,r) {', 'classifyArrow(compose(a,a,axis=k),', 'compose(a,a,axis=r))', '}',
    'prove a==a'
  ].join('\r\n');
  const output = formatSource(source);
  assert.equal(formatSource(output),output);
  assert.match(output,/scan\(k, r\) \{/);
  assert.match(output,/classify\(identity\(a, k\+k\+1\), source\(a, r\+r\+(?:2|1\+1)\)\)/);
  assert.match(output,/classifyArrow\(compose\(a, a, axis=k\), compose\(a, a, axis=r\)\)/);
  const run = text => {
    const r = check(text);
    assert.ok(r.ok,JSON.stringify(r.issue));
    assert.ok(replay(text,r.certificate).ok);
    assert.equal(r.rows.at(-1).kind,'prove');
    return r.rows.filter(q => q.scan).map(q => q.scan);
  };
  assert.deepEqual(run(output),run(source));
});

test('SM96 every input track affects the result, including named parameters and old witness aliases', () => {
  const order = compile(['five offsets',free,'krduv','source(x,k+r+d)','source(x,u+v+2)']);
  const period = compile(['five residues',cycle,'krduv','source(a,k+r+d)','target(a,u+v)']);
  for (const p of points('krduv',[1,2,5])) {
    const diff = p.k+p.r+p.d-p.u-p.v;
    assert.equal(outcomeAt(order,p),diff === 2 ? same : apart);
    assert.equal(outcomeAt(period,p),diff%3 === 0 ? directed : apart);
  }
  const named = compile(['full names',free,['longGap','shortGap'],'source(x,longGap)','source(x,shortGap+2)']);
  assert.equal(outcomeAt(named,{longGap:5,shortGap:3}),same);
  assert.equal(outcomeAt(named,{longGap:3,shortGap:5}),apart);
  const previous = line+'\nlet h=findArrow(x,z)';
  const start = compile(['old composite alias',previous,'k','source(h,k)','source(a,k)']);
  const finish = compile(['old composite alias',previous,'k','target(h,k)','target(b,k)']);
  for (const k of [1n,2n,500n,1n<<140n]) {
    assert.equal(outcomeAt(start,{k}),same);
    assert.equal(outcomeAt(finish,{k}),same);
  }
});

