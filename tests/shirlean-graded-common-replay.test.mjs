import test from 'node:test'
import assert from 'node:assert/strict'
import {budget} from '../src/shiros/apps/web/shirlean/record-native.mjs'
import {createCommonSession} from '../src/shiros/apps/web/shirlean/common-weak.mjs'
import {replayCommon} from '../src/shiros/apps/web/shirlean/common-replay.mjs'

// Finite, directed inputs. Input equality never licenses interchanging two
// real witnesses: l and alt have the same faces and are explicitly congruent.
function frame(operation, d, graded=true) {
  const s=createCommonSession(budget({}),graded), names=new Map()
  function name(text,level) {
    names.set(text,level)
    return s.name(text,graded?level:undefined)
  }
  const A=name('A',d-1), B=name('B',d-1)
  function arrow(text,a,b,level) {
    const t=name(text,level)
    s.assume(s.s(t),a)
    s.assume(s.t(t),b)
    return t
  }
  const x=arrow('x',A,B,d),y=arrow('y',B,A,d),z=arrow('z',B,A,d)
  const M=(b,a)=>s.M(1,b,a)
  function strand(key,a,b) {
    const t=arrow(key,a,b,d+1), v=arrow(key+'inv',b,a,d+1)
    return {main:t,candidate:v,
      left:{main:arrow(key+'L',M(v,t),s.I(a),d+2)},
      right:{main:arrow(key+'R',M(t,v),s.I(b),d+2)}}
  }
  const L=strand('l',M(y,x),s.I(A)),R=strand('r',M(x,z),s.I(B))
  const alt=strand('alt',M(y,x),s.I(A))
  s.assume(L.main,alt.main)
  const S=strand('change',z,y)
  const base={main:x,candidate:y,left:L,right:strand('yr',M(x,y),s.I(B))}
  const other={main:x,candidate:z,left:strand('zl',M(z,x),s.I(A)),right:R}
  s.seal()
  const addresses=operation==='compare'?['R','','L','R']:['R','LL','','LR','L','RL','RR','R']
  const req={operation,n:1,addresses,x,y,z,u:z,L,R,base,other,S,...(graded?{graded:true}:{})}
  return {s,req,alt,names}
}

// Eager evaluation on single-layer quadruples. This independent reference
// never generates a state, follows an address, or reads a proposed result.
function expected(operation,d,graded=true) {
  const {s,req,names}=frame(operation,d,graded)
  const {x,base,other}=req
  const compare=operation==='compare'
  const [y,z]=compare?[req.u,req.y]:[req.y,req.z]
  const M=(b,a)=>s.M(1,b,a),B=(b,a)=>s.M(2,b,a)
  const head=t=>[t.main,t.candidate,t.left.main,t.right.main]
  const fix=t=>{const h=s.struct(t);return [t,h.candidate,h.left,h.right]}
  const unit=t=>fix(s.I(t))
  function first([b,q,Q,Q1],[a,p,P,P1]) {
    const [K,H]=['joinK','joinH'].map(t=>s.K(t,1,[a,b,p,q]))
    const [K1,H1]=['joinK','joinH'].map(t=>s.K(t,1,[q,p,b,a]))
    return [M(b,a),M(p,q),
      M(P,M(H,M(B(B(s.I(p),Q),s.I(a)),K))),
      M(Q1,M(H1,M(B(B(s.I(b),P1),s.I(q)),K1)))]
  }
  function second([b,q,Q,Q1],[a,p,P,P1]) {
    const [K,H]=['joinK','joinH'].map(t=>s.K(t,2,[a,b,p,q]))
    const [K1,H1]=['joinK','joinH'].map(t=>s.K(t,2,[p,q,a,b]))
    return [B(b,a),B(q,p),
      M(H,M(s.M(3,Q,P),K)),M(H1,M(s.M(3,Q1,P1),K1))]
  }
  const rev=([a,p,P,Q])=>[p,a,Q,P]
  let U,V,T
  if(operation==='transport') {
    const S=head(req.S)
    U=first(head(base.left),second(S,unit(x)))
    V=first(head(base.right),second(unit(x),S))
    T=[x,req.u,U[0],V[0]]
  } else {
    const L=head(compare?other.left:req.L),R=head(compare?base.right:req.R)
    const omega=tag=>fix(s.K(tag,1,[x,y,z]))
    const P=first(omega('omegaJ'),second(unit(y),R))
    const Q=first(omega('omegaH'),first(second(L,unit(z)),omega('omegaK')))
    const left=t=>first(L,second(t,unit(x))),right=t=>first(R,second(unit(x),t))
    if(compare)T=first(Q,rev(P))
    else {
      let c
      if(operation==='common') [c,U,V]=[M(y,M(x,z)),left(P),right(Q)]
      if(operation==='keepLeft') [c,U,V]=[y,L,right(first(Q,rev(P)))]
      if(operation==='keepRight') [c,U,V]=[z,left(first(P,rev(Q))),R]
      T=[x,c,U[0],V[0]]
    }
  }
  const rows=compare?[[T[3]],T,[T[2]],[T[3]]]:
    [V,[U[2]],T,[U[3]],U,[V[2]],[V[3]],V]
  const dag=s.export(rows.flat())
  let i=0
  const readings=rows.map((row,j)=>Object.fromEntries([['address',req.addresses[j]],
    ...row.map((_,k)=>[['main','candidate','left','right'][k],dag.roots[i++]])]))
  if(graded)typecheck(dag,names)
  return {depth:compare?1:2,readings,dag}
}

// Independent dimension derivation on the exported graph. A comparison's
// formal argument dimension, resulting cell dimension and index are distinct.
function typecheck({terms,dims,symbols},names) {
  const types=[]
  for(const [kind,k,base] of symbols) {
    if(['candidate','left','right'].includes(kind)) {
      const parent=k===null?base+1:types[k]
      if(k!==null)assert.equal(symbols[k][2],base)
      types.push(parent+Number(kind!=='candidate'))
    } else {
      assert.ok(k>=1&&k<=base)
      types.push(base+1)
    }
  }
  const got=[]
  for(const [op,a,b,c] of terms) {
    if(op==='name')got.push(names.get(a))
    else if(op==='K') {
      for(const t of b)assert.equal(got[t],symbols[a][2])
      got.push(types[a])
    } else if(op==='M') {
      assert.equal(got[b],got[c])
      assert.ok(a>0&&a<=got[c])
      got.push(got[c])
    } else {
      assert.ok(['s','t','I'].includes(op))
      got.push(got[a]+(op==='I'?1:-1))
    }
    assert.ok(Number.isSafeInteger(got.at(-1))&&got.at(-1)>=0)
  }
  assert.deepEqual(got,dims)
}

for(const op of ['common','keepLeft','keepRight','transport','compare']) {
  test('independent graded replay, quadruples and absolute dimensions: '+op,()=>{
    for(const d of [1,37]) {
      const answer=expected(op,d), {s,req}=frame(op,d)
      assert.deepEqual(replayCommon(s,req,structuredClone(answer)),answer)
      const root=d+Number(op==='compare')
      for(const h of answer.readings) {
        const n=root+h.address.length, dims=answer.dag.dims
        assert.equal(dims[h.main],n)
        if(h.address.length<answer.depth) {
          assert.equal(dims[h.candidate],n)
          assert.equal(dims[h.left],n+1)
          assert.equal(dims[h.right],n+1)
        } else assert.deepEqual(Object.keys(h),['address','main'])
      }
    }
  })
  test('reject altered levels, substitutions, constructors and horizon: '+op,()=>{
    const answer=expected(op,1)
    const reject=wrong=>{
      const {s,req}=frame(op,1)
      assert.throws(()=>replayCommon(s,req,wrong),{code:'certificate'})
    }
    reject(expected(op,37))
    reject(expected(op,1,false))
    for(const edit of [
      o=>{delete o.dag.dims},
      o=>{o.dag.dims.pop()},
      o=>{o.dag.dims[o.readings[1].main]++},
      o=>{o.dag.dims=o.dag.dims.map(d=>d+1)},
      o=>{o.dag.symbols[0][2]++},
      o=>{o.dag.symbols.find(([k])=>k==='candidate')[2]--},
      o=>{o.dag.symbols.find(([k])=>k==='left')[0]='right'},
      o=>{o.dag.terms.find(([k,a])=>k==='M'&&a===3)[1]=2},
      o=>{o.readings[0].main=o.readings[2].main},
      o=>{o.readings[0].address='L'},
      o=>{o.readings.at(-1).alias=true},
      o=>{o.readings.find(h=>h.address.length===o.depth).candidate=0},
      o=>{o.depth++}
    ]) {
      const wrong=structuredClone(answer)
      edit(wrong)
      assert.notDeepEqual(wrong,answer)
      reject(wrong)
    }
  })
}

test('a congruent input at the same dimension does not replace the supplied contraction',()=>{
  const out=expected('keepLeft',1), {s,req,alt}=frame('keepLeft',1)
  req.L=alt
  assert.throws(()=>replayCommon(s,req,out),{code:'certificate'})
})

test('the original bottomless output has no grades and cannot accept a graded graph',()=>{
  const {s,req}=frame('common',1,false),old=expected('common',1,false)
  assert.ok(!Object.hasOwn(old.dag,'dims'))
  assert.deepEqual(replayCommon(s,req,old),old)
  const other=frame('common',1,false)
  assert.throws(()=>replayCommon(other.s,other.req,expected('common',1)),{code:'certificate'})
})

test('cut zero reads only x, but comparison reads the main one level above x',()=>{
  const {s,req}=frame('common',1)
  req.addresses=['']; req.n=-1
  const out={depth:0,readings:[{address:'',main:0}],dag:{terms:[['name','x']],symbols:[],roots:[0],dims:[1]}}
  assert.deepEqual(replayCommon(s,req,out),out)
  const cmp=frame('compare',1)
  cmp.req.n=0;cmp.req.addresses=['']
  assert.throws(()=>replayCommon(cmp.s,cmp.req,out),{code:'certificate'})
})

test('reject a zero root and protect the safe integer bound even on main-only paths',()=>{
  const f=frame('common',1),g=frame('compare',1)
  f.req.x=f.s.s(f.req.x)
  assert.throws(()=>replayCommon(f.s,f.req,null),{code:'presentation'})
  const top=Number.MAX_SAFE_INTEGER
  const session={...g.s,dim:()=>top}
  g.req.n=0;g.req.addresses=['']
  assert.throws(()=>replayCommon(session,g.req,null),{code:'limit'})
})

