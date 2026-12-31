// SM5.6–17. One active name, ell = 3, J = {2}. All recorded arrows have
// their declared orientation, even when a path traverses them backwards.

// The certificate and the claim use JSON data only. Object key order is immaterial.
function sameData(x, y) {
  if (Object.is(x, y)) return true;
  if (!x || !y || typeof x !== 'object' || typeof y !== 'object') return false;
  if (Array.isArray(x) !== Array.isArray(y)) return false;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && (!Array.isArray(x) || x.length === y.length)
    && keys.every(key => Object.hasOwn(y, key) && sameData(x[key], y[key]));
}

const FORMAT = 'SM5-tree/1';
const MAX_NODES = 4096, MAX_DEPTH = 256, MAX_STEPS = 4096;
const controls = ['r', 't', 'u'];
const need = (test, message) => { if (!test) throw Error(message); };
const fields = (obj, keys) => obj !== null && typeof obj === 'object' && !Array.isArray(obj)
  && Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key));
const isLabel = t => t === 'Lr' || t === 'Lt' || t === 'Lu';
const expr = t => t === 'x' || t === 'O' || t.expr === true;

// Keep every composition as a binary node, including cP = Lc @3 P.
// A tree may temporarily contain (Lc @1 Lc) @3 (P @1 Q).
function node(k, L, R) {
  const size = 1 + (L.size ?? 1) + (R.size ?? 1);
  const depth = 1 + Math.max(L.depth ?? 0, R.depth ?? 0);
  need(size <= MAX_NODES && depth <= MAX_DEPTH, '树的大小或深度超过实现上限。');
  return { k, L, R, size, depth, expr: (k === 3 ? isLabel(L) : expr(L)) && expr(R) };
}
const plus = (a, b) => node(1, a, b);
const second = (a, b) => node(2, a, b);
const action = (c, x) => node(3, 'L' + c, x);
const word = (w, x) => [...w].reduceRight((t, c) => action(c, t), x);
function same(a, b) {
  return a === b || (a.k && a.k === b.k && same(a.L, b.L) && same(a.R, b.R)) || false;
}
function sub(p, q) {
  if (p === 'x') return q;
  return p.k ? node(p.k, sub(p.L, q), sub(p.R, q)) : p;
}
function expand(t, depth = 0) {
  need(depth <= MAX_DEPTH, '输入嵌套过深。');
  if (t === 'x' || t === 'O') return t;
  need(Array.isArray(t), '叶子须为 "x" 或 "O"。');
  const [op, a, b] = t, child = v => expand(v, depth + 1);
  if (controls.includes(op) && t.length === 2) return action(op, child(a));
  if (op === 'word' && t.length === 3 && typeof a === 'string' && /^[rtu]*$/.test(a)) {
    need(a.length <= MAX_DEPTH, '控制字过长。');
    return word(a, child(b));
  }
  if (t.length === 3 && (op === '+1' || op === '+2')) return node(Number(op[1]), child(a), child(b));
  if (t.length === 3 && op === 'sub') return sub(child(a), child(b));
  throw Error('运算或参数有误。只允许 +1、+2、r、t、u、word、sub。');
}

// SM5.17. This count uses no path planner. A trailing u cancels the last
// remaining face, or starts another leading u when no face remains.
function canonical(w) {
  let i = 0, j = 0, first;
  for (const c of w) {
    if (c === 'u') { if (j) j--; else i++; }
    else { if (!j) first = c; j++; }
  }
  return 'u'.repeat(i) + (j ? first.repeat(j) : '');
}
function count(t, prefix = '', out = new Map()) {
  if (t === 'x') {
    const w = canonical(prefix);
    out.set(w, (out.get(w) ?? 0) + 1);
  } else if (t.k === 3) count(t.R, prefix + t.L[1], out);
  else if (t.k) { count(t.L, prefix, out); count(t.R, prefix, out); }
  return out;
}
function read(problem) {
  need(fields(problem, ['left', 'right']), '输入须恰有 left 与 right。');
  const left = expand(problem.left), right = expand(problem.right);
  const a = count(left), b = count(right);
  const records = [...new Set([...a.keys(), ...b.keys()])].sort().map(w =>
    ({ word: w, left: a.get(w) ?? 0, right: b.get(w) ?? 0 }));
  const differences = records.filter(x => x.left !== x.right)
    .map(x => ({ ...x, delta: x.left - x.right }));
  const claim = { format: FORMAT, connected: !differences.length, congruent: same(left, right),
    records, differences };
  return { left, right, claim };
}

// The complete primitive rule table. A pattern variable can only be filled
// by an expression of SM5.2. The special contraction has boundary Bc.
const [P, Q, A, B, C, D] = ['$P', '$Q', '$A', '$B', '$C', '$D'];
const rules = new Map();
function rule(id, from, to, face = 'b') { rules.set(id, { from, to, face }); }
for (const k of [1, 2]) {
  rule('unitL' + k, node(k, 'O', P), P);
  rule('unitR' + k, node(k, P, 'O'), P);
}
rule('rectangle', second(plus(A, B), plus(C, D)), plus(second(A, C), second(B, D)));
for (const c of controls) {
  const l = 'L' + c;
  rule('contract.' + c, plus(l, l), l, 'B' + c);
  rule('zero.' + c, action(c, 'O'), 'O');
  rule('rectangle.' + c, node(3, plus(l, l), plus(P, Q)), plus(action(c, P), action(c, Q)));
}
for (const [a, b] of [['ru', ''], ['tu', ''], ['rr', 'rt'], ['tr', 'tt']])
  rule(a, word(a, P), word(b, P));

function match(pattern, t, env) {
  if (pattern[0] === '$') {
    if (!expr(t)) return false;
    if (env.has(pattern)) return same(env.get(pattern), t);
    env.set(pattern, t);
    return true;
  }
  if (!pattern.k) return pattern === t;
  return pattern.k === t.k && match(pattern.L, t.L, env) && match(pattern.R, t.R, env);
}
function fill(pattern, env) {
  if (pattern[0] === '$') return env.get(pattern);
  return pattern.k ? node(pattern.k, fill(pattern.L, env), fill(pattern.R, env)) : pattern;
}
function locate(t, at) {
  const context = [];
  for (const side of at) {
    need(t.k, '路径越过了叶子。');
    context.push({ side, k: t.k, fixed: side === 'L' ? t.R : t.L });
    t = t[side];
  }
  return { local: t, context: context.reverse() };
}
const put = (t, f) => f.side === 'L' ? node(f.k, t, f.fixed) : node(f.k, f.fixed, t);

// A compact witness specifies only a primitive rule, traversal and path.
// Both instances and every fixed sibling are reconstructed from the input.
function advance(before, step) {
  need(fields(step, ['at', 'rule', 'dir']) && typeof step.at === 'string'
    && step.at.length <= MAX_DEPTH && /^[LR]*$/.test(step.at)
    && [1, -1].includes(step.dir) && rules.has(step.rule), '步骤的位置、方向或规则有误。');
  const { local, context } = locate(before, step.at);
  const schema = rules.get(step.rule), positive = step.dir === 1, env = new Map();
  need(match(positive ? schema.from : schema.to, local, env), '指定方向的局部图形不匹配。');
  const from = fill(schema.from, env), to = fill(schema.to, env);
  const after = context.reduce(put, positive ? to : from);
  return { before, after, from, to, context, face: schema.face, step };
}

// Derived moves are search macros only. None of their names is a valid rule.
const step = (rule, at = '', dir = 1) => ({ rule, at, dir });
const reverse = path => [...path].reverse().map(s => step(s.rule, s.at, -s.dir));
const under = (at, path) => path.map(s => step(s.rule, at + s.at, s.dir));
const changeAxis = [
  step('unitR1', 'L', -1), step('unitL1', 'R', -1), step('rectangle'),
  step('unitR2', 'L'), step('unitL2', 'R'),
];
const transpose = [
  ...reverse(changeAxis), step('unitL1', 'L', -1), step('unitR1', 'R', -1),
  step('rectangle'), step('unitL2', 'L'), step('unitR2', 'R'),
];
const associate = [
  ...reverse(changeAxis), step('unitL1', 'R', -1), step('rectangle'),
  step('unitR2', 'L'), ...under('R', changeAxis),
];

function append(path, s) {
  const last = path.at(-1);
  if (last && last.rule === s.rule && last.at === s.at && last.dir === -s.dir) path.pop();
  else path.push(s);
  need(path.length <= MAX_STEPS, '比较折线超过实现步数上限。');
}
function normalize(tree) {
  const path = [];
  const get = at => locate(tree, at).local;
  function take(s) {
    tree = advance(tree, s).after;
    append(path, s);
  }
  const use = (at, moves) => under(at, moves).forEach(take);
  function distribute(at) {
    const { L, R } = get(at), c = L[1];
    if (R === 'O') take(step('zero.' + c, at));
    else if (R.k === 1) {
      take(step('contract.' + c, at + 'L', -1));
      take(step('rectangle.' + c, at));
      distribute(at + 'L');
      distribute(at + 'R');
    }
  }
  function flatten(at) {
    const { k } = get(at);
    if (!k) return;
    if (k === 3) { flatten(at + 'R'); distribute(at); return; }
    flatten(at + 'L');
    flatten(at + 'R');
    const { L, R } = get(at);
    if (L === 'O') { take(step('unitL' + k, at)); return; }
    if (R === 'O') { take(step('unitR' + k, at)); return; }
    if (k === 2) use(at, changeAxis);
    while (get(at).L.k === 1) { use(at, associate); at += 'R'; }
  }
  function reduceWord(at, term) {
    let w = '';
    while (term.k === 3) { w += term.L[1]; term = term.R; }
    need(term === 'x', '整理后仍有非活动叶。');
    for (let i; (i = w.search(/[rt]u/)) >= 0;) {
      take(step(w.slice(i, i + 2), at + 'R'.repeat(i)));
      w = w.slice(0, i) + w.slice(i + 2);
    }
    for (let i = 0; i + 1 < w.length; i++) {
      if (w[i] === 'u' || w[i] === w[i + 1]) continue;
      const r = w[i] === 'r';
      take(step(r ? 'rr' : 'tr', at + 'R'.repeat(i), r ? -1 : 1));
      w = w.slice(0, i + 1) + w[i] + w.slice(i + 2);
    }
    return w;
  }
  flatten('');
  if (tree !== 'O') {
    const keys = [];
    let at = '';
    while (get(at).k === 1) {
      keys.push(reduceWord(at + 'L', get(at).L));
      at += 'R';
    }
    keys.push(reduceWord(at, get(at)));
    for (let end = 1; end < keys.length; end++) {
      for (let j = end; j && keys[j - 1] > keys[j]; j--) {
        const p = 'R'.repeat(j - 1);
        if (j === keys.length - 1) use(p, transpose);
        else {
          use(p, reverse(associate));
          use(p + 'L', transpose);
          use(p, associate);
        }
        [keys[j - 1], keys[j]] = [keys[j], keys[j - 1]];
      }
    }
  }
  return { tree, path };
}

export function propose(problem) {
  const { left, right, claim } = read(problem);
  const steps = [];
  if (claim.connected && !claim.congruent) {
    const a = normalize(left), b = normalize(right);
    need(same(a.tree, b.tree), '两条整理路径未达到同一棵树。');
    for (const s of [...a.path, ...reverse(b.path)]) append(steps, s);
  }
  return { ...claim, steps };
}

// Emit the two SM5.1 kinds of local equations only. Aliases identify
// literally identical subtrees. A lift is expressed as a composite, never
// by declaring another arrow with the desired outer endpoints.
const compose = (y, x, k) => `compose(${y}, ${x}, axis=${k})`;
function sheet(title) {
  const lines = ['// ' + title, 'let a = cell()', 'let h = arrow(a, a)',
    'let b = identity(h)', 'let O = identity(b)', 'assume compose(b, b, axis=1) == b'];
  for (const c of controls) lines.push(
    `let g${c} = arrow(a, a)`, `let B${c} = identity(g${c})`, `let L${c} = identity(B${c})`,
    `assume compose(B${c}, b, axis=2) == b`);
  lines.push('let x = arrow(b, b)', '');
  const names = new Map();
  function emit(t) {
    if (!t.k) return t;
    const code = compose(emit(t.L), emit(t.R), t.k);
    if (!names.has(code)) {
      const name = 'p' + names.size;
      names.set(code, name);
      lines.push(`let ${name} = ${code}`);
    }
    return names.get(code);
  }
  return { lines, emit };
}
const boundary = (eta, a, b) => `prove boundary(${eta}, ${a}, ${b})`;
function baseSource(left, right) {
  const { lines, emit } = sheet('SM5.1–3  两端的形成与原始同余');
  const a = emit(left), b = emit(right);
  lines.push(boundary(a, 'b', 'b'), boundary(b, 'b', 'b'), `compare(${a}, ${b})`);
  return lines.join('\n') + '\n';
}
function stepSource(n, move) {
  const { before, after, from, to, face, step: s, context } = move;
  const direction = s.dir === 1 ? '正读' : '逆读';
  const { lines, emit } = sheet(`SM5.6–7  第 ${n} 步  ${s.rule}  ${direction}  位置 ${s.at || '根'}`);
  const start = emit(before), end = emit(after);
  let src = emit(from), dst = emit(to), witness = 'eta' + n;
  lines.push('', `// 整树从 ${start} 走到 ${end}。比较箭保持规则所列方向。`,
    boundary(src, face, face), boundary(dst, face, face),
    `let ${witness} = arrow(${src}, ${dst})`, boundary(witness, src, dst));
  let a = from, b = to;
  for (const [i, f] of context.entries()) {
    const fixed = `identity(${emit(f.fixed)})`;
    const lifted = f.side === 'L' ? compose(witness, fixed, f.k + 1) : compose(fixed, witness, f.k + 1);
    witness = 'carry' + (i + 1);
    a = put(a, f);
    b = put(b, f);
    src = emit(a);
    dst = emit(b);
    lines.push(`let ${witness} = ${lifted}`, boundary(witness, src, dst));
  }
  need((s.dir === 1 ? src === start && dst === end : src === end && dst === start),
    '搬运到根的实际端点与折线不符。');
  return lines.join('\n') + '\n';
}

// Structural replay is independent of normalize and propose. The CLI also
// sends every emitted document to both ShirLean entry points below.
export function checkPath(problem, certificate, visit) {
  const { left, right, claim } = read(problem);
  need(fields(certificate, [...Object.keys(claim), 'steps']), '折线证书字段有误。');
  const { steps, ...reported } = certificate;
  need(sameData(claim, reported), '重数、记录或结论与输入不符。');
  need(Array.isArray(steps) && steps.length <= MAX_STEPS, '步骤格式或数量有误。');
  need(claim.connected || !steps.length, '记录有差异时不能附比较折线。');
  visit?.(0, baseSource(left, right));
  if (!claim.connected) return;
  let tree = left;
  for (const [i, s] of steps.entries()) {
    try {
      const move = advance(tree, s);
      visit?.(i + 1, stepSource(i + 1, move));
      tree = move.after;
    } catch (error) { throw Error(`第 ${i + 1} 步  ${error.message}`); }
  }
  need(same(tree, right), '折线末项与右侧原树不一致。');
}

export function verifyPath(problem, certificate, check, replay, stepNumber, inspectSource) {
  let documents = 0, judgments = 0, source;
  function checked(result) {
    if (!result.ok) {
      const e = result.issue;
      throw Error(`ShirLean ${result.mode} 第 ${e.line} 行 [${e.code}] ${e.message}`);
    }
    return result;
  }
  checkPath(problem, certificate, (n, code) => {
    inspectSource?.(n, code);
    const proof = checked(check(code)).certificate;
    const verified = checked(replay(code, proof));
    if (!n) {
      const question = verified.rows.at(-1).checks.at(-1);
      need(question.expected === null && question.equal === certificate.congruent, '原始同余结果不符。');
    }
    if (n === stepNumber) source = code;
    documents++;
    judgments += verified.stats.equal + verified.stats.separated;
  });
  need(stepNumber === undefined || source !== undefined, '没有这个步骤。第 0 步为原表。');
  return { valid: true, connected: certificate.connected, congruent: certificate.congruent,
    steps: certificate.steps.length, documents, judgments, ...(source ? { source } : {}) };
}

export const demo = {
  left: ['sub', ['r', 'x'], ['+2', ['u', 'x'], ['+1', 'O', ['u', 'x']]]],
  right: ['+1', 'x', 'x'],
};
