// Y.21–31. This module only computes finite profiles and local alternatives.
import {capacity} from './face-spectrum-data.mjs'

function reachability({n,src,tgt,entries},tick,why) {
  const R=Array.from({length:n},()=>new Set())
  let size=0
  function add(a,b,reason) {
    tick()
    if (R[a].has(b)) return
    capacity(++size<=500_000,'原值间可达关系超出上限。')
    R[a].add(b)
    why?.set(a*n+b,reason)
  }
  // Y.21: all identities precede the original arrows. No conclusion of
  // the current round may be used as a premise until the next round.
  for (let a=0;a<n;a++) add(a,a,why && ['I',a])
  for (let a=0;a<n;a++) add(src[a],tgt[a],why && ['leaf',a])
  for (;;) {
    const pending=new Map()
    function propose(a,b,reason) {
      const key=a*n+b
      if (R[a].has(b) || pending.has(key)) return
      capacity(size+pending.size<500_000,'原值间可达关系超出上限。')
      pending.set(key,reason)
    }
    const rows=R.map(row=>Array.from(row).sort((a,b)=>a-b))
    tick(size)
    for (let a=0;a<n;a++) for (const b of rows[a]) for (const c of rows[b]) {
      tick()
      propose(a,c,why && ['trans',b])
    }
    for (const [b,a,c] of entries) for (const [v,u,w] of entries) {
      tick()
      if (R[b].has(v) && R[a].has(u)) propose(c,w,why && ['pair',b,a,v,u])
    }
    if (!pending.size) return R
    for (const [key,reason] of pending) add(Math.floor(key/n),key%n,reason)
  }
}

export function buildRecords(ctx,witnesses=false) {
  const {A,tick,forms,z}=ctx
  const {n,names,src,tgt,entries,lookup}=A
  const why=witnesses?new Map():null, parts=witnesses?new Map():null
  const R=reachability(A,tick,why)
  const C=[], byKey=new Map(), directed=new Map(), short=new Map()
  let nextId=0, members=0
  function full(s,t,leaf,D) {
    if (!D.size) return null
    tick(D.size)
    const list=Array.from(D).sort((a,b)=>a-b)
    const key=[s,t,leaf,...list].join('/')
    let value=byKey.get(key)
    if (value) return value
    members+=list.length
    capacity(members<=500_000 && C.length<60_000,'可达原值记录列超出上限。')
    value={id:nextId++,s,t,leaf,D,token:['C',names[s],names[t],leaf===null?null:names[leaf],list.map(a=>names[a])]}
    byKey.set(key,value)
    C.push(value)
    const faces=s*n+t
    if (!directed.has(faces)) directed.set(faces,[])
    directed.get(faces).push(value)
    return value
  }
  function T(r,a) {
    const key=r+'/'+a
    let value=short.get(key)
    if (!value) {
      tick()
      capacity(short.size<180_000,'取靶记录数超出上限。')
      value={id:nextId++,r,a,token:['T',r,names[a]]}
      short.set(key,value)
    }
    return value
  }
  function compose(beta,alpha) {
    tick()
    if (!beta || !alpha || beta.s!==alpha.t) return null
    if (beta.leaf!==null && alpha.leaf!==null) {
      const c=lookup(beta.leaf,alpha.leaf)
      // Y.24 also covers a pair with an existing entry.
      if (c!==undefined) return C[c]
    }
    const D=new Set()
    for (const [b,a,c] of entries) {
      tick()
      if (beta.D.has(b) && alpha.D.has(a)) {
        tick(R[c].size)
        for (const v of R[c]) D.add(v)
      }
    }
    const before=C.length
    const rec=full(alpha.s,beta.t,null,D)
    if (parts && C.length>before) parts.set(rec,[beta,alpha])
    return rec
  }
  for (let a=0;a<n;a++) full(src[a],tgt[a],a,R[a])
  // A round uses only the previous prefix. Older pairs have already been checked.
  for (let first=0;first<C.length;) {
    const end=C.length
    for (let i=0;i<end;i++)
      for (let j=i<first?first:0;j<end;j++) compose(C[i],C[j])
    first=end
  }
  const seen=new Map()
  function profile(v) {
    tick()
    if (v<n) return C[v]
    if (seen.has(v)) return seen.get(v)
    const {k,b,a}=forms.cell(v)
    const value=k===1 ? compose(profile(b),profile(a)):null
    seen.set(v,value)
    return value
  }
  function designated(v) {
    const known=profile(v)
    if (known) return known
    let r=0
    do { v=forms.face(v,true); r++ } while (v>=n)
    return T(r,v)
  }
  function reaches(beta,alpha,v) {
    for (const [b,a,c] of entries) {
      tick()
      if (beta.D.has(b) && alpha.D.has(a) && R[c].has(v)) return true
    }
    return false
  }
  return {root:designated(z),C,T,reaches,profile,why,parts,R,byFaces:(s,t)=>directed.get(s*n+t)??[]}
}

// Each candidate group is independent. For a fixed pick the slots are
// independent too. Keep the product in factored form, without identifying
// repeated positions or combining two records for a single shared position.
export function transitionBuilder(ctx,records) {
  const {A,tick,forms}=ctx
  const {n,names,src,tgt,lift,lookup}=A
  const {C,T,reaches,byFaces}=records
  function high(part,r,a) {
    const {k,left,next}=part
    if (r>=k) return null
    const z=forms.power(a,k-1-r), p=left?src[z]:tgt[z], c=lift[p]
    if (c===null) return null
    const slots=[]
    tick(next.length)
    for (let i=0;i<next.length;i++) {
      const j=Math.ceil(i/2)
      let choices
      if (i!==next.length-1 || lift[c]===null) choices=[T(k-j,c)]
      else if (k>=3) choices=[C[lift[c]]]
      else {
        const v=lift[c]
        choices=byFaces(c,c).filter(h=>{ tick(); return h.D.has(v) })
      }
      if (!choices.length) return null
      slots.push({row:next[i],choices})
    }
    function accepts(b) {
      return src[b]===tgt[z] && tgt[b]===src[z] && (left?lookup(b,z):lookup(z,b))===c
    }
    return {k,slots,accepts}
  }
  function first(part,tau,beta) {
    const [gamma,alpha,p]=part.left?[beta,tau,tau.s]:[tau,beta,tau.t]
    const v=lift[p]
    if (v===null || !reaches(gamma,alpha,v)) return null
    const choices=[T(1,v)]
    if (gamma.leaf!==null && alpha.leaf!==null) {
      const u=lookup(gamma.leaf,alpha.leaf)
      if (u!==undefined) {
        // P.7: T(1,v) is sufficient when entering a tail.
        if (Array.isArray(part.next[0])) return {row:part.next[0],choices}
        const available=byFaces(u,v)
        tick(available.length)
        for (const h of available) choices.push(h)
      }
    }
    return {row:part.next[0],choices}
  }
  function group(parts,rec) {
    const full=rec.D!==undefined
    const r=full?1:rec.r, a=full?rec.t:rec.a
    const l=Math.min(...parts.map(p=>p.k))
    if (l===1 && !full) return []
    const tests=parts.map(p=>p.k===1?null:high(p,r,a))
    if (parts.some((p,i)=>p.k>1 && !tests[i])) return []
    if (l>1) {
      // Y.14: every passing candidate sends exactly the same child records.
      // Keeping the first successful pick retains every possible continuation.
      for (let b=0;b<n;b++) {
        tick()
        if (tests.every(h=>h.accepts(forms.power(b,h.k-l))))
          return [{pick:['B',names[b]],slots:tests.flatMap(h=>h.slots)}]
      }
      return []
    }
    const alternatives=[]
    let stored=0
    for (const beta of byFaces(rec.t,rec.s)) {
      tick()
      const slots=[]
      let valid=true
      for (let i=0;i<parts.length;i++) {
        const test=tests[i]
        if (test) {
          if (!test.accepts(forms.power(beta.t,test.k-2))) { valid=false; break }
          tick(test.slots.length)
          for (const slot of test.slots) slots.push(slot)
        } else {
          const slot=first(parts[i],rec,beta)
          if (!slot) { valid=false; break }
          slots.push(slot)
        }
      }
      if (valid) {
        stored+=slots.length
        capacity(stored<=1_000_000,'单组候选的后继位置数超出上限。')
        alternatives.push({pick:beta.token,slots})
      }
    }
    return alternatives
  }
  return function transitions(row,rec) {
    const groups=[]
    for (const parts of row.groups) {
      const moves=group(parts,rec)
      if (!moves.length) return []
      groups.push(moves)
    }
    return groups
  }
}
