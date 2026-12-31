// Shared data conventions only. The two compilers check ordered prefixes independently.
import {check,Fault,nat,keys,budget,snapshot} from './orbit-data.mjs'
export {check,Fault,nat,keys,snapshot,equal} from './orbit-data.mjs'
export const FORMAT='shirlean.all-axes/1'
export const ALL_AXES_DEFAULT_WORK=8_000_000
export const ALL_AXES_MAX_WORK=100_000_000
export const ref=(x,n)=>nat(x)&&x<n
export const row=(x,n)=>Array.isArray(x)&&x.length===n
export function bound(p,msg){if(!p)throw new Fault('exhausted',msg)}
export function perform(options,fn){
 let where='options'
 try{
  const o=snapshot(options,budget(128),64)
  keys(o,Object.hasOwn(o??{},'work')?['work']:[])
  const work=Object.hasOwn(o,'work')?o.work:ALL_AXES_DEFAULT_WORK
  check(nat(work)&&work<=ALL_AXES_MAX_WORK,'工作预算须为 0 到 100000000 的整数。')
  const tick=budget(work)
  const stage=label=>{where=label}
  stage('question')
  return fn(tick,stage)
 }catch(e){
  const status=e instanceof Fault?e.status:e?.code==='limit'||e instanceof RangeError?'exhausted':'error'
  const issue={stage:where,message:e instanceof Fault||e?.code==='limit'?e.message:
    status==='exhausted'?'运行环境的容量不足。':'未能完成核验。'}
  if(e instanceof Fault&&e.location)issue.location=e.location
  return {ok:false,status,issue}
 }
}
function requireAt(value,field,index,message){
 if(!value){const e=new Fault('invalid',message);e.location={field,index};throw e}
}
export function problem(input,compile,tick,stage){
 const q=snapshot(input,tick,200000)
 keys(q,['names','terms','declarations','roots','tests'])
 for(const k of Object.keys(q))check(Array.isArray(q[k]),'各字段都必须是数组。')
 const {names,terms,declarations,roots,tests}=q
 for(const [i,k]of roots.entries())requireAt(ref(k,terms.length),'roots',i,'指定项的项号越界。')
 for(const [i,r]of tests.entries())requireAt(row(r,2)&&ref(r[0],roots.length)&&(r[1]===null||ref(r[1],roots.length)),
    'tests',i,'比较的两项须取自指定族，右端也可用 null。')
 // Force inclusion of each selected term in D using a reflexive well-formedness
 // test after all declarations. Remove those rows again before any inference.
 const data={names,terms,declarations:declarations.concat(roots.map(i=>['eq',i,i])),root:null}
 stage('presentation')
 const g=compile(data,tick)
 const h=g.H.length-roots.length
 check(h>=0,'指定项未被完整编表。')
 const ids=g.H.slice(h).map(([u,v,line],i)=>{
  check(u===v&&line===declarations.length+i+1,'编表时指定项的次序发生变化。')
  return u
 })
 const graph={...g,H:g.H.slice(0,h),roots:ids}
 tick(1+g.size+g.N.length+g.H.length+g.B.length+g.J.length+g.M.length+g.G.length)
 return {q,g:graph}
}
