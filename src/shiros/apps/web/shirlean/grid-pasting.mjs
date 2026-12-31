// SM56。位置和原格号都从零起。D_i 把从 i 开始、各长 g 的两段对换。
// 12 × 12 最多 142 个内部位置，SM56.3 的构造至多用 10081 步。
const GRID_SIDE = 12, GRID_STEPS = 12000;

function gridError(code, message) {
  const ErrorClass = code === 'limit' ? RangeError : Error;
  throw Object.assign(new ErrorClass(message), { code });
}

function gridInput(p, q, g, options) {
  for (const [v, name, min] of [[p, '行数', 2], [q, '列数', 2], [g, '周期', 1]]) {
    if (!Number.isSafeInteger(v) || v < min) gridError('input', name + '须为不小于 ' + min + ' 的整数。');
    if (v > GRID_SIDE) gridError('limit', name + '最多为 12。');
  }
  if (!options || typeof options !== 'object' || Array.isArray(options))
    gridError('input', '重名设置须用含 labels 的对象。');
  const n = p * q, source = Array.from({ length: n }, (_, j) => j);
  const input = options.labels === undefined ? source : options.labels;
  if (!Array.isArray(input) || input.length !== n) gridError('labels', '请为每个原格给一个名字编号。');
  const phase = new Map(), labels = [];
  for (let j = 0; j < n; j++) {
    const name = input[j];
    if (!Object.hasOwn(input, j) || !Number.isSafeInteger(name) || name < 0)
      gridError('labels', '原格 ' + j + ' 的名字编号须为非负安全整数。');
    if (phase.has(name) && phase.get(name) !== j % g)
      gridError('labels', '原格 ' + j + ' 与另一相位的格同名，两支的出发点不同。');
    phase.set(name, j % g);
    labels.push(name);
  }
  const target = source.map(j => (j % p) * q + Math.floor(j / p));
  return { source, labels, target };
}

// index 是接缝右边的位置。0 与 n 分别核对整个字的首端与末端。
function badSeam(word, g, order) {
  const n = word.length;
  for (let index = 0; index <= n; index++) {
    const left = index ? word[index - 1] : null, right = index < n ? word[index] : null;
    const expected = left === null ? 0 : (left + 1) % g;
    const actual = right === null ? n % g : right % g;
    if (expected !== actual) return { order, index, left, right, expected, actual,
      message: '位置 ' + index + ' 前要求相位 ' + expected + '，实际为 ' + actual + '。' };
  }
  return null;
}

function phaseRow(c, g, labels, target) {
  const positions = [], first = new Map();
  let repeat = null;
  // 即使首格或末格与内部同名，也不能用它改变该列的符号。
  for (let j = c || g; j < labels.length - 1; j += g) {
    positions.push(j);
    const name = labels[j];
    if (first.has(name)) repeat ??= [first.get(name), j];
    else first.set(name, j);
  }
  const order = positions.map(j => target[j]);
  let inversions = 0;
  for (let i = 0; i < order.length; i++) for (let j = 0; j < i; j++)
    if (order[j] > order[i]) inversions++;
  return { phase: c, positions, target: order, inversions, sign: inversions % 2 ? -1 : 1,
    flexible: repeat !== null, repeat, flipped: false, adjustedSign: null };
}

function gridRoute(source, goal, rows, g, sign) {
  const word = source.slice(), steps = [];
  function move(i) {
    if (steps.length >= GRID_STEPS) gridError('limit', '方格改写超过 12000 步。');
    if (i < 1 || i + 2 * g >= word.length) gridError('invariant', '构造的方格没有留出首末两支。');
    for (let j = i; j < i + g; j++) [word[j], word[j + g]] = [word[j + g], word[j]];
    steps.push(i);
  }
  if (sign === -1) move(1);
  // 两步只轮换 a、a+g、a+2g，其他相位上的同一次换位已原路撤回。
  for (const { positions } of rows) {
    for (let j = 0; j + 2 < positions.length; j++) {
      const start = positions[j];
      let at = word.indexOf(goal[start]);
      while (at >= start + 2 * g) {
        at -= 2 * g;
        move(at + 1);
        move(at);
      }
      if (at === start + g) { move(start); move(start + 1); }
    }
  }
  if (word.some((x, i) => x !== goal[i])) gridError('invariant', '内部位置没有排到所选的同名配对。');
  return steps;
}

// 成功返回原格号排列。只按原题和步骤核对，不接受生成器的目标、调号或终局。
export function replayGrid(p, q, g, options = {}, steps) {
  const { source, target, labels } = gridInput(p, q, g, options);
  if (!Array.isArray(steps)) gridError('certificate', '请给出方格起始位置的数组。');
  if (steps.length > GRID_STEPS) gridError('limit', '回放最多 12000 步。');
  const bad = badSeam(source, g, 'source') || badSeam(target, g, 'target');
  if (bad) gridError('seam', bad.message);
  const n = p * q, word = source.slice();
  for (let step = 0; step < steps.length; step++) {
    const i = steps[step];
    if (!Object.hasOwn(steps, step) || !Number.isSafeInteger(i) || i < 1 || i + 2 * g > n - 1)
      gridError('certificate', '步骤 ' + step + ' 必须交换两段完整的周期，并保留首末两格。');
    const y = word.slice(i, i + g), z = word.slice(i + g, i + 2 * g);
    const at = (word[i - 1] + 1) % g;
    for (const block of [y, z]) {
      if (block[0] % g !== at || (block[g - 1] + 1) % g !== at)
        gridError('seam', '步骤 ' + step + ' 的两段没有在同一端点往返。');
    }
    word.splice(i, 2 * g, ...z, ...y);
    const issue = badSeam(word, g, 'step');
    if (issue) gridError('seam', '步骤 ' + step + ' 后，' + issue.message);
  }
  if (word[0] !== 0 || word[n - 1] !== n - 1) gridError('certificate', '首末两格须保持原位。');
  for (let j = 0; j < n; j++) {
    if (labels[word[j]] !== labels[target[j]])
      gridError('certificate', '终局位置 ' + j + ' 的名字与按列读取的名字不同。');
  }
  return word;
}

export function gridPasting(p, q, g, options = {}) {
  const { source, labels, target } = gridInput(p, q, g, options);
  const firstBad = badSeam(source, g, 'source') || badSeam(target, g, 'target');
  const report = { p, q, g, labels, target, formed: !firstBad, firstBad, reachable: null,
    rows: [], sign: null, steps: [], final: null };
  if (firstBad) return report;
  const rows = Array.from({ length: g }, (_, c) => phaseRow(c, g, labels, target));
  report.rows = rows;
  const fixed = rows.filter(row => !row.flexible);
  const sign = fixed.length ? fixed[0].sign : 1;
  if (fixed.some(row => row.sign !== sign)) {
    report.reachable = false;
    return report;
  }
  const goal = target.slice();
  for (const row of rows) {
    row.adjustedSign = sign;
    if (row.sign === sign) continue;
    const [a, b] = row.repeat.map(j => goal.indexOf(j));
    [goal[a], goal[b]] = [goal[b], goal[a]];
    row.flipped = true;
  }
  report.sign = sign;
  report.reachable = true;
  if (source.some(j => labels[j] !== labels[target[j]]))
    report.steps = gridRoute(source, goal, rows, g, sign);
  report.final = replayGrid(p, q, g, { labels }, report.steps);
  return report;
}
