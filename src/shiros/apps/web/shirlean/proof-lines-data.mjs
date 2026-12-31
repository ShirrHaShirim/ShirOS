// The terms are free syntax. A term number neither licenses formation nor proves equality.
import {LIMITS,Issue} from './core.mjs'
import {decodeAllAxesJSON} from './all-axes-json.mjs'

export const FORMAT='shirlean.lines/3'
export const CAPS=Object.freeze({work:8_000_000,maxWork:100_000_000,terms:96_000,steps:68_000,
  actions:60_000,bytes:LIMITS.fileBytes,axis:LIMITS.axis,depth:LIMITS.depth+LIMITS.axis+4})
export class Stop extends Error{
  constructor(status,message,at={}){super(message);this.status=status;this.at=at}
}
export const need=(v,message='推导记录不符合规则。',at)=>{if(!v)throw new Stop('invalid',message,at)}
export const bound=(v,message='逐行推导超过容量。')=>{if(!v)throw new Stop('exhausted',message)}
export const bug=(v,message)=>{if(!v)throw new Stop('error',message)}
export const same=(a,b)=>Array.isArray(a)&&a.length===b.length&&b.every((x,i)=>a[i]===x)
export const natural=x=>Number.isSafeInteger(x)&&x>=0&&!Object.is(x,-0)
export function budget(options={}){
  need(options!==null&&typeof options==='object'&&!Array.isArray(options)&&
    Reflect.ownKeys(options).every(x=>x==='work'),'选项只接受工作量上限 work。')
  const w=Object.getOwnPropertyDescriptor(options,'work')
  let left=w?w.value:CAPS.work
  need(natural(left)&&left>0&&left<=CAPS.maxWork,'工作量上限不在允许的整数范围。')
  return (cost=1)=>bound((left-=cost)>=0,'本阶段的工作量超过上限。')
}
export function fail(e,stage){
  const status=e instanceof Stop?e.status:e instanceof Issue?(e.code==='limit'?'exhausted':'invalid'):
    e instanceof RangeError?'exhausted':'error'
  const info=e instanceof Issue?{line:e.line,column:e.column,code:e.code}:e instanceof Stop?e.at:{}
  return {ok:false,status,issue:{stage,...info,message:e?.message||'未能完成核验。'}}
}
export function bytes(s){
  bound(s.length<=CAPS.bytes&&new TextEncoder().encode(s).length<=CAPS.bytes,'证书超过 8 MiB。')
}
export function read(input,tick){
  if(typeof input==='string'){
    bytes(input);tick(1+(input.length>>5))
    const r=decodeAllAxesJSON(input)
    if(!r.ok)throw new Stop(r.status,r.issue.message,{offset:r.issue.offset})
    return r.value
  }
  // Object interfaces accept own data properties only. The wire interface
  // additionally rejects duplicate decoded keys and rounded number lexemes.
  let nodes=0,size=0
  function snap(o,d){
    tick();bound(++nodes<=1_400_010&&d<=26,'证书过深或节点过多。')
    if(typeof o==='string'){size+=o.length;bound(size<=CAPS.bytes);return o}
    if(natural(o))return o
    need(o&&typeof o==='object','需要自然数、字串或逐行记录。')
    const arr=Array.isArray(o),proto=Object.getPrototypeOf(o)
    need(arr?proto===Array.prototype:proto===Object.prototype||proto===null,'需要普通数组或记录。')
    const keys=Reflect.ownKeys(o)
    bound(keys.length<=1_400_010)
    if(arr)need(keys.length===o.length+1&&keys.at(-1)==='length','数组多项或缺项。')
    const dst=arr?[]:Object.create(null)
    for(let i=0;i<keys.length-(arr?1:0);++i){
      const k=keys[i],p=Object.getOwnPropertyDescriptor(o,k)
      need(typeof k==='string'&&(!arr||k===String(i))&&p?.enumerable&&Object.hasOwn(p,'value'),
        '证书含额外属性、缺项或存取器。')
      size+=k.length;bound(size<=CAPS.bytes)
      dst[k]=snap(p.value,d+1)
    }
    return dst
  }
  const result=snap(input,0)
  bytes(JSON.stringify(result))
  return result
}

export class Terms{
  rows=[];map=new Map();depth=[]
  constructor(tick){this.tick=tick}
  put(...v){
    this.tick()
    const key=JSON.stringify(v)
    if(this.map.has(key))return this.map.get(key)
    const n=this.rows.length
    bound(n<CAPS.terms)
    const depth=v[0]==='name'?1:v[0]==='M'?1+Math.max(this.depth[v[2]],this.depth[v[3]]):1+this.depth[v[1]]
    bound(depth<=CAPS.depth,'逐行记录的项过深。')
    this.depth.push(depth);this.rows.push(v);this.map.set(key,n)
    return n
  }
  face(op,x,n=1){while(n-->0)x=this.put(op,x);return x}
  mul(k,y,x){return this.put('M',k,y,x)}
}

