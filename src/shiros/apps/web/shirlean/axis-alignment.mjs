// S48.4–6、S49.4–7。只在已形成的原平树中改写，每步改一个位置。
import { axisTable } from './AxisTable.mjs';
import { treeAt, axisStep } from './axis-rules.mjs';
import { rawOrderSteps } from './axis-laws.mjs';

const FACE_STEPS = 2048;
const faceAxis = x => Array.isArray(x) && x.length === 3 ? x[0] : 0;
const literalFace = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const inverseFaceRule = Object.freeze({
  swap: 'swap', square: 'square', assoc: 'back', back: 'assoc', shift: 'unshift', unshift: 'shift',
});

function faceError(code, message) {
  const Type = code === 'limit' ? RangeError : Error;
  throw Object.assign(new Type(message), { code });
}

function faceLimit(n) {
  if (n > FACE_STEPS) faceError('limit', '指定重面的单孔改写最多 2048 步。');
}

// 调用前已查原始形成。投到本轴时沿任一支继续，所得逐字相同。
function projectFace(t, r) {
  if (!r) return t;
  const k = faceAxis(t);
  if (!k) {
    for (let i = 0; i < r; i++) t = t[1];
    return t;
  }
  if (k <= r) return projectFace(t[1], r);
  return [k - r, projectFace(t[1], r), projectFace(t[2], r)];
}

function faceProblem(t, k, w, mode) {
  if (mode !== 'M' && mode !== 'N') faceError('mode', '请选择 M 或 N。');
  const { left, right } = axisTable(t, w);
  function flat(x) {
    if (faceAxis(x)) return flat(x[1]) && flat(x[2]);
    while (x !== 'z' && x[0] === 'I') x = x[1];
    return x === 'z';
  }
  for (const [x, side] of [[t, left], [w, right]]) {
    const e = side.errors.raw;
    if (e) faceError(e.code, e.path + '　' + e.message);
    if (!flat(x)) faceError('flat', '提升只能出现在平树末端的独叶链上。');
  }
  if (!Number.isSafeInteger(k) || k < 0 || k > left.height)
    faceError('axis', '取面次数须为零到原树高度之间的整数。');
  if (right.height !== left.height - k) faceError('depth', '指定树的高度与所取重面不合。');
  return projectFace(t, k);
}

// 移根两向都要求三支在较小轴的面上逐字一致。
function checkFaceShift(before, rule) {
  const [, a, b] = before, forward = rule === 'shift';
  const [i, x, y] = forward ? a : b;
  const f = projectFace(x, i);
  if (!literalFace(f, projectFace(y, i)) || !literalFace(f, projectFace(forward ? b : a, i)))
    faceError('faces', '移根所涉的三支没有逐字相同的第 ' + i + ' 重面。');
}

// 回放不调用规划器。只接受平树的局部规则，逐步检查整个上下文。
export function replayFace(t, k, w, mode, steps) {
  faceProblem(t, k, w, mode);
  if (!Array.isArray(steps)) faceError('certificate', '改写记录应为步骤数组。');
  faceLimit(steps.length);
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (!Array.isArray(step) || step.length !== 2 || typeof step[0] !== 'string' ||
        !/^[lr]{0,63}$/.test(step[0]) || typeof step[1] !== 'string' ||
        !Object.hasOwn(inverseFaceRule, step[1]))
      faceError('certificate', '第 ' + (i + 1) + ' 步不是平树上的单孔改写。');
    const move = axisStep(t, step, mode);
    if (step[1] === 'shift' || step[1] === 'unshift') checkFaceShift(move.before, step[1]);
    const e = axisTable(move.tree, 'z').left.errors.raw;
    if (e) faceError(e.code, '第 ' + (i + 1) + ' 步后整树不能形成。' + e.path + '　' + e.message);
    t = move.tree;
  }
  if (!literalFace(projectFace(t, k), w)) faceError('certificate', '改写所得的指定重面与目标并非同一棵原树。');
  return t;
}

function faceTrace(tree, mode) {
  const steps = [];
  function move(path, rule) {
    const step = [path, rule];
    tree = axisStep(tree, step, mode).tree;
    const prev = steps.at(-1);
    // 只删同一地址的相邻逆步。这两步连叶位对应也会复原。
    if (prev && prev[0] === path && inverseFaceRule[prev[1]] === rule) steps.pop();
    else steps.push(step);
    faceLimit(steps.length);
  }
  function play(list) {
    for (const [p, r] of list) move(p, r);
  }
  return { steps, move, play, at: (path = '') => treeAt(tree, path) };
}

// 合并两列右梳。每次只将左梳的首叶移到新梳的首位。
function joinFaceColumns(t, p) {
  while (faceAxis(t.at(p)[1]) === 1) {
    t.move(p, 'assoc');
    p += 'r';
  }
}

// 在原来的一重面上配列。沿第一轴接合的两支底树已经逐字相同。
function arrangeFace(t, path = '') {
  const k = faceAxis(t.at(path));
  if (!k) return;
  // 先把连续的第一轴根向右结合，避免逐层重复合并长左梳。
  if (k === 1) while (faceAxis(t.at(path)[1]) === 1) t.move(path, 'assoc');
  arrangeFace(t, path + 'l');
  arrangeFace(t, path + 'r');
  function zip(p) {
    if (faceAxis(t.at(p)[1]) <= 1) return joinFaceColumns(t, p);
    t.move(p, 'square');
    zip(p + 'l');
    zip(p + 'r');
  }
  if (k === 1) zip(path);
}

// N 的底树已是轴号非增的右梳。露出相邻两列，将左列留一叶，
// 余叶移入右列，再按原样接回梳尾。三个输入在较小轴上都投成独叶。
function gatherFaceN(t) {
  let p = '';
  while (faceAxis(t.at(p)) > 1) {
    const [k, a, b] = t.at(p);
    if (faceAxis(a) === 1) {
      const hasTail = faceAxis(b) > 1, open = faceAxis(b) === k ? 'back' : 'unshift';
      if (hasTail) t.move(p, open);
      const q = hasTail ? p + 'l' : p;
      t.move(q, 'shift');
      joinFaceColumns(t, q + 'r');
      if (hasTail) t.move(p, inverseFaceRule[open]);
    }
    p += 'r';
  }
}

function normalizeFace(x, mode) {
  const t = faceTrace(x, mode);
  if (!faceAxis(x)) return t;
  arrangeFace(t);
  // 底树上的每个复合地址在上层仍指向升过一轴的同一处。
  // 底树上看似不动的换支也保留，它可能交换不同的列。
  t.play(normalizeFace(projectFace(x, 1), mode).steps);
  if (mode === 'M') t.play(rawOrderSteps(t.at()));
  else gatherFaceN(t);
  return t;
}

// k=0 时将原树改到 w。k>0 时逐层配列，保住每一层的实际底树。
// 到第 k 层后，两端分别整理到同一代表。沿相同地址提起整段正反路径，
// 得到 {tree, steps}，其中 tree 的第 k 重面逐字等于 w。
export function alignFace(t, k, w, mode = 'M') {
  const f = faceProblem(t, k, w, mode);
  if (literalFace(f, w)) return { tree: t, steps: [] };
  if (!axisTable(f, w).equal[mode]) faceError('class', '指定的重面与目标在 ' + mode + ' 中不同类。');
  const steps = [];
  let u = t;
  for (let i = 0; i < k; i++) {
    const layer = faceTrace(u, mode);
    arrangeFace(layer);
    faceLimit(steps.length + layer.steps.length);
    steps.push(...layer.steps);
    u = projectFace(u, 1);
  }
  const a = normalizeFace(f, mode), b = normalizeFace(w, mode);
  if (!literalFace(a.at(), b.at())) faceError('class', '两端整理后没有得到同一棵原树。');
  // 末尾相同的一段可在接合前去掉，避免来回走同一段路。
  while (a.steps.length && b.steps.length && literalFace(a.steps.at(-1), b.steps.at(-1))) {
    a.steps.pop();
    b.steps.pop();
  }
  faceLimit(steps.length + a.steps.length + b.steps.length);
  steps.push(...a.steps);
  for (const [p, r] of b.steps.reverse()) steps.push([p, inverseFaceRule[r]]);
  return { tree: replayFace(t, k, w, mode, steps), steps };
}
