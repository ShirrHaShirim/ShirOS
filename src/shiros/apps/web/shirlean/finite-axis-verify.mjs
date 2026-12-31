import {check,keys,nat,validate} from "./finite-axis-data.mjs"
import {negative} from "./finite-axis-replay.mjs"
import {attempt,equal,format,request,snapshot} from "./finite-axis-question.mjs"
export {FINITE_AXIS_DEFAULT_WORK,FINITE_AXIS_MAX_WORK} from "./finite-axis-question.mjs"

// No solver, generated answer, cached source table or claimed height is trusted.
export function verifyFiniteAxis(question,certificate,options) {
  return attempt(()=>{
    const q=request(question,options)
    const c=snapshot(certificate,q.tick)
    keys(c,["format","question","work","answer","bounds","proof"])
    check(c.format===format,"证书版本不符")
    check(c.work===q.work,"工作预算不符")
    check(equal(q.question,c.question,q.tick),"原问题或轴号不符")
    check(equal(q.bounds,c.bounds,q.tick),"搜索范围或高度界不符")
    const {proof,answer}=c
    check(answer==="yes" || answer==="no","缺少肯定或否定断言")
    if(!q.exp) {
      if(answer==="yes") validate(q.parts[0],proof,q.bounds.heights[0].height)
      else negative(q.parts[0],proof)
    } else if(answer==="yes") {
      keys(proof,["all"])
      check(Array.isArray(proof.all) && proof.all.length===q.parts.length,"未覆盖全部目标分支")
      q.parts.forEach((ctx,i)=>negative(ctx,proof.all[i]))
    } else {
      keys(proof,["component","mapping"])
      check(nat(proof.component) && proof.component<q.parts.length,"目标分支编号不符")
      validate(q.parts[proof.component],proof.mapping,q.bounds.heights[proof.component].height)
    }
    return {ok:true,status:"verified",answer,bounds:q.bounds,components:q.components}
  })
}
