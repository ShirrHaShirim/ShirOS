// Consume an actual, closed finite ShirLean witness. No planner or equality
// search is imported in this file. A route alone can never certify a tree.
import { Issue, LIMITS, limit } from './core.mjs';
import { replay } from './elaborate.mjs';
import { parse } from './syntax.mjs';
import { record } from './kernel.mjs';
import { unary } from './notation.mjs';

const READ = 'shirlean/tree-read/1';
export const TRANSFORM = 'shirlean/tree-transform/1';
const defaults = Object.freeze({ maxStates: LIMITS.states, maxAddress: LIMITS.instructions,
  maxSteps: LIMITS.instructions, maxWork: LIMITS.work, maxBytes: LIMITS.fileBytes });
const nat = n => Number.isSafeInteger(n) && n >= 0 && !Object.is(n,-0);
const faceOK = f => f === 'source' || f === 'target';
const dirs = ['L','R'];
const valid = (test,message) => { if (!test) throw new Issue('tree-input',message); };
export function unsupported(message,at) { throw new Issue('unsupported',message,at); }
export function requireProof(test,message = '记录与输入见证或读法不符') {
  if (!test) throw new Issue('certificate',message);
}

// Clone strict JSON data without consulting toJSON or mutable getters. The
// running counters also cap expanded shared DAGs before encoding them.
export function copyJSON(value, bound = LIMITS.fileBytes) {
  let remaining = bound, fields = 750000;
  const active = new Set();
  function charge(n) {
    remaining -= n;
    if (remaining < 0 || --fields < 0) limit('输入或证书过大');
  }
  function copy(x,d) {
    if (d > 64) limit('见证数据嵌套过深');
    if (typeof x === 'string') { charge(2+x.length); return x; }
    charge(1);
    if (x === null || typeof x === 'boolean' || (Number.isSafeInteger(x) && !Object.is(x,-0))) return x;
    valid(typeof x === 'object' && !active.has(x),'只接受有限 JSON 数据');
    active.add(x);
    const array = Array.isArray(x), proto = Object.getPrototypeOf(x);
    valid(array ? proto === Array.prototype : proto === null || proto === Object.prototype,
      '见证只能用普通记录和数组');
    if (array && x.length > fields) limit('见证数组过长');
    const keys = Reflect.ownKeys(x);
    if (keys.length > fields) limit('见证字段过多');
    if (array) valid(keys.length === x.length + 1,'数组缺项或含额外字段');
    const result = array ? [] : {};
    for (let i=0; i<keys.length; i++) {
      const k = keys[i];
      if (array && k === 'length') continue;
      valid(typeof k === 'string' && (!array || k === String(i)),'数组下标或记录字段不符');
      const p = Object.getOwnPropertyDescriptor(x,k);
      valid(p && p.enumerable && Object.hasOwn(p,'value'),'见证中不能有存取器或隐藏字段');
      if (!array) charge(k.length+3);
      const v = copy(p.value,d+1);
      if (array) result.push(v);
      else Object.defineProperty(result,k,{value:v,writable:true,enumerable:true,configurable:true});
    }
    active.delete(x);
    return result;
  }
  const data = copy(value,0);
  if (new TextEncoder().encode(JSON.stringify(data)).length > bound) limit('输入或证书字节数超限');
  return data;
}
function identical(a,b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object'
    || Array.isArray(a) !== Array.isArray(b)) return false;
  const ks = Object.keys(a);
  return ks.length === Object.keys(b).length && ks.every(k => Object.hasOwn(b,k) && identical(a[k],b[k]));
}
export function attempt(options,work) {
  try {
    const opts = copyJSON(options,4096);
    valid(opts && typeof opts === 'object' && !Array.isArray(opts),'资源设置应为记录');
    if (Object.hasOwn(opts,'work')) {
      valid(!Object.hasOwn(opts,'maxWork'),'工作量上限不能重复指定');
      opts.maxWork = opts.work;
      delete opts.work;
    }
    for (const [key,n] of Object.entries(opts))
      valid(Object.hasOwn(defaults,key) && nat(n) && n <= defaults[key],'资源上限或名称有误');
    const settings = {...defaults,...opts};
    let left = settings.maxWork, steps = settings.maxSteps;
    settings.spend = (n=1) => { if ((left-=n)<0) limit('输入图的读法检查工作量超限'); };
    settings.step = () => { if (--steps < 0) limit('读取输入见证的步数超限'); settings.spend(); };
    settings.spend();
    return work(settings);
  } catch (e) {
    const code = e instanceof Issue ? e.code : e instanceof RangeError ? 'limit' : 'tree-input';
    const status = ['unsupported','limit','unknown'].includes(code) ? code : 'invalid';
    const issue = {code,message:e instanceof Issue ? e.message : '无法读取当前见证记录'};
    if (e instanceof Issue && e.line) { issue.line = e.line; issue.column = e.column || 1; }
    return {ok:false,status,issue};
  }
}
function checked(source,certificate) {
  const result = replay(source,certificate);
  if (!result.ok) throw new Issue(result.issue.code,result.issue.message,result.issue);
  return result;
}

const declarations = ['cell','arrow','bridge','assume','let'];
const observations = ['compare','separate','check','prove','have','cylinder','noArrow','findArrow'];
function open(input,settings) {
  valid(record(input,['source','certificate','treeName']) && typeof input.source === 'string'
    && typeof input.treeName === 'string','请指定源码、对应证书和唯一的树名');
  const base = [], names = new Set();
  let inside = false;
  for (const s of parse(input.source)) {
    if (inside) {
      if (s.kind === 'end') inside = false;
      else if (s.kind !== 'state') throw new Issue('tree-input','树内只能声明状态',s);
    } else if (s.kind === 'tree' || s.kind === 'standard') {
      if (names.has(s.name)) throw new Issue('tree-input','树名重复，读取的起点不唯一',s);
      names.add(s.name);
      inside = true;
    } else if (declarations.includes(s.kind)) {
      // Keep the original declaration text, in order. Later declarations and
      // all witness blocks and observation commands stay out of the result.
      if (!names.has(input.treeName)) base.push(s.raw);
    } else if (!observations.includes(s.kind) || (s.kind === 'findArrow' && s.name))
      unsupported('此读法只接受有限呈示、无新增名字的核对和见证图',s);
  }
  valid(names.has(input.treeName),'没有指定的输入树');
  const tree = checked(input.source,input.certificate).rows.find(r => r.tree?.name === input.treeName)?.tree;
  requireProof(tree && tree.graph.length > 0,'缺少已经闭合的输入树');
  if (tree.graph.length > settings.maxStates) limit('输入状态数超限');
  settings.spend(tree.graph.length+tree.edges);
  return {input,base,settings,graph:new Map(tree.graph.map(row => [row.id,row]))};
}
function sideOf(node,side) {
  valid(side === 0 || side === 1,'侧号只能取 0 或 1');
  const s = node.sides[side];
  valid(s,'当前状态没有指定的侧');
  return s;
}
function visit(node,side,slot) {
  const s = sideOf(node,side);
  valid(nat(slot) && slot < s.targets.length,'独立位置超出当前筒的范围');
  return {id:s.targets[slot],k:s.k,j:Math.ceil(slot/2),dir:s.side};
}
function locate(ctx,address) {
  valid(Array.isArray(address),'地址应为从树根开始的有限步列');
  if (address.length > ctx.settings.maxAddress) limit('输入地址过长');
  const states = [ctx.input.treeName];
  for (const p of address) {
    ctx.settings.step();
    valid(record(p,['side','slot']),'地址每步只给侧与位置');
    states.push(visit(ctx.graph.get(states.at(-1)),p.side,p.slot).id);
  }
  return states;
}
function renderHead(ctx,state) {
  const row = ctx.graph.get(state);
  return {state:row.id,main:row.x,same:row.same,sides:row.sides.map(s => ({
    dir:s.side,k:s.k,candidate:s.y,
    slots:s.targets.map(state => ({term:ctx.graph.get(state).x,call:{state}}))
  }))};
}
function read(input,address,settings) {
  const ctx = open(input,settings);
  const states = locate(ctx,address);
  const head = renderHead(ctx,states.at(-1));
  const certificate = copyJSON({format:READ,input,address,states,head},settings.maxBytes);
  const conclusion = {kind:'tree-read',treeName:input.treeName,address,state:head.state,main:head.main};
  return {ok:true,status:'proved',certificate,states,head,conclusion};
}
export function readTree(input,address=[],options={}) {
  return attempt(options,settings => read(copyJSON(input,settings.maxBytes),
    copyJSON(address,settings.maxBytes),settings));
}
export function verifyRead(input,address,certificate,options={}) {
  return attempt(options,settings => {
    const c = copyJSON(certificate,settings.maxBytes);
    requireProof(record(c,['format','input','address','states','head']) && c.format === READ
      && identical(c.input,copyJSON(input,settings.maxBytes)) && identical(c.address,copyJSON(address,settings.maxBytes)));
    const result = read(c.input,c.address,settings);
    requireProof(identical(c,result.certificate));
    return result;
  });
}

export const entryKey = ({id,depth,face}) => JSON.stringify([id,depth,face]);
function periodic(ctx) {
  const phase = new Map([[ctx.root.id,1]]);
  let count = 0;
  for (const [id,k] of phase) {
    const row = ctx.graph.get(id);
    if (!row.same || row.sides.length !== 2 || row.sides.some(s => s.k !== k))
      unsupported('选定的子树没有逐位置遵守双侧共用候选的 1、2、3 周期');
    if (k === 1) count++;
    for (const s of row.sides) for (const t of s.targets) {
      const next = k%3 + 1;
      if (phase.has(t) && phase.get(t) !== next) unsupported('同一输入状态要求两个不同的周期相位');
      phase.set(t,next);
    }
  }
  return count;
}
export function prepare(input,rule,settings) {
  const ctx = open(input,settings);
  valid(rule && typeof rule === 'object' && !Array.isArray(rule) && faceOK(rule.face),'须指定 source 或 target');
  const keys = ['kind','face'];
  if (Object.hasOwn(rule,'address')) keys.push('address');
  if (rule.kind === 'faces') {
    keys.push('depth');
    if (Object.hasOwn(rule,'plans')) keys.push('plans');
    valid(nat(rule.depth) && (rule.depth > 0 || rule.face === 'source'),'深度必须非负，零重面统一用 source');
    if (rule.depth > LIMITS.axis) limit('起点的取面次数超限');
  } else if (rule.kind !== 'extract123') unsupported('未知的见证变换');
  valid(record(rule,keys),'读法字段有误');
  if (Object.hasOwn(rule,'plans')) {
    valid(Array.isArray(rule.plans),'逐状态读法应为数组');
    if (rule.plans.length > settings.maxStates) limit('读法状态数超限');
  }
  const states = locate(ctx,Object.hasOwn(rule,'address') ? rule.address : []);
  const root = {id:states.at(-1),depth:rule.depth ?? 1,face:rule.face};
  const result = {...ctx,rule,states,root};
  if (rule.kind === 'extract123') result.firstStates = periodic(result);
  return result;
}
function periodicPlan(ctx,entry) {
  const row = ctx.graph.get(entry.id);
  const first = row.sides.findIndex(s => s.side === (entry.face === 'source' ? 'L' : 'R'));
  const h = ctx.graph.get(row.sides[first].targets[0]);
  return {
    moves:[{side:first,slot:0,face:'source'},
      {side:h.sides.findIndex(s => s.side === 'L'),slot:1,face:'source'}],
    branches:[{slot:1,face:'source'},{slot:1,face:'source'}]
  };
}
function move(ctx,p,step) {
  ctx.settings.step();
  requireProof(record(step,['side','slot','face']) && faceOK(step.face),'移步须给出侧、位置与继续取的面');
  const {id,k,j,dir} = visit(ctx.graph.get(p.id),step.side,step.slot);
  // At axis m the side determines D^m x. At lower axes the extra
  // outer faces must keep D. This is a descent in the INPUT only.
  requireProof(k <= p.depth && (k === p.depth
    ? dir === (p.face === 'source' ? 'L' : 'R') : step.face === p.face),'移步没有保持当前主胞');
  return {id,depth:p.depth+1-j,face:step.face};
}
function project(ctx,p,side,branch) {
  ctx.settings.step();
  requireProof(record(branch,['slot','face']) && faceOK(branch.face),'缺少一支收缩读法');
  const row = ctx.graph.get(p.id);
  const {id,j} = visit(row,row.sides.findIndex(s => s.side === dirs[side]),branch.slot);
  const depth = p.depth - j;
  if (depth === 0) {
    const slot = j === 0 ? 0 : 2*j - (p.face === 'source' ? 1 : 0);
    requireProof(branch.slot === slot && branch.face === 'source','最深位置须直接读取指定面的协调胞');
  } else requireProof(depth > 0 && p.face === 'source','浅位置只能用于取源');
  return {id,depth,face:branch.face};
}
function term(p,x) {
  return p.depth ? unary(p.face === 'source' ? 's' : 't',x,p.depth) : x;
}
const label = n => 'Out'+n;

// Assign output names in first-visit order (left before right). Entry keys
// include the ORIGINAL state, not its arrow value or its spectrum. Every call
// comes from a checked branch; moves cannot recursively invoke an output.
export function compile(ctx,readPlan) {
  const {root,rule,settings,graph} = ctx;
  const pending = [], index = new Map(), trace = [], body = [];
  let readDepth = 0;
  function enter(p) {
    const key = entryKey(p);
    if (!index.has(key)) {
      if (pending.length >= settings.maxStates) limit('输出状态数超限');
      index.set(key,pending.length);
      pending.push(p);
    }
    return index.get(key);
  }
  enter(root);
  for (let i=0; i<pending.length; i++) {
    const entry = pending[i];
    const plan = rule.kind === 'extract123' ? periodicPlan(ctx,entry) : rule.plans ? rule.plans[i] : readPlan(i,entry);
    requireProof(record(plan,['moves','branches']) && Array.isArray(plan.moves)
      && Array.isArray(plan.branches) && plan.branches.length === 2,'每个入口都要有有限移步和左右两个独立的收缩位置');
    let at = entry;
    for (const step of plan.moves) at = move(ctx,at,step);
    readDepth = Math.max(readDepth,plan.moves.length+1);
    const h = graph.get(at.id);
    requireProof(h.same && h.sides.length === 2 && h.sides.every(s => s.k === at.depth+1)
      && h.sides[0].y === h.sides[1].y,'出头处必须有双侧同轴、共用同一候选的见证');
    const main = term(entry,graph.get(entry.id).x), candidate = term(at,h.sides[0].y);
    const calls = plan.branches.map((b,side) => enter(project(ctx,at,side,b)));
    trace.push({entry,plan,at,main,candidate,calls});
    body.push('    '+label(i)+' = node('+main+', same='+candidate+', left=['+label(calls[0])
      +'], right=['+label(calls[1])+'])');
  }
  if (rule.plans) requireProof(rule.plans.length === trace.length,'读法表含未到达的行');
  if (rule.kind === 'extract123') requireProof(trace.length <= ctx.firstStates + Number(root.face === 'target'),
    '周期提取超过首相位状态界');
  const treeName = label(0);
  const source = [...ctx.base,'standard '+treeName+' {',...body,'}',''].join('\n');
  if (source.length > LIMITS.source) limit('生成的输出源码过长');
  return {source,treeName,trace,readDepth};
}
export function verifyTransform(input,rule,certificate,options={}) {
  return attempt(options,settings => {
    const c = copyJSON(certificate,settings.maxBytes);
    requireProof(record(c,['format','input','rule','trace','output']) && c.format === TRANSFORM
      && identical(c.input,copyJSON(input,settings.maxBytes)) && identical(c.rule,copyJSON(rule,settings.maxBytes))
      && Array.isArray(c.trace) && record(c.output,['source','treeName','certificate']));
    const ctx = prepare(c.input,c.rule,settings);
    const result = compile(ctx,i => c.trace[i]?.plan);
    requireProof(identical(c.trace,result.trace) && c.output.source === result.source
      && c.output.treeName === result.treeName,'输出须逐行来自指定的输入、选择与调用');
    // Recheck both faces of every output slot, including back edges.
    checked(result.source,c.output.certificate);
    const stats = {states:c.trace.length,readDepth:result.readDepth};
    if (ctx.firstStates !== undefined) stats.firstStates = ctx.firstStates;
    const conclusion = {kind:'standard-tree',treeName:c.input.treeName,address:c.rule.address ?? [],
      state:ctx.root.id,main:result.trace[0].main,face:ctx.root.face,depth:ctx.root.depth};
    return {ok:true,status:'proved',certificate:c,output:c.output,trace:c.trace,stats,conclusion};
  });
}

// A simultaneous query visits each common prefix once. Equal graph states
// reuse a head, but their prefix indices still distinguish actual addresses.
const PREFIX = 'shirlean/tree-prefix/1';
function prefix(input,addresses,settings) {
  const ctx = open(input,settings);
  valid(Array.isArray(addresses) && addresses.length > 0,'须给出至少一个地址');
  const heads = [], prefixes = [], shared = new Map(), children = [];
  function insert(parent,step,state) {
    if (!shared.has(state)) {
      shared.set(state,heads.length);
      heads.push(renderHead(ctx,state));
    }
    children.push(new Map());
    return prefixes.push({parent,step,head:shared.get(state)})-1;
  }
  insert(null,null,input.treeName);
  const hits = addresses.map(address => {
    valid(Array.isArray(address),'每个地址都应是步列');
    if (address.length > settings.maxAddress) limit('地址过长');
    let parent = 0;
    for (const p of address) {
      settings.spend();
      valid(record(p,['side','slot']) && nat(p.side) && nat(p.slot)
        && p.side < 2 && p.slot < 2*LIMITS.cylinder-1,'地址中的侧号或位置有误');
      const edges = children[parent], key = 2*p.slot+p.side;
      if (!edges.has(key)) {
        settings.step();
        const node = ctx.graph.get(heads[prefixes[parent].head].state);
        const child = visit(node,p.side,p.slot).id;
        edges.set(key,insert(parent,p,child));
      }
      parent = edges.get(key);
    }
    return parent;
  });
  const certificate = copyJSON({format:PREFIX,input,addresses,prefixes,heads,hits},settings.maxBytes);
  return {ok:true,status:'proved',certificate,prefixes,heads,hits,
    conclusion:{kind:'tree-prefixes',treeName:input.treeName,addresses}};
}
export function readPrefixes(input,addresses,options={}) {
  return attempt(options,settings => prefix(copyJSON(input,settings.maxBytes),
    copyJSON(addresses,settings.maxBytes),settings));
}
export function verifyPrefixes(input,addresses,certificate,options={}) {
  return attempt(options,settings => {
    const c = copyJSON(certificate,settings.maxBytes);
    requireProof(record(c,['format','input','addresses','prefixes','heads','hits']) && c.format === PREFIX
      && identical(c.input,copyJSON(input,settings.maxBytes))
      && identical(c.addresses,copyJSON(addresses,settings.maxBytes)));
    const result = prefix(c.input,c.addresses,settings);
    requireProof(identical(c,result.certificate));
    return result;
  });
}

// The negative judgment here concerns ONLY existence of a reader in SM115.2.
// It neither excludes a standard inverse nor tests necessity in all models.
// Integer array order: breadth-first input states, then depths 0,s,t,ss,tt,...
export const NO_READING = 'shirlean/tree-no-reading/1';
export const readingClaim = '指定入口有 SM115.2 的逐段读法';
function deny(ctx,c) {
  const {graph,root,settings} = ctx;
  const ids = new Map([[root.id,0]]);
  let K = 1;
  for (const id of ids.keys()) for (const row of graph.get(id).sides) {
    K = Math.max(K,row.k);
    for (const to of row.targets) if (!ids.has(to)) ids.set(to,ids.size);
  }
  const q = ids.size, n = q*(2*K-1);
  const H = Math.max(K,root.depth)+q*q*Math.max(0,K-2);
  const total = q*(2*H+1);
  if (total > 65536) limit('逐项排除表过大');
  const ranks = c.ranks;
  requireProof(Array.isArray(ranks) && ranks.length === total
    && ranks.every(r => nat(r) && r <= n+1),'排除表长度或轮数不符');
  const rank = (id,m,t) => ranks[ids.get(id)+q*(m ? 2*m-1+t : 0)];
  const removed = rank(root.id,root.depth,Number(root.face === 'target'));
  requireProof(removed > 0,'指定的入口没有正排除标号');
  let excluded = 0;
  for (let m=0; m<=H; m++) for (let t=0; t<=(m ? 1 : 0); t++) for (const id of ids.keys()) {
    settings.spend();
    const r = rank(id,m,t);
    if (!r) continue;
    excluded++;
    const row = graph.get(id);
    // Earlier rounds alone rule out a recursive call. A move is different:
    // it may stay at the current rank, as the segment must still be finite.
    const available = (to,d,sign) => {
      const next = rank(to,d,sign);
      return !next || next >= r;
    };
    if (row.same && row.sides.length === 2 && row.sides.every(s => s.k === m+1)) {
      const canEmit = row.sides.every(s => {
        settings.spend(s.targets.length);
        if (available(s.targets[m ? 2*m-1+t : 0],0,0)) return true;
        if (t === 1) return false;
        for (let j=0; j<m; j++) for (let slot=j ? 2*j-1 : 0; slot<=2*j; slot++) {
          const to = s.targets[slot];
          if (available(to,m-j,0) || available(to,m-j,1)) return true;
        }
        return false;
      });
      requireProof(!canEmit,'排除表删去了一处仍有两支可用收缩的出头');
    }
    for (const s of row.sides) {
      if (s.k > m || (s.k === m && s.side !== dirs[t])) continue;
      settings.spend(s.targets.length);
      for (const [slot,to] of s.targets.entries()) {
        const next = m+1-Math.ceil(slot/2);
        if (next > H) continue;
        for (const sign of s.k === m ? [0,1] : [t]) {
          const other = rank(to,next,sign);
          requireProof(other > 0 && other <= r,'排除标号没有覆盖全部允许移步');
        }
      }
    }
  }
  const conclusion = {kind:'face-reading',calculus:'SM115.2',holds:false,treeName:c.input.treeName,
    address:c.rule.address ?? [],state:root.id,main:term(root,graph.get(root.id).x),face:root.face,depth:root.depth};
  return {ok:true,status:'refuted',claim:readingClaim,conclusion,certificate:c,
    stats:{entries:total,maxDepth:H,excluded,rootRank:removed}};
}
export function verifyReadingDecision(input,rule,certificate,options={}) {
  return attempt(options,settings => {
    const c = copyJSON(certificate,settings.maxBytes);
    const r = copyJSON(rule,settings.maxBytes);
    valid(r?.kind === 'faces' && !Object.hasOwn(r,'plans'),'可读性判断只接受未指定方案的深面入口');
    if (c?.format === TRANSFORM) {
      const positive = verifyTransform(input,r,c,options);
      if (!positive.ok) return positive;
      const conclusion = {...positive.conclusion,kind:'face-reading',calculus:'SM115.2',holds:true};
      return {...positive,claim:readingClaim,conclusion};
    }
    requireProof(record(c,['format','input','rule','ranks']) && c.format === NO_READING
      && identical(c.input,copyJSON(input,settings.maxBytes)) && identical(c.rule,r));
    return deny(prepare(c.input,r,settings),c);
  });
}
