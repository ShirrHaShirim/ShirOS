// Explicit finite permutation certificates for routes. Independent of the ShirLean kernel.
// A step acts on the result of every preceding step. Never reverse the input word.
const MAX_DEGREE = 512, MAX_VERTICES = 4096, MAX_EDGES = 4096, MAX_RELATIONS = 2048;
const MAX_LABEL = 128, MAX_STEPS = 65536, MAX_WORK = 4194304;

class InvalidRoute extends Error {}
function requireRoute(ok, message) {
  if (!ok) throw new InvalidRoute(message);
}

// Read each field once, without invoking getters or treating inherited data as input.
function field(obj, key, where) {
  const p = Object.getOwnPropertyDescriptor(obj, key);
  requireRoute(p && Object.hasOwn(p, 'value') && p.enumerable, where + '缺少可直接读取的字段 ' + key + '。');
  return p.value;
}
function record(obj, keys, where) {
  requireRoute(obj !== null && typeof obj === 'object' && !Array.isArray(obj), where + '须为记录。');
  const proto = Object.getPrototypeOf(obj);
  requireRoute(proto === null || proto === Object.prototype, where + '须为普通记录。');
  requireRoute(Reflect.ownKeys(obj).length === keys.length, where + '字段不齐或含未识别字段。');
  return keys.map(k => field(obj, k, where));
}
function lengthOf(arr, max, where) {
  requireRoute(Array.isArray(arr), where + '须为数组。');
  const n = Object.getOwnPropertyDescriptor(arr, 'length')?.value;
  requireRoute(Number.isSafeInteger(n) && n >= 0 && n <= max, where + '超出长度上限 ' + max + '。');
  requireRoute(Reflect.ownKeys(arr).length === n + 1, where + '含空位或额外字段。');
  return n;
}
function name(s, where) {
  requireRoute(typeof s === 'string' && s.length > 0 && s.length <= MAX_LABEL &&
    s.trim() === s && !/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(s), where + '须为无首尾空白的有效名字，最长 128 个码元。');
  return s;
}
function edgeName(s, where) {
  const id = name(s, where);
  requireRoute(!id.startsWith('-'), where + '不能以负号开头。');
  return id;
}
function permutation(values, degree, where) {
  const size = lengthOf(values, MAX_DEGREE, where);
  requireRoute(size === degree, where + '的长度与点数 degree 不合。');
  const direct = new Uint16Array(degree), inverse = new Uint16Array(degree).fill(degree);
  for (let i = 0; i < degree; i++) {
    const v = field(values, i, where);
    requireRoute(Number.isSafeInteger(v) && v >= 0 && v < degree, where + '的第 ' + (i + 1) + ' 项超出置换范围或不是整数。');
    requireRoute(inverse[v] === degree, where + '有重复的像。');
    direct[i] = v;
    inverse[v] = i;
  }
  return {direct, inverse};
}

function inspect(spec) {
  const [degree, vertices, edges, relations, left, right] =
    record(spec, ['degree', 'vertices', 'edges', 'relations', 'left', 'right'], '题目');
  requireRoute(Number.isSafeInteger(degree) && degree > 0 && degree <= MAX_DEGREE,
    '点数 degree 须为 1 至 512 的整数。');
  const nv = lengthOf(vertices, MAX_VERTICES, '顶点列');
  const ne = lengthOf(edges, MAX_EDGES, '边列');
  const nr = lengthOf(relations, MAX_RELATIONS, '关系列');
  requireRoute(nv > 0, '至少要有一个顶点。');
  let stepsCount = 0;
  const overhead = degree * (ne + 2 * (nr + 1));
  requireRoute(overhead <= MAX_WORK, '置换表和路径数超出计算上限。');
  const points = new Set(), arrows = new Map();
  for (let i = 0; i < nv; i++) {
    const at = '第 ' + (i + 1) + ' 个顶点';
    const vertex = name(field(vertices, i, at), at);
    requireRoute(!points.has(vertex), at + '与前面的顶点重名。');
    points.add(vertex);
  }
  function vertex(v, at) {
    requireRoute(points.has(name(v, at)), at + '引用未声明的顶点。');
    return v;
  }
  for (let i = 0; i < ne; i++) {
    const at = '第 ' + (i + 1) + ' 条边';
    const [id, from, to, image] = record(field(edges, i, at), ['id', 'from', 'to', 'image'], at);
    edgeName(id, at + '的名字');
    requireRoute(!arrows.has(id) && !points.has(id), at + '与已有名字重复。');
    vertex(from, at + '的起点');
    vertex(to, at + '的终点');
    arrows.set(id, {from, to, ...permutation(image, degree, at + '的置换')});
  }

  function walk(path, where) {
    const [start, steps] = record(path, ['start', 'steps'], where);
    let end = vertex(start, where + '的起点');
    const count = lengthOf(steps, MAX_STEPS, where + '的步列');
    stepsCount += count;
    requireRoute(stepsCount <= MAX_STEPS, '全部路径合计超过 65536 步。');
    requireRoute(overhead + stepsCount * degree <= MAX_WORK, '逐步计算置换超出工作上限。');
    const image = Array.from({length: degree}, (_, i) => i);
    for (let i = 0; i < count; i++) {
      const at = where + '第 ' + (i + 1) + ' 步';
      const step = field(steps, i, at);
      requireRoute(typeof step === 'string' && step.length <= MAX_LABEL + 1, at + '不是有效的边号。');
      const backward = step.startsWith('-');
      const id = edgeName(backward ? step.slice(1) : step, at + '的边号');
      const edge = arrows.get(id);
      requireRoute(edge, at + '引用未声明的边。');
      requireRoute(end === (backward ? edge.to : edge.from), at + '的起点与前一位置不相接。');
      end = backward ? edge.from : edge.to;
      const action = backward ? edge.inverse : edge.direct;
      for (let j = 0; j < degree; j++) image[j] = action[image[j]];
    }
    return {start, end, image};
  }
  function pair(p, q, where) {
    const a = walk(p, where + '左路'), b = walk(q, where + '右路');
    requireRoute(a.start === b.start && a.end === b.end, where + '的两条路须同起讫。');
    const point = a.image.findIndex((value, i) => value !== b.image[i]);
    return {a, b, point};
  }
  for (let i = 0; i < nr; i++) {
    const at = '第 ' + (i + 1) + ' 条关系';
    const [p, q] = record(field(relations, i, at), ['left', 'right'], at);
    const {point} = pair(p, q, at);
    requireRoute(point < 0, at + '两路的置换在位置 ' + point + ' 不同。');
  }
  const {a, b, point} = pair(left, right, '目标');
  requireRoute(point >= 0, '目标两路的置换相同，这份赋值未能分离。');
  return {
    ok: true, degree, vertices: nv, edges: ne, relations: nr,
    start: a.start, end: a.end, leftImage: a.image, rightImage: b.image,
    witness: {point, left: a.image[point], right: b.image[point]}
  };
}

export function verifyRouteModel(spec) {
  try {
    return inspect(spec);
  } catch (err) {
    // A hostile object can throw an arbitrary value from a reflection trap.
    try {
      if (err instanceof InvalidRoute) return {ok: false, error: err.message};
    } catch {}
    return {ok: false, error: '无法读取这份路径赋值。'};
  }
}

export function routeCounterexample() {
  const path = (...steps) => ({start: 'o', steps});
  const unit = (...word) => ({left: path(...word), right: path()});
  return {
    degree: 5,
    vertices: ['o'],
    edges: [
      {id: 'x', from: 'o', to: 'o', image: [1, 0, 3, 2, 4]},
      {id: 'y', from: 'o', to: 'o', image: [2, 1, 4, 3, 0]}
    ],
    relations: [unit('x', 'x'), unit('y', 'y', 'y'), unit('x', 'y', 'x', 'y', 'x', 'y', 'x', 'y', 'x', 'y')],
    left: path('x'), right: path()
  };
}
