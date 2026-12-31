import test from 'node:test';
import assert from 'node:assert/strict';
import { gridPasting, replayGrid } from '../src/shiros/apps/web/shirlean/grid-pasting.mjs';

const ids = n => Array.from({ length: n }, (_, j) => j);
function byColumn(p, q) {
  const word = [];
  for (let j = 0; j < q; j++) for (let i = 0; i < p; i++) word.push(i * q + j);
  return word;
}

// 直接走箭，首末端也在检查之内。
function walk(word, g) {
  let at = 0;
  for (const arrow of word) {
    if (arrow % g !== at) return false;
    at = (arrow + 1) % g;
  }
  return at === word.length % g;
}

function direct(r) {
  const { p, q, g, labels, steps } = r;
  let word = ids(p * q);
  const target = byColumn(p, q);
  assert.deepEqual(r.target, target);
  for (const i of steps) {
    const x = word.slice(0, i), y = word.slice(i, i + g);
    const z = word.slice(i + g, i + 2 * g), t = word.slice(i + 2 * g);
    assert.ok(x.length && t.length && y.length === g && z.length === g);
    word = x.concat(z, y, t);
    assert.ok(walk(word, g));
  }
  assert.deepEqual(word, r.final);
  assert.equal(word[0], 0);
  assert.equal(word.at(-1), p * q - 1);
  assert.deepEqual(word.map(i => labels[i]), target.map(i => labels[i]));
  for (const row of r.rows) {
    const final = row.positions.map(j => word[j]);
    // 按循环分解数符号，另验终局的原格配对。
    const pending = new Set(final);
    let sign = 1;
    while (pending.size) {
      const start = pending.values().next().value;
      let cur = start;
      do {
        assert.ok(pending.delete(cur));
        cur = word[cur];
        if (cur !== start) sign = -sign;
      } while (cur !== start);
    }
    assert.equal(sign, r.sign);
    assert.equal(row.adjustedSign, sign);
    assert.equal(row.flipped, row.sign !== sign);
  }
}

test('SM56.7 首末重名无效，第二、第六格同名才可在偶列调号', () => {
  const original = gridPasting(3, 3, 2);
  assert.equal(original.formed, true);
  assert.equal(original.reachable, false);
  assert.deepEqual(original.rows.map(r => r.inversions), [3, 2]);
  assert.deepEqual(original.rows.map(r => r.sign), [-1, 1]);
  assert.deepEqual(original.rows.map(r => r.target), [[6, 4, 2], [3, 1, 7, 5]]);
  for (const j of [2, 8]) {
    const labels = ids(9);
    labels[j] = labels[0];
    const r = gridPasting(3, 3, 2, { labels });
    assert.equal(r.rows[0].repeat, null);
    assert.equal(r.reachable, false);
  }
  const labels = ids(9);
  labels[6] = 2;
  const r = gridPasting(3, 3, 2, { labels });
  assert.deepEqual(r.rows[0].repeat, [2, 6]);
  assert.ok(r.rows[0].flipped);
  assert.deepEqual(r.steps, [1, 2, 3, 4]);
  assert.deepEqual(r.final, [0, 3, 2, 1, 4, 7, 6, 5, 8]);
  direct(r);
  labels[6] = 6;
  assert.equal(r.labels[6], 2);
});

test('四行四列、三相位和第一缝接不上分别给出可回验读数', () => {
  const r = gridPasting(4, 4, 3);
  assert.deepEqual(r.rows.map(row => row.inversions), [6, 4, 4]);
  assert.equal(r.reachable, true);
  assert.equal(r.steps.length, 18);
  direct(r);
  for (const g of [2, 5, 12]) {
    const bad = gridPasting(2, 2, g);
    assert.equal(bad.formed, false);
    assert.equal(bad.reachable, null);
    assert.deepEqual(bad.rows, []);
    assert.deepEqual(bad.steps, []);
    assert.equal(bad.final, null);
    const { order, index, left, right, expected, actual } = bad.firstBad;
    assert.deepEqual([order, index, left, right, expected, actual], ['target', 1, 0, 2, 1, 2 % g]);
  }
  // 每列内部能接，列末回到下一列首格时才失败。
  assert.equal(gridPasting(2, 3, 2).firstBad.index, 2);
  assert.deepEqual(gridPasting(2, 2, 1).steps, [1]);
});

test('全范围逐题对照形成、逐相位逆序公式及方格步数上界', t => {
  let formed = 0, reachable = 0, steps = 0, longest = 0;
  for (let p = 2; p <= 12; p++) for (let q = 2; q <= 12; q++) for (let g = 1; g <= 12; g++) {
    const r = gridPasting(p, q, g);
    assert.equal(r.formed, walk(byColumn(p, q), g));
    assert.equal(r.formed, (p - 1) % g === 0 && (q - 1) % g === 0);
    if (!r.formed) {
      const i = r.target.findIndex((x, j) => x % g !== j % g);
      assert.equal(r.firstBad.index, i);
      continue;
    }
    formed++;
    const a = (p - 1) / g, b = (q - 1) / g;
    assert.equal(r.reachable, g % 2 === 1 || (a * b) % 2 === 0);
    for (const row of r.rows) {
      const c = row.phase;
      assert.equal(row.inversions, a * b * g * (g * a * b + g + a + b) / 4 - a * b * c * (g - c));
    }
    if (!r.reachable) continue;
    reachable++;
    const bound = Number(r.sign === -1) + 2 * r.rows.reduce((sum, row) =>
      sum + Math.max(0, Math.floor(row.positions.length ** 2 / 4) - 1), 0);
    assert.ok(r.steps.length <= bound);
    direct(r);
    steps += r.steps.length;
    longest = Math.max(longest, r.steps.length);
  }
  t.diagnostic(JSON.stringify({ formed, reachable, steps, longest }));
  assert.deepEqual([formed, reachable], [169, 156]);
});

// 枚举原表中所有非空 X,Y,Z,T 的实际方格。这里不预设段长是周期的倍数。
function allWords(n, g) {
  const queue = [ids(n)], visited = new Set([queue[0].join(',')]);
  for (const w of queue) {
    for (let a = 1; a < n - 2; a++) for (let b = a + 1; b < n - 1; b++) for (let c = b + 1; c < n; c++) {
      const v = w.slice(0, a).concat(w.slice(b, c), w.slice(a, b), w.slice(c));
      if (walk(v, g) && !visited.has(v.join(','))) {
        queue.push(v);
        visited.add(v.join(','));
      }
    }
  }
  return queue;
}

function* partitions(n, block = [], count = 0) {
  if (block.length === n) { yield block; return; }
  for (let i = 0; i <= count; i++) yield* partitions(n, [...block, i], Math.max(count, i + 1));
}

test('独立遍历九格的全部方格边，再核对两相位全部 780 种同名分配', t => {
  const words = allWords(9, 2), target = byColumn(3, 3);
  assert.equal(words.length, 72);
  let total = 0, reachable = 0;
  for (const evens of partitions(5)) for (const odds of partitions(4)) {
    const labels = ids(9).map(i => i % 2 ? 10 + odds[(i - 1) / 2] : evens[i / 2]);
    const actual = words.some(w => w.every((x, j) => labels[x] === labels[target[j]]));
    const r = gridPasting(3, 3, 2, { labels });
    assert.equal(r.reachable, actual);
    if (actual) { direct(r); reachable++; }
    total++;
  }
  t.diagnostic(JSON.stringify({ total, reachable }));
  assert.equal(total, 780);
});

test('对奇偶冲突的每张表穷举可调号相位，重名须覆盖某一整类', t => {
  let trials = 0;
  for (let g = 2; g <= 10; g += 2) {
    for (let p = g + 1; p <= 12; p += 2 * g) for (let q = g + 1; q <= 12; q += 2 * g) {
      for (let mask = 0; mask < 2 ** g; mask++) {
        const labels = ids(p * q), flexible = c => !!(mask & (1 << c));
        for (const c of ids(g)) if (flexible(c)) labels[(c || g) + g] = c || g;
        const r = gridPasting(p, q, g, { labels });
        const expected = [0, 1].some(parity => ids(g).filter(c => c % 2 === parity).every(flexible));
        assert.equal(r.reachable, expected);
        if (r.reachable) direct(r);
        trials++;
      }
    }
  }
  t.diagnostic(JSON.stringify({ trials }));
  assert.equal(trials, 1396);
});

test('回放接受另一条合法路径，拒绝非法端点、伪造终局和超限', () => {
  const labels = ids(9);
  labels[6] = 2;
  const r = gridPasting(3, 3, 2, { labels });
  assert.deepEqual(replayGrid(3, 3, 2, { labels }, [1, 1, ...r.steps]), r.final);
  assert.throws(() => replayGrid(3, 3, 2, {}, r.steps), { code: 'certificate' });
  assert.throws(() => replayGrid(2, 2, 2, {}, []), { code: 'seam' });
  for (const steps of [[], [0], [5], [true], [1.2], ['1'], [1, 2, 3], null, new Array(2)])
    assert.throws(() => replayGrid(3, 3, 2, { labels }, steps), { code: 'certificate' });
  assert.throws(() => replayGrid(3, 3, 2, {}, Array(12001)), { code: 'limit' });
  for (const params of [[13, 2, 1], [2, 13, 1], [2, 2, 13]])
    assert.throws(() => gridPasting(...params), { code: 'limit' });
  for (const params of [[1, 2, 1], [2, 1, 1], [2, 2, 0], [true, 2, 1], [2, 2, 1.1]])
    assert.throws(() => gridPasting(...params), { code: 'input' });
  for (const wrong of [[0, 0, 2, 3], [0, 1, 2], [0, true, 2, 3], [0, 1, 2, -1], [0, 1, 2, 2 ** 53], Array(4)])
    assert.throws(() => gridPasting(2, 2, 2, { labels: wrong }), { code: 'labels' });
  assert.deepEqual(gridPasting(2, 2, 1, { labels: [0, 1, 1, Number.MAX_SAFE_INTEGER] }).steps, []);
});
