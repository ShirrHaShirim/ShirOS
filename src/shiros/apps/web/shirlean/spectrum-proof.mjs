// SM11.23–26. The only constrained successors are the top (B) and,
// for a higher axis, the first source face (A). All other positions take N.
// State identities, including neutral slots and unreachable rows, are bound
// to the external problem. No truncation is treated as an infinite witness.
export const SPECTRUM_FORMAT = 'shirlean/spectrum/1';
export const SPECTRUM_LIMITS = Object.freeze({states:256,axis:64,json:2097152});
const sides = ['left','right'];
const limit = SPECTRUM_LIMITS;
const index = (n,size) => Number.isSafeInteger(n) && !Object.is(n,-0) && n >= 0 && n < size;
class InvalidSpectrum extends Error {}
function need(ok,message) { if (!ok) throw new InvalidSpectrum(message); }
function failed(e) {
  return {ok:false,error:e instanceof InvalidSpectrum ? e.message : '逆谱或证书不是可读的普通 JSON 数据。'};
}

// When given raw JSON, reject duplicate keys and lossy numeric notation before
// JSON.parse can change the problem. Input objects are read via data descriptors.
function readText(value) {
  if (typeof value !== 'string') return value;
  need(value.length <= limit.json,'JSON 文本超过长度上限。');
  const stack = [];
  let tokens = 0;
  try {
    for (let j = 0; j < value.length; j++) {
      const c = value[j];
      if (c === '[' || c === '{') {
        stack.push(c === '{' ? new Set() : null);
        need(stack.length <= 6,'JSON 嵌套过深。');
      } else if (c === ']' || c === '}') {
        stack.pop();
      } else if (c === '"') {
        const start = j;
        while (++j < value.length && value[j] !== '"') if (value[j] === '\\') j++;
        need(j-start <= 192,'JSON 记号过长。');
        let k = j+1;
        while (k < value.length && /\s/u.test(value[k])) k++;
        if (value[k] === ':') {
          const scope = stack[stack.length-1], name = JSON.parse(value.slice(start,j+1));
          need(scope && !scope.has(name),'JSON 字段重复或位置有误。');
          scope.add(name);
          need(scope.size <= 5,'JSON 字段过多。');
        }
      } else if (c === '-' || c === '.' || c === 'e' || c === 'E' || c === '+') {
        // JSON booleans do not occur in either the problem or certificate.
        need(false,'状态号和深度须写成非负十进制整数。');
      } else if (c === ',') {
        need(++tokens <= 100000,'JSON 项数过多。');
      }
    }
    return JSON.parse(value);
  } catch (err) {
    if (err instanceof InvalidSpectrum) throw err;
    throw new InvalidSpectrum('JSON 格式错误。');
  }
}
function data(obj,key,where) {
  const d = Object.getOwnPropertyDescriptor(obj,key);
  need(d && d.enumerable && Object.hasOwn(d,'value'),where+' 存在缺格或非数据字段。');
  return d.value;
}
function record(value,keys,where,partial=false) {
  need(value !== null && typeof value === 'object' && !Array.isArray(value),where+' 须为记录。');
  const proto = Object.getPrototypeOf(value);
  need(proto === null || proto === Object.prototype,where+' 须使用普通对象。');
  const names = Reflect.ownKeys(value);
  need((partial ? names.length > 0 : names.length === keys.length) &&
    names.length <= keys.length && names.every(k => keys.includes(k)),
    where+(partial ? ' 须指定 left 或 right，不得带其他字段。' : ' 字段不符。'));
  const result = {};
  for (const k of keys) if (Object.hasOwn(value,k)) result[k] = data(value,k,where);
  return result;
}
function list(value,low,high,where) {
  need(Array.isArray(value),where+' 须为数组。');
  const n = value.length;
  need(n >= low && n <= high && Number.isSafeInteger(n),
    where+' 长度应为 '+(low === high ? low : low+' 至 '+high)+'。');
  need(Reflect.ownKeys(value).length === n+1,where+' 存在缺格或额外字段。');
  const a = [];
  for (let j = 0; j < n; j++) a.push(data(value,String(j),where));
  return a;
}
function readSpec(input) {
  const {root,states:raw} = record(input,['root','states'],'逆谱');
  const states = list(raw,1,limit.states,'状态表');
  need(index(root,states.length),'根号须为从 0 开始的有效状态号。');
  for (let q = 0; q < states.length; q++) {
    const row = record(states[q],sides,'状态 '+q,true);
    for (const side of Object.keys(row)) {
      const where = '状态 '+q+' 的 '+side;
      const a = list(row[side],1,2*limit.axis-1,where);
      need(a.length % 2 === 1,where+' 须有 2k−1 个位置。');
      for (let j = 0; j < a.length; j++)
        need(index(a[j],states.length),where+' 的位置 '+j+' 缺少有效后继状态号。');
      row[side] = a;
    }
    states[q] = row;
  }
  return {root,states};
}
function sameSpec(a,b) {
  return a.root === b.root && a.states.length === b.states.length &&
    a.states.every((row,i) => sides.every(side => {
      const x = Object.hasOwn(row,side) ? row[side] : null;
      const y = Object.hasOwn(b.states[i],side) ? b.states[i][side] : null;
      return x === null ? y === null : y !== null && x.length === y.length && x.every((v,j) => y[j] === v);
    }));
}
function summarize({spec,depths,choices,failures}) {
  const {root,states} = spec;
  const [a,b] = depths[root];
  return {A:a === null,B:b === null,N:true,root,bound:states.length+1,
    depths:depths.map(row => row.slice()),choices:choices.map(x => x && {...x}),
    failures:failures.map(row => row.slice())};
}

// Propagate failures in increasing order of depth. A gate belongs to one
// side, and fires when the last of its one or two possible children fails.
function generate(spec) {
  const {states} = spec, n = states.length;
  const depths = Array.from({length:n},() => [null,null]);
  const failures = Array.from({length:n},() => [null,null]);
  const watch = Array.from({length:2*n},() => []);
  const queue = [];
  function remove(q,m,d,side) {
    if (depths[q][m] !== null) return;
    depths[q][m] = d;
    failures[q][m] = side;
    queue.push([2*q+m,d]);
  }
  for (const [q,row] of states.entries()) {
    for (const side of Object.keys(row)) {
      const a = row[side], first = a.length === 1;
      const gate = {q,side,pending:first ? 1 : 2};
      watch[2*a[0]+1].push(gate);
      if (first) remove(q,1,1,side);
      else watch[2*a[1]].push(gate);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const [child,d] = queue[i];
    for (const gate of watch[child]) {
      if (--gate.pending) continue;
      const {q,side} = gate;
      remove(q,0,d+1,side);
      // A first axis has already defeated B at depth 1. Otherwise B=A.
      remove(q,1,d+1,side);
    }
  }
  const choices = states.map((row,q) => {
    if (depths[q][0] !== null) return null;
    const choice = {};
    for (const side of Object.keys(row)) {
      const a = row[side];
      choice[side] = a.length > 1 && depths[a[1]][0] === null ? 'A' : 'B';
    }
    return choice;
  });
  return {format:SPECTRUM_FORMAT,spec,depths,choices,failures};
}

// This verifier does not invoke generate or rely on the order of its queue.
// A finite entry is the FIRST failing depth. Infinity is encoded by null.
// A side fails one step after all alternatives fail (maximum); a row fails
// as soon as any required side fails (minimum). These local equations fix
// all truncations by induction from depth zero, even in cyclic graphs.
function validate(spec,certificate) {
  const c = record(certificate,['format','spec','depths','choices','failures'],'证书');
  need(c.format === SPECTRUM_FORMAT,'证书版本不符。');
  need(sameSpec(spec,readSpec(c.spec)),'证书与给定逆谱不符。');
  const {states} = spec, n = states.length;
  const depths = list(c.depths,n,n,'深度表').map((raw,q) => {
    const pair = list(raw,2,2,'状态 '+q+' 的深度');
    need(pair.every(d => d === null || (Number.isSafeInteger(d) && d >= 1 && d <= n+1)),
      '状态 '+q+' 的失败深度须为 null 或 1 至 '+(n+1)+'。');
    return pair;
  });
  const failures = list(c.failures,n,n,'失败侧表');
  const choices = list(c.choices,n,n,'后继选择表');
  for (const [q,row] of states.entries()) {
    const keys = Object.keys(row), where = '状态 '+q;
    const stops = list(failures[q],2,2,where+' 的失败侧');
    const costs = {};
    for (const side of keys) {
      const slots = row[side];
      const top = depths[slots[0]][1] ?? Infinity;
      const first = slots.length === 1;
      const back = first ? 0 : depths[slots[1]][0] ?? Infinity;
      const d = 1 + Math.max(top,back);
      costs[side] = [d,first ? 1 : d];
    }
    for (let m = 0; m <= 1; m++) {
      const mark = m ? 'B' : 'A', value = depths[q][m] ?? Infinity;
      const earliest = Math.min(...keys.map(side => costs[side][m]));
      need(value === earliest,where+' 的 '+mark+' 首次失败深度有误。');
      const side = stops[m];
      need(value === Infinity ? side === null : keys.includes(side) && costs[side][m] === value,
        where+' 的 '+mark+' 失败侧不能证明该深度。');
    }
    failures[q] = stops;
    if (depths[q][0] !== null) {
      need(choices[q] === null,where+' 已失败，不应给出可继续的选择。');
      continue;
    }
    const choice = record(choices[q],keys,where+' 的后继选择');
    for (const side of keys) {
      const slots = row[side], mark = choice[side];
      const good = mark === 'A' ? slots.length > 1 && depths[slots[1]][0] === null :
        mark === 'B' && depths[slots[0]][1] === null;
      need(good,where+' 的 '+side+' 所选后继不符合规则或不能继续。');
    }
    choices[q] = choice;
  }
  return {spec,depths,choices,failures};
}

export function proveSpectrum(spec) {
  try {
    const certificate = generate(readSpec(readText(spec)));
    return {ok:true,certificate,summary:summarize(certificate)};
  } catch (err) { return failed(err); }
}
export function verifySpectrum(spec,certificate) {
  try {
    const checked = validate(readSpec(readText(spec)),readText(certificate));
    return {ok:true,summary:summarize(checked)};
  } catch (err) { return failed(err); }
}
