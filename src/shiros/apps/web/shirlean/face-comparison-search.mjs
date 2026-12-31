import {attempt,capacity,snapshot} from './face-spectrum-data.mjs'
import {comparisonData,MAX_ROWS,FACE_COMPARISON_CERTIFICATE_FORMAT} from './face-comparison-data.mjs'
import {createAlgebra} from './face-comparison-algebra.mjs'
import {negative,positive} from './face-comparison-proof.mjs'

// Y.35fn–fq. Each update reads only the older stage. An entry keeps the
// child witnesses of the stage that created it, even if a smaller s is found.
function classify(ctx) {
  const next=createAlgebra(ctx)
  const wildF={id:0,s:1,mask:ctx.fullF}, wildG={id:1,s:2,mask:ctx.fullG}
  ctx.wildG=wildG
  let F=new Map([[wildF.mask,wildF]]),G=new Map([[wildG.mask,wildG]])
  let id=2,witness
  const done={}
  for (;;) {
    ctx.tick(F.size+G.size)
    const newF=new Map(F),newG=new Map(G)
    let changed=false
    function offer(mask,s,left,right,mode) {
      const map=s===1?newF:newG
      const old=map.get(mask)
      if (old && old.s<=s) return
      capacity(map.size<MAX_ROWS || old!==undefined,'比较结果表的行数超过上限。')
      capacity(id<220_000,'比较结果的历次见证过多。')
      const entry={id:id++,s,mask,plan:{left,right,mode}}
      if (s===1 && (mask & ctx.A.rootBit) && !(mask & ctx.B.rootBit)) {
        witness=entry
        throw done
      }
      map.set(mask,entry)
      changed=true
    }
    try { next(F,G,offer) }
    catch (e) {
      if (e!==done) throw e
      return {answer:'no',proof:negative(ctx,witness)}
    }
    if (!changed) return {answer:'yes',proof:positive(ctx,F,G)}
    F=newF;G=newG
  }
}
export function searchFaceComparison(question,options) {
  return attempt(()=>{
    const ctx=comparisonData(question,options)
    const {answer,proof}=classify(ctx)
    const certificate=snapshot({
      format:FACE_COMPARISON_CERTIFICATE_FORMAT,question:ctx.q,answer,proof
    },ctx.tick)
    return {ok:true,status:answer,answer,certificate}
  })
}

