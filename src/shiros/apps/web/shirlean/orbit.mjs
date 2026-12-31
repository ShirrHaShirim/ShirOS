import {axis,attempt,format,gcd,max,mod,range,request,theta} from "./orbit-data.mjs"
import {verifyOrbit} from "./orbit-verify.mjs"
export {ORBIT_DEFAULT_WORK,ORBIT_MAX_WORK} from "./orbit-data.mjs"

const yes=proof=>({answer:"yes",proof}), no=proof=>({answer:"no",proof})

// Choose a displacement u at which both highlighted phases occur. Advancing
// by A.p permutes exactly the compatible residues in B; no common table.
function align(A,B,i,j,tick) {
  let u=A.root+BigInt(mod(A.phase-i-mod(A.root,A.p),A.p))
  for(let n=0;n<B.p;n++) {
    tick()
    if(mod(B.phase-mod(u,B.p),B.p)===j) return u
    u+=BigInt(A.p)
  }
  throw Error("incompatible phases")
}
function separate({A,mode,tick},u,l) {
  if(mode==="ordinary") return no({kind:"sequence",u:String(u),l:String(l)})
  const k=u+l
  // The earliest successful j=k-h is obtained at the largest diagonal h.
  // Every positive h is at most the largest initial segment.
  let h=1
  for(;BigInt(h+1)<=k-A.root;h++) {
    tick()
    if(A.alpha[mod(A.phase-mod(k,A.p)+h+1,A.p)]<h+1) break
  }
  const b=k-BigInt(h)
  const top=b===0n ? theta(A,A.phase+1,0n,tick)+1n : b+2n
  return no({kind:"tree",root:String(k),top:String(top)})
}
function inclusion(q) {
  const {A,B,mode,tick}=q
  if(mode==="full"?A.root===null:A.m===0) return yes({kind:"empty"})
  if(B.root===null || A.root<B.root) return separate(q,A.root,1n)
  const d=gcd(A.p,B.p),upper=Array(d).fill(-1),lower=Array(d).fill(-1)
  for(const [T,v,sign] of [[A,upper,1],[B,lower,-1]]) {
    for(let h=0;h<T.p;h++) {
      tick()
      const i=mod(h-T.phase,d)
      if(v[i]===-1 || sign*T.alpha[h]>sign*T.alpha[v[i]]) v[i]=h
    }
  }
  for(let v=0;v<d;v++) {
    const i=upper[v],j=lower[v]
    if(A.alpha[i]>B.alpha[j]) return separate(q,align(A,B,i,j,tick),BigInt(A.alpha[i]))
  }
  return yes({kind:"bounds",cuts:upper.map(i=>A.alpha[i])})
}
function member({A,question:seq,tick}) {
  if(!A.m) return no({kind:"gap",phase:A.alpha.indexOf(0)})
  const d=seq.block.length,c=seq.step
  if(c>0 && c<d) return no({kind:"slope"})
  const L=Array(A.p).fill(0)
  for(let i=0;i<A.p;i++) for(let l=1;l<=A.alpha[i];l++) {
    tick()
    const a=mod(i+1-l,A.p)
    L[a]=Math.max(L[a],l)
  }
  const minimum=range(L,tick)
  let R=A.rank,E=0,n=0
  while(n<seq.prefix.length || (c>0 && E<A.p-1)) {
    tick()
    const k=axis(seq,n)
    if(k<=R) return no({kind:"prefix",index:n,rank:String(R)})
    const q=minimum(A.phase+n+1-mod(k,A.p),E)
    const b=max(R,k-BigInt(q))
    R=b>0n?b+1n:0n
    E=Math.min(A.p-1,E+Number(k>BigInt(A.p)?BigInt(A.p):k)-1)
    n++
  }
  if(!c) {
    if(R>0n) return no({kind:"bounded-rank",rank:String(R)})
    const i=seq.block.findIndex(k=>k>A.m)
    return i<0?yes({kind:"bounded"}):no({kind:"bounded-axis",index:i})
  }
  // Scan two complete blocks. The smallest subsequent difference in a
  // residue class occurs at its first strictly later representative.
  let peak=null,where=-1
  for(let j=0;j<2*d;j++) {
    tick()
    const x=axis(seq,n+j)-BigInt(j)
    if(R>0n && x<=R) return no({kind:"tail-rank",start:n,index:j})
    if(peak!==null && x<peak+1n-BigInt(A.m))
      return no({kind:"drop",start:n,from:where,to:j})
    if(peak===null || x>peak) { peak=x; where=j }
  }
  return yes({kind:"growing",start:n,rank:String(R)})
}
export function solveOrbit(input,options) {
  return attempt(()=>{
    const q=request(input,options)
    const result=q.mode==="member" ? member(q) : q.mode==="minimum" ?
      (q.A.root===null ? no({kind:"empty"}) : yes({kind:"minimum",axis:String(q.A.root+1n)})) : inclusion(q)
    const certificate={format,question:q.question,work:q.work,...result}
    const checked=verifyOrbit(input,certificate,options)
    if(!checked.ok) return checked.status==="exhausted"?checked:
      {ok:false,status:"error",reason:"周期提升表证书未通过独立复放"}
    return {ok:true,status:checked.answer,answer:checked.answer,summary:checked.summary,certificate}
  })
}
