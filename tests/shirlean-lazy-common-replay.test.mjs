import test from 'node:test'
import assert from 'node:assert/strict'
import {budget} from '../src/shiros/apps/web/shirlean/record-native.mjs'
import {compile} from '../src/shiros/apps/web/shirlean/corule-compile.mjs'
import {createCommonSession} from '../src/shiros/apps/web/shirlean/common-weak.mjs'
import {replayCommon} from '../src/shiros/apps/web/shirlean/common-replay.mjs'

// Runtime fixtures use the checked interpreter's internal interface. Literal
// parameter order, actual slot and rule main may differ even under equality.
const source = [
  'let x, y, z, l, r = cells()', 'assume identity(x) == x',
  'assume compose(x, x) == x', ...[...'yzlr'].map(t=>'assume '+t+' == x')
].join('\n')

function fixture(operation) {
  const spend=budget({}), s=createCommonSession(spend), events=[]
  const [x,y,z,l,r]=Array.from('xyzlr',t=>s.name(t))
  for (const t of [y,z,l,r]) s.assume(t,x)
  s.assume(s.I(x),x)
  s.assume(s.M(1,x,x),x)
  s.seal()
  const arg=['identity(v)','identity(w)']
  function input(name,root,a,b) {
    const call=args=>({rule:'Spin',args})
    const side=args=>({candidate:'w',slots:[{term:'identity(w)',call:call(args)}]})
    const program=compile({source,root,laws:[],
      spectrum:[{same:true,sides:['L','R'].map(dir=>({dir,k:1,next:[0]}))}],
      rules:[{name:'Spin',params:['v','w'],state:0,main:'v',uses:[],
        requires:['v == w','identity(v) == v','compose(v, v) == v'],
        sides:[side(arg),side([...arg].reverse())]}],
      entry:call([a,b])},spend)
    return {name,producer:null,atom:{kind:'corule',root:s.name(root),
      entry:call([s.name(a),s.name(b)]),rules:program.rules}}
  }
  const special=operation==='compare'||operation==='transport'
  const first=special?input('Base','x','x','y'):input('Left','l','x','y')
  const second=operation==='compare'?input('Other','x','x','z'):
    operation==='transport'?input('Change','l','l','r'):input('Right','r','x','z')
  const lazy={inputs:[first,second],producers:new Map(),note(...args) {events.push(args)}}
  const req={x,y,...(special?{u:z}:{z}),operation,lazy,n:0,addresses:['']}
  return {s,req,x,y,z,l,r,events}
}

// Independent first-layer reference. No generator, certificate builder,
// address walker or recursive witness evaluator is imported.
function rootFormula(operation) {
  const {s,x,y,z,l,r}=fixture(operation)
  const M=(b,a)=>s.M(1,b,a),B=(b,a)=>s.M(2,b,a),I=t=>s.I(t)
  const bar=t=>s.struct(t).candidate
  const compare=operation==='compare'
  const [Y,Z,L,R,lr,rr]=compare?[z,y,I(z),I(y),I(z),I(x)]:[y,z,l,r,y,z]
  const K=s.K('omegaK',1,[x,Y,Z]),H=s.K('omegaH',1,[x,Y,Z]),J=s.K('omegaJ',1,[x,Y,Z])
  const P=M(J,B(I(Y),R)),Q=M(H,M(B(L,I(Z)),K))
  const p=M(B(bar(I(Y)),rr),bar(J)),q=M(M(bar(K),B(lr,bar(I(Z)))),bar(H))
  const roots={
    common:[x,M(y,M(x,z)),M(l,B(P,I(x))),M(r,B(I(x),Q))],
    keepLeft:[x,y,l,M(r,B(I(x),M(Q,p)))],
    keepRight:[x,z,M(l,B(M(P,q),I(x))),r],
    transport:[x,z,M(I(y),B(l,I(x))),M(I(y),B(I(x),l))],
    compare:[M(Q,p)]
  }[operation]
  const dag=s.export(roots)
  const [main,candidate,left,right]=dag.roots
  return {depth:compare?0:1,readings:[{address:'',main,...(compare?{}:{candidate,left,right})}],dag}
}

for(const operation of ['common','keepLeft','keepRight','transport','compare']) {
  test('lazy replay from literal first-axis formulas: '+operation,()=>{
    const out=rootFormula(operation),{s,req,events}=fixture(operation)
    assert.deepEqual(replayCommon(s,req,out),out)
    for(const i of [0,1])for(const kind of ['input','corule']) {
      const ev=events.filter(([j,address,stage])=>i===j&&address===''&&kind===stage)
      assert.equal(ev.length,1)
      assert.equal(ev[0][5],req.lazy.inputs[i].atom.root)
      assert.equal(ev[0][6],req.lazy.inputs[i].atom.entry.args[1])
    }
    const wrong=structuredClone(out)
    wrong.dag.terms.find(([k])=>k==='M')[1]++
    const w=fixture(operation)
    assert.throws(()=>replayCommon(w.s,w.req,wrong),{code:'certificate'})
  })
}

test('primary and secondary occurrences retain the slot and bind parameters simultaneously',()=>{
  const {s,req,x,y,l,events}=fixture('keepLeft')
  req.addresses=['LLL','LRL','LLL'];req.n=2
  const xx=s.I(x),yy=s.I(y),a=s.I(yy),b=s.I(xx)
  const dag=s.export([a,b,a])
  const out={depth:3,dag,readings:req.addresses.map((address,i)=>({address,main:dag.roots[i]}))}
  assert.deepEqual(replayCommon(s,req,out),out)
  const rows=events.filter(([i,,k])=>i===0&&k==='corule')
  assert.deepEqual(rows.map(e=>[e[1],e[4],e[5],e[6]]),[
    ['',[x,y],l,y],['L',[xx,yy],yy,yy],['R',[yy,xx],yy,xx]
  ])
  assert.equal(events.filter(([i])=>i===1).length,2)
  assert.notEqual(a,b)
})

test('unforced child arguments and both candidates are checked even for cut zero',()=>{
  for(const change of ['candidate','parameter','main']) {
    const {s,req,x}=fixture('common')
    req.n=-1
    const rule=req.lazy.inputs[1].atom.rules.get('Spin'), right=rule.sides[1]
    if(change==='candidate')right.candidate=rule.main
    if(change==='parameter')right.slots[0].call.args.pop()
    if(change==='main')rule.main={kind:'name',name:'undeclared'}
    const out={depth:0,readings:[{address:'',main:0}],dag:s.export([x])}
    assert.throws(()=>replayCommon(s,req,out),{code:'presentation'})
  }
})

test('producer checks formal endpoints even when every actual term is congruent',()=>{
  const {s,req,x}=fixture('common')
  req.n=-1
  req.lazy.inputs[0].producer='Keep'
  const edge=(name,kind)=>({name,expr:{kind,param:'u'}})
  req.lazy.producers.set('Keep',{name:'Keep',param:'u',left:edge('Keep','left'),right:edge('Other','right')})
  const right=edge('Keep','right')
  right.expr={kind:'flip',arg:right.expr}
  req.lazy.producers.set('Other',{name:'Other',param:'u',left:edge('Other','left'),right})
  assert.throws(()=>replayCommon(s,req,{depth:0,readings:[{address:'',main:0}],dag:s.export([x])}),
    {code:'presentation'})
})

test('a guarded child may change its witness while preserving the root and its candidate',()=>{
  const {s,req,l,y,events}=fixture('keepLeft')
  req.n=1;req.addresses=['LL']
  req.lazy.inputs[0].producer='Turn'
  const a={kind:'left',param:'v'}
  const expr={kind:'compose',x:a,y:{kind:'compose',y:a,x:{kind:'flip',arg:a}}}
  req.lazy.producers.set('Turn',{name:'Turn',param:'v',
    left:{name:'Turn',expr},right:{name:'Turn',expr:{kind:'right',param:'v'}}})
  const branch=s.I(y), reversed=s.I(y), expected=s.M(1,s.M(1,branch,reversed),branch)
  const dag=s.export([expected])
  const out={depth:2,readings:[{address:'LL',main:dag.roots[0]}],dag}
  assert.deepEqual(replayCommon(s,req,out),out)
  assert.ok(events.some(([i,a,k])=>i===0&&a==='L'&&k==='corule'))
  assert.ok(!events.some(([i,a,k])=>i===0&&a==='L'&&k==='input'))
  assert.deepEqual(events.find(([i,,k])=>i===0&&k==='input'),[0,'','input','Turn',[l],l,y,expected,branch])
})

 
test('a single long address forces a linear chain of rule instances; repeated reads reuse it',()=>{
  const {s,req,y,events}=fixture('keepLeft')
  const address='L'.repeat(128)
  req.n=127
  req.addresses=[address,address]
  let term=y
  for(let j=0;j<127;j++)term=s.I(term)
  const dag=s.export([term,term])
  const out={depth:128,dag,readings:dag.roots.map(main=>({address,main}))}
  assert.deepEqual(replayCommon(s,req,out),out)
  for(const stage of ['input','corule']) {
    const calls=events.filter(e=>e[2]===stage)
    assert.equal(calls.length,128)
    assert.equal(calls.filter(e=>e[0]===1).length,1)
    assert.ok(calls.every(e=>/^L*$/.test(e[1])))
  }
})

function graded(op,d) {
  const s=createCommonSession(budget({}),true),events=[]
  const A=s.name('A',d-1), x=s.I(A)
  s.seal()
  const H={kind:'omegaH',args:[x,x,x]},J={kind:'omegaJ',args:[x,x,x]}
  const base={kind:'node',main:x,candidate:x,left:H,right:J}
  const inputs=op==='compare'?[base,base]:op==='transport'?[base,{kind:'identity',args:[x]}]:[H,J]
  const req={operation:op,x,y:x,u:x,z:x,graded:true,n:0,addresses:[''],lazy:{
    inputs:inputs.map((atom,i)=>({atom,producer:null,line:7+i,column:1})),
    producers:new Map(),note(...args){events.push(args)}
  }}
  return {s,x,A,req,events}
}

function structuralRoot(op,d) {
  const {s,x}=graded(op,d)
  const M=(b,a)=>s.M(1,b,a),B=(b,a)=>s.M(2,b,a),I=s.I(x)
  const bar=t=>s.struct(t).candidate
  const K=s.K('omegaK',1,[x,x,x]),L=s.K('omegaH',1,[x,x,x]),R=s.K('omegaJ',1,[x,x,x])
  // All three are formed comparisons in W. Their endpoint equations
  // follow only in the strict projection, even for this identity input.
  for(const t of [K,L,R]) {
    assert.equal(s.dim(t),d+1)
    assert.throws(()=>s.assertEqual(s.s(t),s.t(t),'weak endpoints'),{code:'weak'})
  }
  const P=M(R,B(I,R)),Q=M(L,M(B(L,I),K))
  const D=M(Q,M(B(bar(I),bar(R)),bar(R)))
  const C=M(P,M(M(bar(K),B(bar(L),bar(I))),bar(L)))
  const roots={
    common:[x,M(x,M(x,x)),M(L,B(P,I)),M(R,B(I,Q))],
    keepLeft:[x,x,L,M(R,B(I,D))],
    keepRight:[x,x,M(L,B(C,I)),R],
    compare:[D],transport:[x,x,M(L,B(I,I)),M(R,B(I,I))]
  }[op]
  const dag=s.export(roots),[main,candidate,left,right]=dag.roots
  const cmp=op==='compare'
  return {depth:cmp?0:1,readings:[{address:'',main,...(cmp?{}:{candidate,left,right})}],dag}
}

for(const op of ['common','keepLeft','keepRight','compare','transport']) {
  test('reconstruct designated graded inputs and reject shifted levels: '+op,()=>{
    for(const d of [1,19]) {
      const {s,req,events}=graded(op,d),answer=structuralRoot(op,d)
      assert.deepEqual(replayCommon(s,req,answer),answer)
      assert.equal(answer.dag.dims[answer.readings[0].main],d+Number(op==='compare'))
      assert.equal(events.length,op==='compare'?3:2)
      for(const [i,address,stage,rule,params,t,v,l,r] of events) {
        const base=op==='compare'||(op==='transport'&&i===0)
        assert.equal(stage,'input')
        assert.equal(rule,null)
        assert.deepEqual(params,[t])
        assert.equal(s.dim(t),d+Number(!base)+address.length)
        assert.equal(s.dim(t),s.dim(v))
        assert.equal(s.dim(l),s.dim(t)+1)
        assert.equal(s.dim(r),s.dim(t)+1)
      }
    }
    const {s,req}=graded(op,1)
    assert.throws(()=>replayCommon(s,req,structuralRoot(op,19)),{code:'certificate'})
  })
}

test('zero-dimensional comparison arguments fail on the supplying line, including under node',()=>{
  const {s,req,A}=graded('transport',1)
  req.lazy.inputs[0].atom.left.args[2]=A
  assert.throws(()=>replayCommon(s,req,null),{code:'unformed',line:7})
})
