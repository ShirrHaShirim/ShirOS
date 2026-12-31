// 单轴方格上的有向路径。原格的出现编号为 0,…,n−1。
// target 可取原格号排列，或另给一条 {vertices,labels} 路径。
// 每步 [a,b,c] 交换两段 [a,b) 和 [b,c)，两侧都须留下非空的路。
const PATH_SIZE = 256, PATH_REPLAY = 12000;

function pathError(code, message) {
  const Type = code === 'limit' ? RangeError : Error;
  throw Object.assign(new Type(message), { code });
}

function pathVector(input, name, limit) {
  if (!Array.isArray(input)) pathError('input', name + '须为数组。');
  if (input.length > limit) pathError('limit', '每条路径最多 256 支。');
  const out = [];
  for (let i = 0; i < input.length; i++) {
    const x = input[i];
    if (!Object.hasOwn(input, i) || !Number.isSafeInteger(x) || x < 0)
      pathError('input', name + '在位置 ' + i + ' 需要非负安全整数。');
    out.push(x);
  }
  return out;
}

function pathInput(vertices, labels, target) {
  const ends = new Map();
  let firstBad = null;
  function path(v, e, side) {
    v = pathVector(v, '顶点号', PATH_SIZE + 1);
    e = pathVector(e, '名字号', PATH_SIZE);
    if (v.length !== e.length + 1 && (v.length || e.length))
      pathError('input', '顶点数组须比名字数组多一项。');
    if (!e.length) firstBad ??= { code: 'empty', side, message: '空路不能写成非空接合项。' };
    for (let i = 0; i < e.length; i++) {
      const name = e[i], pair = [v[i], v[i + 1]], old = ends.get(name);
      if (old && (old[0] !== pair[0] || old[1] !== pair[1]))
        firstBad ??= { code: 'labels', side, index: i, name, expected: old, actual: pair,
          message: '名字 ' + name + ' 在两次出现时的源靶不同。' };
      else ends.set(name, pair);
    }
    return [v, e];
  }
  [vertices, labels] = path(vertices, labels, 'source');
  const n = labels.length;
  let targetVertices, targetLabels;
  if (Array.isArray(target)) {
    target = pathVector(target, '目标原格号', PATH_SIZE);
    if (target.length !== n || new Set(target).size !== n || target.some(j => j >= n))
      pathError('input', '目标须为原格号的一个排列，或另给一条含 vertices 和 labels 的路径。');
    targetLabels = target.map(j => labels[j]);
    targetVertices = n ? [vertices[target[0]]] : vertices.slice();
    for (let i = 0; i < n; i++) {
      const j = target[i], expected = targetVertices[i], actual = vertices[j];
      if (expected !== actual) {
        firstBad ??= { code: 'seam', side: 'target', index: i, left: target[i - 1], right: j,
          expected, actual, message: '目标位置 ' + i + ' 前一支的靶与下一支的源不同。' };
        targetVertices = null;
        break;
      }
      targetVertices.push(vertices[j + 1]);
    }
  } else {
    [targetVertices, targetLabels] = path(target?.vertices, target?.labels, 'target');
    target = null;
  }
  return { vertices, labels, target, targetVertices, targetLabels, firstBad };
}

// 回放只用原箭的实际端点、名字及给出的三道切口，不计算置换符号。
export function replayPath(vertices, labels, target, steps) {
  const input = pathInput(vertices, labels, target);
  if (input.firstBad) pathError(input.firstBad.code, input.firstBad.message);
  if (!Array.isArray(steps)) pathError('certificate', '请给出三切口步骤数组。');
  if (steps.length > PATH_REPLAY) pathError('limit', '回放最多 12000 步。');
  const n = input.labels.length, v = input.vertices;
  const word = Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (!Array.isArray(s) || s.length !== 3) pathError('certificate', '步骤 ' + i + ' 须给三个切口。');
    const [a, b, c] = s;
    if (![a, b, c].every(Number.isSafeInteger) || !(1 <= a && a < b && b < c && c < n))
      pathError('certificate', '步骤 ' + i + ' 的四段必须都非空。');
    if (v[word[a]] !== v[word[b]] || v[word[b]] !== v[word[c]])
      pathError('seam', '步骤 ' + i + ' 的两段没有在同一顶点往返。');
    const first = word.slice(a, b), second = word.slice(b, c);
    word.splice(a, c - a, ...second, ...first);
    for (let j = 1; j < n; j++) if (v[word[j - 1] + 1] !== v[word[j]])
      pathError('seam', '步骤 ' + i + ' 后位置 ' + j + ' 处不能接合。');
  }
  if (word[0] !== 0 || word[n - 1] !== n - 1 || input.targetLabels.length !== n)
    pathError('certificate', '首末原格或目标路长度不合。');
  for (let i = 0; i < n; i++) {
    const j = word[i];
    if (input.labels[j] !== input.targetLabels[i] || v[j] !== input.targetVertices[i] ||
        v[j + 1] !== input.targetVertices[i + 1])
      pathError('certificate', '终局在位置 ' + i + ' 与目标的名字或源靶不同。');
  }
  return word;
}

function pathNext(word) {
  const next = Array(word.length);
  for (let i = 1; i < word.length; i++) next[word[i - 1]] = word[i];
  return next;
}

// 初始顺序中 x 后继为 x+1。按进入号递增读目标后继，数逆序即可。
function pathSign(next) {
  let sign = 1;
  for (let i = 0; i < next.length; i++) for (let j = 0; j < i; j++) if (next[j] > next[i]) sign = -sign;
  return sign;
}

function pathForest(vertices, groups, report) {
  const incoming = new Map(), graph = new Map(), next = pathNext(report.initialTarget);
  for (let i = 0; i + 2 < vertices.length; i++) {
    const v = vertices[i + 1];
    if (!incoming.has(v)) { incoming.set(v, []); graph.set(v, []); }
    incoming.get(v).push(i);
  }
  const signs = new Map();
  for (const [vertex, ids] of incoming) {
    const order = ids.map(i => next[i]), sign = pathSign(order);
    signs.set(vertex, sign);
    report.rows.push({ vertex, incoming: ids, sourceNext: ids.map(i => i + 1), targetNext: order,
      sign, adjustedSign: null, adjustedNext: null, mismatch: null });
  }
  // 只取内部同名的前两次。自环的两次变号在同一顶点抵消。
  for (const ids of groups.values()) if (ids.length > 1) {
    const [a, b] = ids, x = vertices[a], y = vertices[a + 1];
    if (x === y) continue;
    graph.get(x).push({ to: y, a, b });
    graph.get(y).push({ to: x, a, b });
  }
  const seen = new Set(), branches = [];
  for (const root of incoming.keys()) if (!seen.has(root)) {
    const component = [root];
    seen.add(root);
    let sign = 1;
    for (const v of component) {
      sign *= signs.get(v);
      for (const { to, a, b } of graph.get(v)) if (!seen.has(to)) {
        seen.add(to);
        component.push(to);
        branches.push({ parent: v, child: to, a, b });
      }
    }
    report.components.push({ vertices: component, sign });
  }
  const odd = report.components.find(c => c.sign < 0);
  if (odd) return { code: 'parity', vertices: odd.vertices, sign: -1,
    message: '该分量的符号之积为负，同名配对不能把每个顶点都调成正号。' };
  const goal = report.initialTarget.slice();
  for (const { parent, child, a, b } of branches.reverse()) if (signs.get(child) < 0) {
    const i = goal.indexOf(a), j = goal.indexOf(b);
    [goal[i], goal[j]] = [goal[j], goal[i]];
    signs.set(child, 1);
    signs.set(parent, -signs.get(parent));
    report.flips.push([a, b]);
  }
  const adjusted = pathNext(goal);
  report.basicBound = report.lowerBound = 0;
  for (const row of report.rows) {
    row.adjustedNext = row.incoming.map(i => adjusted[i]);
    row.adjustedSign = pathSign(row.adjustedNext);
    if (row.adjustedSign !== 1) pathError('invariant', '调号后仍有负号顶点。');
    row.mismatch = row.sourceNext.filter((x, i) => x !== row.adjustedNext[i]).length;
    report.basicBound += Math.max(0, row.mismatch - 1);
    report.lowerBound += Math.ceil(row.mismatch / 3);
  }
  // 固定这一配对后，每步至多动三处。最后一轮的四段只差一次对调。
  report.bound = Math.max(0, report.basicBound - 1);
  report.adjustedTarget = goal;
  return null;
}

function pathCuts(word, triple) {
  return triple.map(x => word.indexOf(x) + 1).sort((a, b) => a - b);
}

// 若 x 所要的后继目前在 y 后，取 x,y 以及该圈中 y 的下一枚。
// 只要 y 不是 x 的直接前驱，交换这三切口间的两段便使 x 合上。
function improvePath(word, own, other, wrong) {
  const circle = word.filter(x => wrong.has(x)), n = circle.length;
  const index = new Map(circle.map((x, i) => [own[x], i]));
  for (let i = 0; i < n; i++) {
    const j = index.get(other[circle[i]]);
    if (j === undefined || i === j) pathError('invariant', '局部后继不再构成错排。');
    if (j !== (i + n - 1) % n)
      return pathCuts(word, [circle[i], circle[j], circle[(j + 1) % n]]);
  }
  return null;
}

function pathPlan(report) {
  const { vertices, adjustedTarget: goal, bound } = report;
  let left = Array.from({ length: goal.length }, (_, i) => i), right = goal.slice();
  const forward = [], backward = [];
  function exchange(w, step, list) {
    const [a, b, c] = step;
    if (!(0 < a && a < b && b < c && c < w.length) ||
        vertices[w[a]] !== vertices[w[b]] || vertices[w[b]] !== vertices[w[c]])
      pathError('invariant', '没有找到同顶点的三个内部切口。');
    list.push(step);
    if (forward.length + backward.length > bound) pathError('invariant', '路径步数超过错配数给出的界。');
    return w.slice(0, a).concat(w.slice(b, c), w.slice(a, b), w.slice(c));
  }
  while (true) {
    const f = pathNext(left), h = pathNext(right);
    const wrong = new Set();
    let vertex;
    for (const x of left) if (f[x] !== h[x]) {
      vertex ??= vertices[x + 1];
      if (vertices[x + 1] === vertex) wrong.add(x);
    }
    if (!wrong.size) break;
    if (wrong.size < 3) pathError('invariant', '正号顶点出现不足三处的错配。');
    let a = improvePath(left, f, h, wrong);
    let b = a ? null : improvePath(right, h, f, wrong);
    if (!a && !b) {
      // 两圈次序相反，在两端选同三枚进入号，同时推进。
      const triple = [...wrong].slice(0, 3);
      a = pathCuts(left, triple);
      b = pathCuts(right, triple);
      report.doubleSteps++;
    }
    if (a) left = exchange(left, a, forward);
    if (b) right = exchange(right, b, backward);
  }
  if (left.some((x, i) => x !== right[i])) pathError('invariant', '两端的出现号没有会合。');
  report.meet = left;
  report.forwardCount = forward.length;
  report.backwardCount = backward.length;
  report.steps = forward.concat(backward.reverse().map(([a, b, c]) => [a, a + c - b, c]));
}

export function pathPasting(vertices, labels, target) {
  const input = pathInput(vertices, labels, target);
  const { vertices: v, labels: a, targetLabels: b, firstBad } = input, n = a.length;
  const report = { ...input, formed: !firstBad, reachable: firstBad ? null : false, reason: firstBad,
    initialTarget: null, adjustedTarget: null, rows: [], components: [], flips: [],
    lowerBound: null, basicBound: null, bound: null,
    forwardCount: 0, backwardCount: 0, doubleSteps: 0, meet: null, steps: [], final: null };
  if (firstBad) return report;
  function no(code, message, detail) {
    report.reason = { code, message, ...detail };
    return report;
  }
  if (n !== b.length) return no('length', '两路长度不同。', { left: n, right: b.length });
  if (a[0] !== b[0]) return no('first', '首支的名字不同。', { left: a[0], right: b[0] });
  if (a[n - 1] !== b[n - 1]) return no('last', '末支的名字不同。', { left: a[n - 1], right: b[n - 1] });
  const groups = new Map(), count = new Map();
  for (let i = 1; i < n - 1; i++) {
    if (!groups.has(a[i])) groups.set(a[i], []);
    groups.get(a[i]).push(i);
    count.set(b[i], (count.get(b[i]) || 0) + 1);
  }
  for (const [name, ids] of groups) if (ids.length !== (count.get(name) || 0))
    return no('count', '内部名字 ' + name + ' 的重数不同。', { name, left: ids.length, right: count.get(name) || 0 });
  // 即使首末支也在内部出现，首末原格号仍固定，只有内部可另作配对。
  const initial = Array.from({ length: n }, (_, i) => i), seen = new Map();
  for (let i = 1; i < n - 1; i++) {
    const index = seen.get(b[i]) || 0;
    initial[i] = groups.get(b[i])[index];
    seen.set(b[i], index + 1);
  }
  report.initialTarget = initial;
  report.target ??= initial.slice();
  report.reason = pathForest(v, groups, report);
  if (report.reason) return report;
  pathPlan(report);
  report.final = replayPath(v, a, report.target, report.steps);
  if (report.final.some((x, i) => x !== report.adjustedTarget[i]))
    pathError('invariant', '回验所得的出现号与调号结果不同。');
  report.reachable = true;
  return report;
}
