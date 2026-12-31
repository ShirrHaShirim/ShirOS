// Y.35fa–fd. A table's values never share a bit with the other table's.
import {check,capacity,prepare,snapshot,
  FACE_SPECTRUM_DEFAULT_WORK,FACE_SPECTRUM_MAX_WORK} from './face-spectrum-data.mjs'
import {buildRecords} from './face-spectrum-records.mjs'

export const FACE_COMPARISON_FORMAT='shirlean.face-comparison/1'
export const FACE_COMPARISON_CERTIFICATE_FORMAT='shirlean.face-comparison-certificate/1'
export const FACE_COMPARISON_DEFAULT_WORK=FACE_SPECTRUM_DEFAULT_WORK
export const FACE_COMPARISON_MAX_WORK=FACE_SPECTRUM_MAX_WORK
export const MAX_AXIS=8192
export const MAX_ROWS=16384
const own=(obj,k)=>Object.prototype.hasOwnProperty.call(obj,k)
function fields(obj,keys) {
  check(obj && typeof obj==='object' && !Array.isArray(obj) &&
    Object.keys(obj).length===keys.length && keys.every(k=>own(obj,k)),
    '两表比较的输入字段缺失或有多余字段。')
}
export function comparisonWork(options) {
  const o=snapshot(options===undefined?{}:options,()=>{},16)
  const use=o!==null && typeof o==='object' && own(o,'work')
  fields(o,use?['work']:[])
  const work=use?o.work:FACE_COMPARISON_DEFAULT_WORK
  check(Number.isSafeInteger(work) && work>=0 && work<=FACE_COMPARISON_MAX_WORK,
    '工作预算须为 0 至 100000000 的安全整数。')
  return work
}
export function comparisonBudget(work) {
  return (n=1)=>{
    work-=n
    capacity(work>=0,'两表比较的工作预算已耗尽。')
  }
}
function base(q,N,reserve,tick) {
  // Each call to the unmodified reader v2 has its own fixed share of work.
  const ctx=prepare({...q.table,term:q.term,rows:[{left:[0]}],root:0},{work:reserve})
  const {A,forms,z}=ctx, {n,id,src,tgt,lift,lookup}=A
  const e=id(q.e), d=id(q.d)
  check(src[e]===e && tgt[e]===e && lift[e]===e && src[d]===e && tgt[d]===e &&
    lookup(d,e)===e,'两表比较要求指定的 e、d 满足 Y.35fa 的边界及运算记录。')
  const G=[],jump=[],dist=[]
  for (let a=0;a<n;a++) {
    const out=[a]
    while (out.length<=N && out[out.length-1]!==e) {
      tick()
      out.push(tgt[out[out.length-1]])
    }
    if (out[out.length-1]===e) {
      G.push(a)
      jump[a]=out
      dist.push(out.length-1)
    }
  }
  const target=forms.face(z,true)
  check(target<n && jump[target]!==undefined,'根项取一次靶后，须为经有限次取靶到达 e 的原值。')
  const power=(a,j)=>{
    const steps=jump[a]
    return steps[Math.min(j,steps.length-1)]
  }
  ctx.tick=tick
  const records=buildRecords(ctx)
  const F=[...G.map(a=>records.T(1,a)),...records.C.filter(v=>jump[v.t]!==undefined)]
  capacity(F.length<=4096,'次数一的输入记录字典超出上限。')
  return {ctx,A,e,d,records,G,F,power,horizon:Math.max(1,...dist),fbit:new Map(),gbit:[]}
}
export const bit=i=>1n<<BigInt(i)
export const all=n=>bit(n)-1n
export function word(mask,n) {
  return mask.toString(2).padStart(n,'0').split('').reverse().join('')
}
export function comparisonData(question,options) {
  const work=comparisonWork(options)
  const reserve=Math.floor(work/8)
  const tick=comparisonBudget(Math.floor(3*work/4))
  const q=snapshot(question,tick,100_000)
  fields(q,['format','left','right'])
  check(q.format===FACE_COMPARISON_FORMAT,'两表比较题面的版本不符。')
  for (const spec of [q.left,q.right]) {
    fields(spec,['table','term','e','d'])
    fields(spec.table,['names','s','t','J','M'])
    check(Array.isArray(spec.table.names) && spec.table.names.length>0,'原值表须为非空列。')
  }
  const N=q.left.table.names.length+q.right.table.names.length
  capacity(N<=128,'两表原值总数超出上限。')
  const A=base(q.left,N,reserve,tick), B=base(q.right,N,reserve,tick)
  const nf=A.F.length+B.F.length, ng=A.G.length+B.G.length
  capacity(nf<=4096,'两表次数一的输入记录总数超出上限。')
  const horizon=Math.max(A.horizon,B.horizon)
  const sides=[A,B], F=[],G=[]
  for (const side of sides) {
    for (const a of side.G) {
      const b=bit(G.length)
      side.gbit[a]=b
      G.push({side,a,bit:b})
    }
    for (const rec of side.F) {
      const b=bit(F.length)
      side.fbit.set(rec,b)
      F.push({side,rec,bit:b,gbit:side.gbit[rec.D?rec.t:rec.a]})
    }
    side.rootBit=side.fbit.get(side.records.root)
    if (side.rootBit===undefined) throw new Error('根指定记录未入字典。')
  }
  return {q,N,tick,horizon,A,B,sides,F,G,nf,ng,fullF:all(nf),fullG:all(ng)}
}

