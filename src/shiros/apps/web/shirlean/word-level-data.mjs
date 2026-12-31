// Boundary shared by search and verification. No search or arithmetic on words here.
export const FORMAT = 'shirlean.first-axis-level/1'
export const MAX_BYTES = 16 * 1024 * 1024
const MAX_DIGITS = 4096
// At most 40,000 binary nodes. A word over a 4096-digit column is
// bounded by 2^40000 * 10^4096. Partial signed sums fit in 16,384 digits.
const STEP=10n**32n, bounds=[1n]
for (let k=1;k<=512;++k) bounds.push(bounds[k-1]*STEP)
const MAX_ABS=bounds[MAX_DIGITS/32], TEMP_ABS=bounds[512]
function width(x) {
  if (x<0n) x=-x
  if (x<STEP) return 1
  let lo=1, hi=512
  while (lo+1<hi) {
    const mid=(lo+hi)>>1
    if (x<bounds[mid]) hi=mid
    else lo=mid
  }
  return hi
}
const isProxy = globalThis.process?.getBuiltinModule?.('node:util')?.types?.isProxy
const own = (o, key) => Object.prototype.hasOwnProperty.call(o, key)
class Failure extends Error {
  constructor(status, message) { super(message); this.status = status }
}
export function requireThat(ok, reason) {
  if (!ok) throw new Failure('invalid', reason)
}
export function capacity(ok, reason) {
  if (!ok) throw new Failure('exhausted', reason)
}
export function safely(body) {
  try { return body() } catch (e) {
    if (e instanceof Failure) return {ok:false, status:e.status, issue:e.message}
    return {ok:false, status:'error', issue:'内部执行失败'}
  }
}
export function list(x, length) {
  requireThat(Array.isArray(x) && (length === undefined || x.length === length), '列的类型或长度不符')
  return x
}
export function fields(x, names) {
  requireThat(x !== null && typeof x === 'object' && !Array.isArray(x) &&
    Object.keys(x).length === names.length && names.every(k => own(x,k)), '字段缺失或有多余字段')
}
export function tuple(x, ...parts) {
  list(x,parts.length)
  requireThat(parts.every((v,i) => x[i] === v), '指令或其参数不符')
}
function natural(n) {
  requireThat(Number.isSafeInteger(n) && n >= 0 && !Object.is(n,-0), '需要非负安全整数')
}
function index(i, end) { natural(i); requireThat(i < end, '引用超界或次序倒置') }

// Read the typed-array slot directly. A view can shadow its byteLength
// property, and reading that property could also invoke a caller getter.
const byteLengthSlot=Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype),'byteLength').get
export function byteLengthOf(input) {
  requireThat(input instanceof Uint8Array && ArrayBuffer.isView(input),'需要 UTF-8 字节')
  try { return byteLengthSlot.call(input) } catch { requireThat(false,'字节视图无效') }
}

// JSON scanner preserves each decoded member name and the full integer token.
function decode(text, nodes, m) {
  if (text instanceof Uint8Array) {
    const bytes=byteLengthOf(text)
    capacity(bytes <= MAX_BYTES, '文件过长')
    m?.cost(Math.ceil(bytes/32))
    try { text = new TextDecoder('utf-8', {fatal:true,ignoreBOM:true}).decode(text) }
    catch { requireThat(false,'UTF-8 字节序列无效') }
  } else {
    requireThat(typeof text === 'string', '需要 JSON 字符串或 UTF-8 字节')
    m?.cost(Math.ceil(text.length/32))
    capacity(text.length <= MAX_BYTES && new TextEncoder().encode(text).length <= MAX_BYTES, '文本过长')
  }
  let i=0, chars=4_000_000
  function skip() { while (i < text.length && ' \n\r\t'.includes(text[i])) ++i }
  function take(c) { if (text[i] === c) { ++i; return true } return false }
  function string() {
    const start=i
    requireThat(take('"'), '缺少字符串')
    while (i < text.length) {
      if (take('"')) {
        let s
        try { s=JSON.parse(text.slice(start,i)) } catch { requireThat(false,'字符串转义无效') }
        capacity((chars-=s.length)>=0, '字符串总长超限')
        return s
      }
      if (take('\\')) ++i
      else ++i
    }
    requireThat(false,'字符串未结束')
  }
  function value(depth) {
    m?.cost()
    capacity(--nodes>=0 && depth<=24, 'JSON 节点数或深度超限')
    skip()
    if (take('{')) {
      const o=Object.create(null)
      skip()
      if (take('}')) return o
      do {
        skip()
        const k=string()
        requireThat(!own(o,k),'对象有重复字段')
        skip()
        requireThat(take(':'),'字段缺少分隔符')
        o[k]=value(depth+1)
        skip()
        if (take('}')) return o
      } while (take(','))
      requireThat(false,'对象分隔符无效')
    }
    if (take('[')) {
      const a=[]
      skip()
      if (take(']')) return a
      do {
        a.push(value(depth+1))
        skip()
        if (take(']')) return a
      } while (take(','))
      requireThat(false,'数组分隔符无效')
    }
    if (text[i]==='"') return string()
    // No other literals occur in the problem or certificate grammar.
    const start=i
    while (i < text.length && text.charCodeAt(i)>=48 && text.charCodeAt(i)<=57) ++i
    requireThat(i>start && i-start<=16 && (i===start+1 || text[start]!=='0'), '非规范自然数')
    const number=Number(text.slice(start,i))
    natural(number)
    return number
  }
  const result=value(0)
  skip()
  requireThat(i===text.length,'JSON 末尾有多余字符')
  return result
}

// Snapshot ordinary data without reading user-defined getters.
function snapshot(input, nodes, m) {
  let chars=4_000_000
  const path=new WeakSet()
  function count(s) {
    capacity((chars-=s.length)>=0,'字符串总长超限')
    m?.cost(Math.ceil(s.length/32))
  }
  function copy(x, depth) {
    m?.cost()
    capacity(--nodes>=0 && depth<=24,'对象节点数或深度超限')
    if (typeof x==='number') { natural(x); return x }
    if (typeof x==='string') { count(x); return x }
    requireThat(x!==null && typeof x==='object' && !isProxy?.(x) && !path.has(x),'对象无效或包含环')
    path.add(x)
    const arr=Array.isArray(x), proto=Object.getPrototypeOf(x)
    requireThat(arr ? proto===Array.prototype : (proto===Object.prototype || proto===null),'需要普通对象或数组')
    if (arr) {
      capacity(x.length<=nodes,'数组过大')
      m?.fit(x.length)
    }
    const keys=Reflect.ownKeys(x)
    capacity(keys.length<=nodes+1,'对象过大')
    const y=arr?[]:Object.create(null)
    if (arr) requireThat(keys.length===x.length+1 && keys.at(-1)==='length','数组有空位或多余属性')
    for (let i=0;i<keys.length-(arr?1:0);++i) {
      const k=keys[i]
      requireThat(typeof k==='string' && (!arr || k===String(i)),'属性名无效')
      const d=Object.getOwnPropertyDescriptor(x,k)
      requireThat(d && d.enumerable && own(d,'value'),'不能含访问器或隐藏字段')
      if (!arr) count(k)
      y[k]=copy(d.value,depth+1)
    }
    path.delete(x)
    return y
  }
  return copy(input,0)
}
function read(data, json, nodes, m) { return json?decode(data,nodes,m):snapshot(data,nodes,m) }
export function readCertificate(data, json, m) { return read(data,json,1_200_000,m) }
export function readQuestion(data, json, m) {
  return validateQuestion(read(data,json,200_000,m),m)
}
export function validateQuestion(q,m) {
  fields(q,['n','d','A','words','pairs'])
  const {n,d,A,words,pairs}=q
  natural(n); natural(d)
  requireThat(n>0,'n 必须为正')
  const rows=list(A).length+list(words).length+list(pairs).length
  m?.cost(rows)
  const active=new Set()
  for (const i of A) {
    index(i,d)
    requireThat(!active.has(i),'A 中的位置重复')
    active.add(i)
  }
  for (let j=0;j<words.length;++j) {
    const w=list(words[j])
    if (w[0]==='e') list(w,1)
    else if (w[0]==='x') { list(w,2); index(w[1],d) }
    else {
      list(w,4)
      requireThat(w[0]==='compose' && w[1]===1,'只允许第一轴复合')
      index(w[2],j); index(w[3],j)
    }
  }
  for (const pair of pairs) {
    list(pair,2)
    index(pair[0],words.length); index(pair[1],words.length)
  }
  capacity(d<=40_000 && (A.length===0 || n<=Math.floor(40_000/d)), '声明或分量数超限')
  return q
}
export function meter(options={}) {
  const opts=snapshot(options,8)
  fields(opts,own(opts,'work')?['work']:[])
  let work=opts.work??8_000_000
  natural(work)
  requireThat(work<=100_000_000,'work 超出允许范围')
  let cells=300_000, digits=3_000_000
  function fit(n) { capacity(work>=n,'工作预算不足') }
  function cost(n=1) { fit(n); work-=n }
  cost()
  function check(x,limit=MAX_ABS) {
    capacity(-limit<x && x<limit,'大整数位数超限')
    return x
  }
  function render(x) {
    check(x)
    cost(width(x))
    return x.toString()
  }
  return {
    cost, fit, render,
    cells(n) { capacity((cells-=n)>=0,'消元矩阵过大'); cost(n) },
    add(a,b) { cost(Math.max(width(a),width(b))); return check(a+b) },
    mul(a,b) { cost(width(a)*width(b)); return check(a*b) },
    accumulate(a,b) { cost(Math.max(width(a),width(b))); return check(a+b,TEMP_ABS) },
    product(a,b) { cost(width(a)*width(b)); return check(a*b,TEMP_ABS) },
    emit(x) {
      const s=render(x)
      capacity((digits-=s.length)>=0,'证书大整数总长超限')
      return s
    },
    weight(s) {
      requireThat(typeof s==='string' && s.length!==0 && !/[^0-9]/.test(s) &&
        (s.length===1 || s[0]!=='0'),'权必须是规范自然数字符串')
      capacity(s.length<=MAX_DIGITS,'权的位数超限')
      cost(Math.ceil(s.length/32))
      return BigInt(s)
    }
  }
}
