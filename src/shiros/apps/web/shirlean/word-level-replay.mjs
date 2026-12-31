import {FORMAT,fields,list,tuple,meter,readQuestion,readCertificate,validateQuestion,
  requireThat as check,safely} from './word-level-data.mjs'

function sameQuestion(q,c,m) {
  validateQuestion(c,m)
  m.cost(q.A.length+q.words.length+q.pairs.length)
  check(c.n===q.n && c.d===q.d,'证书的 n 或 d 不符')
  list(c.A,q.A.length)
  for (let i=0;i<q.A.length;++i) check(c.A[i]===q.A[i],'证书的 A 不符')
  for (const key of ['words','pairs']) {
    list(c[key],q[key].length)
    for (let j=0;j<q[key].length;++j) tuple(c[key][j],...q[key][j])
  }
}

// Reverse propagation computes the coefficient row of U - V. It is independent
// of forward evaluation on a proposed generator. Repeated inputs count twice.
function coefficients(q,u,v,before,m) {
  const last=Math.max(u,v)
  m.cost(q.d)
  const b=Array(q.d).fill(0n)
  if (u===v) return b
  // Recompute support after every row. A coordinate may vanish even when
  // permitted initially. No old column evaluates an unsupported subtree
  // to a nonzero length, regardless of its expanded multiplicity.
  m.cost(before.length*q.d+q.d+2*(last+1))
  const support=new Uint8Array(q.d)
  for (const col of before) for (let i=0;i<q.d;++i) if (col[i]!==0n) support[i]=1
  const live=new Uint8Array(last+1)
  for (let j=0;j<=last;++j) {
    const w=q.words[j]
    if (w[0]==='x') live[j]=support[w[1]]
    else if (w[0]==='compose') live[j]=live[w[2]]|live[w[3]]
  }
  const a=Array(last+1).fill(0n)
  if (live[u]) a[u]=1n
  if (live[v]) a[v]=-1n
  for (let j=last;j>=0;--j) {
    if (a[j]===0n) continue
    const w=q.words[j]
    if (w[0]==='x') b[w[1]]=m.accumulate(b[w[1]],a[j])
    else if (w[0]==='compose') {
      if (live[w[2]]) a[w[2]]=m.accumulate(a[w[2]],a[j])
      if (live[w[3]]) a[w[3]]=m.accumulate(a[w[3]],a[j])
    }
  }
  return b
}
function lowerBound(q,active,proof,m) {
  if (active.size===0) {
    fields(proof,['kind'])
    check(proof.kind==='zero','空 A 应用自然数下界')
    return 0
  }
  if (proof?.kind==='chain') {
    fields(proof,['kind','i'])
    check(active.has(proof.i),'下界必须取活跃支')
    return q.n
  }
  fields(proof,['kind','forced','rows'])
  check(proof.kind==='elimination' && active.has(proof.forced),'强制为零的坐标必须属于 A')
  list(proof.rows,q.pairs.length)
  m.cost(q.d)
  let before=[]
  for (let i=0;i<q.d;++i) {
    if (q.n!==1 || active.has(i)) {
      m.cells(q.d)
      before.push(Array.from({length:q.d},(_,j)=>i===j?1n:0n))
    }
  }
  for (let r=0;r<q.pairs.length;++r) {
    m.cost()
    const row=proof.rows[r]
    fields(row,['delta','next'])
    list(row.delta,before.length)
    const delta=[]
    let keep=0, plus=0, minus=0
    if (before.length) {
      const [u,v]=q.pairs[r], coeff=coefficients(q,u,v,before,m)
      for (let j=0;j<before.length;++j) {
        let value=0n
        for (let i=0;i<q.d;++i) value=m.accumulate(value,m.product(coeff[i],before[j][i]))
        check(row.delta[j]===m.render(value),'消元行的权差不符')
        delta.push(value)
        if (value===0n) ++keep
        else if (value>0n) ++plus
        else ++minus
      }
    }
    list(row.next,keep+plus*minus)
    m.cells(q.d*row.next.length)
    const after=[]
    function verifyColumn(j,k) {
      const submitted=list(row.next[after.length],q.d), result=[]
      for (let i=0;i<q.d;++i) {
        const want=k===undefined?before[j][i]:
          m.add(m.mul(before[k][i],delta[j]),m.mul(before[j][i],-delta[k]))
        check(submitted[i]===m.render(want),'消元行漏列、错序或分量不符')
        result.push(want)
      }
      after.push(result)
    }
    for (let j=0;j<delta.length;++j) if (delta[j]===0n) verifyColumn(j)
    if (minus>0) for (let j=0;j<delta.length;++j) if (delta[j]>0n) {
      m.cost(delta.length)
      for (let k=0;k<delta.length;++k) if (delta[k]<0n) verifyColumn(j,k)
    }
    before=after
  }
  check(before.every(v=>v[proof.forced]===0n),'末列没有迫使指定的活跃坐标为零')
  return q.n+1
}

// Check the substitution instruction by instruction. Zero powers give I(ta).
// For n>1 the last loop on an inactive branch is (P_m o_1 P_0), not P_m.
function levelNColumn(c,on,n,m) {
  if (n===1) {
    tuple(c.x,'P',m.toString())
    check(on===(m>0n),'第一级初值的支撑不等于 A')
    return
  }
  const [a,b]=list(c.steps[n-2],2)
  if (on) {
    tuple(a,'a')
    list(b,4)
    check(b[0]==='compose' && b[1]===1,'末步要求第一轴复合')
    tuple(b[2],'b')
    tuple(b[3],'P',(m-1n).toString())
  } else {
    tuple(a,'P',m.toString())
    tuple(b,'P','0')
  }
}
function upperBound(q,active,upper,level,m) {
  fields(upper,['source','bind','weights','columns','f'])
  check(upper.source==='E1','源呈示不符')
  const lift=level>q.n, zero=level===0
  if (zero) tuple(upper.bind,'e')
  else if (lift) tuple(upper.bind,'v','e')
  else if (q.n===1) tuple(upper.bind,'K','Ie')
  else tuple(upper.bind,'A','B',q.n-1)
  const weights=list(upper.weights,q.d).map(m.weight)
  list(upper.columns,q.d)
  for (let i=0;i<q.d;++i) {
    const c=upper.columns[i], on=active.has(i), t=weights[i]
    m.cost()
    if (zero) {
      tuple(c,'constant','e')
      check(t===0n,'零级代换中权应为零')
      continue
    }
    fields(c,['x','steps'])
    list(c.steps,q.n-1)
    if (on) check(t>0n,'活跃支权必须为正')
    if (lift) check(t===(on?1n:0n),'提升证书的指示权不符')
    if (q.n>1 || lift) tuple(c.x,on?'K':'e')
    if (!lift) levelNColumn(c,on,q.n,t)
    for (let j=1;j<=(lift?q.n-1:q.n-2);++j) {
      m.cost()
      const [a,b]=list(c.steps[j-1],2)
      if (on) { tuple(a,'A',j); tuple(b,'B',j) }
      else { tuple(a,'e'); tuple(b,'e') }
    }
  }
  // In the ab indicator the flattened word is a power of a o_1 b.
  // Compute its exponent only after verifying every terminal assignment.
  const lengths=[]
  if (!zero && !lift) {
    // Mark reachable nodes in reverse input order, independently of the
    // producer's traversal. Unused nodes were syntax-checked on input.
    m.cost(2*q.words.length+q.pairs.length)
    const mark=new Uint8Array(q.words.length)
    for (const [u,v] of q.pairs) mark[u]=mark[v]=1
    for (let k=q.words.length-1;k>=0;--k) if (mark[k]) {
      const node=q.words[k]
      if (node[0]==='compose') mark[node[2]]=mark[node[3]]=1
    }
    for (let k=0;k<q.words.length;++k) if (mark[k]) {
      const node=q.words[k]
      switch (node[0]) {
        case 'e': lengths[k]=0n; break
        case 'x': lengths[k]=weights[node[1]]; break
        case 'compose': lengths[k]=m.add(lengths[node[3]],lengths[node[2]]); break
      }
    }
  }
  list(upper.f,q.pairs.length)
  for (let j=0;j<q.pairs.length;++j) {
    m.cost()
    const [u,v]=q.pairs[j], f=upper.f[j]
    if (zero) tuple(f,'e',u,v)
    else if (lift) tuple(f,'kappa-v',u,v,q.n)
    else {
      check(lengths[u]===lengths[v],'两端的权和不等')
      tuple(f,'kappa-ab',u,v,m.render(lengths[v]))
    }
  }
}

function run(data,proof,options,json) {
  return safely(()=>{
    const m=meter(options)
    const q=readQuestion(data,json,m)
    const c=readCertificate(proof,json,m)
    fields(c,['format','question','lower','upper'])
    check(c.format===FORMAT,'证书格式不符')
    sameQuestion(q,c.question,m)
    const active=new Set(q.A)
    const level=lowerBound(q,active,c.lower,m)
    upperBound(q,active,c.upper,level,m)
    return {ok:true,status:'verified',level,attainableAtN:level<=q.n}
  })
}
export function replayLevels(question,certificate,options) { return run(question,certificate,options,false) }
export function replayLevelsJSON(questionText,certificateText,options) {
  return run(questionText,certificateText,options,true)
}
