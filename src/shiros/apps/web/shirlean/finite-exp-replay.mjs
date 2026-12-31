// A certificate proves either a concrete substitution at level one or
// exclusion of EVERY nonempty positive marking. No witness search is run.
import {budget,check,equal,Fault,keys,nat,snapshot} from './orbit-data.mjs'
import {finiteExpGraph} from './finite-exp-present.mjs'

const row=(r,n)=>Array.isArray(r)&&r.length===n
const idx=(i,n)=>nat(i)&&i<n
function operations(g) {
  return [...g.J.map(([a,z])=>['I',a,z]),...g.M]
}

// A group may be forced equal to the additional zero vertex n. Initially
// names, faces, outputs and n are all distinct. Check each step against the
// ORIGINAL record and the partition immediately before that step.
function proofPartition(g,ops,merges,tick) {
  const n=g.size
  check(Array.isArray(merges)&&merges.length<=n,'有效合并次数超过原顶点数或未给合并表。')
  tick(n+1)
  const owner=Array.from({length:n+1},(_,i)=>[i])
  const same=(a,b)=>owner[a]===owner[b],zero=i=>same(i,n)
  function merge(u,v) {
    let x=owner[u],y=owner[v]
    check(x!==y,'本步的两个顶点已经同组。')
    if(x.length<y.length)[x,y]=[y,x]
    tick(y.length)
    for(const i of y){owner[i]=x;x.push(i)}
  }
  function record(table,i) {
    check(idx(i,table.length),'合并依据引用了不存在的记录。')
    return table[i]
  }
  function slot(term,d,last) {
    check(idx(d,last+1)&&d>0,'边的方向或输入位置越界。')
    return term[d]
  }
  function edge(r) {
    tick()
    check(row(r,3)&&(r[0]==='B'||r[0]==='O'),'依赖边须指明面或运算记录。')
    const face=r[0]==='B',t=record(face?g.B:ops,r[1])
    return [face?t[0]:t.at(-1),slot(t,r[2],face?2:t.length-2)]
  }
  function cycle(edges) {
    check(Array.isArray(edges)&&edges.length>0&&edges.length<=n,'依赖圈的长度无效。')
    const visited=new Set()
    let first,previous
    for(const e of edges) {
      const [a,b]=edge(e)
      if(first===undefined)first=a
      else check(same(previous,a),'依赖圈中的相邻两边没有接合。')
      check(!zero(a)&&!zero(b)&&!visited.has(owner[a]),'依赖圈经过零组或重复经过起点组。')
      visited.add(owner[a])
      previous=b
    }
    check(same(previous,first),'依赖路没有返回起点组。')
    return first
  }
  function reason(r) {
    const [,,kind,i,j,d]=r
    switch(kind) {
      case 'H':case 'G':{
        check(row(r,4),'条件索引的字段不符。')
        return record(g[kind],i).slice(0,2)
      }
      case 'face':{
        const a=record(g.B,i),b=record(g.B,j)
        check(row(r,6)&&i<j&&same(a[0],b[0]),'两条取面记录的次序或出发组不符。')
        return [slot(a,d,2),b[d]]
      }
      case 'zeroFace':{
        const a=record(g.B,i)
        check(row(r,5)&&zero(a[0]),'取面的出发组尚未归零。')
        return [slot(a,j,2),n]
      }
      case 'arg':case 'clash':{
        const a=record(ops,i),b=record(ops,j)
        check(i<j&&same(a.at(-1),b.at(-1)),'两条运算记录的次序或输出组不符。')
        if(kind==='arg'){
          check(row(r,6)&&a[0]===b[0],'运算符号或轴号不同，不能逐位置合并输入。')
          return [slot(a,d,a.length-2),b[d]]
        }
        check(row(r,5)&&a[0]!==b[0],'两个根之间没有冲突。')
        return [a.at(-1),n]
      }
      case 'zeroArg':{
        const a=record(ops,i)
        check(row(r,5)&&zero(a.at(-1)),'运算输出尚未归零。')
        return [slot(a,j,a.length-2),n]
      }
      case 'zeroOut':{
        const a=record(ops,i)
        check(row(r,4)&&a.slice(1,-1).every(zero),'运算输入尚未全部归零。')
        return [a.at(-1),n]
      }
      case 'cycle':
        check(row(r,4),'依赖圈的字段不符。')
        return [cycle(i),n]
      default:check(false,'未知的合并依据。')
    }
  }
  for(const r of merges) {
    tick()
    check(Array.isArray(r)&&idx(r[0],n)&&idx(r[1],n+1),'合并的顶点号无效。')
    const [u,v]=reason(r)
    check(r[0]===u&&r[1]===v,'合并的起止顶点与所引原始记录不符。')
    merge(u,v)
  }
  // Give the zero group its least *ordinary* vertex too. A representative
  // chosen internally by union by size has no role in the certificate.
  tick(n)
  const minima=new Map(),groups=[],active=[]
  for(let i=0;i<n;i++) {
    const o=owner[i]
    if(!minima.has(o))minima.set(o,i)
    groups.push(minima.get(o))
    active.push(zero(i)?0:1)
  }
  return {groups,active}
}

// Hash-cons the reduced trees over E_L. Zero is the only basic leaf,
// one is K(e). Verify the actual composite seams and all recorded faces
// independently of the supplied graph labels and heights.
function readTerms(g,dag,values,L,tick) {
  const forms=[['e'],['K',0]],cache=new Map(),faces=[[0,0],[0,0]]
  function op(k,y,x) {
    tick()
    if(!y&&!x)return 0
    const key=[k,y,x].join('/')
    if(!cache.has(key)) {
      if(forms.length>=200000)throw new Fault('exhausted','一级约化树表过大。')
      cache.set(key,forms.length)
      forms.push([k,y,x])
      faces.push([])
    }
    return cache.get(key)
  }
  function face(z,d) {
    const todo=[z]
    while(todo.length) {
      tick()
      const i=todo.at(-1)
      if(faces[i][d]!==undefined){todo.pop();continue}
      const [k,y,x]=forms[i]
      if(k==='I')faces[i][d]=y
      else if(k===1) {
        const u=d?y:x
        if(faces[u][d]===undefined)todo.push(u)
        else faces[i][d]=faces[u][d]
      } else if(faces[y][d]===undefined)todo.push(y)
      else if(faces[x][d]===undefined)todo.push(x)
      else faces[i][d]=op(k-1,faces[y][d],faces[x][d])
    }
    return faces[z][d]
  }
  function product(k,y,x) {
    check(k>0&&k<=L,'一级反例的轴号越界。')
    let a=y,b=x
    for(let i=0;i<k;i++){a=face(a,0);b=face(b,1)}
    check(a===b,'一级反例中的复合未形成。')
    return op(k,y,x)
  }
  const terms=[0,1]
  for(let i=2;i<dag.length;i++) {
    const [k,y,x]=dag[i]
    terms.push(k==='I'?op(k,terms[y]):product(k,terms[y],terms[x]))
  }
  const t=values.map(i=>terms[i])
  for(const [a,b] of [...g.G,...g.H])check(t[a]===t[b],'条件或接合等式的代入不成立。')
  for(const [a,s,r] of g.B)check(face(t[a],0)===t[s]&&face(t[a],1)===t[r],'一级反例未保持取面记录。')
  for(const [x,z] of g.J)check(op('I',t[x])===t[z],'一级反例未保持提升记录。')
  for(const [k,y,x,z] of g.M)check(product(k,t[y],t[x])===t[z],'一级反例未保持复合记录。')
  const j=g.N.findIndex(a=>t[a]!==0)
  check(j>=0,'没有非基本的名字像。')
  return j
}

function witness(g,ops,p,tick) {
  keys(p,['kind','groups','active','height','pivot','witness'])
  const n=g.size,{groups:q,active:a,height:h,pivot}=p
  check(row(q,n)&&row(a,n)&&row(h,n)&&idx(pivot,n),'分组表、标号、高度或选定组无效。')
  const positive=[],desc=[],boundary=[],longest=new Uint32Array(n)
  tick(1+n+g.H.length+g.G.length+g.B.length+ops.length)
  for(let i=0;i<n;i++) {
    const z=q[i]
    check(idx(z,i+1)&&q[z]===z&&a[z]===a[i]&&h[z]===h[i],'同组的最小编号、标号或高度不符。')
    check(a[i]===0?h[i]===0:a[i]===1&&nat(h[i])&&h[i]>0&&h[i]<=n,'标号与高度不符。')
    if(z===i&&a[i])positive.push(i)
  }
  for(const [i,j] of [...g.G,...g.H])check(q[i]===q[j],'条件或接合的两端不同组。')
  function edge(z,v) {
    if(a[z]&&a[v]) {
      check(h[z]>h[v],'正组的依赖边没有严格降高。')
      longest[z]=Math.max(longest[z],h[v])
    }
  }
  for(const [u,s,t] of g.B) {
    const z=q[u],pair=boundary[z]
    if(pair)check(pair[0]===q[s]&&pair[1]===q[t],'同组同向面的分组不一致。')
    else boundary[z]=[q[s],q[t]]
    check(a[u]||!a[s]&&!a[t],'零组有正标号的面。')
    edge(z,q[s]);edge(z,q[t])
  }
  let L=0
  for(const op of ops) {
    const z=q[op.at(-1)],args=op.slice(1,-1).map(i=>q[i])
    if(op[0]!=='I')L=Math.max(L,op[0])
    check(a[z]===Math.max(...args.map(i=>a[i])),'运算输出标号有误。')
    if(!a[z])continue
    for(const v of args)edge(z,v)
    const record=[op[0],...args]
    if(desc[z])check(equal(record,desc[z],tick),'正组的运算根、轴或某个有序输入不唯一。')
    else desc[z]=record
  }
  let selected=null
  for(const i of positive) {
    check(h[i]===1+longest[i],'高度不是最长依赖路径的顶点数。')
    if(!desc[i]&&(selected===null||h[i]>h[selected]))selected=i
  }
  check(selected===pivot,'选定组须是最高且最先的无运算输出正组。')
  const dag=[['e'],['K',0]],id=Array(n).fill(0)
  id[pivot]=1
  for(const i of positive.sort((i,j)=>h[i]-h[j]||i-j))if(desc[i]) {
    const [tag,...args]=desc[i]
    id[i]=dag.length
    dag.push([tag,...args.map(j=>id[j])])
  }
  const values=q.map(i=>id[i]),images=g.N.map(i=>values[i])
  const nonbasic=readTerms(g,dag,values,L,tick)
  check(equal(p.witness,{L,dag,values,images,nonbasic},tick),'一级代换的项、名字像或非基本分量不符。')
}

export function replayFiniteExp(question,certificate,options={}) {
  let stage='options'
  try {
    const opt=snapshot(options,budget(32),16)
    keys(opt,opt&&Object.hasOwn(opt,'work')?['work']:[])
    const work=Object.hasOwn(opt,'work')?opt.work:8000000
    check(nat(work)&&work<=100000000,'工作预算超出范围。')
    const tick=budget(work)
    stage='presentation'
    const src=snapshot(question,tick,200000)
    const graph=finiteExpGraph(src,tick)
    stage='certificate'
    const c=snapshot(certificate,tick,500000)
    keys(c,['format','question','graph','proof'])
    check(c.format==='shirlean.finite-exp/2'&&equal(src,c.question,tick)&&equal(graph,c.graph,tick),
      '原呈示、有限图或证书格式不符。')
    const p=c.proof,ops=operations(graph)
    check(p?.kind==='counterexample'||p?.kind==='eliminated','缺少可核验的结论。')
    const {groups,active}=proofPartition(graph,ops,p.merges,tick)
    if(p.kind==='counterexample') {
      const {merges,...payload}=p
      check(equal(groups,p.groups,tick)&&equal(active,p.active,tick),'分组或标号不是合并表的实际结果。')
      witness(graph,ops,payload,tick)
    } else {
      keys(p,['kind','merges'])
      check(active.every(x=>x===0),'仍有原顶点没有归入零组。')
    }
    return {ok:true,status:p.kind,certificate:c}
  }catch(e) {
    const exhausted=e?.status==='exhausted'||e?.code==='limit'||e instanceof RangeError
    const status=exhausted?'resourceLimit':'invalid'
    const issue={code:status,stage,message:e instanceof Fault||e?.code==='limit'?e.message:'有限资料无法读取。'}
    if(e instanceof Fault&&e.location)issue.location=e.location
    return {ok:false,status,issue}
  }
}

