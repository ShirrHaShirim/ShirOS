import {check,keys,nat,Fault,budget,prepare,exponentParts,isExp,accessible} from "./finite-axis-data.mjs"
import {unaryContext} from "./finite-axis-unary.mjs"

export const FINITE_AXIS_DEFAULT_WORK=2_000_000
export const FINITE_AXIS_MAX_WORK=100_000_000
export const format="shirlean.finite-axis/1"

function stop(reason) { throw new Fault("exhausted",reason) }

// Snapshot JSON data before any inference. No inherited fields, sparse arrays,
// accessor properties, cyclic data, or object-to-primitive conversions.
export function snapshot(data,tick,max=500_000) {
  const open=new Set()
  let entries=0,chars=0
  function copy(x,depth) {
    tick()
    if(++entries>max || depth>512) stop("超过资料节点数或嵌套深度限制")
    if(x===null || typeof x==="boolean") return x
    if(typeof x==="string") {
      chars+=x.length
      if(chars>4_000_000) stop("文本过长")
      return x
    }
    if(typeof x==="number") { check(Number.isSafeInteger(x) && !Object.is(x,-0),"只接受安全整数且不接受负零"); return x }
    check(x && typeof x==="object" && !open.has(x),"需要无环 JSON 资料")
    const list=Array.isArray(x), proto=Object.getPrototypeOf(x)
    check(list ? proto===Array.prototype : proto===Object.prototype||proto===null,"对象类型不符")
    if (list && x.length>max) stop("列表过长")
    const names=Reflect.ownKeys(x)
    check(!list || names.length===x.length+1,"数组有缺项或额外字段")
    const result=list?[]:{}
    open.add(x)
    let i=0
    for(const name of names) {
      if(list && name==="length") continue
      check(typeof name==="string" && (!list || name===String(i++)),"字段或数组下标不符")
      const d=Object.getOwnPropertyDescriptor(x,name)
      check(d && d.enumerable && Object.hasOwn(d,"value"),"需要普通数据字段")
      const child=copy(d.value,depth+1)
      if(list) result.push(child)
      else Object.defineProperty(result,name,{value:child,enumerable:true,writable:true,configurable:true})
    }
    open.delete(x)
    return result
  }
  return copy(data,0)
}

export function equal(a,b,tick) {
  tick()
  if(a===b) return true
  if(!a || !b || typeof a!=="object" || typeof b!=="object" || Array.isArray(a)!==Array.isArray(b)) return false
  const fields=Object.keys(a)
  return fields.length===Object.keys(b).length && fields.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k],tick))
}
export function attempt(task) {
  try { return task() } catch (e) {
    if(e instanceof Fault) {
      const result={ok:false,status:e.status,reason:e.message}
      if(e.location) result.location=e.location
      return result
    }
    if(e instanceof RangeError && /stack|recursion|allocation|array length|string length|bigint/i.test(e.message))
      return {ok:false,status:"exhausted",reason:"运行环境资源不足"}
    return {ok:false,status:"error",reason:"有限轴检查器运行异常"}
  }
}

// F7 and U7 count the actual term height, not just the compressed DAG height.
function height(ctx) {
  const {X,Y,mode,r,tick}=ctx
  if(!X.b || !Y.b) return {kind:"empty",height:"0"}
  const a=new Set(X.ids.values()).size
  if(mode==="first") {
    const c=accessible(ctx).size
    let m=0
    while(2**m<c-1) m++
    return {kind:"F7",height:String(c-a+Y.b+(r===0?0:Math.max(0,m-3)))}
  }
  const U=unaryContext(ctx), c=U.letters.length
  let size=1n,d=Y.members.size
  for(const cycle of U.cycles) {
    d-=cycle.length
    const inside=new Set(cycle),fixed=new Set()
    let f=0,p=0
    for (const g of cycle) {
      tick()
      for(const v of Y.D.get(g)) fixed.add(v)
      if(U.lifts.has(g)) fixed.add(U.lifts.get(g)[0])
      f+=Y.members.get(g).length
    }
    f-=fixed.size
    for(const [g,h] of U.succ) {
      tick()
      if(!inside.has(h)) continue
      const [x,y]=Y.D.get(g)
      if (x!==y && !fixed.has(x) && !fixed.has(y)) p++
    }
    // This is a bound on the printed integer, not a cutoff for tree search.
    const bits=(2*c+1)*f+p+1
    if(bits>131072) stop("高度界的二进制长度超过限制")
    tick(bits)
    const count=(f===0?1n:(1n+(1n<<BigInt(2*c)))**BigInt(f))<<BigInt(p)
    if(count>size) size=count
  }
  return {kind:"U7",height:String(BigInt(c)**2n-BigInt(a)+2n*size+BigInt(d))}
}

export function request(input,options) {
  const opts=snapshot(options===undefined?{}:options,budget(32),16)
  check(opts && typeof opts==="object"&&!Array.isArray(opts),"选项格式不符")
  keys(opts,Object.hasOwn(opts,"work")?["work"]:[])
  const work=Object.hasOwn(opts,"work")?opts.work:FINITE_AXIS_DEFAULT_WORK
  check(nat(work)&&work<=FINITE_AXIS_MAX_WORK,"工作预算超出范围")
  const tick=budget(work), question=snapshot(input,tick,100_000)
  keys(question,["X","Y","mode","limit"])
  const exp=isExp(question), first=question.mode==="exponent-first"
  if(exp) check(question.limit===null,"指数问题的 limit 必须为 null")
  const ctx=prepare(exp ? {...question,mode:first?"first":"unary",limit:first?1:null}:question,tick)
  const parts=exp ? exponentParts(question,tick,ctx):[ctx]
  const bounds={sourceAxis:ctx.X.M,targetAxis:ctx.Y.M,representativeAxis:ctx.r,heights:parts.map(height)}
  const components=parts.map(p=>[...p.Y.raw.names])
  return {tick,work,question,exp,parts,bounds,components}
}
