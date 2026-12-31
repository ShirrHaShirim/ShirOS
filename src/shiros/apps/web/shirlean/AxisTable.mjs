// SM26、SM27、SM28。各输入至多十二层，两序代入的轴集至多用二十四位。
// 一个 Map 只存实际出现的轴集。键的第 k-1 位表示第 k 轴。
const MAX_HEIGHT = 12, MAX_NODES = 255, MAX_LEAVES = 64;
const bit = k => 1 << (k - 1);
const range = n => Array.from({ length: n }, (_, i) => i + 1);

function axes(mask) {
  const out = [];
  for (let k = 1; mask; k++, mask >>>= 1) if (mask & 1) out.push(k);
  return out;
}

function add(row, s, n) {
  row.set(s, (row.get(s) || 0) + n);
}

function join(a, b, k) {
  const out = new Map();
  for (const row of [a, b]) for (const [s, n] of row) add(out, s | bit(k), n);
  return out;
}

function multiply(a, b, shift = 0) {
  const out = new Map();
  for (const [s, m] of a) for (const [t, n] of b) add(out, s | (t << shift), m * n);
  return out;
}

function difference(a, b) {
  for (const [s, n] of a) if (b.get(s) !== n) return s;
  for (const s of b.keys()) if (!a.has(s)) return s;
  return null;
}

function fail(code, path, message) {
  const Type = code === 'limit' ? RangeError : TypeError;
  throw Object.assign(new Type(path + '　' + message), { code, path });
}

function read(tree, path) {
  let nodes = 0, leaves = 0;
  const active = new Set(), blocked = new Set();
  function visit(t, at, above) {
    if (++nodes > MAX_NODES || above > MAX_HEIGHT)
      fail('limit', at, '每棵输入最多 255 个节点，每条路最多 12 次提升。');
    if (t === 'z') {
      if (++leaves > MAX_LEAVES) fail('limit', at, '每棵输入最多 64 片叶。');
      return { height: 0, raw: ['"z"'], rows: [new Map([[0, 1]])], p: [1],
        errors: { raw: null, M: null, N: null } };
    }
    const array = Array.isArray(t), k = array ? t[0] : null;
    const lift = array && t.length === 2 && k === 'I';
    const root = array && t.length === 3 && Number.isSafeInteger(k);
    if (!(lift || root) || !Object.hasOwn(t, 0) || !Object.hasOwn(t, 1) ||
        (root && !Object.hasOwn(t, 2)) || Object.keys(t).length !== t.length)
      fail('shape', at, '请用 "z"、["I", P] 或 [整数轴, P, Q]。');
    if (active.has(t)) fail('shape', at, '树不能循环引用自身。');
    if (root && k > MAX_HEIGHT) fail('limit', at, '输入轴号最多为 12。');
    active.add(t);
    const a = visit(t[1], at + '[1]', above + Number(lift));
    const b = lift ? null : visit(t[2], at + '[2]', above);
    active.delete(t);
    if (lift) {
      const first = a.rows && new Map([...a.rows[0]].map(([s, n]) => [s << 1, n]));
      return {
        height: a.height === null ? null : a.height + 1,
        raw: a.raw && ['["I",' + a.raw[0] + ']', ...a.raw],
        rows: a.rows && [first, ...a.rows],
        p: a.p && [a.p[0], ...a.p], errors: a.errors,
      };
    }
    const height = a.height === b.height ? a.height : null;
    let issue = null;
    if (height === null)
      issue = { code: 'depth', path: at, message: '两支的提升数不一致。', left: a.height, right: b.height };
    else if (k < 1 || k > height)
      issue = { code: 'axis', path: at, message: '第 ' + height + ' 层不能用第 ' + k + ' 轴。', axis: k };
    for (let i = 1; i < k; i++) blocked.add(above + i);

    // 三种形成各自向上传递。即使 M 没有值，N 的行也可能仍能相接。
    const errors = {};
    for (const mode of ['raw', 'M', 'N']) errors[mode] = a.errors[mode] || b.errors[mode] || issue;
    function mismatch(mode, r, what, detail) {
      errors[mode] = { code: 'faces', path: at, axis: k, r,
        message: '沿第 ' + k + ' 轴接合时，两支取 ' + r + ' 次面后的' + what + '不同。', ...detail };
    }
    if (!errors.raw && a.raw[k] !== b.raw[k])
      mismatch('raw', k, '原树', { left: a.raw[k], right: b.raw[k] });
    for (let r = k; r <= height && (!errors.M || !errors.N); r++) {
      if (!errors.M) {
        const s = difference(a.rows[r], b.rows[r]);
        if (s !== null) mismatch('M', r, '轴集计数',
          { axes: axes(s), left: a.rows[r].get(s) || 0, right: b.rows[r].get(s) || 0 });
      }
      if (!errors.N && a.p[r] !== b.p[r])
        mismatch('N', r, '叶数', { left: a.p[r], right: b.p[r] });
    }
    function combine(x, y, f) {
      return x.map((u, r) => r < k ? f(u, y[r], k - r) : u);
    }
    return { height, errors,
      raw: errors.raw ? null : combine(a.raw, b.raw, (x, y, i) => '[' + i + ',' + x + ',' + y + ']'),
      rows: errors.M ? null : combine(a.rows, b.rows, join),
      p: errors.N ? null : combine(a.p, b.p, (x, y) => x + y) };
  }
  const t = visit(tree, path, 0);
  t.cuts = t.raw && range(t.height - 1).filter(j => !blocked.has(j));
  return t;
}

function nCuts(p) {
  return p && range(p.length - 2).filter(j => p.slice(0, j).every(n => n % p[j] === 0));
}

// SM28.19. The high part of each mask must have exactly the same
// distribution as the k-face, scaled by a whole number. It suffices to
// check positive entries, since the two rows already have the same sum.
function weakCuts(p, rows) {
  if (!rows) return null;
  return nCuts(p).filter(k => {
    const tail = rows[k], q = p[k];
    for (let r = 0; r < k; r++) {
      const offset = k-r, mask = (1 << offset)-1, totals = new Map();
      for (const [s, n] of rows[r]) add(totals, s & mask, n);
      for (const total of totals.values()) if (total % q) return false;
      for (const [s, n] of rows[r])
        if (n * q !== totals.get(s & mask) * (tail.get(s >>> offset) || 0)) return false;
    }
    return true;
  });
}

function display(height, p, rows) {
  return { height, p, nCuts: nCuts(p), mCuts: weakCuts(p, rows),
    rows: rows && rows.map(row => [...row].sort(([a], [b]) => a - b)
      .map(([s, count]) => ({ axes: axes(s), count }))) };
}

// 行号从零起。"z" 是独叶，后续每个参数都是较早的行号。
// 第一对的顶层差是 x_j(1-x_i)。每次再添一根，差再乘 (1-x_i)。
function witnessPair(d, hit, j) {
  const nodes = ['z'];
  for (let i = 0; i < d; i++) nodes.push(['I', i]);
  const root = (k, a, b) => nodes.push([k, a, b]) - 1;
  const i = hit[0], D = root(i, d, d);
  let left = root(j, root(i, D, d), d), right = root(j, D, D);
  for (const k of hit.slice(1)) {
    const a = left, b = right;
    left = root(j, a, root(k, b, a));
    right = root(j, b, root(k, a, a));
  }
  return { nodes, left, right };
}

function multipliers(t) {
  if (!t.rows) return { universal: null, cancellable: null,
    universalWitness: null, cancellationWitness: null };
  const d = t.height, row = t.rows[0], required = range(d - 1);
  const avoidance = required.map(i => {
    let n = 0;
    for (const [s, m] of row) if (!(s & bit(i))) n += m;
    return n;
  });
  const missing = avoidance.findIndex(n => n > 0) + 1;
  const universal = missing === 0;
  const universalWitness = universal
    ? { avoidance, message: d < 2 ? '此高度没有必须经过的轴。' :
      d === 2 ? '每片叶都经过第一轴。' : '每片叶都经过第 1 至第 ' + (d - 1) + ' 轴。' }
    : { avoidance, axis: missing, pair: witnessPair(d, [missing], missing + 1),
      message: '有 ' + avoidance[missing - 1] + ' 片叶未经过第 ' + missing + ' 轴，所列同叶数行的两项同乘后仍不同。' };
  let mask = (1 << required.length) - 1;
  const simple = [...row.keys()].find(s => !(s & mask));
  const cancellable = simple !== undefined;
  let cancellationWitness;
  if (cancellable) {
    cancellationWitness = { axes: axes(simple), count: row.get(simple),
      message: simple ? '有根叶路只经过第 ' + d + ' 轴。' : '有一片叶不经过任何复合根。' };
  } else {
    // 删去多余的轴，每次只问剩余各轴是否仍遇到每一片叶。
    // 不枚举子集，也不把反例的重复子树实际展开。
    for (const i of required) {
      const smaller = mask & ~bit(i);
      if ([...row.keys()].every(s => s & smaller)) mask = smaller;
    }
    const hit = axes(mask);
    cancellationWitness = { hit, pair: witnessPair(d, hit, d),
      message: '每片叶都经过所列轴中的至少一个，所列两项原本不同，同乘后相等。' };
  }
  return { universal, cancellable, universalWitness, cancellationWitness };
}

function summary(t) {
  return { ...display(t.height, t.p, t.rows), raw: !!t.raw, M: !!t.rows, N: !!t.p,
    errors: t.errors, cuts: t.cuts, ...multipliers(t) };
}

function star(a, b) {
  if (!a.p || !b.p) return null;
  const d = a.height;
  const p = a.p.slice(0, d).map(n => n * b.p[0]).concat(b.p);
  const rows = a.rows && b.rows && a.rows.slice(0, d)
    .map((u, r) => multiply(u, b.rows[0], d - r)).concat(b.rows);
  return display(d + b.height, p, rows);
}

function diamond(a, b) {
  if (!a.p || !b.p || a.height !== b.height) return null;
  const p = a.p.map((n, r) => n * b.p[r]);
  const rows = a.rows && b.rows && a.rows.map((u, r) => multiply(u, b.rows[r]));
  return display(a.height, p, rows);
}

export function axisTable(left, right) {
  const a = read(left, '$.left'), b = read(right, '$.right');
  const equal = {
    raw: a.raw && b.raw ? a.raw[0] === b.raw[0] : null,
    M: a.rows && b.rows ? a.height === b.height &&
      a.rows.every((u, r) => difference(u, b.rows[r]) === null) : null,
    N: a.p && b.p ? a.height === b.height && a.p.every((n, r) => n === b.p[r]) : null,
  };
  return { left: summary(a), right: summary(b), equal,
    star: { forward: star(a, b), reverse: star(b, a) }, diamond: diamond(a, b) };
}

export function sameMultiple(left, right, multiplier) {
  const inputs = [left, right, multiplier].map((tree, i) => {
    const t = read(tree, ['$.left', '$.right', '$.multiplier'][i]);
    if (t.errors.M) {
      const { code, path, message } = t.errors.M;
      fail(code, path, message);
    }
    return t;
  });
  const [a, b, c] = inputs;
  if (!inputs.every(t => t.height === a.height)) fail('depth', '$', '同乘须有三个同高的 M 项。');
  return c.rows.every((row, r) =>
    difference(multiply(a.rows[r], row), multiply(b.rows[r], row)) === null);
}
