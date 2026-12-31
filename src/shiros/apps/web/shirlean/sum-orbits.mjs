// SM60–61。箭号为 edges 的下标，置换用像表，槽号按行进次序写。
// 每条轨道至多六个标记。从标记零切开，最多检验 5! 种有向欧拉圈。
import { pathPasting } from './path-pasting.mjs';

const sumIds = n => Array.from({ length: n }, (_, i) => i);
function sumError(code, message) {
  const Type = code === 'limit' ? RangeError : Error;
  throw Object.assign(new Type(message), { code });
}

function sumInput(edges, m) {
  if (!Array.isArray(edges) || !edges.length || !Number.isSafeInteger(m) || m < 2)
    sumError('input', '请给出非空箭表与不小于二的整数元数。');
  if (edges.length > 6 || m > 7) sumError('limit', '一次至多六支箭，元数至多为七。');
  return sumIds(edges.length).map(i => {
    const pair = edges[i];
    if (!Array.isArray(pair) || pair.length !== 2 ||
        ![pair[0], pair[1]].every(x => Number.isSafeInteger(x) && x >= 0))
      sumError('input', '箭 ' + i + ' 的源点和靶点须为非负安全整数。');
    return [pair[0], pair[1]];
  });
}

function sumPermutation(p, n, name) {
  if (!Array.isArray(p) || p.length !== n || new Set(p).size !== n ||
      !sumIds(n).every(i => Number.isInteger(p[i]) && p[i] >= 0 && p[i] < n))
    sumError('permutation', name + ' 须将 0 至 ' + (n - 1) + ' 各列一次。');
  return p.slice();
}

function sumCycles(t) {
  const seen = new Set(), orbits = [];
  for (const first of sumIds(t.length)) if (!seen.has(first)) {
    const orbit = [];
    for (let e = first; !seen.has(e); e = t[e]) { seen.add(e); orbit.push(e); }
    orbits.push(orbit);
  }
  return orbits;
}

function sumCondition(pairs, l) {
  if (l % pairs.length) return { code: 'period', message: '轨道长度不能整除 m−1。' };
  const points = new Set(pairs.flat());
  for (const v of points) {
    const incoming = pairs.filter(x => x[1] === v).length;
    const outgoing = pairs.filter(x => x[0] === v).length;
    if (incoming !== outgoing) return { code: 'balance', vertex: v, incoming, outgoing,
      message: '轨道在点 ' + v + ' 上的入箭数和出箭数不同。' };
  }
  const connected = new Set([pairs[0][0]]);
  for (const v of connected) for (const [s, t] of pairs) {
    if (v === s) connected.add(t);
    if (v === t) connected.add(s);
  }
  if (connected.size !== points.size) return { code: 'connected', component: [...connected],
    message: '忽略箭的方向后，这条轨道经过的点仍未连通。' };
  return null;
}

// 按进入标记从小到大读后继。某点上后继的每一对逆序使该点变号。
function sumTourSign(tour, marks, bit) {
  const next = Array(tour.length);
  tour.forEach((x, i) => { next[x] = tour[(i + 1) % tour.length]; });
  let mask = 0;
  for (let i = 0; i < tour.length; i++) for (let j = 0; j < i; j++)
    if (marks[i][1] === marks[j][1] && next[j] > next[i]) mask ^= bit(marks[i][1]);
  return mask;
}

function sumOrbitData(pairs, l) {
  const q = pairs.length, vertices = [...new Set(pairs.flat())].sort((a, b) => a - b);
  const bit = v => 1 << vertices.indexOf(v);
  const points = mask => vertices.filter(v => mask & bit(v));
  const marks = sumIds(l).map(i => pairs[i % q]);
  const directions = [1, -1].filter(dir => pairs.every((e, i) => e[1] === pairs[(i + q + dir) % q][0]));
  const tours = new Map();
  let base;
  function visit(tour, used) {
    const end = marks[tour.at(-1)][1];
    if (tour.length === l) {
      if (end !== marks[0][0]) return;
      const parity = sumTourSign(tour, marks, bit);
      base ??= parity;
      const h = parity ^ base;
      if (!tours.has(h)) tours.set(h, { eta: points(h), count: 0, tour });
      tours.get(h).count++;
      return;
    }
    for (let j = 1; j < l; j++) if (!(used & (1 << j)) && marks[j][0] === end)
      visit([...tour, j], used | (1 << j));
  }
  visit([0], 1);
  if (!tours.size) sumError('invariant', '连通平衡的轨道未找到有向欧拉圈。');
  const boundary = pairs.map(([s, t]) => bit(s) ^ bit(t)), offset = [0];
  for (let i = 0; i < q; i++) offset.push(offset[i] ^ bit(pairs[i][1]) ^ bit(pairs[(i + 1) % q][0]));
  if (offset[q]) sumError('invariant', '沿轨道一周，接续奇偶没有回到原值。');
  const solutions = [], blocked = [];
  let squareCount = 0, writtenCount = 0n, witness = null;
  for (let c = 0; c < 1 << vertices.length; c++) {
    if (points(c).length % 2) continue;
    const choices = [], picked = [];
    let classes = 1, written = 1n;
    for (let i = 0; i < q; i++) {
      const masks = [c ^ offset[i], c ^ offset[i] ^ boundary[i]];
      const options = [0, 1].filter(eps => tours.has(masks[eps]));
      if (!options.length) {
        blocked.push({ c: points(c), index: i, needed: masks.map(points) });
        break;
      }
      choices.push(options);
      classes *= options.length;
      written *= BigInt(options.reduce((s, eps) => s + tours.get(masks[eps]).count, 0));
      picked.push({ eps: options[0], tour: tours.get(masks[options[0]]).tour });
    }
    if (choices.length !== q) continue;
    witness ??= picked;
    solutions.push({ c: points(c), choices, squareCount: classes, writtenCount: String(written) });
    squareCount += classes;
    writtenCount += written;
  }
  return { vertices, directions, reference: tours.get(0).tour, signs: [...tours.values()],
    offsets: offset.slice(0, q).map(points), solutions, blocked, rawCount: directions.length,
    squareCount, writtenCount: String(writtenCount), witness };
}

// 同端的不同箭仍逐名枚举。缓存只复用具有相同端点次序的轨道计算。
function sumStudy(edges, l, orbits, memo) {
  const data = [];
  let rawCount = 1, squareCount = 1, writtenCount = 1n;
  for (const orbit of orbits) {
    const pairs = orbit.map(i => edges[i]), key = JSON.stringify(pairs);
    if (!memo.has(key)) {
      const error = sumCondition(pairs, l);
      memo.set(key, error ? { error } : sumOrbitData(pairs, l));
    }
    const entry = memo.get(key);
    if (entry.error) return { error: { ...entry.error, orbit } };
    data.push(entry);
    rawCount *= entry.rawCount;
    squareCount *= entry.squareCount;
    writtenCount *= BigInt(entry.writtenCount);
  }
  return { data, rawCount, squareCount, writtenCount: String(writtenCount) };
}

// 总览只列像表、轨道和数目。标记展开与实际方格路径留给指定的 T 或 R。
export function sumOrbits(edges, m) {
  edges = sumInput(edges, m);
  const n = edges.length, l = m - 1, memo = new Map(), successors = [], permutations = [];
  let rawCount = 0, squareCount = 0, squareTCount = 0, writtenCount = 0n;
  function permute(t, mask) {
    if (t.length < n) {
      for (let j = 0; j < n; j++) if (!(mask & (1 << j))) permute([...t, j], mask | (1 << j));
      return;
    }
    const orbits = sumCycles(t);
    if (orbits.some(o => l % o.length)) return;
    const result = sumStudy(edges, l, orbits, memo);
    if (result.error) return;
    if (t.every((next, e) => edges[e][1] === edges[next][0])) {
      const count = 2 ** orbits.length;
      successors.push({ R: t.slice(), orbits: orbits.map(o => o.slice()), count });
      rawCount += count;
    }
    permutations.push({ T: t, orbits, rawCount: result.rawCount,
      squareCount: result.squareCount, writtenCount: result.writtenCount });
    if (result.squareCount) squareTCount++;
    squareCount += result.squareCount;
    writtenCount += BigInt(result.writtenCount);
  }
  permute([], 0);
  if (rawCount !== permutations.reduce((s, p) => s + p.rawCount, 0))
    sumError('invariant', '从后继和从取槽置换得到的原字数目不同。');
  return { edges, m, l, rawCount, successors, countCount: permutations.length,
    permutations, squareCount, squareTCount, writtenCount: String(writtenCount) };
}

function sumRow(tour, i, eps) {
  const l = tour.length, start = tour.indexOf(i);
  const middle = sumIds(l - 1).map(j => (tour[(start + j + 1) % l] + l - i) % l);
  return [eps ? l : 0, ...middle, eps ? 0 : l];
}

function sumPath(edges, e, route) {
  const vertices = [edges[e][0]];
  for (const f of route) {
    if (vertices.at(-1) !== edges[f][0]) sumError('seam', '第 ' + e + ' 行在箭 ' + f + ' 之前不能接合。');
    vertices.push(edges[f][1]);
  }
  if (vertices.at(-1) !== edges[e][1]) sumError('seam', '第 ' + e + ' 行的末端与原箭不同。');
  return vertices;
}

// 不读欧拉圈或符号表。按原图逐槽代入，再把每个不同上标作为不同的新箭。
export function checkSumSlots(edges, m, T, slots) {
  edges = sumInput(edges, m);
  const n = edges.length, l = m - 1;
  T = sumPermutation(T, n, 'T');
  if (!Array.isArray(slots) || slots.length !== n) sumError('input', '每支箭须各给一行槽序。');
  const rows = sumIds(n).map(e => sumPermutation(slots[e], m, '第 ' + e + ' 行槽序'));
  const powers = sumIds(n).map(e => {
    const p = [e];
    for (let j = 1; j <= 2 * l; j++) p.push(T[p[j - 1]]);
    if (p[l] !== e) sumError('period', 'T 的 m−1 次幂没有回到原箭。');
    return p;
  });
  return rows.map((order, e) => {
    const route = order.map(j => powers[e][j]);
    sumPath(edges, e, route);
    const expansions = [];
    for (let r = 0; r <= l; r++) {
      const word = [], actual = [];
      for (const j of order) {
        const f = powers[e][j];
        if (j === r) {
          for (const h of rows[f]) { word.push(r + h); actual.push(powers[f][h]); }
        } else {
          word.push(j < r ? j : j + l);
          actual.push(f);
        }
      }
      const vertices = sumPath(edges, e, actual);
      const count = word.length === 2 * l + 1 && new Set(word).size === word.length &&
        word.every((h, i) => powers[e][h] === actual[i]);
      if (!count) sumError('invariant', '展开中出现了遗漏、重用或箭号不合的标记。');
      const base = expansions[0] || { vertices, word };
      const target = word.map(h => base.word.indexOf(h));
      const proof = pathPasting(base.vertices, base.word, target);
      if (!proof.formed || proof.targetVertices.some((v, i) => v !== vertices[i]))
        sumError('invariant', '路径回读和实际展开的顶点不同。');
      expansions.push({ r, word, route: actual, vertices, target,
        raw: target.every((x, i) => x === i), square: proof.reachable, count,
        steps: proof.steps, reason: proof.reason });
    }
    return { edge: e, slots: order, route, expansions, raw: expansions.every(x => x.raw),
      square: expansions.every(x => x.square), count: expansions.every(x => x.count) };
  });
}

function selectedSum(edges, m, T, directions) {
  const l = m - 1, orbits = sumCycles(T);
  const result = sumStudy(edges, l, orbits, new Map());
  const report = { edges, m, l, T, orbits, raw: false, square: false, count: false,
    rawCount: 0, squareCount: 0, writtenCount: '0', slots: null, checks: [], details: [], reason: null };
  if (result.error) return { ...report, reason: result.error };
  const slots = Array(edges.length);
  report.details = result.data.map((entry, j) => {
    const orbit = orbits[j], { witness, ...detail } = entry;
    const direction = directions ? directions[j] : detail.directions[0];
    orbit.forEach((e, i) => {
      if (direction) slots[e] = direction === 1 ? sumIds(m) : sumIds(m).reverse();
      else {
        const choice = witness?.[i] || { tour: detail.reference, eps: 0 };
        slots[e] = sumRow(choice.tour, i, choice.eps);
      }
    });
    return { orbit, ...detail };
  });
  const checks = checkSumSlots(edges, m, T, slots);
  const raw = result.rawCount > 0, square = result.squareCount > 0;
  if (raw !== checks.every(row => row.raw) || square !== checks.every(row => row.square))
    sumError('invariant', '逐行展开与轨道判据不一致。');
  const reason = !square ? { code: 'square', orbit: report.details.find(x => !x.squareCount).orbit,
    message: '有合法槽序，但这条轨道的所有接续奇偶选择都不能使方格结合。' }
    : !raw ? { code: 'raw', orbit: report.details.find(x => !x.rawCount).orbit,
      message: '方格下可以结合，但这条轨道沿 T 正走或反走都不能接成有向圈。' } : null;
  return { ...report, raw, square, count: true, rawCount: result.rawCount, squareCount: result.squareCount,
    writtenCount: result.writtenCount, checks, slots, reason };
}

export function sumForT(edges, m, T) {
  const graph = sumInput(edges, m);
  return selectedSum(graph, m, sumPermutation(T, graph.length, 'T'));
}

// 轨道依最小箭号排序。方向为 +1 时从零槽走到末槽，−1 时从末槽走到零槽。
export function sumForR(edges, m, R, directions) {
  edges = sumInput(edges, m);
  R = sumPermutation(R, edges.length, 'R');
  const cycles = sumCycles(R);
  if (cycles.some(o => (m - 1) % o.length)) sumError('period', '后继轨道长度不能整除 m−1。');
  if (R.some((next, e) => edges[e][1] !== edges[next][0])) sumError('successor', '所给后继在原图中有不相接的两支。');
  if (directions === undefined) directions = cycles.map(() => 1);
  if (!Array.isArray(directions) || directions.length !== cycles.length ||
      !cycles.every((_, i) => directions[i] === 1 || directions[i] === -1))
    sumError('direction', '每条后继轨道须按最小箭号次序给一个方向 1 或 −1。');
  const T = Array(edges.length);
  cycles.forEach((o, i) => o.forEach((e, j) => { T[e] = o[(j + directions[i] + o.length) % o.length]; }));
  const report = selectedSum(edges, m, T, directions);
  if (!report.raw) sumError('invariant', '后继所给的原字展开不能逐字重合。');
  return { ...report, R, directions: directions.slice() };
}
