// Finite, face-closed square tables. Root phase and return rank are input data.
export function check(ok, message = "数据格式不符") {
  if (!ok) throw new Fault("invalid", message)
}
export class Fault extends Error {
  constructor(status, reason) { super(reason); this.status = status }
}
export function budget(n = 2_000_000) {
  check(Number.isSafeInteger(n) && n >= 0, "预算格式不符")
  return (cost = 1) => {
    if ((n -= cost) < 0) throw new Fault("exhausted", "工作预算已耗尽")
  }
}
export const same = (a,b) => JSON.stringify(a) === JSON.stringify(b)
export const keys = (x, ks) => check(x && typeof x==="object" && !Array.isArray(x) &&
  same(Object.keys(x).sort(), [...ks].sort()), "字段不符")
export const nat = x => Number.isSafeInteger(x) && x >= 0
export const ORBIT_DEFAULT_WORK=2_000_000
export const ORBIT_MAX_WORK=100_000_000
export const format="shirlean.orbit/1"

function stop(reason) { throw new Fault("exhausted",reason) }

// Snapshot JSON data before any inference. No inherited fields, sparse arrays,
// accessor properties, cyclic data, or object-to-primitive conversions.
export function snapshot(data,tick,max=500_000) {
  const open=new Set()
  let entries=0,chars=0
  function copy(x,depth) {
    tick()
    if(++entries>max || depth>24) stop("超过资料节点数或嵌套深度限制")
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
    return {ok:false,status:"error",reason:"周期提升表检查器运行异常"}
  }
}

export const mod=(n,p)=>typeof n==="bigint" ? Number((n%BigInt(p)+BigInt(p))%BigInt(p)) : (n%p+p)%p
export const gcd=(a,b)=>{while(b) [a,b]=[b,a%b]; return a}
export const max=(a,b)=>a>b?a:b
export function decimal(x,positive=false) {
  check(typeof x==="string" && x.length<=48 && /^(0|[1-9][0-9]*)$/.test(x) && (!positive || x!=="0"),"证据需要规范的十进制整数")
  return BigInt(x)
}
export function theta({p,alpha},phase,rank,tick) {
  const start=phase-mod(rank,p)
  for(let j=0;j<p;j++) {
    tick()
    if (alpha[mod(start-j,p)]>0) return rank+BigInt(j)
  }
  return null
}

function table(t,label,tick) {
  keys(t,["rows","phase","rank"])
  const {rows,phase,rank}=t
  check(Array.isArray(rows) && rows.length>0,"周期至少为一")
  const p=rows.length
  check(nat(phase)&&phase<p,"根相位超出周期")
  check(nat(rank),"返回参数必须是非负整数")
  const alpha=[]
  for(let i=0;i<p;i++) {
    try {
      const row=rows[i], prev=rows[mod(i-1,p)]
      check(Array.isArray(row)&&Array.isArray(prev),"每个相位都需要一行")
      tick(row.length+1)
      let n=0,last=0,j=0
      for(const k of row) {
        check(nat(k)&&k>last,"平方轴号须为严格递增的正整数")
        if(k>1) {
          while(j<prev.length && typeof prev[j]==="number" && prev[j]<k-1) {tick();j++}
          check(prev[j]===k-1,"缺少前一相位的低一轴平方")
        }
        if(k===n+1) n++
        last=k
      }
      alpha.push(n)
    } catch(e) {
      if(e instanceof Fault) e.location={table:label,field:"rows",index:i}
      throw e
    }
  }
  const m=alpha.reduce((a,b)=>Math.min(a,b))
  const root=theta({p,alpha},phase,BigInt(rank),tick)
  const summary={period:p,alpha,theta:root===null?null:String(root),minimum:root===null?null:String(root+1n),
    fullEmpty:root===null,ordinaryEmpty:m===0}
  return {p,phase,rank:BigInt(rank),alpha,m,root,summary}
}
export function request(input,options) {
  const opt=snapshot(options===undefined?{}:options,budget(32),16)
  check(opt && typeof opt==="object"&&!Array.isArray(opt),"选项格式不符")
  keys(opt,Object.hasOwn(opt,"work")?["work"]:[])
  const work=Object.hasOwn(opt,"work")?opt.work:ORBIT_DEFAULT_WORK
  check(nat(work)&&work<=ORBIT_MAX_WORK,"工作预算超出范围")
  const tick=budget(work), question=snapshot(input,tick,200000)
  check(question&&typeof question.mode==="string","缺少问题模式")
  const mode=question.mode
  if(!["full","ordinary","minimum","member"].includes(mode)) throw new Fault("unsupported","此类问题超出周期提升表判据")
  const compare=mode==="full"||mode==="ordinary"
  keys(question,compare?["mode","A","B"]:mode==="member"?["mode","A","prefix","block","step"]:["mode","A"])
  const A=table(question.A,"A",tick), B=compare?table(question.B,"B",tick):null
  if(mode==="member") {
    const {prefix,block,step}=question, valid=x=>nat(x)&&x>0
    check(Array.isArray(prefix)&&prefix.every(valid),"前段轴号必须是正整数")
    check(Array.isArray(block)&&block.length>0&&block.every(valid),"周期块需要至少一个正整数轴号")
    check(nat(step),"步长必须是非负整数")
  }
  return {work,tick,question,mode,A,B}
}
export function axis({prefix,block,step},n) {
  if(n<prefix.length) return BigInt(prefix[n])
  const h=n-prefix.length
  return BigInt(block[h%block.length])+BigInt(Math.floor(h/block.length))*BigInt(step)
}

// An inclusive cyclic range minimum. The tree has a single copy of each row.
export function range(values,tick) {
  const p=values.length,a=new Array(2*p)
  tick(2*p)
  for(let i=0;i<p;i++) a[p+i]=values[i]
  for(let i=p-1;i>0;i--) a[i]=Math.min(a[2*i],a[2*i+1])
  function part(l,r) {
    let best=Infinity
    for(l+=p,r+=p;l<r;l=Math.floor(l/2),r=Math.floor(r/2)) {
      tick()
      if(l%2) best=Math.min(best,a[l++])
      if(r%2) best=Math.min(best,a[--r])
    }
    return best
  }
  return (end,width)=>{
    if(width>=p-1) return a[1]
    const right=mod(end,p),left=right-width
    return left>=0 ? part(left,right+1) : Math.min(part(0,right+1),part(p+left,p))
  }
}
export function summary(q,witness=null) {
  return {A:q.A.summary,B:q.B?.summary??null,witness}
}
