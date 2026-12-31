import {axis,attempt,check,decimal,equal,format,gcd,keys,max,mod,nat,range,request,snapshot,summary} from "./orbit-data.mjs"
export {ORBIT_DEFAULT_WORK,ORBIT_MAX_WORK} from "./orbit-data.mjs"

function form(proof,kind,...fields) {
  keys(proof,["kind",...fields])
  check(proof.kind===kind,"证据种类不符")
}
function minimum({A,tick},answer,proof) {
  if(answer==="no") {
    form(proof,"empty")
    check(A.alpha.every(a=>a===0),"仍有可用相位")
  } else {
    form(proof,"minimum","axis")
    const k=decimal(proof.axis,true)
    check(k>A.rank && k<=A.rank+BigInt(A.p),"首个可用根轴不在这一周期中")
    for(let j=A.rank;j<k;j++) {
      tick()
      const hit=A.alpha[mod(A.phase-mod(j,A.p),A.p)]>0
      check(hit===(j===k-1n),"根轴不是首个可用轴")
    }
  }
}

// In the raw SM114.18 rule the top returns 0 for b=0 and b+1 otherwise.
// Enumerate only the last max(alpha) possible j, using the uncompressed rank.
function tree(T,k,top,tick,requireMinimum=false) {
  if(k<=T.rank || !T.alpha[mod(T.phase+1-mod(k,T.p),T.p)]) return false
  const largest=T.alpha.reduce((n,x)=>Math.max(n,x),0)
  let b=max(T.rank,k-BigInt(largest))
  while(b<k) {
    tick()
    if(BigInt(T.alpha[mod(T.phase-mod(b,T.p),T.p)])>=k-b) break
    b++
  }
  check(b<k,"缺失最深一阶平方")
  if(requireMinimum) {
    const least=b>0n?b+2n:T.alpha[(T.phase+1)%T.p]>0?1n:2n
    check(top===least,"左表顶位置未采用指定的最小轴")
  }
  return top>(b===0n ? 0n : b+1n) && T.alpha[mod(T.phase+2-mod(top,T.p),T.p)]>0
}
function sequence(T,u,l) {
  return T.m>0 && u>=T.rank && BigInt(T.alpha[mod(T.phase-mod(u,T.p),T.p)])>=l
}
function inclusion({A,B,mode,tick},answer,proof) {
  const full=mode==="full"
  if(answer==="no") {
    if(full) {
      form(proof,"tree","root","top")
      const k=decimal(proof.root,true), t=decimal(proof.top,true)
      check(tree(A,k,t,tick,true) && !tree(B,k,t,tick),"根与顶位置没有分离两族")
    } else {
      form(proof,"sequence","u","l")
      const u=decimal(proof.u),l=decimal(proof.l,true)
      check(sequence(A,u,l)&&!sequence(B,u,l),"试验轴列没有分离两族")
    }
    return proof
  }
  if(full ? A.root===null : A.m===0) {
    form(proof,"empty")
    return null
  }
  form(proof,"bounds","cuts")
  check(full ? B.root!==null && B.root<=A.root : B.m>0 && B.rank<=A.rank,"右族为空或根限制过强")
  const d=gcd(A.p,B.p), cuts=proof.cuts
  check(Array.isArray(cuts)&&cuts.length===d&&cuts.every(nat),"同余类界格式不符")
  for(let v=0;v<d;v++) {
    for(let i=0;i<A.p;i+=d) {
      tick()
      check(A.alpha[(A.phase+v+i)%A.p]<=cuts[v],"左表超过给定上界")
    }
    for(let i=0;i<B.p;i+=d) {
      tick()
      check(B.alpha[(B.phase+v+i)%B.p]>=cuts[v],"右表低于给定下界")
    }
  }
  return null
}

// Compute diagonal lengths by the first failed offset. The nondecreasing
// function h - alpha[h] makes the first failure monotone in the start.
function diagonals(A,tick) {
  let h=A.m
  const lengths=[]
  for(let j=0;j<A.p;j++) {
    tick()
    while(A.alpha[h%A.p]>h-j) {tick();h++}
    lengths.push(h-j)
  }
  return range(lengths,tick)
}
function member({A,question:s,tick},answer,proof) {
  keysForProof(proof)
  const positive=answer==="yes", d=s.block.length, c=s.step, start=s.prefix.length
  if(!A.m) {
    form(proof,"gap","phase")
    check(!positive && nat(proof.phase) && A.alpha[proof.phase]===0,"未证实普通轴列为空")
    return
  }
  if(c>0 && c<d) {
    form(proof,"slope")
    check(!positive,"增长率小于一")
    return
  }
  const lookup=diagonals(A,tick)
  // (19) tests k_n-n against the largest earlier positive requirement.
  let lower=A.rank===0n?null:A.rank,n=0,spread=0n
  const span=BigInt(A.p-1)
  while(n<start || (c>0 && spread<span)) {
    tick()
    check(n<start+d+A.p,"相位扩展超出已证界")
    const k=axis(s,n), x=k-BigInt(n)
    if(lower!==null && x<=lower) {
      form(proof,"prefix","index","rank")
      check(!positive && proof.index===n && decimal(proof.rank)===lower+BigInt(n),"前段失败依据不符")
      return
    }
    const q=BigInt(lookup(A.phase+n+1-mod(k,A.p),Number(spread>=span?span:spread)))
    if(k>q) lower=lower===null?x-q:max(lower,x-q)
    spread+=k-1n
    n++
  }
  const rank=lower===null?0n:lower+BigInt(n)
  if(c===0) {
    if(positive) {
      form(proof,"bounded")
      check(rank===0n && s.block.every(x=>x<=A.m),"有界尾列仍有增长要求")
    } else if(proof.kind==="bounded-rank") {
      form(proof,"bounded-rank","rank")
      check(rank>0n && decimal(proof.rank)===rank,"未出现正返回参数")
    } else {
      form(proof,"bounded-axis","index")
      check(nat(proof.index) && s.block[proof.index]>A.m,"有界块中未见超界轴号")
    }
    return
  }
  const b=j=>axis(s,n+j)-BigInt(j)
  check(proof.start===n,"尾段起始位置不符")
  const min=BigInt(A.m)
  if(!positive) {
    if(proof.kind==="tail-rank") {
      form(proof,"tail-rank","start","index")
      check(nat(proof.index)&&proof.index<2*d&&rank>0n&&b(proof.index)<=rank,"尾段未违反初始返回要求")
    } else {
      form(proof,"drop","start","from","to")
      const {from:i,to:j}=proof
      check(nat(i)&&nat(j)&&i<j&&j<2*d&&b(j)-b(i)<1n-min,"未发现足够大的降幅")
    }
    return
  }
  form(proof,"growing","start","rank")
  check(decimal(proof.rank)===rank,"进入尾段的返回参数不符")
  const suffix=Array(d)
  for(let j=d-1;j>=0;j--) {
    tick()
    const x=b(j)
    check(rank===0n||x>rank,"尾段起始约束不成立")
    suffix[j]=j===d-1||x<suffix[j+1]?x:suffix[j+1]
  }
  let prefix=b(0)
  for(let j=0;j<d;j++) {
    tick()
    const x=b(j), bound=x+1n-min
    if(x<prefix) prefix=x
    check((j===d-1||suffix[j+1]>=bound)&&prefix+BigInt(c-d)>=bound,"尾段同块或跨块增长约束不成立")
  }
}
function keysForProof(proof) {
  check(proof && typeof proof==="object" && !Array.isArray(proof) && typeof proof.kind==="string","缺少证明记录")
}
export function verifyOrbit(input,certificate,options) {
  return attempt(()=>{
    const q=request(input,options), c=snapshot(certificate,q.tick)
    keys(c,["format","question","work","answer","proof"])
    check(c.format===format && c.work===q.work,"版本或工作预算不符")
    check(equal(q.question,c.question,q.tick),"原始周期表或查询不符")
    const {answer,proof}=c
    check(answer==="yes" || answer==="no","缺少断言")
    let witness=null
    if(q.mode==="minimum") minimum(q,answer,proof)
    else if(q.mode==="member") member(q,answer,proof)
    else witness=inclusion(q,answer,proof)
    return {ok:true,status:"verified",answer,summary:summary(q,witness)}
  })
}
