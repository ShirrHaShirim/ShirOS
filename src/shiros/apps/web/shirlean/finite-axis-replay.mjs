// Negatives are checked locally. No search dependencies.
import {keys,nat,same,check} from "./finite-axis-data.mjs"
import {firstContext,choices,inspect} from "./finite-axis-first.mjs"
import {unaryContext,seed,code,closureRules,aligned,roots,combine,accepts,covers} from "./finite-axis-unary.mjs"

function checkFirst(ctx,proof) {
  keys(proof,["trace"])
  const {trace}=proof
  check(Array.isArray(trace),"排除树格式不符")
  const F=firstContext(ctx), prefix=[]
  let i=0
  function read() {
    const why=trace[i++], test=inspect(F,prefix)
    if(typeof why==="string") { check(why===test,"排除依据不成立"); return }
    check(why===null && test===null,"排除树缺项或分支错误")
    for(const x of choices(F,prefix)) {
      prefix.push(x); read(); prefix.pop()
    }
  }
  read()
  check(i===trace.length,"排除树含有多余记录")
}

function checkCover(U,P,has,record) {
  keys(record,["cover"])
  const {cover}=record, {tick}=U
  check(Array.isArray(cover),"缺少状态覆盖")
  const blank=[P.free.map(()=>null),[]]
  let base=false
  function subset(a,contains) {
    check(Array.isArray(a),"需要列表"); tick(a.length+1)
    check(new Set(a).size===a.length && a.every(x=>nat(x)&&contains(x)),"子集超出范围或含重复元素")
  }
  for(const state of cover) {
    tick()
    check(Array.isArray(state) && state.length===2,"状态格式不符")
    const [profiles,arcs]=state
    check(Array.isArray(profiles) && profiles.length===P.free.length,"状态的分量数不符")
    for(const row of profiles) if(row!==null) {
      check(Array.isArray(row)&&row.length===2,"可达集合格式错误")
      for(const a of row) subset(a,x=>U.C.has(x))
    }
    subset(arcs,e=>e<P.edges.length && P.edges[e].slice(0,2).every(x=>profiles[P.index.get(x)]!=null))
    check(!accepts(P,has,state),"覆盖中含有接受状态")
    if(same(state,blank)) base=true
  }
  check(base,"覆盖缺少全空初态")
  for(const left of cover) for(const right of cover) {
    tick()
    if(aligned(left)!==aligned(right)) continue
    for(const row of roots(U,left)) {
      const result=combine(U,P,has,left,right,row)
      check(cover.some(s=>{tick();return covers(s,result)}),"状态覆盖未封闭")
    }
  }
}
function checkUnary(ctx,proof) {
  keys(proof,["cycle","upper","rejected"])
  const U=unaryContext(ctx), cycle=U.cycles.find(c=>c[0]===proof.cycle)
  check(cycle && Array.isArray(proof.upper) && Array.isArray(proof.rejected),"循环或边表不符")
  check(proof.rejected.length===U.letters.length,"未逐个排除循环首值")
  const bound=new Set(), has=(a,b)=>bound.has(code(a,b))
  for(const row of proof.upper) {
    U.tick()
    check(Array.isArray(row) && row.length===2 && row.every(x=>U.C.has(x)) && !has(...row),"常量对不合法")
    bound.add(code(...row))
  }
  for(const [a,b] of closureRules(U,has)) check(has(a,b),"常量关系上界未封闭")
  U.letters.forEach((x,i)=>{
    const P=seed(U,cycle,x), record=proof.rejected[i]
    if(typeof P==="string") check(record===P,"循环矛盾不成立")
    else if(record==="edge")
      check(P.edges.some(([a,b])=>P.fixed.has(a)&&P.fixed.has(b)&&!has(P.fixed.get(a),P.fixed.get(b))),"有向条件的排除理由不成立")
    else checkCover(U,P,has,record)
  })
}
export function negative(ctx,proof) {
  check(ctx.Y.b>0,"空目标总有代换")
  if (ctx.X.b===0) check(proof==="empty","空源证据不符")
  else if(ctx.mode==="first") checkFirst(ctx,proof)
  else checkUnary(ctx,proof)
}
