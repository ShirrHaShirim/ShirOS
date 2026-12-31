// Print actual terms for Y.22, Y.25 and Y.27. A DAG identifier is a literal
// term, unlike the normal-form integer used only to check and construct it.
import {capacity} from './face-spectrum-data.mjs'

export function termDag(ctx) {
  const {A,tick}=ctx
  const terms=[], ids=new Map(), powers=new Map()
  let values=0
  function add(key,token) {
    tick()
    const old=ids.get(key)
    if (old!==undefined) return old
    values+=Array.isArray(token)?token.length+1:1
    capacity(values<=500_000,'头部所需的项数超出上限。')
    const index=terms.length
    terms.push(token)
    ids.set(key,index)
    return index
  }
  const leaf=a=>add('L/'+a,A.names[a])
  const unary=(op,x)=>add(op+'/'+x,[op,x])
  const compose=(k,b,a)=>add(k+'/'+b+'/'+a,[k,b,a])
  function power(op,x,r) {
    if (!r) return x
    const key=op+'/'+x
    let line=powers.get(key)
    if (!line) { line=[x]; powers.set(key,line) }
    tick()
    while (line.length<=r) line.push(unary(op,line[line.length-1]))
    return line[r]
  }
  function read(term) {
    if (typeof term==='string') return leaf(A.id(term))
    return term.length===2?unary(term[0],read(term[1])):compose(term[0],read(term[1]),read(term[2]))
  }
  return {terms,leaf,unary,compose,power,read}
}

export function termWitnesses(ctx,records,dag) {
  const {A,tick,forms}=ctx, {n,entries}=A
  const {profile,parts,why,R,byFaces}=records
  const {leaf,unary,compose}=dag
  const cached=new Map(), arrows=new Map(), proofs=new Map(), codes=new Map()
  function identify(token) {
    if (codes.has(token)) return codes.get(token)
    const s=A.id(token[1]), t=A.id(token[2]), a=token[3]===null?null:A.id(token[3])
    for (const rec of byFaces(s,t)) {
      tick()
      if (rec.leaf!==a || rec.D.size!==token[4].length) continue
      tick(rec.D.size)
      if (token[4].every(name=>rec.D.has(A.id(name)))) {
        codes.set(token,rec)
        return rec
      }
    }
    throw new Error('Missing verified C record')
  }
  // The normal value is kept beside the term to avoid replacing a literal
  // root or a parent cell by a congruent expression at a child address.
  function representative(rec) {
    tick()
    if (cached.has(rec)) return cached.get(rec)
    let pair
    if (rec.leaf!==null) pair={term:leaf(rec.leaf),value:rec.leaf}
    else {
      const [beta,alpha]=parts.get(rec)
      const b=representative(beta), a=representative(alpha)
      pair={term:compose(1,b.term,a.term),value:forms.join(b.value,a.value)}
    }
    cached.set(rec,pair)
    return pair
  }
  function fromOld(a,b) {
    tick()
    const key=a*n+b
    if (arrows.has(key)) return arrows.get(key)
    const [tag,u,v,w,x]=why.get(key)
    let result
    switch (tag) {
      case 'I': result=unary('I',leaf(u)); break
      case 'leaf': result=leaf(u); break
      case 'trans': result=compose(1,fromOld(u,b),fromOld(a,u)); break
      case 'pair': result=compose(2,fromOld(u,w),fromOld(v,x)); break
      default: throw new Error('Invalid reachability witness')
    }
    arrows.set(key,result)
    return result
  }
  // Y.25. The arguments and the target are actual normal-form identities.
  function arrow(z,v) {
    tick()
    if (z<n) return fromOld(z,v)
    const key=z+'/'+v
    if (proofs.has(key)) return proofs.get(key)
    const {k,b:y,a:x}=forms.cell(z)
    if (k!==1) throw new Error('No old value is reachable from this root')
    const left=profile(y), right=profile(x)
    for (const [b,a,c] of entries) {
      tick()
      if (!left.D.has(b) || !right.D.has(a) || !R[c].has(v)) continue
      const g=arrow(y,b), h=arrow(x,a)
      const result=compose(1,fromOld(c,v),compose(2,g,h))
      proofs.set(key,result)
      return result
    }
    throw new Error('Missing pair of arrows for a verified profile')
  }
  return {represent:token=>representative(identify(token)),arrow}
}

