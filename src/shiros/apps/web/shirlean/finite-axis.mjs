import {arrow,exponent} from "./finite-axis-search.mjs"
import {attempt,format,request} from "./finite-axis-question.mjs"
import {verifyFiniteAxis} from "./finite-axis-verify.mjs"
export {FINITE_AXIS_DEFAULT_WORK,FINITE_AXIS_MAX_WORK} from "./finite-axis-question.mjs"

// Neither resource exhaustion nor unsupported input is negative evidence.
// A result can leave this entry point only after a separate complete replay.
export function solveFiniteAxis(question,options) {
  return attempt(()=>{
    const q=request(question,options)
    const {status:answer,proof}=q.exp ? exponent(q.parts):arrow(q.parts[0])
    const certificate={format,question:q.question,work:q.work,answer,bounds:q.bounds,proof}
    const replay=verifyFiniteAxis(question,certificate,options)
    if(!replay.ok) return replay.status==="exhausted"?replay:
      {ok:false,status:"error",reason:"生成的有限轴证书未通过独立复放"}
    return {ok:true,status:answer,answer,certificate,bounds:replay.bounds,components:replay.components}
  })
}
