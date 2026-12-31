// Independent replay for finite inverse spectra. All imported modules are on
// the kernel side. No congruence solver, witness finder or deletion engine.
import {Budget, FORMAT, Issue, LIMITS, limit} from './core.mjs';
import {elaborate, replay} from './elaborate.mjs';
import {indexTable, record, requireEvidence as need} from './kernel.mjs';
import {parse} from './syntax.mjs';
import {cylinder} from './tree.mjs';

const FORMAT_TREE = 'shirlean-tree/1';

// Check the data before serialization can discard an array hole or an extra
// key. Copy through data descriptors so getters/toJSON cannot change evidence.
function dataCopy(input) {
  let room = LIMITS.fileBytes, containers = 0;
  const path = new Set();
  function charge(n) {
    room -= n;
    if (room < 0) limit('逆谱数据过大');
  }
  function copy(v, depth) {
    if (depth > 32) limit('逆谱数据嵌套过深');
    charge(1);
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'string') { charge(v.length); return v; }
    if (typeof v === 'number') {
      need(Number.isSafeInteger(v) && !Object.is(v,-0), '下标与数值须用安全整数');
      return v;
    }
    need(typeof v === 'object' && !path.has(v), '逆谱数据须为有限的 JSON 记录');
    // Two kernel certificates have at most two instruction lists of
    // LIMITS.instructions rows in total per tree certificate, plus wrappers.
    if (++containers > 3*LIMITS.instructions) limit('逆谱数据记录过多');
    const array = Array.isArray(v), proto = Object.getPrototypeOf(v);
    need(array ? proto === Array.prototype : proto === Object.prototype || proto === null,
      '只接受 JSON 数组和普通记录');
    const out = array ? [] : Object.create(null);
    const n = array ? Object.getOwnPropertyDescriptor(v,'length')?.value : 0;
    if (array && n > LIMITS.instructions) limit('逆谱数组过长');
    const keys = Reflect.ownKeys(v);
    if (keys.length > LIMITS.instructions + 1) limit('逆谱记录过长');
    if (array) need(keys.length === n+1, '数组缺项或带有额外字段');
    path.add(v);
    for (const key of keys) {
      if (array && key === 'length') continue;
      need(typeof key === 'string' && (!array || key === String(out.length)),
        '数组下标必须连续，记录的键须为字符串');
      const desc = Object.getOwnPropertyDescriptor(v,key);
      need(desc?.enumerable && Object.hasOwn(desc,'value'), '拒绝动态读取或隐藏的字段');
      charge(array ? 1 : key.length + 3);
      out[key] = copy(desc.value, depth+1);
    }
    path.delete(v);
    return out;
  }
  const json = JSON.stringify(copy(input,0));
  if (json.length > LIMITS.fileBytes || new TextEncoder().encode(json).length > LIMITS.fileBytes)
    limit('逆谱数据超过 8 MiB');
  return JSON.parse(json);
}

function match(a,b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v,i)=>match(v,b[i]));
  const keys = Object.keys(a);
  return record(b,keys) && keys.every(k=>match(a[k],b[k]));
}

function readProblem(q, budget) {
  need(record(q,['source','root','spectrum']), '问题只含 source、root 和 spectrum');
  const {source,root,spectrum} = q;
  need(typeof source === 'string' && typeof root === 'string' && root.trim() &&
    !/#|\/\/|--|;|[\n\r\u2028\u2029]/u.test(root), '根须为一项，限单行且不带注释');
  if (root.length > LIMITS.width) limit('根项文本过长');
  budget.spend(source.length + root.length);
  need(Array.isArray(spectrum) && spectrum.length > 0, '逆谱须有根状态');
  if (spectrum.length > LIMITS.states) limit('逆谱状态过多');
  for (const row of spectrum) {
    budget.spend();
    need(record(row,['same','sides']) && typeof row.same === 'boolean' && Array.isArray(row.sides)
      && (row.sides.length === 2 || (!row.same && row.sides.length === 1)), '每个状态须指定一侧或左右两侧，共用候选时须有两侧');
    const seen = new Set();
    for (const side of row.sides) {
      need(record(side,['dir','k','next']) && ['L','R'].includes(side.dir) && !seen.has(side.dir),
        '逆谱的方向须为 L 或 R，同一状态的方向不得重复');
      seen.add(side.dir);
      need(Number.isSafeInteger(side.k) && side.k >= 1, '逆谱的轴号须为正整数');
      if (side.k > LIMITS.cylinder) limit('逆谱的轴号过大');
      budget.spend(2*side.k);
      need(Array.isArray(side.next) && side.next.length === 2*side.k-1 &&
        side.next.every(i=>Number.isSafeInteger(i) && i >= 0 && i < spectrum.length),
        '逆谱中缺少协调位置或引用了不存在的状态');
    }
  }
  const rows = [...parse(source)];
  for (const r of rows) {
    if (!['cell','arrow','bridge','let','assume'].includes(r.kind))
      throw new Issue('unsupported','逆谱呈示只支持原名、边界声明、别名和等式',r);
  }
  need(rows.some(r=>r.kind === 'cell' && r.names.length), '呈示中没有原名');
  const base = source + '\nprove ' + root + ' == ' + root + '\n';
  const statements = [...parse(base)], last = statements.at(-1);
  need(statements.length === rows.length+1 && last.kind === 'prove' &&
    last.goal.op === 'equal' && last.proof === null, '根项必须单独构成一条自身等式');
  return {base, prefix:rows.length};
}

function proofInput(proof, source) {
  need(record(proof,['format','source','answers']) && proof.format === FORMAT &&
    proof.source === source && Array.isArray(proof.answers), '原证书与待核原文不符');
  if (proof.answers.length > LIMITS.judgments) limit('等式判断数过多');
  for (const a of proof.answers) need(record(a,['proof']), '此处只接受原核的同余证明');
}

function checked(result) {
  if (!result.ok) {
    const {code,message,line,column} = result.issue;
    throw new Issue(code,message,{line,column});
  }
  return result;
}

// Reconstruct the final fragment from the ordered program. In particular a
// later assumption or a product's own formed instruction cannot prove its seam.
function readBase(base, proof) {
  proofInput(proof,base);
  let last;
  const out = checked(elaborate(base,(f,i)=>{
    need(i < proof.answers.length, '缺少形成条件或根项的证明');
    last = f;
    return proof.answers[i];
  }));
  need(out.certificate.answers.length === proof.answers.length && last && last.left === last.right,
    '根项的证明缺失或有多余的推导');
  return last;
}

function verifyGraph(q, cert, f, prefix, budget) {
  need(typeof cert.tree === 'string', '缺少显式逆树源码');
  const program = q.source + '\n' + cert.tree;
  const body = [...parse(program)].slice(prefix);
  const count = body.length-2;
  need(count > 0 && body[0].kind === 'tree' && body[0].name === 'W0' && body[0].braces &&
    body.at(-1).kind === 'end' && body.at(-1).braces, '证书只允许追加一个显式 tree W0 块');
  if (count > LIMITS.states) limit('见证状态过多');
  for (let i = 0; i < count; i++) {
    const row = body[i+1];
    need(row.kind === 'state' && row.name === 'W'+i, '逆树必须依序列出 W0、W1 等状态，不能增添声明');
  }
  proofInput(cert.proof,program);
  const result = checked(replay(program,cert.proof));
  const tree = result.rows.at(-1).tree;
  need(result.stats.trees === 1 && tree?.graph.length === count && tree.term === f.D[f.left].text,
    '见证根必须是原根展开别名后的项');
  const nodes = new Map(tree.graph.map(node=>[node.id,node]));
  const binding = new Map([['W0',0]]);
  // Map iteration visits entries added by the loop. A back edge must respect
  // the already assigned spectrum index even for two isomorphic states.
  for (const [name,id] of binding) {
    budget.spend();
    const node = nodes.get(name), row = q.spectrum[id];
    need(node && node.same === row.same && node.sides.length === row.sides.length,
      '见证的侧数或共用条件与逆谱不同');
    if (row.same) need(node.sides[0].y === node.sides[1].y, '左右两侧未共用同一候选');
    for (let i = 0; i < row.sides.length; i++) {
      const {dir,k,next} = row.sides[i], side = node.sides[i];
      need(side.side === dir && side.k === k && side.targets.length === next.length,
        '方向、轴号或位置数与逆谱不同');
      budget.spend(next.length);
      for (let j = 0; j < next.length; j++) {
        const target = side.targets[j];
        need(nodes.has(target) && (!binding.has(target) || binding.get(target) === next[j]),
          '同一见证节点接到了不同的后继状态');
        binding.set(target,next[j]);
      }
    }
  }
  need(binding.size === count, '见证含有根不可达的状态');
  return {ok:true,status:'proved',certificate:cert,tree:cert.tree,graph:tree.graph,edges:tree.edges};
}

function interpret(f, model, budget) {
  const table = indexTable(model,budget);
  const {faces,names} = model;
  const {I,M,key} = table;
  need(names.length === f.N.length, '模型须按原名次序逐个给值');
  const variables = new Map(f.N.map(([name],i)=>[name,names[i]]));
  const values = new Map();
  function value(t) {
    if (values.has(t)) return values.get(t);
    budget.spend();
    let z;
    switch (t.op) {
      case 'name': z = variables.get(t.name); break;
      case 's': z = faces[value(t.a)][0]; break;
      case 't': z = faces[value(t.a)][1]; break;
      case 'I': z = I.get(value(t.a)); break;
      case 'M': z = M.get(key(t.k,value(t.a),value(t.b))); break;
      default: need(false,'有限表中出现了未知运算');
    }
    need(z !== undefined, '部分模型未解释所需项 ' + t.text);
    values.set(t,z);
    return z;
  }
  const v = f.D.map(value);
  budget.spend(f.H.length+f.G.length+f.B.length+f.J.length+f.M.length);
  for (const [a,b] of f.H) need(v[a] === v[b], '模型违反了呈示等式');
  for (const [a,b] of f.G) need(v[a] === v[b], '模型的复合接缝不符');
  for (const [x,s,t] of f.B) need(faces[v[x]][0] === v[s] && faces[v[x]][1] === v[t], '模型的边界记录不符');
  for (const [x,z] of f.J) need(I.get(v[x]) === v[z], '模型的提升记录不符');
  for (const [k,y,x,z] of f.M) need(M.get(key(k,v[y],v[x])) === v[z], '模型的复合记录不符');
  return {table,root:v[f.left]};
}

// Compile the kernel's own cylinder equations into a straight-line sequence.
// Registers 0,1 hold the endpoints, 2+j holds slot j. A type instruction
// binds one previously unassigned slot after both required faces are known.
function cylinderProgram(k, budget) {
  const steps = [], slots = Array.from({length:2*k-1},(_,i)=>2+i);
  let size = slots.length+2;
  function op(code,a,b,n) {
    const z = size++;
    steps.push({code,a,b,n,z});
    return z;
  }
  cylinder({
    pool:{unary:(code,a,n)=>n === 0 ? a : op(code,a,null,n)},
    compose:(a,n,b)=>op('M',a,b,n),
    equal:(a,b)=>steps.push({code:'equal',a,b}),
    type:(z,a,b)=>steps.push({code:'slot',z,a,b})
  },k,0,1,slots);
  budget.spend(steps.length);
  const ready = new Set([0,1]);
  for (const {code,a,b,z} of steps) {
    need(ready.has(a) && (b === null || ready.has(b)), '比较筒过早使用了尚未填写的位置');
    if (code !== 'equal') {
      need(!ready.has(z), '比较筒重复填写了同一位置');
      ready.add(z);
    }
  }
  need(ready.size === size, '比较筒遗漏位置');
  return {steps,size};
}

// At rank r the only available exclusions are the strictly smaller positive
// ranks. Recompute every possible surviving head directly in the supplied
// partial algebra. Missing operations invalidate only their own branch.
function witnessTest(model, table, ranks, budget) {
  const {I,M,key,face} = table;
  const byBoundary = new Map(), programs = new Map(), acts = new Set();
  const append = (map,id,item) => {
    if (!map.has(id)) map.set(id,[]);
    map.get(id).push(item);
  };
  budget.spend(model.faces.length + model.products.length);
  for (const [k,y,x] of model.products) {
    acts.add('L'+k+':'+x);
    acts.add('R'+k+':'+y);
  }
  model.faces.forEach(([s,t],x)=>append(byBoundary,s+':'+t,x));

  function lift(a,n) {
    for (let i = 0; i < n && a !== undefined; i++) a = I.get(a);
    return a;
  }

  function fills({k,next},u,v,r) {
    if (!programs.has(k)) programs.set(k,cylinderProgram(k,budget));
    const {steps,size} = programs.get(k);
    const reg = new Array(size);
    reg[0] = u;
    reg[1] = v;
    // Re-entry writes only later registers. Each branch must pass all
    // remaining instructions with the same assignment for the earlier ones.
    function run(start) {
      for (let p = start; p < steps.length; p++) {
        const {code,a,b,n,z} = steps[p];
        budget.spend(n || 1);
        if (code === 'equal') {
          if (reg[a] !== reg[b]) return false;
          continue;
        }
        if (code === 'slot') {
          const allowed = ranks[next[z-2]];
          const choices = byBoundary.get(reg[a]+':'+reg[b]) || [];
          for (const h of choices) {
            budget.spend();
            if (allowed[h] > 0 && allowed[h] < r) continue;
            reg[z] = h;
            if (run(p+1)) return true;
          }
          return false;
        }
        if (code === 'M') reg[z] = M.get(key(n,reg[a],reg[b]));
        else if (code === 'I') reg[z] = lift(reg[a],n);
        else reg[z] = face(reg[a],code === 's' ? 0 : 1,n);
        if (reg[z] === undefined) return false;
      }
      return true;
    }
    return run(0);
  }

  function sideWorks(side,x,y,r) {
    const {dir,k} = side, left = dir === 'L';
    budget.spend();
    const u = M.get(left ? key(k,y,x) : key(k,x,y));
    if (u === undefined) return false;
    budget.spend(5*k);
    const a = face(x,0,k), b = face(x,1,k);
    if (face(y,0,k) !== b || face(y,1,k) !== a) return false;
    const v = lift(left ? a : b,k);
    return v !== undefined && fills(side,u,v,r);
  }

  return function survives({same,sides},x,r) {
    // Each enumerated y is a cell, including cell zero. For a shared choice
    // the existential quantifier is outside both side checks.
    budget.spend(sides.length);
    if (!sides.every(({dir,k})=>acts.has(dir+k+':'+x))) return false;
    const candidate = test => {
      for (let y = 0; y < model.faces.length; y++) if (test(y)) return true;
      return false;
    };
    return same ? candidate(y=>sides.every(s=>sideWorks(s,x,y,r)))
      : sides.every(s=>candidate(y=>sideWorks(s,x,y,r)));
  };
}

function verifyDeletion(q, cert, f, budget) {
  const {model,ranks} = cert;
  const {table,root} = interpret(f,model,budget);
  const m = model.faces.length, count = m*q.spectrum.length;
  need(Array.isArray(ranks) && ranks.length === q.spectrum.length, '删除表缺少谱状态或含有多余状态');
  budget.spend(count);
  for (const row of ranks)
    need(Array.isArray(row) && row.length === m && row.every(r=>Number.isSafeInteger(r) && r >= 0 && r <= count),
      '每个谱状态和模型值都须有合法的删除轮次');
  need(ranks[0][root] > 0, '删除表没有排除原题的根');
  const survives = witnessTest(model,table,ranks,budget);
  for (let i = 0; i < ranks.length; i++) {
    for (let x = 0; x < m; x++) {
      const r = ranks[i][x];
      if (r > 0) need(!survives(q.spectrum[i],x,r),
        '谱状态 ' + i + ' 的模型值 ' + x + ' 在第 ' + r + ' 轮仍有合法头部');
    }
  }
  return {ok:true,status:'insufficient',certificate:cert,modelSize:m,root,rank:ranks[0][root]};
}

export function verifyTree(question, certificate, options = {}) {
  try {
    const opts = dataCopy(options);
    need(record(opts,[]) || (record(opts,['work']) && Number.isSafeInteger(opts.work) && opts.work > 0),
      '核验参数只接受正整数 work');
    const budget = new Budget();
    budget.left = Math.min(opts.work ?? LIMITS.work,LIMITS.work);
    const q = dataCopy(question);
    const {base,prefix} = readProblem(q,budget);
    const cert = dataCopy(certificate);
    const tree = cert?.kind === 'tree';
    need(record(cert,tree ? ['format','question','kind','baseProof','tree','proof']
      : ['format','question','kind','proof','model','ranks']) &&
      cert.format === FORMAT_TREE && (tree || cert.kind === 'deletion'), '逆谱证书的版本、种类或字段有误');
    need(match(q,cert.question), '证书绑定的问题与本题不同');
    const f = readBase(base,tree ? cert.baseProof : cert.proof);
    return tree ? verifyGraph(q,cert,f,prefix,budget) : verifyDeletion(q,cert,f,budget);
  } catch (e) {
    if (e instanceof Issue) {
      const issue = {code:e.code,message:e.message};
      if (e.line !== undefined) issue.line = e.line;
      if (e.column !== undefined) issue.column = e.column;
      return {ok:false,status:['limit','unsupported'].includes(e.code) ? e.code : 'invalid',issue};
    }
    if (e instanceof RangeError)
      return {ok:false,status:'limit',issue:{code:'limit',message:'逆谱数据超过运行环境容量，本项未作数学判定。'}};
    return {ok:false,status:'invalid',issue:{code:'certificate',message:'无法读取逆谱问题或证书。'}};
  }
}
