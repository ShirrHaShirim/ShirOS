import test from 'node:test';
import assert from 'node:assert/strict';
import { axisTable } from '../src/shiros/apps/web/shirlean/AxisTable.mjs';
import { axisStep } from '../src/shiros/apps/web/shirlean/axis-rules.mjs';
import { alignFace, replayFace } from '../src/shiros/apps/web/shirlean/axis-alignment.mjs';

const E = d => d ? ['I', E(d - 1)] : 'z';
const comb = (a, n) => n === 1 ? a : [1, a, comb(a, n - 1)];
const e = E(1), f = E(2), g = E(3);
const A = [1, e, [1, e, e]], B = [1, [1, e, e], e];
const LA = [2, f, [2, f, f]], LB = [2, [2, f, f], f];
const D = [1, f, f], P = [2, f, [1, f, D]], Q = [2, D, D];
const key = JSON.stringify;

function lift(t, lengths) {
  let pos = 0;
  function raise(x) {
    if (x === 'z' || x[0] === 'I') return comb(['I', x], lengths[pos++]);
    return [x[0] + 1, raise(x[1]), raise(x[2])];
  }
  const out = raise(t);
  assert.equal(pos, lengths.length);
  return out;
}

// 逐次做一重投影，独立检查整树所有接缝。
function face(t) {
  if (t[0] === 'I') return t[1];
  if (t[0] === 1) return face(t[1]);
  return [t[0] - 1, face(t[1]), face(t[2])];
}
function project(t, k) {
  while (k--) t = face(t);
  return t;
}
function valid(t, d) {
  if (t === 'z' || t[0] === 'I') return key(t) === key(E(d));
  const [i, a, b] = t;
  return i >= 1 && i <= d && valid(a, d) && valid(b, d) && key(project(a, i)) === key(project(b, i));
}
function verify(t, d, k, w, mode) {
  const original = key([t, w]);
  const result = alignFace(t, k, w, mode);
  assert.equal(key([t, w]), original);
  let p = t;
  for (const step of result.steps) {
    const move = axisStep(p, step, mode);
    if (step[1] === 'shift' || step[1] === 'unshift') {
      const [, a, b] = move.before, left = step[1] === 'shift';
      const [i, u, v] = left ? a : b;
      assert.deepEqual(project(u, i), project(v, i));
      assert.deepEqual(project(u, i), project(left ? b : a, i));
    }
    p = move.tree;
    assert.ok(valid(p, d), '单独执行局部一步后整树须形成');
  }
  assert.deepEqual(p, result.tree);
  assert.deepEqual(project(p, k), w);
  assert.deepEqual(replayFace(t, k, w, mode, JSON.parse(key(result.steps))), p);
  return result;
}

test('S48.6 逐列提起底树的逆结合，第一重面和第二重面都可预先指定', () => {
  const t = lift(A, [2, 3, 1]);
  const top = lift(t, [2, 1, 2, 1, 3, 1]);
  for (const mode of ['M', 'N']) {
    const once = verify(t, 2, 1, B, mode);
    assert.deepEqual(once.steps, [['', 'back']]);
    assert.deepEqual(once.tree, lift(B, [2, 3, 1]));
    const twice = verify(top, 3, 2, B, mode);
    assert.deepEqual(twice.tree, lift(once.tree, [2, 1, 2, 1, 3, 1]));
    assert.deepEqual(verify(top, 3, 3, 'z', mode).steps, []);
    assert.deepEqual(verify('z', 0, 0, 'z', mode).steps, []);
  }
  assert.deepEqual(alignFace(t, 1, B), alignFace(t, 1, B, 'M'));
});

test('S48.15 只在 N 中许可移根，两个方向都逐字核对三支', () => {
  assert.throws(() => alignFace(P, 0, Q), { code: 'class' });
  assert.deepEqual(verify(P, 2, 0, Q, 'N').steps, [['', 'unshift']]);
  assert.deepEqual(verify(Q, 2, 0, P, 'N').steps, [['', 'shift']]);
  assert.throws(() => replayFace(P, 0, Q, 'M', [['', 'unshift']]), { code: 'certificate' });
  const a = [3, [1, g, g], [2, [1, g, g], g]], b = [3, g, [2, g, comb(g, 3)]];
  const result = verify(a, 3, 0, b, 'N');
  assert.ok(result.steps.some(([, r]) => r === 'unshift'));
  verify(b, 3, 0, a, 'N');
});

test('先按实际底树配列，避免单改左支时破坏根部接缝', () => {
  const t = [1, LA, LA], w = [1, LB, LB];
  const broken = axisStep(t, ['l', 'back'], 'M').tree;
  const state = axisTable(broken, 'z').left;
  assert.ok(!state.raw && state.M && state.N);
  for (const mode of ['M', 'N']) {
    assert.throws(() => replayFace(t, 0, t, mode, [['l', 'back'], ['l', 'assoc']]), { code: 'faces' });
    assert.throws(() => alignFace(broken, 0, t, mode), { code: 'faces' });
    const r = verify(t, 2, 1, B, mode);
    assert.equal(r.steps[0][1], 'square');
    verify(t, 2, 0, w, mode);
  }
});

test('整列搬运和重配，底叶相同的交换仍会搬动上方不同长度的列', () => {
  const base = [2, D, D], a = lift(base, [1, 4, 2, 3]), b = lift(base, [3, 1, 2, 4]);
  assert.ok(verify(a, 3, 0, b, 'M').steps.some(([, r]) => r === 'square'));
  verify(b, 3, 0, a, 'M');
  verify(lift(a, [1, 2, 3, 1, 1, 1, 1, 1, 2, 1]), 4, 1, b, 'M');
  const gap = [3, [1, [2, g, g], [2, g, g]], g];
  const reverse = [3, g, [1, [2, g, g], [2, g, g]]];
  assert.throws(() => replayFace(gap, 0, gap, 'N', [['', 'shift'], ['', 'unshift']]), { code: 'faces' });
  assert.throws(() => replayFace(reverse, 0, reverse, 'N', [['', 'unshift'], ['', 'shift']]), { code: 'faces' });
});

// 所有同高平树按有序二分法枚举，不经过规划器或 AxisTable 生成。
const cache = new Map();
function trees(d, n) {
  const id = d + ',' + n;
  if (cache.has(id)) return cache.get(id);
  const out = n === 1 ? [E(d)] : [];
  for (let k = 1; k <= d; k++) for (let m = 1; m < n; m++) {
    for (const a of trees(d, m)) for (const b of trees(d, n - m)) out.push([k, a, b]);
  }
  cache.set(id, out);
  return out;
}
function reading(x) {
  const paths = [];
  function visit(u, path) {
    if (u === 'z' || u[0] === 'I') { paths.push([...new Set(path)].sort().join(',')); return; }
    visit(u[1], [...path, u[0]]);
    visit(u[2], [...path, u[0]]);
  }
  visit(x, []);
  return paths.sort();
}
function signature(t, d, mode) {
  const rows = [];
  for (let i = 0; i <= d; i++) {
    const row = reading(project(t, i));
    rows.push(mode === 'M' ? row : row.length);
  }
  return key(rows);
}

test('小层穷检每棵原平树及每个可取重面，逐步回验到同类的一份公共目标', t => {
  const targets = { M: new Map(), N: new Map() };
  let total = 0, legal = 0, trials = 0, moving = 0, moves = 0;
  for (let d = 0; d <= 3; d++) for (let n = 1; n <= 6; n++) {
    for (const x of trees(d, n)) {
      total++;
      if (!valid(x, d)) continue;
      legal++;
      for (const mode of ['M', 'N']) for (let k = 0; k <= d; k++) {
        const f = project(x, k), s = signature(f, d - k, mode), tab = targets[mode];
        if (!tab.has(s)) tab.set(s, f);
        const r = verify(x, d, k, tab.get(s), mode);
        trials++;
        moving += Number(r.steps.length > 0);
        moves += r.steps.length;
      }
    }
  }
  t.diagnostic(JSON.stringify({ total, legal, trials, moving, moves }));
  assert.deepEqual({ total, legal, trials, moving }, { total: 13182, legal: 2380, trials: 17828, moving: 8937 });
});

test('六十四叶左梳顺次向右结合，每一步只露出一片叶', () => {
  const left = Array.from({ length: 64 }, () => e).reduce((a, b) => [1, a, b]);
  const right = comb(e, 64);
  for (const mode of ['M', 'N']) {
    const { steps } = verify(left, 1, 0, right, mode);
    assert.equal(steps.length, 62);
    assert.ok(steps.every(([p, rule]) => p === '' && rule === 'assoc'));
  }
});

test('拒绝非平树、异类、非法重数、越界和伪造回放', () => {
  assert.throws(() => alignFace(['I', A], 1, A), { code: 'flat' });
  assert.throws(() => alignFace(E(3), 0, ['I', A]), { code: 'flat' });
  assert.throws(() => alignFace(A, 0, e), { code: 'class' });
  assert.throws(() => alignFace(A, 0, f), { code: 'depth' });
  assert.throws(() => alignFace(A, 0, B, 'X'), { code: 'mode' });
  for (const k of [-1, 2, 0.5, '1', true]) assert.throws(() => alignFace(A, k, B), { code: 'axis' });
  for (const x of [E(13), comb(e, 65), comb(E(4), 43)])
    assert.throws(() => alignFace(x, 0, x), { code: 'limit' });
  for (const steps of [null, [], [['i', 'swap']], [['', 'push']], [['', 'bogus']],
    [['', 'assoc']], [['l', 'swap']], [['', 'swap', 0]], [[0, 'back']]])
    assert.throws(() => replayFace(A, 0, B, 'M', steps), { code: 'certificate' });
  assert.throws(() => replayFace(A, 0, A, 'N', Array(2049).fill(['', 'swap'])), { code: 'limit' });
});
