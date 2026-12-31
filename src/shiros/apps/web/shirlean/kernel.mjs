// Proof checker. This module never imports search, term unification, Node, or Lean.
// Its input is one *formed* equality problem from the ordered source elaborator.
import { Issue, LIMITS } from './core.mjs';
import { call, equation } from './notation.mjs';

export function requireEvidence(test, message = '证书记录不符合推演规则') {
  if (!test) throw new Issue('certificate', message);
}
const need = requireEvidence;
export const record = (r, keys) => r !== null && typeof r === 'object' && !Array.isArray(r)
  && Object.keys(r).length === keys.length && keys.every(k => Object.hasOwn(r, k));
function tuple(r, size) {
  need(Array.isArray(r) && r.length === size);
  for (let i = 0; i < size; i++) need(Object.hasOwn(r,i) && Number.isSafeInteger(r[i]));
}
const at = (list, n) => {
  need(Number.isSafeInteger(n) && n >= 0 && n < list.length, '证书引用了不存在的项或后续步骤');
  return list[n];
};

// An instruction returns E (congruence) or P (parallelism). P never implies E
// on its inputs. It licenses E on the corresponding *faces* only.
function proof(f, program) {
  const { D, B, J, M, G, H, budget } = f;
  need(Array.isArray(program) && program.length > 0, '缺少推导');
  budget.record(program.length);
  const steps = [], used = new Set();
  for (const instruction of program) {
    need(Array.isArray(instruction) && instruction.length >= 2 && instruction.length <= 5);
    const [rule, ...args] = instruction, [p, q, r, v] = args;
    const premises = [];
    const get = (i, kind, a, b) => {
      const e = at(steps, i);
      if (kind) need(e.kind === kind && e.a === a && e.b === b, '前提的关系或输入不相符');
      premises.push(i);
      used.add(i);
      return e;
    };
    let kind = 'E', a, b, reason, ref = '1.1.264', line, via;
    switch (rule) {
      case 'hyp': {
        tuple(args, 1);
        [a, b, line] = at(H, p);
        ref = '1.1.23';
        reason = '呈示第 ' + line + ' 行';
        break;
      }
      case 'formed': {
        tuple(args, 1);
        const [x, y, c] = at(G, p);
        a = x; b = y;
        ref = '1.1.13';
        reason = '已形成的复合 · ' + D[c].text;
        break;
      }
      case 'globe': {
        tuple(args, 1);
        const [x, s, t] = at(B, p);
        kind = 'P'; a = s; b = t;
        ref = '1.1.12';
        via = [9];
        reason = '球状律 · ' + D[x].text + ' 的两面';
        break;
      }
      case 'refl':
      case 'same':
        tuple(args, 1);
        kind = rule === 'refl' ? 'E' : 'P';
        a = b = p; reason = '自反';
        break;
      case 'sym': {
        tuple(args, 1);
        const e = get(p);
        kind = e.kind; a = e.b; b = e.a;
        reason = '对称';
        break;
      }
      case 'trans': {
        tuple(args, 2);
        const x = get(p), y = get(q);
        need(x.kind === y.kind && x.b === y.a, '传递的中项或关系不相符');
        kind = x.kind; a = x.a; b = y.b;
        reason = '传递';
        break;
      }
      case 'forget': {
        tuple(args, 1);
        const e = get(p);
        need(e.kind === 'E');
        kind = 'P'; a = e.a; b = e.b;
        reason = '同余蕴涵平行';
        break;
      }
      case 'source':
      case 'target': {
        tuple(args, 3);
        const x = at(B, q), y = at(B, r), face = rule === 'source' ? 1 : 2;
        get(p, 'P', x[0], y[0]);
        a = x[face]; b = y[face];
        ref = '1.1.262';
        via = [...new Set([faceRule(D[x[0]],D[a],face),faceRule(D[y[0]],D[b],face)])];
        reason = (face === 1 ? '取源' : '取靶') + ' · ' + via.map(n => faceLabels[n]).join(' / ');
        break;
      }
      case 'I': {
        tuple(args, 3);
        const x = at(J, q), y = at(J, r);
        get(p, 'E', x[0], y[0]);
        a = x[1]; b = y[1];
        reason = '恒等提升的同余';
        break;
      }
      case 'M': {
        tuple(args, 4);
        const x = at(M, r), y = at(M, v);
        need(x[0] === y[0], '不能跨轴使用复合同余');
        get(p, 'E', x[1], y[1]);
        get(q, 'E', x[2], y[2]);
        a = x[3]; b = y[3];
        reason = '第 ' + x[0] + ' 轴复合同余';
        break;
      }
      default: need(false, '未知推演指令');
    }
    const left = at(D, a).text, right = at(D, b).text;
    budget.spend(1 + ((left.length + right.length + reason.length) >> 2));
    steps.push({ kind, a, b, rule, premises, ref, reason, line, via,
      text: kind === 'P' ? call('parallel',left,right) : equation(left,right) });
  }
  const goal = steps.at(-1);
  need(goal.kind === 'E' && goal.a === f.left && goal.b === f.right, '末项不是指定的同余判断');
  need(used.size === steps.length - 1, '证书中有未使用的步骤');
  return { equal: true, steps };
}

const faceLabels = {6:'取面记录',9:'球状律 1.1.9',14:'主层 1.1.14',15:'浅层 1.1.15',17:'恒等提升 1.1.17'};
function faceRule(t, value, face) {
  if (value.op === (face === 1 ? 's' : 't') && value.a === t) return 6;
  if (t.op === 'I') return 17;
  if (t.op === 'M') return t.k === 1 ? 14 : 15;
  return 9;
}

// 1.1.266. Check a finite partial algebra independently of the term assignment.
// The model explorer also uses this check, with its own work budget.
export function indexTable(model, budget) {
  need(record(model, ['faces', 'lifts', 'products', 'names']));
  const { faces, lifts, products, names } = model;
  need([faces,lifts,products,names].every(Array.isArray));
  need(faces.length > 0);
  budget.record(faces.length + lifts.length + products.length + names.length);
  const cell = n => { at(faces, n); return n; };
  for (const x of names) cell(x);
  for (const row of faces) { tuple(row, 2); row.forEach(cell); }
  for (const [a,b] of faces)
    need(faces[a][0] === faces[b][0] && faces[a][1] === faces[b][1], '分离表违反球状律');
  const I = new Map(), M = new Map();
  const key = (k, y, x) => k + ':' + y + ':' + x;
  for (const row of lifts) {
    tuple(row, 2);
    const [x,z] = row;
    need(!I.has(cell(x)) && faces[cell(z)][0] === x && faces[z][1] === x, '恒等提升表有误');
    I.set(x, z);
  }
  for (const row of products) {
    tuple(row, 4);
    const [k,y,x,z] = row;
    need(k >= 1 && k <= LIMITS.axis && !M.has(key(k, cell(y), cell(x))), '复合表非单值或轴数错误');
    M.set(key(k, y, x), cell(z));
  }
  const face = (x, dir, k) => {
    for (; k > 0; k--) x = faces[x][dir];
    return x;
  };
  for (const [k,y,x,z] of products) {
    budget.spend(k);
    need(face(y, 0, k) === face(x, 1, k), '模型中复合的接合面不等');
    const s = k === 1 ? faces[x][0] : M.get(key(k-1, faces[y][0], faces[x][0]));
    const t = k === 1 ? faces[y][1] : M.get(key(k-1, faces[y][1], faces[x][1]));
    need(s === faces[z][0] && t === faces[z][1], '复合的主层或浅层记录错误');
  }
  return {I,M,key,cell,face};
}

// A negative answer must interpret every existing hypothesis and the two
// requested terms. Never fill missing operations while checking evidence.
function separation(f, model) {
  const {I,M,key} = indexTable(model,f.budget);
  const {faces,lifts,products,names} = model;
  need(faces.length <= f.D.length + 1 && names.length === f.N.length
    && lifts.length <= f.J.length && products.length <= f.M.length);
  const vars = new Map(f.N.map(([name], i) => [name,names[i]]));
  const memo = new Map();
  function value(t) {
    if (memo.has(t)) return memo.get(t);
    let z;
    switch (t.op) {
      case 'name': z = vars.get(t.name); break;
      case 's': z = faces[value(t.a)][0]; break;
      case 't': z = faces[value(t.a)][1]; break;
      case 'I': z = I.get(value(t.a)); break;
      case 'M': z = M.get(key(t.k, value(t.a), value(t.b))); break;
    }
    need(z !== undefined, '分离表未解释所需项');
    memo.set(t, z);
    return z;
  }
  for (const [a,b] of f.H) need(value(f.D[a]) === value(f.D[b]), '分离表未满足全部呈示条件');
  const left = value(f.D[f.left]), right = value(f.D[f.right]);
  need(left !== right, '分离表没有分开目标两项');
  return { equal: false, left, right, model, variables: Array.from(vars), equations: f.H.length };
}

export function verify(f, evidence) {
  if (record(evidence, ['proof'])) return proof(f, evidence.proof);
  if (record(evidence, ['model'])) return separation(f, evidence.model);
  throw new Issue('certificate', '缺少同余推导或分离表');
}
