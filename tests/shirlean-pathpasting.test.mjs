import test from 'node:test';
import assert from 'node:assert/strict';
import { pathPasting, replayPath } from '../src/shiros/apps/web/shirlean/path-pasting.mjs';

const ids = n => Array.from({ length: n }, (_, i) => i);
const alternating = n => ids(n + 1).map(i => i % 2);
const loops = n => Array(n + 1).fill(0);
function formed(vertices, word) {
  return word.length > 0 && word.slice(1).every((x, i) => vertices[word[i] + 1] === vertices[x]);
}
function swap(word, a, b, c) {
  return word.map((x, i) => i < a || i >= c ? x :
    i < a + c - b ? word[i + b - a] : word[i - (c - b)]);
}
function verify(r) {
  const { vertices, labels, steps, targetLabels } = r;
  assert.ok(r.formed && r.reachable);
  assert.equal(r.reason, null);
  assert.ok(steps.length >= r.lowerBound && steps.length <= r.bound);
  assert.ok(r.bound <= Math.max(0, labels.length - 3));
  assert.equal(steps.length, r.forwardCount + r.backwardCount);
  assert.ok(r.rows.every(row => row.adjustedSign === 1));
  assert.equal(r.basicBound, r.rows.reduce((s, row) => s + Math.max(0, row.mismatch - 1), 0));
  assert.equal(r.lowerBound, r.rows.reduce((s, row) => s + Math.ceil(row.mismatch / 3), 0));
  assert.equal(r.bound, Math.max(0, r.basicBound - 1));
  const n = labels.length, assignment = r.initialTarget.slice();
  for (const [x, y] of r.flips) {
    assert.equal(labels[x], labels[y]);
    assert.ok(x > 0 && x < n - 1 && y > 0 && y < n - 1);
    const a = assignment.indexOf(x), b = assignment.indexOf(y);
    [assignment[a], assignment[b]] = [y, x];
  }
  let word = ids(n);
  for (let i = 0; i < steps.length; i++) {
    if (i === r.forwardCount) assert.deepEqual(word, r.meet);
    const [a, b, c] = steps[i];
    assert.ok(0 < a && a < b && b < c && c < n);
    const seams = [vertices[word[0]], ...word.map(j => vertices[j + 1])];
    assert.equal(seams[a], seams[b]);
    assert.equal(seams[b], seams[c]);
    word = swap(word, a, b, c);
    assert.ok(formed(vertices, word));
  }
  if (!r.backwardCount) assert.deepEqual(word, r.meet);
  assert.deepEqual(assignment, r.adjustedTarget);
  assert.deepEqual(word, r.final);
  assert.deepEqual(word, assignment);
  assert.equal(word[0], 0);
  assert.equal(word.at(-1), n - 1);
  assert.deepEqual(word.map(x => labels[x]), targetLabels);
  assert.deepEqual([vertices[word[0]], ...word.map(x => vertices[x + 1])], r.targetVertices);
  assert.deepEqual(replayPath(vertices, labels, r.target, steps), word);
}

test('双端推进，反向步骤换回实际切口', () => {
  const v = alternating(7), x = ids(7), target = [0, 5, 4, 3, 2, 1, 6];
  const r = pathPasting(v, x, target);
  assert.deepEqual(r.steps, [[1, 3, 5], [2, 4, 6], [1, 3, 5]]);
  assert.deepEqual([r.forwardCount, r.backwardCount, r.doubleSteps], [2, 1, 1]);
  verify(r);
  assert.deepEqual(replayPath(v, x, target, [[1, 3, 5], [1, 3, 5], ...r.steps]), target);
  const z = pathPasting(loops(8), ids(8), [0, 3, 4, 5, 6, 1, 2, 7]);
  verify(z);
  assert.deepEqual(replayPath(loops(8), ids(8), z.target, [[1, 3, 7]]), z.target);
  assert.deepEqual(replayPath(loops(8), ids(8), ids(8), [[1, 3, 7], [1, 5, 7]]), ids(8));
});

test('初始配对固定首末，内部同名能沿生成树调号', () => {
  const v = alternating(7), names = [0, 1, 2, 3, 4, 1, 6];
  const goal = { vertices: v, labels: [0, 3, 2, 1, 4, 1, 6] };
  const r = pathPasting(v, names, goal);
  assert.deepEqual(r.flips, [[1, 5]]);
  assert.deepEqual(r.initialTarget, [0, 3, 2, 1, 4, 5, 6]);
  assert.deepEqual(r.final, [0, 3, 2, 5, 4, 1, 6]);
  assert.deepEqual(r.steps, [[1, 3, 5], [2, 4, 6]]);
  verify(r);
  assert.deepEqual(replayPath(v, names, goal, r.steps), r.final);
  const chain = pathPasting(ids(10).map(i => i % 3), [0, 1, 2, 3, 1, 2, 6, 7, 8],
    [0, 1, 2, 6, 4, 5, 3, 7, 8]);
  assert.deepEqual(chain.flips, [[2, 5], [1, 4]]);
  assert.deepEqual(chain.steps, [[1, 4, 7]]);
  verify(chain);
  const same = pathPasting(loops(5), [9, 2, 9, 4, 9], [2, 1, 4, 3, 0]);
  assert.deepEqual(same.initialTarget, ids(5));
  assert.deepEqual(same.steps, []);
  verify(same);
});

test('重名只涉及端格或同顶点的自环，不能改另一顶点的符号', () => {
  for (const names of [[0, 1, 2, 3, 4], [0, 1, 0, 3, 4], [0, 1, 4, 3, 4]]) {
    const r = pathPasting(alternating(5), names, [0, 3, 2, 1, 4]);
    assert.equal(r.reachable, false);
    assert.equal(r.reason.code, 'parity');
    assert.deepEqual(r.components.map(o => o.sign), [-1, -1]);
  }
  const self = pathPasting([0, 1, 1, 1, 0, 1, 0, 1], [0, 1, 1, 3, 4, 5, 6], [0, 1, 2, 5, 4, 3, 6]);
  assert.equal(self.reason.code, 'parity');
  assert.deepEqual(self.reason.vertices, [1]);
  assert.deepEqual(self.components, [{ vertices: [1], sign: -1 }, { vertices: [0], sign: -1 }]);
  const parallel = pathPasting([2, 3, 2, 3, 2, 3], ids(5), [0, 3, 2, 1, 4]);
  assert.equal(parallel.reachable, false);
  assert.equal(parallel.flips.length, 0);
});

test('空路、短路、首末名字、异名同端和内部重数分别处理', () => {
  for (const v of [[], [9]]) {
    const r = pathPasting(v, [], []);
    assert.deepEqual([r.formed, r.reachable, r.firstBad.code], [false, null, 'empty']);
    assert.throws(() => replayPath(v, [], [], []), { code: 'empty' });
  }
  verify(pathPasting([2, 3], [17], [0]));
  verify(pathPasting([2, 3, 4], [17, 22], [0, 1]));
  verify(pathPasting(loops(2), [7, 7], [1, 0]));
  for (const [goal, code] of [[[6], 'length'], [[0, 1, 2, 3], 'length'], [[8, 1, 2], 'first'],
    [[0, 1, 8], 'last'], [[0, 8, 2], 'count']]) {
    const other = { vertices: loops(goal.length), labels: goal };
    const r = pathPasting(loops(3), ids(3), other);
    assert.deepEqual([r.formed, r.reachable, r.reason.code], [true, false, code]);
    assert.throws(() => replayPath(loops(3), ids(3), other, []), { code: 'certificate' });
  }
  const bad = pathPasting([0, 1, 2, 0], ids(3), [0, 2, 1]);
  assert.equal(bad.firstBad.index, 1);
  assert.equal(bad.firstBad.code, 'seam');
  assert.throws(() => replayPath([0, 1, 2, 0], ids(3), [0, 2, 1], []), { code: 'seam' });
  assert.equal(pathPasting([0, 1, 2], [8, 8], [0, 1]).firstBad.code, 'labels');
  assert.equal(pathPasting([0, 1], [8], { vertices: [0, 2], labels: [8] }).firstBad.code, 'labels');
});

// 不使用局部符号。先枚举四个非空部分，交换中间两段后只验相邻箭的源靶。
function orbit(vertices) {
  const n = vertices.length - 1, queue = [ids(n)], seen = new Set([ids(n).join(',')]);
  for (const word of queue) for (let a = 1; a < n - 2; a++) for (let b = a + 1; b < n - 1; b++)
    for (let c = b + 1; c < n; c++) {
      const w = swap(word, a, b, c), key = w.join(',');
      if (formed(vertices, w) && !seen.has(key)) {
        seen.add(key);
        queue.push(w);
      }
    }
  return queue;
}

function* partitions(n, row = [], next = 0) {
  if (row.length === n) { yield row; return; }
  for (let i = 0; i <= next; i++) yield* partitions(n, [...row, i], Math.max(i + 1, next));
}
function* labelings(v, names = []) {
  const i = names.length;
  if (i === v.length - 1) { yield names; return; }
  for (const j of new Set(names)) if (v[i] === v[j] && v[i + 1] === v[j + 1])
    yield* labelings(v, [...names, j]);
  yield* labelings(v, [...names, i]);
}
function* orders(left, prefix = []) {
  if (!left.length) { yield prefix; return; }
  for (const x of left) yield* orders(left.filter(y => y !== x), [...prefix, x]);
}

test('按实际方格遍历连通分支，逐题比较不同顶点、重边及端格重用', t => {
  let paths = 0, trials = 0, yes = 0, no = 0, moved = 0;
  for (let n = 2; n <= 8; n++) {
    const goals = [...orders(ids(n).slice(1, -1))].map(w => [0, ...w, n - 1]);
    // 六支以内连首末顶点一起枚举，七八支枚举所有内部接点划分。
    const external = n > 6;
    for (const row of partitions(external ? n - 1 : n + 1)) {
      const vertices = external ? [n, ...row, n] : row;
      const targets = goals.filter(w => formed(vertices, w)), reached = orbit(vertices);
      for (const labels of labelings(vertices)) {
        paths++;
        const named = word => word.map(i => labels[i]).join(',');
        const truth = new Set(reached.map(named)), done = new Set();
        for (const goal of targets) {
          const key = named(goal);
          if (done.has(key)) continue;
          done.add(key);
          trials++;
          const r = pathPasting(vertices, labels, goal);
          assert.equal(r.reachable, truth.has(key));
          if (r.reachable) {
            yes++;
            moved += r.steps.length;
            verify(r);
          } else {
            no++;
            assert.equal(r.reason.code, 'parity');
          }
        }
      }
    }
  }
  t.diagnostic(JSON.stringify({ paths, trials, yes, no, moved }));
  assert.deepEqual([paths, trials, yes, no], [5565, 52447, 49277, 3170]);
});

test('输入、证书与规模限制，含不同长度闭环的反向回放', () => {
  const n = 256, goal = [0, ...ids(n).slice(1, -1).reverse(), n - 1];
  verify(pathPasting(loops(n), ids(n), goal));
  for (const steps of [[[0, 2, 3]], [[1, 2, 4]], [[1, 2, 2]], [[true, 2, 3]], [[1, 2.5, 3]],
    [[1, 2]], [[1, 2, 3, 4]], null, new Array(1)])
    assert.throws(() => replayPath(loops(4), ids(4), ids(4), steps), { code: 'certificate' });
  assert.throws(() => replayPath(alternating(5), ids(5), ids(5), [[1, 2, 3]]), { code: 'seam' });
  assert.throws(() => replayPath(loops(4), ids(4), ids(4), [[1, 2, 3]]), { code: 'certificate' });
  assert.throws(() => replayPath(loops(4), ids(4), ids(4), new Array(12001)), { code: 'limit' });
  for (const goal of [[0, 1, 2, 2], [0, 2], [0, 1, 2, 4], [0, 1, 2, -1], null])
    assert.throws(() => pathPasting(loops(4), ids(4), goal), { code: 'input' });
  for (const bad of [[0, 1.1], [0, false], [0, 2 ** 53], [0, '1'], Array(2)])
    assert.throws(() => pathPasting(loops(2), bad, [0, 1]), { code: 'input' });
  assert.throws(() => pathPasting([0, 1], [1, 2], [0, 1]), { code: 'input' });
  assert.throws(() => pathPasting(loops(257), ids(257), ids(257)), { code: 'limit' });
});

test('较长重边路先随机作合法交换，再以双端算法另求证书', t => {
  let seed = 0x1256;
  function next(n) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * n);
  }
  let flips = 0, doubles = 0, moves = 0;
  for (let trial = 0; trial < 350; trial++) {
    const n = 24 + next(233), k = 1 + next(8), v = ids(n + 1).map(() => next(k));
    const names = new Map(), labels = ids(n).map(j => {
      const pair = v[j] * k + v[j + 1];
      if (!names.has(pair) || !next(3)) names.set(pair, j);
      return names.get(pair);
    });
    let goal = ids(n);
    for (let j = 0; j < 12; j++) {
      const x = next(k), cuts = [];
      for (let i = 1; i < n; i++) if (v[goal[i]] === x) cuts.push(i);
      if (cuts.length < 3) continue;
      const triple = ids(3).map(() => cuts.splice(next(cuts.length), 1)[0]).sort((a, b) => a - b);
      goal = swap(goal, ...triple);
    }
    const r = pathPasting(v, labels, goal);
    verify(r);
    flips += r.flips.length;
    doubles += r.doubleSteps;
    moves += r.steps.length;
  }
  t.diagnostic(JSON.stringify({ flips, doubles, moves }));
  assert.ok(flips && doubles && moves);
});
