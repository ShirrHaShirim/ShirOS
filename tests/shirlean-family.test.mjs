import test from 'node:test';
import assert from 'node:assert/strict';
import {check, replay, formatSource, LIMITS} from '../src/shiros/apps/web/shirlean/index.mjs';

const clone = x => JSON.parse(JSON.stringify(x));

function accepted(source) {
  const out = check(source);
  assert.equal(out.ok, true, JSON.stringify(out.issue) + '\n' + source);
  const again = replay(source, clone(out.certificate));
  assert.equal(again.ok, true, JSON.stringify(again.issue));
  assert.deepEqual(again.basis, out.basis);
  return out;
}

function rejected(source, code, line) {
  const out = check(source);
  assert.equal(out.ok, false, source);
  assert.equal(out.issue.code, code, JSON.stringify(out.issue) + '\n' + source);
  if (line !== undefined) assert.equal(out.issue.line, line);
  return out;
}

function badReplay(source, certificate, code = 'certificate') {
  const out = replay(source, certificate);
  assert.equal(out.ok, false);
  assert.equal(out.issue.code, code, JSON.stringify(out.issue));
}

const arrows = `let A, B, C = cells()
let f = arrow(A, B)
let g = arrow(B, C)`;

const lift = `family LiftAt(y, x) along(k, r) {
    assume source(y, k) == target(x, k)
    let a = compose(identity(y, r), identity(x, r), axis=k+r)
    let b = identity(compose(y, x, axis=k), r)
    separate(a, b)
    show parallel(a, b, axis=r)
}`;

test('SM84 along · stretch the guard, lifts, composition and final parallelism independently', () => {
  const src = [lift, arrows, 'let x = identity(f)', 'let y = identity(g)',
    'apply LiftAt(y=y, x=x, k=2, r=3)'].join('\n');
  const out = accepted(src);
  assert.equal(out.stats.families, 1);
  const info = out.basis.find(b => b.kind === 'family');
  assert.deepEqual(info.ruler, {steps:['k','r'], axes:['k','r'], levels:[['y',1],['x',1]]});
  assert.deepEqual(info.conditions.map(c => c.text), ['source(y, k) == target(x, k)']);
  assert.deepEqual(info.aliases.map(c => c.text), [
    'let a = compose(identity(y, r), identity(x, r), axis=k+r)',
    'let b = identity(compose(y, x, axis=k), r)'
  ]);
  assert.equal(info.result, 'parallel(a, b, axis=r)');
  assert.equal(info.separations, 1);
  const last = out.rows.at(-1);
  assert.equal(last.kind, 'apply');
  assert.equal(last.note, 'parallel(compose(identity(g, 4), identity(f, 4), axis=5), identity(compose(identity(g), identity(f), axis=2), 3), axis=3)');
  // The two arrows meet only at the specified depth.
  rejected(src.replace('k=2, r=3', 'k=1, r=3'), 'distinct', last.line);
  rejected(src.replace('y=y, x=x', 'y=x, x=y'), 'distinct', last.line);
  rejected(src.replace('    assume source(y, k) == target(x, k)\n', ''), 'unformed');
});

test('SM84 along · equality proof terms recover the actual shallow face for unequal gaps', () => {
  const shallow = `family Shallow(y, x) along(k, r) {
    assume source(y, k+r) == target(x, k+r)
    show source(compose(y, x, axis=k+r), r) == compose(source(y, r), source(x, r), axis=k)
}`;
  for (const [k, r] of [[1,1],[1,4],[4,1],[2,5],[5,2]]) {
    const src = [shallow, arrows,
      'let x = identity(f, ' + (k+r-1) + ')',
      'let y = identity(g, ' + (k+r-1) + ')',
      'have p = Shallow(r=' + r + ', y=y, k=' + k + ', x=x)',
      'prove source(compose(y, x, axis=' + (k+r) + '), ' + r + ') == ' +
        'compose(source(y, ' + r + '), source(x, ' + r + '), axis=' + k + ') by p'
    ].join('\n');
    const out = accepted(src);
    assert.ok(out.rows.at(-1).checks.some(c => c.explicit));
    rejected(src.replace(' by p', ' by symm(p)'), 'proof');
  }
});

test('SM84 along · repeated gap names share one value and a fixed unit stays one', () => {
  const src = `family Layers(x) along(k,k,1,h) {
    let u = identity(x,k+k)
    let v = identity(u,h+1)
    show source(v,1+h) == u
}
let z = cell()
have proof = Layers(h=2,x=z,k=3)
prove source(identity(z,9),3) == identity(z,6) by proof`;
  const out = accepted(src);
  assert.deepEqual(out.basis[0].ruler,
    {steps:['k','k',1,'h'], axes:['k','h'], levels:[['x',0]]});
  const printed = formatSource(src);
  assert.equal(formatSource(printed), printed);
  assert.match(printed, /along\(k, k, 1, h\)/);
  assert.deepEqual(accepted(printed).basis, out.basis);
  rejected(src.replace('identity(x,k+k)', 'identity(x,2)'), 'family');
  rejected(src.replace('1+h', 'k+1'), 'family');
  rejected(src.replace('h=2,x=z,k=3', 'h=2,x=z,k=3,k=3'), 'family');
});

test('SM84 along · independent parts of the same ruler may have different translations', () => {
  const src = `family Places(a, b, c, d) along(k, h, 1, k) {
    assume b == identity(a, h)
    assume d == identity(c, k)
    check source(c)
    prove source(b, h) == a
    show source(d, k) == c
}
let u = cell()
apply Places(k=2, h=3, a=u, b=identity(u, 3), c=identity(u), d=identity(u, 3))`;
  const out = accepted(src);
  assert.deepEqual(out.basis[0].ruler.levels, [['a',1],['b',2],['c',3],['d',4]]);
  rejected(src.replace('check source(c)', 'assume c == a\n    check source(c)'), 'family');
});

test('SM84 along · a unit proof cannot certify a span that starts in the wrong place', () => {
  const src = `family Drop(x) along(k, h) {
    let v = identity(x, k+h)
    show source(v, h) == identity(x, k)
}`;
  const {certificate} = accepted(src);
  const wrong = src.replace('source(v, h) == identity(x, k)', 'source(v, k) == identity(x, h)');
  rejected(wrong, 'family');
  badReplay(wrong, certificate);
  // Even a certificate relabelled with the new text has the same erased equation.
  // Replay must solve the level constraints again.
  badReplay(wrong, {...certificate, source:wrong}, 'family');
  rejected(lift.replace('axis=r)', 'axis=k)'), 'family');
  rejected(src.replace('let v = identity(x, k+h)', 'assume source(x, h) == x\n    let v = identity(x, k+h)'), 'family');
});

test('SM84 along · unused hypotheses are recorded and checked on both apply and have', () => {
  const src = `family Keep(x, y) along(k) {
    assume source(x, k) == target(y, k)
    let z = source(x, k)
    show source(identity(z, k), k) == z
}
let a, b = cells()
let u = identity(a, 3)
let v = identity(b, 3)`;
  const out = accepted(src);
  assert.deepEqual(out.basis[0].conditions, [{line:2,text:'source(x, k) == target(y, k)'}]);
  for (const command of ['apply Keep(x=u, y=v, k=3)', 'have p = Keep(x=u, y=v, k=3)']) {
    const bad = rejected(src + '\n' + command, 'distinct', 9);
    assert.equal(bad.rows.at(-1).checks[0].equal, false);
    accepted(src + '\nassume a == b\n' + command);
  }
});

test('SM84 along · reverse uses crossed faces and parallel checks both faces', () => {
  const src = `family Opposite(x, y) along(k) {
    assume source(x, k) == target(y, k)
    assume target(x, k) == source(y, k)
    show reverse(x, y, axis=k)
}
let A, B = cells()
let f = arrow(A, B)
let g = arrow(B, A)
apply Opposite(x=identity(f, 2), y=identity(g, 2), k=3)`;
  assert.equal(accepted(src).rows.at(-1).note, 'reverse(identity(f, 2), identity(g, 2), axis=3)');
  rejected(src.replace('show reverse', 'show parallel'), 'distinct', 4);
  rejected(src.replace('    assume target(x, k) == source(y, k)\n', ''), 'distinct', 3);
  rejected(`family OneFace(x, y) along(k) {
    assume source(x, k) == source(y, k)
    show parallel(x, y, axis=k)
}`, 'distinct', 3);
});

test('SM84 along · a generic separation is checked locally and can disappear on substitution', () => {
  const src = `family Pair(x, y) along(k) {
    assume source(x, k) == source(y, k)
    assume target(x, k) == target(y, k)
    separate(x, y)
    show parallel(x, y, axis=k)
}
let a = cell()
apply Pair(k=3, x=a, y=a)`;
  const {certificate, stats} = accepted(src);
  assert.equal(stats.separated, 1);
  assert.ok(certificate.answers.some(row => row.model));
  badReplay(src + '\n', certificate);
  for (const index of [certificate.answers.findIndex(row => row.model), certificate.answers.length - 1]) {
    const changed = clone(certificate);
    changed.answers[index] = {proof:[]};
    badReplay(src, changed);
  }
  const missing = clone(certificate);
  missing.answers.pop();
  badReplay(src, missing);
  const extra = clone(certificate);
  extra.answers.push(extra.answers[0]);
  badReplay(src, extra);
});

test('SM84 along · reject empty or shadowed parameters, undeclared gaps and incomplete applications', () => {
  const src = `family Test(x) along(k) {
    show source(identity(x, k), k) == x
}
let z = cell()`;
  for (const args of ['x=z','x=z, k=0','x=z, k=z','x=z, k=2, k=3','x=2, k=1']) {
    rejected(src + '\napply Test(' + args + ')', 'family');
  }
  for (const args of ['k=2','x=z, x=z, k=2','x=z, k=2, foreign=z']) {
    rejected(src + '\napply Test(' + args + ')', 'presentation');
  }
  rejected(src.replace('along(k)', 'along(1)'), 'family');
  rejected(src.replace('along(k)', 'along()'), 'family');
  rejected(src.replace('Test(x)', 'Test(k)'), 'family');
  rejected(src.replace('show source', 'let k = x\n    show source'), 'family');
  rejected(src.replace('identity(x, k)', 'identity(x, j)'), 'syntax');
  rejected(src.replace('identity(x, k)', 'identity(x, k+0)'), 'syntax');
});

test('SM84 along · a family is independent of outer names and cannot create new cells', () => {
  const program = body => 'let outer = cell()\nfamily Own(x) along(k) {\n' + body + '\n}';
  for (const statement of [
    'check outer', 'let y = cell()', 'let y = arrow(x, x)', 'let y = bridge(x, x)',
    'apply Own(k=1, x=x)', 'let y = Missing(x)'
  ]) {
    rejected(program(statement + '\nshow x == x'), 'family', 3);
  }
  rejected(program('show x == x by refl(x)'), 'family');
  rejected(program('show boundary(identity(x, k), x, x)'), 'family');
  accepted(program('let y = identity(x, k)\nshow compose(y, y, axis=0) == y') +
    '\napply Own(k=3, x=outer)');
});

test('SM84 along · one source span stops at 128, including unused aliases and hidden guard spans', () => {
  assert.equal(LIMITS.axis, 128);
  const use = (body, k) => 'family Cap(x) along(k, k) {\n' + body +
    '\n}\nlet a = cell()\napply Cap(x=a, k=' + k + ')';
  for (const body of [
    'show formed(identity(x, k+k))',
    'show formed(source(x, k+k))',
    'show formed(target(x, k+k))',
    'show source(identity(x, k+k), k+k) == x',
    'show parallel(x, x, axis=k+k)',
    'show formed(compose(identity(identity(x, k), k), identity(identity(x, k), k), axis=k+k))',
    'let unused = identity(x, k+k)\nshow x == x',
    'assume source(x, k+k) == source(x, k+k)\nshow x == x'
  ]) {
    const original = use(body,64), tooWide = use(body,65);
    const {certificate} = accepted(original);
    const result = rejected(tooWide, 'limit');
    assert.match(result.issue.message, /130.*128/);
    badReplay(tooWide, {...certificate, source:tooWide}, 'limit');
  }
  // Two explicitly written unary operations each use a span of only 65.
  accepted(use('show formed(identity(identity(x, k), k))', 65));
  accepted(use('show formed(identity(x, k))', 128));
  rejected(use('show formed(identity(x, k))', 129), 'limit');
});

test('bridge · both faces must agree before either new condition is available', () => {
  const program = `let a, b, c = cells()
let u = arrow(a, b)
let v = arrow(a, c)
let h = bridge(u, v)`;
  const target = rejected(program, 'distinct', 4).rows.at(-1);
  assert.deepEqual(target.checks.map(c => c.equal), [true, false]);
  assert.deepEqual(target.givens, []);
  const source = rejected(program.replace('arrow(a, c)', 'arrow(c, b)'), 'distinct', 4).rows.at(-1);
  assert.deepEqual(source.checks.map(c => c.equal), [false]);
  assert.deepEqual(source.givens, []);
  const relaxed = accepted(program.replace('bridge(u, v)', 'arrow(u, v)') + '\nprove b == c');
  assert.equal(relaxed.stats.bridges ?? 0, 0);
  rejected('let a, b = cells()\nlet h = bridge(compose(a, b), a)', 'unformed', 2);
  rejected('let a = cell()\nlet h = bridge(h, a)', 'presentation', 2);
  rejected('let a = cell()\nlet a = bridge(a, a)', 'presentation', 2);
});

test('bridge · fresh comparison preserves separated endpoints and both old-face proofs replay', () => {
  const src = `let z = cell()
let x = identity(z)
let y = compose(x, x)
separate(x, y)
let h = bridge(x, y)
prove boundary(h, x, y)
separate(x, y)`;
  const out = accepted(src);
  assert.equal(out.stats.bridges, 1);
  assert.equal(out.stats.separated, 2);
  const row = out.rows.find(r => r.kind === 'bridge');
  assert.equal(row.freshComparison, true);
  assert.deepEqual(row.checks.map(q => q.equal), [true, true]);
  assert.deepEqual(row.givens, ['source(h) == identity(z)', 'target(h) == compose(identity(z), identity(z))']);
  const offset = out.rows.slice(0, out.rows.indexOf(row)).reduce((n,r) => n+r.checks.length, 0);
  for (const i of [offset, offset+1]) {
    const damaged = clone(out.certificate);
    assert.ok(damaged.answers[i].proof);
    damaged.answers[i] = {proof:[]};
    badReplay(src, damaged);
  }
  assert.equal(accepted(formatSource(src)).stats.bridges, 1);
});

test('bridge · a second-axis comparison needs the side arrow before its top', () => {
  const base = `let z = cell()
let E = identity(z, 2)
let D = compose(E, E, axis=2)
let u = compose(D, E, axis=2)
let v = compose(E, D, axis=2)
prove parallel(u, v, axis=2)
separate(source(u), source(v))`;
  rejected(base + '\nlet bad = bridge(u, v)', 'distinct', 8);
  const src = base + `
let side = bridge(source(u), source(v))
let top = bridge(compose(side, u), compose(v, side))
cylinder(u, v, [top, side, side], axis=2)
separate(source(u), source(v))`;
  const out = accepted(src);
  assert.equal(out.stats.bridges, 2);
  assert.equal(out.stats.separated, 2);
  rejected(src.replace('[top, side, side]', '[side, top, side]'), 'distinct', 10);
  rejected(src.replace('compose(side, u)', 'compose(u, side)'), 'unformed', 9);
});

test('SM84 along · the one-step instance furnishes the side of the taller comparison', () => {
  const base = lift + `
let z = cell()
let x = identity(z, 2)
let w = compose(x, x, axis=2)
apply LiftAt(y=x, x=x, k=2, r=1)
let p = compose(identity(x), identity(x), axis=3)
let q = identity(w)
let h = bridge(p, q)
prove boundary(h, p, q)
apply LiftAt(y=x, x=x, k=2, r=2)
let high = compose(identity(x, 2), identity(x, 2), axis=4)
let other = identity(w, 2)`;
  rejected(base + '\nlet bad = bridge(high, other)', 'distinct');
  const src = base + `
let top = bridge(compose(h, high), compose(other, h))
cylinder(high, other, [top, h, h], axis=2)`;
  const out = accepted(src);
  assert.equal(out.stats.families, 1);
  assert.equal(out.stats.bridges, 2);
  assert.equal(out.rows.at(-1).kind, 'cylinder');
  assert.deepEqual(accepted(formatSource(src)).basis, out.basis);
});
