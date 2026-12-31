// Finite presentations, fixed inverse spectrum. Only verifyTree may discharge
// either result. The intermediate table and the chosen heads are untrusted.
import { Budget, Issue, LIMITS, limit } from './core.mjs';
import { elaborate } from './elaborate.mjs';
import { indexTable } from './kernel.mjs';
import { solve } from './search.mjs';
import { parse } from './syntax.mjs';
import { verifyTree } from './tree-certificate.mjs';

const format = 'shirlean-tree/1';
const requireInput = (condition, message, at) => {
  if (!condition) throw new Issue('invalid', message, at);
};
function field(obj, key) {
  const slot = Object.getOwnPropertyDescriptor(obj, key);
  requireInput(slot?.enumerable && Object.hasOwn(slot, 'value'), '输入须为完整的 JSON 数据，不能有空位或存取器。');
  return slot.value;
}
function fields(obj, keys, optional = false) {
  requireInput(obj && typeof obj === 'object' && !Array.isArray(obj)
    && [Object.prototype, null].includes(Object.getPrototypeOf(obj)), '此处应给出 JSON 对象。');
  const own = Reflect.ownKeys(obj);
  requireInput((optional || own.length === keys.length) && own.every(key => keys.includes(key)),
    '此处只接受字段 ' + keys.join('、') + '。');
  return keys.map(key => optional && !Object.hasOwn(obj, key) ? LIMITS.work : field(obj, key));
}
function array(obj, max, label) {
  requireInput(Array.isArray(obj) && Object.getPrototypeOf(obj) === Array.prototype, label + '应为普通数组。');
  const n = obj.length;
  if (n > max) limit(label + '过长，上限为 ' + max);
  requireInput(Reflect.ownKeys(obj).length === n + 1, label + '含有空位或多余的键。');
  return Array.from({length:n}, (_, i) => field(obj, i));
}
function readQuestion(input, budget) {
  const [source, root, rows] = fields(input, ['source','root','spectrum']);
  requireInput(typeof source === 'string' && typeof root === 'string', '呈示和根项都须为文本。');
  if (source.length > LIMITS.source || root.length > LIMITS.width) limit('呈示或根项过长');
  budget.spend(source.length + root.length);
  requireInput(root.trim() && !/[\r\n\u2028\u2029#;]|--|\/\//u.test(root), '根项应是无注释的单行项。');
  const states = array(rows, LIMITS.states, '谱状态表');
  requireInput(states.length, '请指定非空逆谱，第 0 行是根。');
  const spectrum = states.map(row => {
    const [same, sides] = fields(row, ['same','sides']);
    requireInput(typeof same === 'boolean', 'same 应取布尔值。');
    requireInput(Array.isArray(sides) && sides.length >= 1 && sides.length <= 2 && (!same || sides.length === 2),
      '每行须有一或两侧，共用候选须同时给出两侧。');
    const seen = new Set();
    return {same, sides:array(sides, 2, '侧表').map(side => {
      const [dir, k, targets] = fields(side, ['dir','k','next']);
      requireInput((dir === 'L' || dir === 'R') && !seen.has(dir), '方向应为 L 或 R，每侧至多出现一次。');
      seen.add(dir);
      requireInput(Number.isSafeInteger(k) && k > 0, '轴号须为正整数。');
      if (k > LIMITS.cylinder) limit('比较筒轴号超过 ' + LIMITS.cylinder);
      requireInput(Array.isArray(targets) && targets.length === 2*k - 1, '第 ' + k + ' 轴须给出 ' + (2*k-1) + ' 个后继。');
      budget.spend(2*k);
      const next = array(targets, 2*k - 1, '后继表');
      for (const target of next) requireInput(Number.isSafeInteger(target) && !Object.is(target,-0) && target >= 0 && target < states.length,
        '后继必须是谱表内从零起算的状态号。');
      return {dir,k,next};
    })};
  });
  return {source,root,spectrum};
}

function presentation({source,root}) {
  const allowed = new Set(['cell','arrow','bridge','let','assume']);
  const prefix = [...parse(source)];
  for (const s of prefix) {
    if (!allowed.has(s.kind)) throw new Issue('unsupported', '有限呈示只接受原名、箭、比较胞、别名和等式。', s);
  }
  const text = source + '\nprove ' + root + ' == ' + root + '\n';
  const all = [...parse(text)];
  const last = all.at(-1);
  requireInput(all.length === prefix.length + 1 && last.kind === 'prove' && last.goal.op === 'equal' && !last.proof,
    '请给出单个根项。');
  let f;
  const base = elaborate(text, fragment => {
    f = fragment;
    return solve(fragment);
  });
  if (!base.ok) throw new Issue(base.issue.code === 'limit' ? 'limit' : 'invalid', base.issue.message, base.issue);
  requireInput(f && f.N.length && f.left === f.right, '须先声明原名并给出一个已形成的根项。');
  return {f, proof:base.certificate};
}

// Equality implies parallelism. Parallelism identifies the two sources and
// the two targets, never the cells themselves. Rescan until BOTH stabilize.
function quotient(f, budget) {
  let changed = true;
  function partition() {
    const parent = f.D.map((_, i) => i);
    const size = f.D.map(() => 1);
    function find(a) {
      budget.spend();
      while (parent[a] !== a) {
        parent[a] = parent[parent[a]];
        a = parent[a];
      }
      return a;
    }
    function join(a, b) {
      a = find(a);
      b = find(b);
      if (a === b) return;
      if (size[a] < size[b]) [a,b] = [b,a];
      parent[b] = a;
      size[a] += size[b];
      changed = true;
    }
    return {find,join};
  }
  const eq = partition(), parallel = partition();
  function equal(a,b) {
    eq.join(a,b);
    parallel.join(a,b);
  }
  for (const [a,b] of f.H) equal(a,b);
  for (const [a,b] of f.G) equal(a,b);
  for (const [,s,t] of f.B) parallel.join(s,t);
  while (changed) {
    changed = false;
    const faces = new Map(), lifts = new Map(), products = new Map();
    for (const row of f.B) {
      const p = parallel.find(row[0]);
      const old = faces.get(p);
      if (old) {
        equal(old[1],row[1]);
        equal(old[2],row[2]);
      } else faces.set(p,row);
    }
    for (const [x,z] of f.J) {
      const u = eq.find(x);
      if (lifts.has(u)) equal(z,lifts.get(u));
      else lifts.set(u,z);
    }
    for (const [k,y,x,z] of f.M) {
      const key = k + ':' + eq.find(y) + ':' + eq.find(x);
      if (products.has(key)) equal(z,products.get(key));
      else products.set(key,z);
    }
  }

  // Pick the first literal representative of each class if there is one.
  // Only value zero is artificial. It has no product or lift records.
  const reps = [null], positions = new Map();
  const ids = f.D.map((_, i) => {
    const id = eq.find(i);
    if (!positions.has(id)) {
      positions.set(id, reps.length);
      reps.push(i);
    }
    return positions.get(id);
  });
  const faces = new Map(), lifts = new Map(), products = new Map();
  for (const [x,s,t] of f.B) faces.set(parallel.find(x),[ids[s],ids[t]]);
  for (const [x,z] of f.J) lifts.set(ids[x], ids[z]);
  for (const [k,y,x,z] of f.M) products.set(k + ':' + ids[y] + ':' + ids[x], [k,ids[y],ids[x],ids[z]]);
  const model = {
    faces:reps.map(i => i === null ? [0,0] : faces.get(parallel.find(i)) || [0,0]),
    names:f.N.map(([,x]) => ids[x]),
    lifts:Array.from(lifts),
    products:Array.from(products.values())
  };
  const table = indexTable(model, budget);
  return {model, table, root:ids[f.left], rootTerm:f.D[f.left].text, term:x => f.D[reps[x]].text};
}

// Both indexes are exhaustive: every possible candidate occurs as the other
// input of a recorded product and every coordinator has its two prescribed faces.
function heads({model,table}, ranks, budget) {
  const {I,M,key,face} = table;
  const inputs = new Map(), boundaries = new Map();
  const inputKey = (dir,k,x) => dir + k + ':' + x;
  const pairKey = (a,b) => a * model.faces.length + b;
  function add(map, tag, z) {
    if (!map.has(tag)) map.set(tag, []);
    map.get(tag).push(z);
  }
  for (const [k,y,x] of model.products) {
    add(inputs, inputKey('L',k,x), y);
    add(inputs, inputKey('R',k,y), x);
  }
  for (let z = 1; z < model.faces.length; ++z) {
    const [a,b] = model.faces[z];
    if (a && b) add(boundaries, pairKey(a,b), z);
  }
  const choices = (x,s) => inputs.get(inputKey(s.dir,s.k,x)) || [];
  function lift(a,n) {
    for (let i = 0; i < n && a !== undefined; ++i) a = I.get(a);
    return a;
  }
  function fill(x, y, {dir,k,next}) {
    budget.spend(1 + 9*k);
    const u = M.get(dir === 'L' ? key(k,y,x) : key(k,x,y));
    if (u === undefined) return;
    const a = face(x,0,k), b = face(x,1,k);
    if (!a || !b || face(y,0,k) !== b || face(y,1,k) !== a) return;
    const v = lift(dir === 'L' ? a : b, k);
    if (v === undefined || face(u,0,k) !== face(v,0,k) || face(u,1,k) !== face(v,1,k)) return;
    const h = new Array(next.length);
    // Deeper faces determine both boundaries at the current position.
    // Backtrack even after a local match if a shallower position cannot close.
    function visit(slot) {
      if (slot < 0) return true;
      const d = Math.ceil(slot / 2);
      const f = slot === 2*d && d > 0 ? 1 : 0;
      budget.spend(1 + 2*d);
      let s = face(u,f,d), t = face(v,f,d);
      for (let j = k-d-1; j > 0; --j) {
        budget.spend(2*j);
        const plus = lift(h[2*(d+j)],j-1);
        const minus = lift(h[2*(d+j)-1],j-1);
        if (plus === undefined || minus === undefined) return false;
        s = M.get(key(j,plus,s));
        t = M.get(key(j,t,minus));
        if (s === undefined || t === undefined) return false;
      }
      for (const z of boundaries.get(pairKey(s,t)) || []) {
        budget.spend();
        if (ranks[next[slot]][z] !== 0) continue;
        h[slot] = z;
        if (visit(slot-1)) return true;
      }
      return false;
    }
    if (visit(h.length-1)) return {y,h};
  }
  return (x, row) => {
    if (row.same) {
      const [first,second] = row.sides;
      for (const y of choices(x,first)) {
        const a = fill(x,y,first);
        if (!a) continue;
        const b = fill(x,y,second);
        if (b) return [a,b];
      }
      return;
    }
    const hits = [];
    for (const s of row.sides) {
      let hit;
      for (const y of choices(x,s)) {
        hit = fill(x,y,s);
        if (hit) break;
      }
      if (!hit) return;
      hits.push(hit);
    }
    return hits;
  };
}

// Recompute just the reachable heads after convergence. The node identity is
// (state, value), not value alone. W0 prints the exact expanded input root.
function witness(question, t, head, budget) {
  const queue = [], ids = new Map();
  function name(q,x) {
    const id = q * t.model.faces.length + x;
    if (!ids.has(id)) {
      if (queue.length >= LIMITS.states) limit('可达见证节点超过 ' + LIMITS.states + ' 个');
      ids.set(id,'W' + queue.length);
      queue.push([q,x]);
    }
    return ids.get(id);
  }
  const rows = ['tree ' + name(0,t.root) + ' {'];
  let length = question.source.length + 1 + rows[0].length + 1;
  for (const [q,x] of queue) {
    const row = question.spectrum[q], hits = head(x,row);
    if (!hits) throw new Issue('unknown', '稳定表未能重建可达节点。');
    const args = [q === 0 && x === t.root ? t.rootTerm : t.term(x)];
    if (row.same) args.push('same=' + t.term(hits[0].y));
    for (const [i,{dir,k,next}] of row.sides.entries()) {
      const {y,h} = hits[i];
      const refs = h.map((z,j) => name(next[j],z));
      args.push((dir === 'L' ? 'left=' : 'right=') + 'side(' + (row.same ? '' : t.term(y) + ', ') +
        '[' + refs.join(', ') + '], axis=' + k + ')');
    }
    const line = '    ' + name(q,x) + ' = node(' + args.join(', ') + ')';
    budget.spend(line.length);
    length += line.length + 1;
    if (length + 2 > LIMITS.source) limit('导出源码过长');
    rows.push(line);
  }
  const tree = rows.join('\n') + '\n}\n';
  const program = question.source + '\n' + tree;
  const result = elaborate(program,solve);
  if (!result.ok) throw new Issue(result.issue.code === 'limit' ? 'limit' : 'unknown',
    '导出见证未能通过原演算检查。' + result.issue.message, result.issue);
  return {tree, program, size:queue.length, proof:result.certificate};
}

function decide(question, budget) {
  const {f,proof} = presentation(question);
  const t = quotient(f,budget);
  const {spectrum} = question;
  const m = t.model.faces.length - 1, N = m*spectrum.length;
  const K = Math.max(...spectrum.flatMap(q => q.sides.map(s => s.k)));
  // SM112.9 permits replacing the final top cell while preserving its faces.
  // The resulting bounds are sufficient truncation depths, not first failures.
  const counts = [N], stats = {m,N,K,depth:N+K,counts};
  budget.spend(N);
  const ranks = spectrum.map(() => [1,...new Array(m).fill(0)]);
  const head = heads(t,ranks,budget);
  for (let round = 1; round <= N+1; ++round) {
    // Do not use exclusions made in this round as premises of one another.
    budget.spend(N);
    const removed = [];
    for (const [q,row] of spectrum.entries()) {
      for (let x = 1; x <= m; ++x) {
        if (!ranks[q][x] && !head(x,row)) removed.push(q*(m+1)+x);
      }
    }
    for (const i of removed) ranks[Math.floor(i/(m+1))][i%(m+1)] = round;
    counts.push(counts.at(-1) - removed.length);
    if (ranks[0][t.root]) {
      const certificate = {format,question,kind:'deletion',proof,model:t.model,ranks};
      return {status:'insufficient',certificate,...stats,rejectedAt:round,failureDepthBound:round+K};
    }
    if (!removed.length) {
      const w = witness(question,t,head,budget);
      const certificate = {format,question,kind:'tree',baseProof:proof,tree:w.tree,proof:w.proof};
      return {status:'proved',certificate,...stats,tree:w.tree,program:w.program,size:w.size};
    }
  }
  throw new Issue('unknown','未能在有限表中完成判定。');
}

export function searchTree(question, options = {}) {
  try {
    const [work] = fields(options,['work'],true);
    requireInput(Number.isSafeInteger(work) && work > 0, 'work 须为正安全整数。');
    const budget = new Budget();
    budget.left = Math.min(work,LIMITS.work);
    const input = readQuestion(question,budget);
    const result = decide(input,budget);
    if (new TextEncoder().encode(JSON.stringify(result.certificate)).length > LIMITS.fileBytes)
      limit('完整证书超过大小上限');
    const checked = verifyTree(input,result.certificate,{work});
    if (!checked.ok || checked.status !== result.status) {
      if (checked.status === 'limit') return {ok:false,status:'limit',issue:checked.issue};
      throw new Issue('unknown','搜索结果未通过独立核验。' + (checked.issue?.message || ''));
    }
    return {ok:true,...result};
  } catch (e) {
    const known = e instanceof Issue;
    const status = e instanceof RangeError ? 'limit' : !known ? 'invalid' :
      ['limit','unsupported','unknown'].includes(e.code) ? e.code :
        e.code === 'certificate' ? 'unknown' : 'invalid';
    const issue = {code:status, message:known ? e.message : status === 'limit' ?
      '数据超出可处理范围，本项未作数学判定。' : '无法读取逆谱题目。'};
    if (known && e.line) issue.line = e.line;
    if (known && e.column) issue.column = e.column;
    return {ok:false,status,issue};
  }
}
