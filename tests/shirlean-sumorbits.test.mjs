import test from 'node:test';
import assert from 'node:assert/strict';
import { sumOrbits, sumForR, sumForT, checkSumSlots } from '../src/shiros/apps/web/shirlean/sum-orbits.mjs';
import { replayPath } from '../src/shiros/apps/web/shirlean/path-pasting.mjs';

const ids = n => Array.from({ length: n }, (_, i) => i);
const text = JSON.stringify;
const petals = [[0, 1], [1, 0], [2, 0], [0, 2]];
const ring = [[0, 1], [1, 2], [2, 3], [3, 0]];
const six = [[0, 1], [1, 0], [0, 2], [2, 1], [1, 2], [2, 0]];
function power(t, e, n) {
  while (n--) e = t[e];
  return e;
}

function verify(report) {
  const { edges, m, l, T, checks, slots } = report;
  assert.equal(l, m - 1);
  assert.equal(checks.length, edges.length);
  assert.equal(report.raw, checks.every(x => x.raw));
  assert.equal(report.square, checks.every(x => x.square));
  assert.equal(report.count, checks.every(x => x.count));
  for (const row of checks) {
    const e = row.edge, first = row.expansions[0];
    assert.deepEqual(row.slots, slots[e]);
    assert.deepEqual(row.route, slots[e].map(j => power(T, e, j)));
    assert.equal(row.expansions.length, m);
    for (const x of row.expansions) {
      const { word, route, vertices, r } = x;
      const inputs = ids(2 * l + 1).map(j => [j]);
      inputs.splice(r, m, slots[power(T, e, r)].map(h => r + h));
      assert.deepEqual(word, row.slots.flatMap(j => inputs[j]));
      assert.deepEqual(word.slice().sort((a, b) => a - b), ids(2 * l + 1));
      assert.deepEqual(route, word.map(h => power(T, e, h)));
      assert.equal(vertices[0], edges[e][0]);
      assert.equal(vertices.at(-1), edges[e][1]);
      for (let i = 0; i < route.length; i++) assert.deepEqual(vertices.slice(i, i + 2), edges[route[i]]);
      assert.deepEqual(x.target.map(j => first.word[j]), word);
      assert.equal(x.raw, text(first.word) === text(word));
      if (x.square) {
        assert.deepEqual(replayPath(first.vertices, first.word, x.target, x.steps), x.target);
      } else {
        assert.ok(['first', 'last', 'parity'].includes(x.reason.code));
      }
    }
  }
}

test('双瓣五元和给出正文的四行槽序，虽非原字结合却可逐行回放', () => {
  const result = sumForT(petals, 5, [1, 2, 3, 0]);
  assert.deepEqual([result.raw, result.square, result.count], [false, true, true]);
  assert.deepEqual([result.rawCount, result.squareCount, result.writtenCount], [0, 1, '1']);
  assert.deepEqual(result.slots, [[0, 1, 3, 2, 4], [0, 2, 1, 3, 4], [4, 2, 3, 1, 0], [4, 3, 1, 2, 0]]);
  assert.deepEqual(result.details[0].reference, [0, 1, 3, 2]);
  assert.equal(result.reason.code, 'raw');
  verify(result);
  const [a, , b] = result.checks[0].expansions;
  assert.deepEqual(a.word, [0, 1, 3, 2, 4, 5, 7, 6, 8]);
  assert.deepEqual(b.word, [0, 1, 7, 6, 4, 5, 3, 2, 8]);
  // 另验正文给出的两步，允许生成器找到别的路径。
  assert.deepEqual(replayPath(a.vertices, a.word, b.target, [[2, 4, 6], [2, 6, 8]]), b.target);
});

test('有向四边形计数结合可行，所有奇偶起值都留下实际障碍', () => {
  const r = sumForT(ring, 5, [2, 3, 1, 0]);
  assert.deepEqual(r.orbits, [[0, 2, 1, 3]]);
  assert.deepEqual([r.raw, r.square, r.count], [false, false, true]);
  assert.equal(r.reason.code, 'square');
  assert.equal(r.details[0].solutions.length, 0);
  assert.equal(r.details[0].blocked.length, 8);
  assert.ok(r.checks.some(row => row.expansions.some(x => x.reason?.code === 'parity')));
  verify(r);
  const all = sumOrbits(ring, 5);
  assert.deepEqual([all.rawCount, all.squareCount, all.countCount, all.squareTCount], [2, 2, 6, 2]);
  assert.deepEqual(all.successors, [{ R: [1, 2, 3, 0], orbits: [[0, 1, 2, 3]], count: 2 }]);
});

test('两支同点回路可各选方向，槽序与运算数分开计', () => {
  const loops = [[0, 0], [0, 0]], T = [1, 0], r = sumForT(loops, 3, T);
  assert.deepEqual([r.rawCount, r.squareCount], [2, 4]);
  const checks = checkSumSlots(loops, 3, T, [[0, 1, 2], [2, 1, 0]]);
  assert.ok(checks.every(x => !x.raw && x.square && x.count));
  assert.deepEqual(checks[0].expansions[1].word, [0, 3, 2, 1, 4]);
  const freeEnds = checkSumSlots(loops, 3, T, [[1, 0, 2], [0, 1, 2]]);
  assert.ok(freeEnds[0].expansions.some(x => x.reason?.code === 'first'));
  const repeated = sumForT([[0, 1], [1, 0]], 7, T);
  assert.deepEqual(repeated.details[0].signs.map(x => x.count), [6, 6]);
  assert.deepEqual([repeated.squareCount, repeated.writtenCount], [8, '288']);
  verify(repeated);
});

function* choices(options, prefix = []) {
  if (prefix.length === options.length) { yield prefix; return; }
  for (const x of options[prefix.length]) yield* choices(options, [...prefix, x]);
}

test('三点六箭的接续奇偶缺一列，逐一展开 49 个方格运算', () => {
  const T = [1, 2, 3, 4, 5, 0], r = sumForT(six, 7, T), d = r.details[0];
  assert.deepEqual(d.signs.map(x => [x.eta, x.count]), [[[], 1], [[1, 2], 1], [[0, 1], 1]]);
  assert.deepEqual([r.rawCount, r.squareCount, r.writtenCount], [1, 49, '49']);
  const written = new Set();
  for (const { c, choices: possible } of d.solutions) for (const eps of choices(possible)) {
    const slots = eps.map((reverse, i) => {
      const eta = ids(3).filter(v => c.includes(v) !== !!(reverse && six[i].includes(v)));
      const tour = d.signs.find(x => text(x.eta) === text(eta)).tour;
      const cut = tour.indexOf(i);
      const middle = tour.slice(cut + 1).concat(tour.slice(0, cut)).map(x => (x - i + 6) % 6);
      return [reverse ? 6 : 0, ...middle, reverse ? 0 : 6];
    });
    assert.ok(checkSumSlots(six, 7, T, slots).every(row => row.square));
    written.add(text(slots));
  }
  assert.equal(written.size, 49);
  verify(r);
});

test('每条后继轨道独立取向，逆行时取槽置换与实际后继相反', () => {
  const edges = [[0, 1], [1, 0], [2, 3], [3, 4], [4, 2], [5, 5]], R = [1, 0, 3, 4, 2, 5];
  const all = sumOrbits(edges, 7);
  assert.deepEqual([all.rawCount, all.successors.length, all.successors[0].count], [8, 1, 8]);
  const solutions = new Set();
  for (const signs of choices(Array(3).fill([1, -1]))) {
    const result = sumForR(edges, 7, R, signs);
    assert.ok(result.raw);
    verify(result);
    assert.equal(result.T[2], signs[1] === 1 ? 3 : 4);
    for (const row of result.checks) {
      assert.ok(row.route.every((x, i) => !i || x === R[row.route[i - 1]]));
      assert.ok(row.expansions.every(x => x.raw && !x.steps.length));
    }
    solutions.add(text([result.T, result.slots]));
  }
  assert.equal(solutions.size, 8);
  assert.deepEqual(sumForR(edges, 7, R).T, R);
});

// 直接遍历四个非空段之间的所有实际方格边，不用欧拉圈奇偶公式。
const classes = new Map();
function component(markEnds, word) {
  const graph = text(markEnds);
  if (!classes.has(graph)) classes.set(graph, new Map());
  const table = classes.get(graph), id = word.join(',');
  if (table.has(id)) return table.get(id);
  table.set(id, id);
  const n = word.length, queue = [word];
  for (const w of queue) for (let a = 1; a < n - 2; a++) for (let b = a + 1; b < n - 1; b++)
    for (let c = b + 1; c < n; c++) {
      const v = w.slice(0, a).concat(w.slice(b, c), w.slice(a, b), w.slice(c));
      if (v.some((x, i) => i && markEnds[v[i - 1]][1] !== markEnds[x][0])) continue;
      const k = v.join(',');
      if (!table.has(k)) { table.set(k, id); queue.push(v); }
    }
  return id;
}

function* permutations(left, chosen = []) {
  if (!left.length) { yield chosen; return; }
  for (const x of left) yield* permutations(left.filter(y => y !== x), [...chosen, x]);
}

function brute(edges, T, m, orders) {
  const at = edges.map((_, e) => ids(2 * m - 1).map(j => edges[power(T, e, j)]));
  const legal = at.map((marks, e) => orders.filter(w =>
    marks[w[0]][0] === edges[e][0] && marks[w.at(-1)][1] === edges[e][1] &&
    w.slice(1).every((x, i) => marks[w[i]][1] === marks[x][0])));
  if (legal.some(list => !list.length)) return null;
  const distinct = new Set();
  let raw = 0, written = 0;
  for (const rows of choices(legal)) {
    let same = true, square = true;
    for (let e = 0; square && e < edges.length; e++) {
      let first, mark;
      for (let r = 0; r < m; r++) {
        const outer = ids(2 * m - 1).map(x => [x]);
        outer.splice(r, m, rows[power(T, e, r)].map(h => r + h));
        const w = rows[e].flatMap(x => outer[x]), actual = w.join(',');
        first ??= actual;
        if (first !== actual) same = false;
        const part = component(at[e], w);
        mark ??= part;
        if (mark !== part) { square = false; break; }
      }
    }
    if (!square) continue;
    if (same) raw++;
    written++;
    distinct.add(text(rows.map((row, e) => component(at[e].slice(0, m), row))));
  }
  return [raw, distinct.size, String(written)];
}

test('两点至多三箭，逐一枚举两至四元的实际槽序与方格连通分支', t => {
  let graphs = 0, inputs = 0, valid = 0;
  for (let n = 1; n <= 3; n++) for (const edges of choices(Array(n).fill([[0, 0], [0, 1], [1, 0], [1, 1]]))) {
    graphs++;
    for (let m = 2; m <= 4; m++) {
      const all = sumOrbits(edges, m), orders = [...permutations(ids(m))];
      const found = new Map(all.permutations.map(x => [text(x.T), x]));
      let count = 0;
      for (const T of permutations(ids(n))) {
        inputs++;
        const expected = T.every((_, e) => power(T, e, m - 1) === e) ? brute(edges, T, m, orders) : null;
        assert.equal(found.has(text(T)), expected !== null);
        if (!expected) continue;
        valid++;
        count++;
        const r = found.get(text(T));
        assert.deepEqual([r.rawCount, r.squareCount, r.writtenCount], expected);
        verify(sumForT(edges, m, T));
      }
      assert.equal(all.countCount, count);
    }
  }
  t.diagnostic(JSON.stringify({ graphs, inputs, valid }));
  assert.equal(graphs, 84);
});

test('最大输入的总数精确到个位，零解、坏表与超限分别报告', () => {
  const all = sumOrbits(Array(6).fill([7, 7]), 7);
  assert.deepEqual([all.rawCount, all.countCount, all.squareTCount, all.squareCount], [3384, 396, 396, 25344]);
  assert.equal(all.writtenCount, String(396n * 240n ** 6n));
  assert.equal(text(JSON.parse(text(all))), text(all));
  assert.equal(sumOrbits([[0, 1]], 2).rawCount, 0);
  assert.equal(sumForT([[0, 1]], 2, [0]).reason.code, 'balance');
  assert.equal(sumForT([[0, 0], [1, 1]], 3, [1, 0]).reason.code, 'connected');
  assert.equal(sumForT([[0, 1], [1, 0]], 2, [1, 0]).reason.code, 'period');
  const big = Number.MAX_SAFE_INTEGER;
  verify(sumForT([[big, 8], [8, big]], 3, [1, 0]));
  for (const bad of [null, [], [[1]], [[0, 1, 2]], [[true, 0]], [[0, -1]], [[0, 1.5]], Array(2)])
    assert.throws(() => sumOrbits(bad, 3), { code: 'input' });
  assert.throws(() => sumOrbits(Array(7).fill([0, 0]), 3), { code: 'limit' });
  assert.throws(() => sumOrbits(ring, 8), { code: 'limit' });
  assert.throws(() => sumOrbits(ring, 1), { code: 'input' });
  assert.throws(() => sumForR(ring, 5, [2, 3, 1, 0]), { code: 'successor' });
  assert.throws(() => sumForR(ring, 5, [1, 2, 3, 0], [0]), { code: 'direction' });
  assert.throws(() => sumForT(ring, 5, [0, 0, 1, 3]), { code: 'permutation' });
  assert.throws(() => checkSumSlots(ring, 5, [2, 3, 1, 0], Array(4).fill(ids(5))), { code: 'seam' });
});
