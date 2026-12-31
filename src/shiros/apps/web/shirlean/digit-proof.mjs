// SM83.18–21. The two tracks are d and i, low bits first.
// Only positive d with 0 <= i < d constrain the answer. Prefixes need not be legal.
export const DIGIT_COLUMNS = Object.freeze(['00', '10', '01', '11']);
export const DIGIT_LIMITS = Object.freeze({
  states: 256, label: 64, bits: 8192, witnessBits: 64, decimal: 1400, weightDigits: 1024,
  prime: 1000003, json: 1048576, nodes: 65536, depth: 12
});
const LIMIT = DIGIT_LIMITS;
const FORMAT = 'shirlean/digits/1';
const VFORMAT = 'shirlean/valuation/1';

function fail(message, code = 'input') {
  throw Object.assign(new (code === 'limit' ? RangeError : Error)(message), {code});
}
function requireInput(ok, message) { if (!ok) fail(message); }
function requireProof(ok, message) { if (!ok) fail(message, 'certificate'); }
function limit(ok, what) {
  if (!ok) fail(what + '超过限额，未作判定。', 'limit');
}

// Reject ambiguous JSON before JSON.parse can silently round a fraction to an
// integer or discard an earlier field of the same name. Quoted digits are data.
function parseText(text) {
  limit(text.length <= LIMIT.json, 'JSON 长度');
  const stack = [];
  try {
    for (let j = 0; j < text.length; j++) {
      const c = text[j];
      if (c === '{' || c === '[') {
        stack.push(c === '{' ? new Set() : null);
        limit(stack.length <= LIMIT.depth+1, '记录深度');
      } else if (c === '}' || c === ']') {
        stack.pop();
      } else if (c === '"') {
        const start = j;
        while (++j < text.length && text[j] !== '"') if (text[j] === '\\') j++;
        let k = j+1;
        while (k < text.length && /\s/u.test(text[k])) k++;
        if (text[k] === ':') {
          const key = JSON.parse(text.slice(start,j+1)), keys = stack[stack.length-1];
          limit(key.length <= 96, '字段名');
          requireInput(keys && !keys.has(key), 'JSON 字段重复或位置不符。');
          keys.add(key);
          limit(keys.size <= LIMIT.bits+1, '字段数量');
        }
      } else if (c === '-' || (c >= '0' && c <= '9')) {
        while (j+1 < text.length && /[0-9]/u.test(text[j+1])) j++;
        requireInput(!['.','e','E'].includes(text[j+1]), 'JSON 数字须用十进制整数写法。');
      }
    }
    return JSON.parse(text);
  } catch (err) {
    if (err instanceof SyntaxError) fail('请提供有效 JSON。');
    throw err;
  }
}

// Take one bounded copy. Do not run getters, toJSON, or iterators supplied by the input.
function snapshot(input) {
  if (typeof input === 'string') input = parseText(input);
  let budget = LIMIT.nodes, chars = LIMIT.json;
  function take(x, depth) {
    limit(--budget >= 0 && depth <= LIMIT.depth, '记录大小或深度');
    if (typeof x === 'string') {
      limit((chars -= x.length) >= 0, '字符串总长');
      return x;
    }
    if (x === null || typeof x === 'boolean' || (Number.isSafeInteger(x) && !Object.is(x, -0))) return x;
    requireInput(x && typeof x === 'object', '只接受 JSON 数据和安全整数。');
    const array = Array.isArray(x);
    const proto = Object.getPrototypeOf(x);
    requireInput(array || proto === Object.prototype || proto === null, '对象须为普通记录。');
    if (array) limit(x.length <= LIMIT.bits, '数组长度');
    const keys = Reflect.ownKeys(x);
    limit(keys.length <= LIMIT.bits + 1, '字段数量');
    if (array) requireInput(keys.length === x.length + 1, '数组有缺格或多余字段。');
    const out = array ? [] : Object.create(null);
    for (let j = 0; j < (array ? x.length : keys.length); j++) {
      const k = array ? String(j) : keys[j];
      requireInput(typeof k === 'string', '不接受符号字段。');
      limit(k.length <= 96, '字段名');
      const desc = Object.getOwnPropertyDescriptor(x, k);
      requireInput(desc?.enumerable && Object.hasOwn(desc, 'value'), '字段缺失或不是普通数据。');
      out[k] = take(desc.value, depth + 1);
    }
    return out;
  }
  return take(input, 0);
}

function fields(x, names, label, optional = []) {
  requireInput(x && typeof x === 'object' && !Array.isArray(x) &&
    names.every(k => Object.hasOwn(x,k)) && Object.keys(x).every(k => names.includes(k) || optional.includes(k)),
    label + '字段不符。');
}
function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && same(a[k],b[k]));
}
function label(x) {
  if (typeof x === 'string') limit(x.length <= LIMIT.label, '输出记号');
  requireInput((typeof x === 'string' && x.length) || Number.isSafeInteger(x) || typeof x === 'boolean',
    '输出须为非空字符串、安全整数或布尔值。');
  return x;
}
function outputsOf(x) {
  fields(x, ['U','L','R','J'], '四个输出');
  return {U:label(x.U), L:label(x.L), R:label(x.R), J:label(x.J)};
}
const index = (s,n) => Number.isSafeInteger(s) && s >= 0 && s < n;
function machineOf(x) {
  fields(x, ['start','next','output'], '机器');
  const {start,next,output} = x;
  requireInput(Array.isArray(next) && next.length > 0, '转移表须有状态。');
  const n = next.length;
  limit(n <= LIMIT.states, '状态数');
  requireInput(index(start,n) && Array.isArray(output) && output.length === n, '初态或输出表不符。');
  for (const row of next) requireInput(Array.isArray(row) && row.length === 4 && row.every(v => index(v,n)),
    '每行须按 00、10、01、11 给出四个有效状态号。');
  return {start, next:next.map(row => row.slice()), output:output.map(label)};
}
function natural(x, name, digits = LIMIT.decimal) {
  if (typeof x === 'number') {
    requireInput(Number.isSafeInteger(x) && x >= 0 && !Object.is(x,-0), name + ' 须为非负安全整数。');
    return BigInt(x);
  }
  requireInput(typeof x === 'string', name + ' 须为非负整数或十进制字符串。');
  limit(x.length <= digits, name + ' 的十进制位数');
  requireInput(/^(0|[1-9][0-9]*)$/u.test(x), name + ' 不是规范的十进制非负整数。');
  return BigInt(x);
}
function checkWord(word, bound) {
  requireInput(Array.isArray(word), '位列应为数组。');
  limit(word.length <= bound, '位列长度');
  requireInput(word.every(b => DIGIT_COLUMNS.includes(b)), '位列中有错误的两轨符号。');
}
function run(machine, bits) {
  let state = machine.start;
  const trace = [state];
  for (const token of bits) {
    state = machine.next[state][DIGIT_COLUMNS.indexOf(token)];
    trace.push(state);
  }
  return {state,output:machine.output[state],trace};
}

export function readDigits(machine, d, i, padding = 0) {
  machine = machineOf(snapshot(machine));
  let x = natural(d, 'd'), y = natural(i, 'i');
  requireInput(x > y, '完整输入须满足 0 ≤ i < d。');
  requireInput(Number.isSafeInteger(padding) && padding >= 0, '补零位数须为非负整数。');
  limit(padding + x.toString(2).length <= LIMIT.bits, '读入位数');
  const bits = [];
  while (x) {
    bits.push(DIGIT_COLUMNS[Number((x & 1n) + 2n * (y & 1n))]);
    x >>= 1n;
    y >>= 1n;
  }
  for (let j = 0; j < padding; j++) bits.push('00');
  return {d:String(d), i:String(i), bits, ...run(machine,bits)};
}

// Generator. Try the 203 partitions of the six states, respecting specified
// outputs and congruent transitions. Minimality itself is proved by suffixes below.
const NAMES = 'SEPQCH';
const EMIT = [null,'U','L','R',null,'J'];
const SIX = ['PECH','EPHQ','PPHH','QHHQ','HQCH','HHHH'];
function smallest(outputs) {
  let best = null;
  const group = [0];
  function visit(count) {
    if (best && count >= best.next.length) return;
    if (group.length < 6) {
      for (let g = 0; g <= count; g++) {
        group.push(g);
        visit(Math.max(count,g+1));
        group.pop();
      }
      return;
    }
    const next = Array(count), output = Array(count);
    for (let s = 0; s < 6; s++) {
      const g = group[s];
      const row = Array.from(SIX[s], t => group[NAMES.indexOf(t)]);
      if (next[g] && !same(next[g],row)) return;
      next[g] = row;
      if (EMIT[s] !== null) {
        const v = outputs[EMIT[s]];
        if (output[g] !== undefined && output[g] !== v) return;
        output[g] = v;
      }
    }
    for (let g = 0; g < count; g++) if (output[g] === undefined) output[g] = outputs.U;
    best = {start:0, next, output};
  }
  visit(1);
  return best;
}
function wanted(outputs, d, i) {
  if (i >= d) return null;
  if (d === 1n) return outputs.U;
  if (!i) return outputs.L;
  return i === d - 1n ? outputs.R : outputs.J;
}
function evaluate(outputs,bits) {
  let x = 0n, y = 0n;
  for (let j = bits.length-1; j >= 0; j--) {
    x = 2n*x + BigInt(bits[j][0]);
    y = 2n*y + BigInt(bits[j][1]);
  }
  return {d:String(x), i:String(y), value:wanted(outputs,x,y)};
}

// A valid discrepancy may start with arbitrarily many currently illegal prefixes.
function explore(outputs,machine) {
  const cover = [[machine.start,'S=']], parents = [null], seen = new Set([machine.start+'S=']);
  for (let j = 0; j < cover.length; j++) {
    const [s,ref] = cover[j];
    const q = NAMES.indexOf(ref[0]);
    if (ref[1] === '>' && machine.output[s] !== outputs[EMIT[q]]) {
      const bits = [];
      for (let k = j; k; k = parents[k][0]) bits.push(DIGIT_COLUMNS[parents[k][1]]);
      bits.reverse();
      const {d,i,value} = evaluate(outputs,bits);
      return {equivalent:false, cover:[], counterexample:{bits,d,i,state:s,expected:value,actual:machine.output[s]}};
    }
    for (let c = 0; c < 4; c++) {
      const m = machine.next[s][c];
      const r = SIX[q][c] + (c === 1 ? '>' : c === 2 ? '<' : ref[1]);
      if (seen.has(m+r)) continue;
      seen.add(m+r);
      parents.push([j,c]);
      cover.push([m,r]);
    }
  }
  return {equivalent:true, cover, counterexample:null};
}

function distinguish(outputs,n) {
  const prefixes = [[],['10'],['00','10'],['01','10'],['01'],['11','10']];
  const tails = DIGIT_COLUMNS.map(b => [b]);
  for (const x of DIGIT_COLUMNS) for (const y of DIGIT_COLUMNS) tails.push([x,y]);
  const cells = prefixes.map(p => tails.map(t => evaluate(outputs,p.concat(t))));
  for (let mask = 1; mask < 64; mask++) {
    const keep = prefixes.map((_,j) => j).filter(j => mask & (1<<j));
    if (keep.length !== n) continue;
    const pairs = [];
    for (let a = 0; a < n; a++) for (let b = a+1; b < n; b++) {
      const l = cells[keep[a]], r = cells[keep[b]];
      const k = l.findIndex((v,k) => v.value !== null && r[k].value !== null && v.value !== r[k].value);
      if (k >= 0) pairs.push({a,b,suffix:tails[k].slice(),left:{...l[k]},right:{...r[k]}});
    }
    if (pairs.length === n*(n-1)/2) return {prefixes:keep.map(j => prefixes[j]), pairs};
  }
  fail('未构成足够的共同区分续串。','internal');
}

export function proveDigits(outputs, machine) {
  outputs = outputsOf(snapshot(outputs));
  const optimal = smallest(outputs), minimum = optimal.next.length;
  const upper = explore(outputs,optimal);
  requireProof(upper.equivalent, '生成的最小机有误。');
  const given = machineOf(machine === undefined ? optimal : snapshot(machine));
  return {format:FORMAT, outputs, minimum, optimal, optimalCover:upper.cover,
    lower:distinguish(outputs,minimum), machine:given, ...explore(outputs,given)};
}



// Replay does not call the generator or read its transition table. Compare
// x with y+1 bit by bit. A carry out of the prefix still needs a matching bit.
function arithmeticStep(ref,column) {
  const q = ref[0], a = Number(column[0]), b = Number(column[1]);
  const nonzero = q === 'Q' || q === 'C' || q === 'H' || b === 1;
  const sum = b + Number(q === 'S' || q === 'C');
  const match = q !== 'H' && q !== 'P' && a === sum % 2;
  const name = match ? (sum === 2 ? 'C' : nonzero ? 'Q' : 'E') : (nonzero ? 'H' : 'P');
  return name + (a === b ? ref[1] : a === 1 ? '>' : '<');
}
function checkCover(outputs,machine,cover) {
  const n = machine.next.length;
  requireProof(Array.isArray(cover) && cover.length <= 18*n, '闭合表规模不符。');
  const rows = new Set();
  for (const row of cover) {
    requireProof(Array.isArray(row) && row.length === 2 && index(row[0],n) &&
      typeof row[1] === 'string' && /^[SEPQCH][<>=]$/u.test(row[1]), '闭合表行不符。');
    rows.add(row[0]+row[1]);
  }
  requireProof(cover.length === rows.size, '闭合表行重复。');
  const todo = [[machine.start,'S=']], reached = new Set();
  while (todo.length) {
    const [state,ref] = todo.pop(), key = state+ref;
    if (reached.has(key)) continue;
    requireProof(rows.has(key), '闭合表缺少起点或后继。');
    reached.add(key);
    if (ref[1] === '>') {
      const needed = {E:outputs.U,P:outputs.L,Q:outputs.R,H:outputs.J}[ref[0]];
      requireProof(needed !== undefined && machine.output[state] === needed, '合法终点输出有误。');
    }
    for (let j = 0; j < 4; j++)
      todo.push([machine.next[state][j],arithmeticStep(ref,DIGIT_COLUMNS[j])]);
  }
  requireProof(reached.size === rows.size, '闭合表含不可达行。');
}
function endpoint(outputs,bits) {
  let d = 0n, i = 0n, weight = 1n;
  for (const c of bits) {
    if (c[0] === '1') d += weight;
    if (c[1] === '1') i += weight;
    weight *= 2n;
  }
  requireProof(d > i, '所给续串或反例未落入合法域。');
  const value = i === 0n ? (d === 1n ? outputs.U : outputs.L) :
    (i+1n === d ? outputs.R : outputs.J);
  return {d:String(d),i:String(i),value};
}
function checkLower(outputs,n,lower) {
  fields(lower,['prefixes','pairs'],'下界表');
  const {prefixes,pairs} = lower;
  requireProof(Array.isArray(prefixes) && prefixes.length === n &&
    Array.isArray(pairs) && pairs.length === n*(n-1)/2, '下界表没有给出所需数量的前缀和配对。');
  for (const p of prefixes) checkWord(p,LIMIT.witnessBits);
  requireProof(new Set(prefixes.map(p => p.join(''))).size === n, '下界表前缀重复。');
  const done = new Set();
  for (const pair of pairs) {
    fields(pair,['a','b','suffix','left','right'],'共同续串');
    const {a,b,suffix,left,right} = pair;
    requireProof(index(a,n) && index(b,n) && a < b && !done.has(a*n+b), '前缀配对重复或编号有误。');
    done.add(a*n+b);
    checkWord(suffix,LIMIT.witnessBits);
    const l = endpoint(outputs,prefixes[a].concat(suffix));
    const r = endpoint(outputs,prefixes[b].concat(suffix));
    requireProof(l.value !== r.value, '共同合法续串没有区分两个输出。');
    requireProof(same(l,left) && same(r,right), '续串两端的整数或输出与位列不符。');
  }
}
function checkCounterexample(outputs,machine,example) {
  fields(example,['bits','d','i','state','expected','actual'],'反例');
  const {bits} = example;
  checkWord(bits,18*machine.next.length);
  const {d,i,value} = endpoint(outputs,bits);
  const {state,output} = run(machine,bits);
  requireProof(value !== output && same(example,{bits,d,i,state,expected:value,actual:output}),
    '反例未显示该机在此合法输入上读错。');
  return {bits,d,i,state,expected:value,actual:output};
}
function reachableCount(machine) {
  const reached = new Set([machine.start]);
  for (const s of reached) for (const next of machine.next[s]) reached.add(next);
  return reached.size;
}

// ok means a valid certificate. A valid negative certificate has equivalent=false.
// Optional external bindings prevent a self-consistent answer to a different question.
export function replayDigits(record,expectedOutputs,expectedMachine) {
  const r = snapshot(record);
  fields(r,['format','outputs','minimum','optimal','optimalCover','lower','machine',
    'equivalent','cover','counterexample'],'证书');
  requireProof(r.format === FORMAT && typeof r.equivalent === 'boolean', '证书版本或结论有误。');
  const outputs = outputsOf(r.outputs), machine = machineOf(r.machine), optimal = machineOf(r.optimal);
  if (expectedOutputs !== undefined)
    requireProof(same(outputs,outputsOf(snapshot(expectedOutputs))), '指定输出与证书不符。');
  if (expectedMachine !== undefined)
    requireProof(same(machine,machineOf(snapshot(expectedMachine))), '指定机器与证书不符。');
  const {minimum,equivalent} = r;
  requireProof(minimum === optimal.next.length && minimum <= 6, '所报最少状态数与上界机不符。');
  checkCover(outputs,optimal,r.optimalCover);
  checkLower(outputs,minimum,r.lower);
  let counterexample = null;
  if (equivalent) {
    requireProof(r.counterexample === null, '等价结论附有反例。');
    checkCover(outputs,machine,r.cover);
  } else {
    requireProof(Array.isArray(r.cover) && r.cover.length === 0, '否定结论的闭合表应为空。');
    counterexample = checkCounterexample(outputs,machine,r.counterexample);
  }
  const states = machine.next.length, reachable = reachableCount(machine);
  return {ok:true,equivalent,minimum,minimal:equivalent && states === minimum,
    states,reachable,covered:r.cover.length,counterexample};
}


// Two prefixes of the same weight B. The common upper part is (z,0).
// u is the first stationary exponent, or null if adjacent powers always differ.
function valuationInput(x) {
  fields(x,['p','B','x','x2'],'前缀',['y','y2','u']);
  const p = natural(x.p,'p');
  limit(p <= BigInt(LIMIT.prime),'素数');
  requireInput(p >= 2n,'p 须为素数。');
  const prime = Number(p);
  for (let k = 2; k*k <= prime; k++) requireInput(prime % k !== 0,'p 须为素数。');
  const B = natural(x.B,'B',LIMIT.weightDigits);
  requireInput(B > 0n && B % p !== 0n,'已读位权须为与 p 互素的正整数。');
  const input = {p:String(p),B:String(B)};
  for (const key of ['x','x2','y','y2']) {
    const value = natural(Object.hasOwn(x,key) ? x[key] : 0,key,LIMIT.weightDigits);
    requireInput(value < B,'前缀须小于已读位权。');
    input[key] = String(value);
  }
  input.u = x.u === undefined || x.u === null ? null : String(natural(x.u,'u'));
  return input;
}
function exponent(d,p) {
  requireInput(d > 0n,'零没有有限重数。');
  let t = 0n;
  while (d % p === 0n) { d /= p; t++; }
  return t;
}
function invMod(a,m) {
  let b = m, u = 1n, v = 0n;
  while (b) {
    const q = a / b;
    [a,b] = [b,a-q*b];
    [u,v] = [v,u-q*v];
  }
  requireProof(a === 1n,'位权不可逆。');
  return u;
}
export function extendValuation(prefixes) {
  const input = valuationInput(snapshot(prefixes));
  const p = BigInt(input.p), B = BigInt(input.B), x = BigInt(input.x), x2 = BigInt(input.x2);
  const base = {format:VFORMAT,input};
  const no = {separated:false,z:null,left:null,right:null};
  if (x === x2) return {...base,...no,t:null,reason:'same-prefix'};
  const t = exponent(x > x2 ? x-x2 : x2-x,p);
  if (input.u !== null && t >= BigInt(input.u)) return {...base,...no,t:String(t),reason:'stable'};
  // t is bounded by the bit length of |x-x2|. Never exponentiate the user-supplied u.
  const target = p**(t+1n), modulus = p*target;
  const z = (((target-x)*invMod(B,modulus) % modulus + modulus) % modulus) || modulus;
  return {...base,separated:true,t:String(t),reason:null,z:String(z),
    left:{d:String(x+B*z),i:input.y,valuation:String(t+1n)},
    right:{d:String(x2+B*z),i:input.y2,valuation:String(t)}};
}
export function replayValuation(record,expected) {
  const r = snapshot(record);
  fields(r,['format','input','separated','reason','t','z','left','right'],'重数证书');
  const a = valuationInput(r.input);
  requireProof(r.format === VFORMAT && same(a,r.input), '重数证书版本或规范输入有误。');
  if (expected !== undefined)
    requireProof(same(a,valuationInput(snapshot(expected))),'指定前缀与重数证书不符。');
  const p = BigInt(a.p), B = BigInt(a.B), x = BigInt(a.x), x2 = BigInt(a.x2);
  const t = x === x2 ? null : exponent(x > x2 ? x-x2 : x2-x,p);
  const reason = t === null ? 'same-prefix' : a.u !== null && t >= BigInt(a.u) ? 'stable' : null;
  requireProof(r.t === (t === null ? null : String(t)) && r.reason === reason &&
    r.separated === (reason === null),'前缀判别与所报结论不符。');
  if (reason !== null) {
    requireProof(r.z === null && r.left === null && r.right === null,'不可区分结论多附延长数据。');
  } else {
    const z = natural(r.z,'z');
    const target = p**(t+1n), modulus = target*p;
    const d = x+B*z, d2 = x2+B*z;
    requireProof(r.z === String(z) && z > 0n && z <= modulus && d % modulus === target,
      '高位延长不满足规定的同余式或取值范围。');
    requireProof(d > BigInt(a.y) && d2 > BigInt(a.y2) && exponent(d,p) === t+1n && exponent(d2,p) === t &&
      same(r.left,{d:String(d),i:a.y,valuation:String(t+1n)}) &&
      same(r.right,{d:String(d2),i:a.y2,valuation:String(t)}), '延长所得的整数或重数不符。');
  }
  return {ok:true,separated:r.separated,reason,t:r.t,z:r.z};
}
