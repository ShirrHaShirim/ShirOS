// ShirLean, Y.1–5. The input is data, never executable notation.
// Normal forms are interned by their ordered children, before taking faces.
export const FACE_SPECTRUM_FORMAT = 'shirlean.face-spectrum/1'
export const FACE_SPECTRUM_TAIL_FORMAT = 'shirlean.face-spectrum/2'
export const FACE_SPECTRUM_PATH_FORMAT = 'shirlean.face-spectrum-path/1'
export const FACE_SPECTRUM_DEFAULT_WORK = 2_000_000
export const FACE_SPECTRUM_MAX_WORK = 100_000_000

const isProxy = globalThis.process?.getBuiltinModule?.('node:util')?.types?.isProxy
const own = (x,k) => Object.prototype.hasOwnProperty.call(x,k)
class Stop extends Error {
  constructor(status,reason) { super(reason); this.status=status }
}
export function check(ok,reason) {
  if (!ok) throw new Stop('invalid',reason)
}
export function capacity(ok,reason) {
  if (!ok) throw new Stop('exhausted',reason)
}
export function attempt(task) {
  try { return task() }
  catch (error) {
    if (error instanceof Stop) return {ok:false,status:error.status,reason:error.message}
    if (error instanceof RangeError && /stack|recursion|allocation|array length|string length/i.test(error.message))
      return {ok:false,status:'exhausted',reason:'运行环境资源不足。'}
    return {ok:false,status:'error',reason:'分支逆谱搜索未能完成。'}
  }
}

function budget(work) {
  return (n=1) => {
    work-=n
    capacity(work>=0,'分支逆谱的工作预算已耗尽。')
  }
}
function object(x) {
  return x!==null && typeof x==='object' && !Array.isArray(x)
}
function fields(x,expected,where) {
  check(object(x) && Object.keys(x).length===expected.length && expected.every(k=>own(x,k)),
    where+' 的字段缺失或有多余字段。')
}
function nat(x) { return Number.isSafeInteger(x) && x>=0 && !Object.is(x,-0) }
export function snapshot(input,tick,max=500_000) {
  let chars=0, count=0
  const active=new Set()
  function addText(str) {
    chars+=str.length
    capacity(chars<=4_000_000,'题面或证书的文本总长超出上限。')
  }
  function copy(x,depth) {
    tick()
    capacity(++count<=max && depth<=512,'题面或证书的大小或嵌套深度超出上限。')
    if (x===null || typeof x==='boolean') return x
    if (typeof x==='string') { addText(x); return x }
    if (typeof x==='number') {
      check(Number.isSafeInteger(x) && !Object.is(x,-0),'只接受安全整数，且不接受负零。')
      return x
    }
    check(typeof x==='object' && !active.has(x) && !isProxy?.(x),'只接受无环的普通 JSON 数据。')
    const list=Array.isArray(x), proto=Object.getPrototypeOf(x)
    check(list ? proto===Array.prototype : proto===null || proto===Object.prototype,
      '只接受普通对象与普通数组。')
    if (list) capacity(x.length<=max-count,'数组过长。')
    const keys=Reflect.ownKeys(x)
    if (list) check(keys.length===x.length+1,'数组缺项或有额外字段。')
    const out=list?[]:{}
    active.add(x)
    for (const key of keys) {
      if (list && key==='length') continue
      check(typeof key==='string' && (!list || key===String(out.length)),'字段名或数组下标有误。')
      const d=Object.getOwnPropertyDescriptor(x,key)
      check(d && d.enumerable && own(d,'value'),'只接受可枚举的普通数据字段。')
      if (!list) addText(key)
      const item=copy(d.value,depth+1)
      if (list) out.push(item)
      else Object.defineProperty(out,key,{value:item,writable:true,enumerable:true,configurable:true})
    }
    active.delete(x)
    return out
  }
  return copy(input,0)
}

function validateTable(q,tick) {
  const {names,s,t,J,M}=q
  check(Array.isArray(names) && names.length>0,'须给出非空的原值编号表。')
  const n=names.length, indices=new Map()
  for (const [i,name] of names.entries()) {
    tick()
    check(typeof name==='string' && name.length && !indices.has(name),'原值名须为互不相同的非空字符串。')
    indices.set(name,i)
  }
  function id(name) {
    check(indices.has(name),'引用了未在原表中声明的名字。')
    return indices.get(name)
  }
  check([s,t,J].every(col=>Array.isArray(col) && col.length===n),'源、靶和提升各须与名字列等长。')
  const src=s.map(id), tgt=t.map(id), lift=J.map(v=>v===null?null:id(v))
  for (let a=0;a<n;a++) {
    tick()
    check(src[src[a]]===src[tgt[a]] && tgt[src[a]]===tgt[tgt[a]],'原值的两次取面不满足球状律。')
    const b=lift[a]
    if (b!==null) check(src[b]===a && tgt[b]===a,'提升记录的两面不等于它的输入。')
  }
  check(Array.isArray(M),'第一轴复合表须为记录列。')
  const entries=[], table=new Map()
  for (const row of M) {
    tick()
    check(Array.isArray(row) && row.length===3,'第一轴记录须依次给出后行输入、先行输入和输出。')
    const [b,a,c]=row.map(id), key=b*n+a
    check(!table.has(key),'同一对复合输入不能重复。')
    check(src[b]===tgt[a],'第一轴记录中的两个输入不能接合。')
    check(src[c]===src[a] && tgt[c]===tgt[b],'第一轴记录中的输出边界有误。')
    entries.push([b,a,c])
    table.set(key,c)
  }
  entries.sort(([b,a],[v,u])=>(b-v)||(a-u))
  return {n,names,id,src,tgt,lift,entries,lookup:(b,a)=>table.get(b*n+a)}
}

function parseTails(tails,tick) {
  check(Array.isArray(tails),'尾谱须为一列。')
  return tails.map((item,i)=>{
    tick()
    check(object(item),'尾谱记录须为普通对象。')
    const {start,step,sides,mode}=item, both=sides==='both'
    fields(item,both?['start','step','sides','mode']:['start','step','sides'],'第 '+i+' 条尾谱')
    check(nat(start) && start>=2 && nat(step) && step>=1,'尾谱的起始轴至少为二，步长至少为一。')
    check(both || sides==='left' || sides==='right','尾谱的在场侧有误。')
    if (both) check(mode==='same' || mode==='sep','双侧尾谱须指定 same 或 sep。')
    const parts=both?[true,false]:[sides==='left']
    return {start,step,parts,groups:both && mode==='same'?[parts]:parts.map(left=>[left])}
  })
}

export function parseRows(rows,root,tick,tails=[]) {
  check(Array.isArray(rows),'谱行须为一列。')
  const valid=i=>nat(i) && i<rows.length ||
    Array.isArray(i) && i.length===2 && i[0]==='tail' && nat(i[1]) && i[1]<tails.length
  check(valid(root),'根入口越界。')
  return rows.map((row,i)=>{
    tick()
    check(object(row),'每行须为普通对象。')
    const sides=['left','right'].filter(k=>own(row,k))
    check(sides.length>0,'谱行至少需要一侧。')
    fields(row,sides.length===2?[...sides,'mode']:sides,'谱的第 '+i+' 行')
    if (sides.length===2) check(row.mode==='same'||row.mode==='sep','双侧须指定 same 或 sep。')
    const parts=sides.map(name=>{
      const next=row[name]
      check(Array.isArray(next) && next.length%2===1,'每侧须给出 2k−1 个位置的后继。')
      for (const j of next) { tick(); check(valid(j),'谱行中的后继行号越界。') }
      return {left:name==='left',k:(next.length+1)/2,next}
    })
    return {parts,groups:sides.length===2 && row.mode==='same'?[parts]:parts.map(p=>[p])}
  })
}

// Integers below n are leaves. The other integers name terms in the local DAG.
// Computing a face never inserts an arbitrary endpoint: only the defining
// operations occur. A new composite at a lower axis is legal by Y.5.
function normalForms(A,tick) {
  const {n,src,tgt,lift,lookup,id}=A
  const cells=[], indices=new Map()
  function make(k,b,a) {
    tick()
    if (k===0 && b<n && lift[b]!==null) return lift[b]
    if (k===1 && b<n && a<n) {
      const old=lookup(b,a)
      if (old!==undefined) return old
    }
    const key=k+'/'+b+'/'+a, previous=indices.get(key)
    if (previous!==undefined) return previous
    capacity(cells.length<200_000,'正规式节点数超出上限。')
    const z=n+cells.length
    cells.push({k,b,a})
    indices.set(key,z)
    return z
  }
  function face(z,end) {
    tick()
    const col=end?tgt:src
    if (col[z]!==undefined) return col[z]
    const {k,b,a}=cells[z-n]
    let v
    if (k===0) v=b
    else if (k===1) v=face(end?b:a,end)
    else v=make(k-1,face(b,end),face(a,end))
    col[z]=v
    return v
  }
  function power(z,r,end=true) {
    for (let i=0;i<r;i++) z=face(z,end)
    return z
  }
  function read(term) {
    tick()
    if (typeof term==='string') return id(term)
    check(Array.isArray(term),'项只能是已声明的名字或运算树。')
    const op=term[0]
    if (op==='s' || op==='t' || op==='I') {
      check(term.length===2,'取面或提升只需一个输入。')
      const z=read(term[1])
      return op==='I'?make(0,z,-1):face(z,op==='t')
    }
    check(nat(op) && op>0 && term.length===3,'复合树须为正轴号、后行项、先行项。')
    capacity(op<=8192,'根项中的复合轴号超出上限。')
    const b=read(term[1]), a=read(term[2])
    check(power(b,op,false)===power(a,op),'根项含有不能沿所给轴接合的复合。')
    return make(op,b,a)
  }
  // Only called on already matched inputs in the Y.25/Y.27 construction.
  function join(b,a) {
    check(face(b,false)===face(a,true),'第一轴代表的两端不能接合。')
    return make(1,b,a)
  }
  return {read,face,power,join,cell:z=>cells[z-n]}
}

export function prepare(question,options) {
  const opts=snapshot(options===undefined?{}:options,budget(32),16)
  check(object(opts),'工作选项须为对象。')
  const specified=own(opts,'work')
  fields(opts,specified?['work']:[],'工作选项')
  const work=specified?opts.work:FACE_SPECTRUM_DEFAULT_WORK
  check(nat(work) && work<=FACE_SPECTRUM_MAX_WORK,'工作预算超出允许范围。')
  const tick=budget(work), q=snapshot(question,tick,100_000)
  const withTails=object(q) && own(q,'tails')
  const expected=['names','s','t','J','M','term','rows','root']
  if (withTails) expected.push('tails')
  fields(q,expected,'分支逆谱题面')
  const format=withTails?FACE_SPECTRUM_TAIL_FORMAT:FACE_SPECTRUM_FORMAT
  const A=validateTable(q,tick), tails=withTails?parseTails(q.tails,tick):[]
  const rows=parseRows(q.rows,q.root,tick,tails)
  const forms=normalForms(A,tick), z=forms.read(q.term)
  return {tick,q,A,rows,tails,format,forms,z}
}
