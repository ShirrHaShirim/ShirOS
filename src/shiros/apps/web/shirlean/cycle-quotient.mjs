// 全圈填写的四种识别。无依赖，无外部状态。仅在入口限制输入格数和周数。
// 判定过程中必须容许同一层内的任意列，不能把路径限制到输入方格中。
const result = (same, why) => ({ same, why });
const degree = x => x.reduce((n, a) => n + a, 1);
const equal = (x, y) => x.every((a, i) => a === y[i]);

function checkInputs(u, v) {
  if (!Array.isArray(u) || !Array.isArray(v)) {
    throw new TypeError('请给出两个整数数组。');
  }
  if (u.length !== v.length || u.length < 2 || u.length > 8) {
    throw new RangeError('两列必须等长，格数须在 2 至 8 之间。');
  }
  for (const x of [u, v]) {
    for (const a of x) {
      if (!Number.isInteger(a) || a < 0 || a > 9) {
        throw new RangeError('每格须填入 0 至 9 的整数。');
      }
    }
  }
}

// q 可以作末因子的读数，当且仅当各格余数之和为 q−1。
function validCut(x, q, positive = false) {
  let total = 0;
  for (const a of x) {
    const r = a % q;
    if (positive && r === 0) return false;
    total += r;
    if (total >= q) return false;
  }
  return total === q - 1;
}

function positiveSuffix(x, n) {
  for (let q = x.length + 1; q < n; ++q) {
    if (n % q === 0 && validCut(x, q, true)) return q;
  }
  return 0;
}

// 左分配的三个临界层。只在两个不同的正列间调用。
function exceptionalL(u, v, n) {
  const g = u.length;
  const pair = n === 2 * g + 2 || n === 3 * g + 2;
  if (!pair && g === 2) return result(true, '第 9 层的七个正列全部相通。');
  const column = (base, i, a, j = -1, b = 0) =>
    u.map((_, k) => base + (k === i ? a : 0) + (k === j ? b : 0));
  const inGroup = group => group.some(x => equal(u, x)) && group.some(x => equal(v, x));
  if (pair) {
    const offset = n === 2 * g + 2 ? 1 : 2;
    for (let i = 0; i < g; ++i) {
      if (inGroup([column(offset, i, g + 1), column(offset + 1, i, 1)])) {
        return result(true, '两列恰在这一层的同一对中。');
      }
    }
    return result(false, '这一层只认同指定的成对正列，两列没有配成一对。');
  }
  for (let i = 0; i < g; ++i) {
    for (let j = i; j < g; ++j) {
      if (inGroup([
        column(3, i, 1, j, 1), column(1, i, g + 1, j, g + 1),
        column(2, i, g + 1, j, 1), column(2, j, g + 1, i, 1)
      ])) return result(true, '两列属于这一层同一个无序指标对所给的组。');
    }
  }
  return result(false, '这一层没有一个无序指标对能把两列接通。');
}

function leftDistributive(u, v, n, positive) {
  const g = u.length;
  if (!positive) return result(false, '含零格的列在左分配下各自成类。');
  const odd = n % 2 !== 0;
  if (n < 2 * g + 2 || (odd && n < 3 * g + 2)) {
    return result(false, '第 ' + n + ' 层尚无非平凡的左分配认同。');
  }
  if (n === 2 * g + 2 || (odd && n <= 3 * g + 3)) {
    return exceptionalL(u, v, n);
  }
  for (const x of [u, v]) {
    const name = x === u ? '第一列' : '第二列';
    const low = Math.min(...x);
    if (low === 1 && !positiveSuffix(x, n)) {
      return result(false, name + '有格为 1，却不能切出各格都正的非平凡末因子。');
    }
    if (odd && low === 2 && Math.max(...x) < g + 3) {
      return result(false, name + '的最小格为 2，最大格不到 ' + (g + 3) + '，在本奇数层独立。');
    }
  }
  return result(true, '两列都属于第 ' + n + ' 层唯一含多个值的左分配类。');
}

// 对正列，只记数值等于一的格。边要求两个位置集不交。
// 用所有可取位置集作顶点，遍历的有序不交对不超过 3^g。
function positiveCommutation(u, v, n) {
  const g = u.length;
  const ones = x => x.reduce((bits, a, i) => bits | ((a === 1 ? 1 : 0) << i), 0);
  const start = ones(u), goal = ones(v);
  if (start === goal) return result(true, '两列中等于 1 的位置完全相同。');
  const full = (1 << g) - 1;
  const size = new Uint8Array(full + 1);
  for (let s = 1; s <= full; ++s) size[s] = size[s >> 1] + (s & 1);
  const allowed = Array.from({ length: g }, () => new Uint8Array(g));
  const smallest = Math.max(0, 2 * g + 1 - n);
  for (let d = 2; d < n; ++d) {
    if (n % d !== 0) continue;
    const a = d - 1, b = n / d - 1;
    for (let r = smallest; r < g && r <= b; ++r) {
      for (let t = smallest; t < g && t <= a && r + t <= g; ++t) {
        const free = g - r - t;
        const rest = a + b - r - t;
        if (free === 0 ? rest === 0 : rest >= 2 * free) allowed[r][t] = 1;
      }
    }
  }
  const seen = new Uint8Array(full + 1);
  const queue = [start];
  seen[start] = 1;
  for (let i = 0; i < queue.length; ++i) {
    const s = queue[i], outside = full ^ s;
    for (let z = outside; ; z = (z - 1) & outside) {
      if (z !== full && !seen[z] && allowed[size[s]][size[z]]) {
        if (z === goal) return result(true, '两组等于 1 的位置在本层的换序图中相通。');
        seen[z] = 1;
        queue.push(z);
      }
      if (z === 0) break;
    }
  }
  return result(false, '两组等于 1 的位置在本层的换序图中不相通。');
}

function primePowerBase(n) {
  if (n < 2) return 0;
  let p = 2;
  while (p * p <= n && n % p !== 0) ++p;
  if (n % p !== 0) return n;
  while (n % p === 0) n /= p;
  return n === 1 ? p : 0;
}

// 素数幂层中，全部可切读数组成整除链，能一次读出不可再分的因子。
function primePowerFactors(x, n, p) {
  let last = 1;
  const keys = [];
  for (let q = p; q <= n; q *= p) {
    if (!validCut(x, q)) continue;
    const radix = q / last;
    keys.push(x.map(a => Math.floor(a / last) % radix).join(','));
    last = q;
  }
  return keys.sort().join('|');
}

// 对任一含零格的列，只走乘法换序。r | R | S 是前后相邻三处切口。
// 中间两块的读数分别为 S/R 和 R/r。交换以后，外侧的前缀与后缀原封不动。
function productConnected(u, v, n) {
  const cuts = [];
  for (let d = 1; d <= n; ++d) if (n % d === 0) cuts.push(d);
  const triples = [];
  for (const r of cuts) {
    for (const R of cuts) {
      if (R <= r || R % r !== 0) continue;
      for (const S of cuts) {
        if (S > R && S % R === 0) triples.push([r, R, S, S / R, R / r]);
      }
    }
  }
  const state = x => ({ front: [x], seen: new Set([x.join(',')]) });
  let left = state(u), right = state(v);
  while (left.front.length && right.front.length) {
    if (left.front.length > right.front.length) [left, right] = [right, left];
    const next = [];
    for (const x of left.front) {
      const ok = new Uint8Array(n + 1);
      for (const d of cuts) if (validCut(x, d)) ok[d] = 1;
      for (const [r, R, S, a, b] of triples) {
        if (!ok[r] || !ok[R] || !ok[S]) continue;
        const y = x.map(z => z + r * (
          (a - 1) * (Math.floor(z / r) % b) - (b - 1) * (Math.floor(z / R) % a)
        ));
        const key = y.join(',');
        if (right.seen.has(key)) return true;
        if (!left.seen.has(key)) {
          left.seen.add(key);
          next.push(y);
        }
      }
    }
    left.front = next;
  }
  return false;
}

function commutative(u, v, n, positive) {
  if (u.some((a, i) => (a === 0) !== (v[i] === 0))) {
    return result(false, '两列的非零位置不同，乘法换序保留这些位置。');
  }
  if (positive) return positiveCommutation(u, v, n);
  const p = primePowerBase(n);
  if (p !== 0) {
    const same = primePowerFactors(u, n, p) === primePowerFactors(v, n, p);
    return result(same, '这一层读数为素数幂，两列的不可再分乘法因子及重数' +
      (same ? '相同。' : '不同。'));
  }
  const same = productConnected(u, v, n);
  return result(same, same
    ? '两列可以通过合法切分和相邻乘法因子的换序接通。'
    : '沿全部合法切口换序，两列仍在不同的连通分量中。');
}

/**
 * 输入两列周数。长度均为 g，2 ≤ g ≤ 8，每格为 0 至 9 的整数。
 * L 为左分配，C 为乘法交换，P 为和的任意换序，D 为只保留总读数。
 * 返回每项的精确判定和中文理由。不会改动传入的数组。
 */
export function cycleQuotients(u, v) {
  checkInputs(u, v);
  const n = degree(u), m = degree(v);
  const D = result(n === m, n === m
    ? '两列的读数都是 ' + n + '。'
    : '两列的读数分别为 ' + n + ' 和 ' + m + '。');
  if (!D.same || equal(u, v)) {
    const why = D.same ? '两列逐格相同。' : '读数不同，任何一种认同都不会跨层。';
    return { L: result(D.same, why), C: result(D.same, why), P: result(D.same, why), D };
  }
  const positive = u.every(a => a > 0) && v.every(a => a > 0);
  return {
    L: leftDistributive(u, v, n, positive),
    C: commutative(u, v, n, positive),
    P: result(positive, positive ? '同层的正列都可由和的换序接通。' : '含零格的列在和的换序下各自成类。'),
    D
  };
}
