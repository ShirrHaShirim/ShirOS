// A raw single-name tree is "z", ["I", P] or [k, P, Q]. No equations
// are added. ShirLean checks all joins again, including projected subtrees.
export function axisSource(left, right) {
  const MAX_NODES = 255, MAX_NESTING = 64, MAX_LAYERS = 24;
  function fail(code, path, message) {
    const ErrorType = code === 'limit' ? RangeError : TypeError;
    throw Object.assign(new ErrorType(path + '　' + message), { code, path });
  }
  function size(nodes, nesting, path) {
    if (nodes > MAX_NODES || nesting > MAX_NESTING)
      fail('limit', path, '每棵原树及代入结果展开后最多 255 个节点，嵌套最多 64 层。');
  }

  // Intern syntax, not values in a quotient. Both repeated argument positions
  // remain in every composite even if they refer to the same node.
  const z = { id: 0, d: 0, size: 1, nesting: 0, pure: true, flat: true };
  const nodes = new Map();
  function make(op, a, b, path) {
    const key = op + ':' + a.id + ':' + (b?.id ?? '');
    if (nodes.has(key)) return nodes.get(key);
    const count = 1 + a.size + (b?.size ?? 0);
    const nesting = 1 + Math.max(a.nesting, b?.nesting ?? 0);
    size(count, nesting, path);
    const lift = op === 'I', d = a.d + Number(lift);
    if (d > MAX_LAYERS) fail('limit', path, '两棵树的层数之和最多为 24。');
    if (!lift) {
      if (a.d !== b.d)
        fail('depth', path, `两支的层数不同，左为 ${a.d}，右为 ${b.d}。`);
      if (op < 1 || op > d)
        fail('axis', path, `第 ${op} 轴在第 ${d} 层不可用，轴号须为不超过层数的正整数。`);
      let x = a, y = b;
      for (let j = 0; j < op; j++) { x = face(x); y = face(y); }
      if (x !== y) fail('faces', path, `两支各取 ${op} 次面后原树不同，不能沿第 ${op} 轴接合。`);
    }
    const t = { id: nodes.size + 1, op, a, b, d, size: count, nesting,
      pure: lift && a.pure, flat: lift ? a.pure : a.flat && b.flat };
    nodes.set(key, t);
    return t;
  }
  function face(t) {
    if (t.op === 'I') return t.a;
    if (!t.face) {
      // At axis 1 the two projected children are identical by the guard.
      t.face = t.op === 1 ? face(t.a) : make(t.op - 1, face(t.a), face(t.b), '浅面');
    }
    return t.face;
  }
  function read(tree, path) {
    let visits = 0;
    const active = new Set();
    function visit(t, at, level) {
      size(++visits, level, at);
      if (t === 'z') return z;
      const array = Array.isArray(t), op = array ? t[0] : undefined;
      const lift = array && t.length === 2 && op === 'I';
      const composite = array && t.length === 3 && Number.isSafeInteger(op);
      if ((!lift && !composite) || Object.keys(t).length !== t.length ||
          !Object.hasOwn(t, 0) || !Object.hasOwn(t, 1) || (composite && !Object.hasOwn(t, 2)))
        fail('shape', at, '请用 "z"、["I", P] 或 [整数轴, P, Q]。');
      if (active.has(t)) fail('shape', at, '树不能循环引用自身。');
      active.add(t);
      const a = visit(t[1], at + '[1]', level + 1);
      const b = lift ? null : visit(t[2], at + '[2]', level + 1);
      active.delete(t);
      return make(op, a, b, at);
    }
    return visit(tree, path, 0);
  }
  const P = read(left, '$.left'), Q = read(right, '$.right');
  if (P.d + Q.d > MAX_LAYERS) fail('limit', '$', '两棵树的层数之和最多为 24。');

  // In the second operation stop at the entire E_d, before descending into I.
  function fill(outer, inner, flat, path) {
    const memo = new Map();
    function put(t) {
      if (flat ? t.pure : t === z) return inner;
      if (!memo.has(t)) memo.set(t, make(t.op, put(t.a), t.b ? put(t.b) : null, path));
      return memo.get(t);
    }
    return put(outer);
  }
  const stars = [fill(P, Q, false, 'P * Q'), fill(Q, P, false, 'Q * P')];
  const diamonds = P.d === Q.d && P.flat && Q.flat
    ? [fill(P, Q, true, 'P ⋄ Q'), fill(Q, P, true, 'Q ⋄ P')] : null;

  const lines = [
    '// 单名原树　只用 z、恒等提升和正轴复合。',
    '// 每次取源和取靶都与同一棵浅树核对。相同子树共用名字。',
    'let z = cell()'
  ];
  let serial = 0;
  const names = new Map([[z, 'z']]);
  function name(t, preferred) {
    if (names.has(t)) return names.get(t);
    const a = name(t.a);
    const rhs = t.op === 'I' ? `identity(${a})` :
      `compose(${a}, ${name(t.b)}${t.op === 1 ? '' : ', axis=' + t.op})`;
    const key = preferred || 'u' + ++serial;
    lines.push(`let ${key} = ${rhs}`);
    names.set(t, key);
    return key;
  }
  function root(t, key) {
    const actual = name(t, key);
    if (actual !== key) lines.push(`let ${key} = ${actual}`);
  }
  function boundaries(t, key) {
    if (!t.d) {
      lines.push(`prove ${key} == z`);
      return;
    }
    let top = key;
    for (let j = 1; t !== z; j++) {
      t = face(t);
      const next = name(t, key + 'Face' + j);
      lines.push(`prove source(${top}) == ${next}`, `prove target(${top}) == ${next}`);
      top = next;
    }
  }
  function pair(title, a, b, x, y) {
    lines.push('', '// ' + title, `// ${x} 在第 ${a.d} 层，${y} 在第 ${b.d} 层。`);
    root(a, x);
    root(b, y);
    boundaries(a, x);
    boundaries(b, y);
    lines.push(a === b ? `prove ${x} == ${y}` : `separate(${x}, ${y})`);
  }
  pair('原树', P, Q, 'P', 'Q');
  pair('整树代入　P * Q 只把 P 的每个 z 换成 Q。反向同理。',
    ...stars, 'StarPQ', 'StarQP');
  if (diamonds) {
    pair(`同层代入　P ⋄ Q 把 P 的每个 E_${P.d} 整体换成 Q。反向同理。`,
      ...diamonds, 'DiamondPQ', 'DiamondQP');
  }
  const source = lines.join('\n') + '\n';
  const tokens = source.replace(/^\/\/.*$/gm, '').match(/\w+|==|\S/g);
  if (source.length > 65536 || lines.length >= 1000 || tokens.length > 12000)
    fail('limit', '$', '逐层核验超出 ShirLean 的原稿长度限制，请缩小输入树。');
  return source;
}
