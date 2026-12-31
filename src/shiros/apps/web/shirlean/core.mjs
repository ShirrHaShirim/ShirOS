// The only object-language nodes are a name, s, t, I and positive-axis composition.
// Pool identity is literal syntax, never judgmental equality. No rewrite axioms here.
import {product,unary} from './notation.mjs';

export const FORMAT = 'shirlean/1';
export const LIMITS = Object.freeze({
  source: 65536, lines: 1000, tokens: 12000, axis: 128, depth: 280, width: 4096,
  pool: 48000, fragment: 5000, judgments: 1600, states: 64, cylinder: 12,
  fileBytes: 8 * 1024 * 1024, work: 8000000, instructions: 100000
});

export class Issue extends Error {
  constructor(code, message, at = {}) {
    super(message);
    this.name = 'ShirLeanIssue';
    this.code = code;
    this.line = at.line;
    this.column = at.column;
  }
}

export function limit(message, at) {
  throw new Issue('limit', message + '。本项未作数学判定。', at);
}

export class Budget {
  left = LIMITS.work;
  instructions = LIMITS.instructions;
  spend(amount = 1) {
    this.left -= amount;
    if (this.left < 0) limit('本次检查超过工作量上限，可将呈示分成独立的小节');
  }
  record(amount) {
    this.instructions -= amount;
    if (this.instructions < 0) limit('推导记录过长');
  }
}


export class Pool {
  nodes = new Map();
  constructor(budget) { this.budget = budget; }
  intern(key, op, a, b, k, name) {
    this.budget.spend();
    const cached = this.nodes.get(key);
    if (cached !== undefined) return cached;
    if (this.nodes.size >= LIMITS.pool) limit('项的总数超过上限');
    const depth = 1 + Math.max(a?.depth || 0, b?.depth || 0);
    if (depth > LIMITS.depth) limit('项嵌套过深');
    let text = name;
    if (op === 'M') text = product(a.text,k,b.text);
    else if (op !== 'name') {
      let base = a, count = 1;
      while (base.op === op && count < LIMITS.axis) { base = base.a; count++; }
      text = unary(op,base.text,count);
    }
    if (text.length > LIMITS.width) limit('展开后的项过长');
    const node = Object.freeze({ id: this.nodes.size, op, a, b, k, name, text, depth });
    this.nodes.set(key, node);
    return node;
  }
  name(x) { return this.intern('N:' + x, 'name', null, null, 0, x); }
  unary(op, x, count = 1) {
    if (!['s','t','I'].includes(op) || !Number.isInteger(count) || count < 0 || count > LIMITS.axis)
      throw new Issue('syntax', '一元运算或迭代次数有误');
    for (let i = 0; i < count; i++) x = this.intern(op + x.id, op, x, null, 0);
    return x;
  }
  // The elaborator checks the guard *before* calling this. The finite table only
  // adds lower-axis composites licensed by a formed composite (1.1.19, 1.1.263).
  product(y, k, x) {
    if (!Number.isInteger(k) || k < 1 || k > LIMITS.axis)
      throw new Issue('syntax', '复合轴应为正整数');
    return this.intern('M:' + k + ':' + y.id + ':' + x.id, 'M', y, x, k);
  }
}

// 1.1.262. Expansion visits the literal subterms D₀ once, never a recursive
// closure under arbitrary s,t. Local numbers are stable under proof replay.
export function fragment(scope, lhs, rhs) {
  const { pool, names, equations } = scope;
  const D = [], index = new Map(), B = [], J = [], M = [], G = [], H = [], N = [];
  function put(z) {
    const hit = index.get(z);
    if (hit !== undefined) return hit;
    if (D.length >= LIMITS.fragment) limit('单项的有限表过大');
    const id = D.length;
    D.push(z);
    index.set(z, id);
    return id;
  }
  function literal(t) {
    if (index.has(t)) return index.get(t);
    if (t.a) literal(t.a);
    if (t.b) literal(t.b);
    return put(t);
  }
  for (const [name, x] of names) N.push([name, literal(x)]);
  for (const { a, b, line } of equations) H.push([literal(a), literal(b), line]);
  const left = literal(lhs), right = literal(rhs), base = D.length;
  const boundary = (z, a, b) => B.push([put(z), put(a), put(b)]);
  function tower(w, k) {
    const s = [w], t = [w];
    for (let j = 0; j < k; j++) {
      s.push(pool.unary('s', s[j]));
      t.push(pool.unary('t', t[j]));
      boundary(s[j], s[j + 1], t[j + 1]);
      if (j) boundary(t[j], s[j + 1], t[j + 1]);
    }
    return { s, t };
  }
  for (let i = 0; i < base; i++) {
    const z = D[i], { op, a, b, k } = z;
    if (op === 's' || op === 't') boundary(a, pool.unary('s', a), pool.unary('t', a));
    if (op === 'I') {
      J.push([put(a), i]);
      boundary(z, a, a);
    }
    if (op !== 'M') continue;
    const y = tower(a, k), x = tower(b, k);
    G.push([put(y.s[k]), put(x.t[k]), i]);
    const lower = (face, j) => pool.product(y[face][j], k - j, x[face][j]);
    for (let j = 0; j < k; j++) {
      const s = j + 1 === k ? x.s[k] : lower('s', j + 1);
      const t = j + 1 === k ? y.t[k] : lower('t', j + 1);
      for (const face of j ? ['s', 't'] : ['s']) {
        const c = lower(face, j);
        M.push([k - j, put(c.a), put(c.b), put(c)]);
        boundary(c, s, t);
      }
    }
  }
  pool.budget.spend(B.length + M.length + D.length);
  // Search gets read-only premises. In particular it cannot retarget the goal.
  for (const rows of [B,J,M,G,H,N]) {
    rows.forEach(Object.freeze);
    Object.freeze(rows);
  }
  Object.freeze(D);
  return Object.freeze({ D, B, J, M, G, H, N, base, left, right, budget: pool.budget });
}
