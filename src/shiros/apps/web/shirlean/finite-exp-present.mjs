// Only the finite fragment constructor is shared. Every seam is checked
// before the corresponding declaration, even when it is an unused alias.
import {fragment} from './core.mjs'
import {check,keys,nat,Fault} from './orbit-data.mjs'

const bound=(p,msg)=>{if(!p)throw new Fault('exhausted',msg)}
const ref=(i,n)=>nat(i)&&i<n

// Event closure for one basic prefix. Parallelism of faces and actual
// equality have distinct classes. A product signature must use the latter.
function joined(f,tick) {
  const n=f.D.length,events=[],uses=Array.from({length:n},()=>[]),faces=[]
  function partition() {
    const links=Int32Array.from({length:n},(_,i)=>i),sizes=new Int32Array(n).fill(1)
    function find(a) {
      while(links[a]!==a){tick();links[a]=links[links[a]];a=links[a]}
      return a
    }
    function union(a,b,after) {
      a=find(a);b=find(b)
      if(a===b)return
      if(sizes[a]<sizes[b])[a,b]=[b,a]
      links[b]=a;sizes[a]+=sizes[b]
      after(a,b)
    }
    return {find,union}
  }
  const E=partition(),P=partition(),seen=new Map()
  const eq=(a,b)=>events.push([a,b,true])
  function record(a,row) {
    if(!faces[a])faces[a]=row
    else {eq(faces[a][1],row[1]);eq(faces[a][2],row[2])}
  }
  function register(op) {
    tick()
    const [kind,out,...args]=op
    const key=[kind,...args.map(E.find)].join('/')
    if(seen.has(key))eq(out,seen.get(key))
    else seen.set(key,out)
  }
  function watch(op) {
    register(op)
    for(const i of new Set(op.slice(2)))uses[i].push(op)
  }
  for(const row of f.B) {
    record(row[0],row)
    events.push([row[1],row[2],false])
  }
  for(const [a,b] of f.H)eq(a,b)
  for(const [a,b] of f.G)eq(a,b)
  for(const [x,z] of f.J)watch(['I',z,x])
  for(const [k,y,x,z] of f.M)watch([k,z,y,x])
  while(events.length) {
    tick()
    const [a,b,same]=events.pop()
    if(same)E.union(a,b,(keep,drop)=>{
      for(const op of uses[drop]){uses[keep].push(op);register(op)}
      uses[drop]=null
    })
    P.union(a,b,(keep,drop)=>{if(faces[drop])record(keep,faces[drop])})
  }
  return E.find(f.left)===E.find(f.right)
}

export function finiteExpGraph(src,tick) {
  let location
  function at(field,index,subindex) {
    tick()
    location={table:'A',field,index}
    if(subindex!==undefined)location.subindex=subindex
  }
  try {
    keys(src,['names','terms','declarations','root'])
    const {names,terms,declarations,root}=src
    check([names,terms,declarations].every(Array.isArray)&&root===null,'需要名字表、项表、声明表及空根。')
    const distinct=new Set(),depths=[]
    for(const [i,x] of names.entries()) {
      at('names',i)
      check(typeof x==='string'&&x.length>0&&!distinct.has(x),'名字须为互异的非空字符串。')
      bound(x.length<=96,'名字超过长度上限。')
      distinct.add(x)
    }
    for(const [i,r] of terms.entries()) {
      at('terms',i)
      check(Array.isArray(r),'项行须为数组。')
      const [op,k]=r
      function prior(j) {
        at('terms',i,j)
        check(ref(r[j],i),'项只能引用在先的项行。')
        return depths[r[j]]
      }
      if(op==='compose') {
        check(r.length===4&&nat(k),'复合需要非负轴号和两个输入。')
        bound(k<=8192,'复合轴号超过上限。')
        depths.push(1+Math.max(prior(2),prior(3)))
      } else if(op==='name') {
        check(r.length===2&&ref(k,names.length),'名字项的编号无效。')
        depths.push(1)
      } else {
        check(r.length===2&&['s','t','I'].includes(op),'一元项的种类或参数数目有误。')
        depths.push(1+prior(1))
      }
      bound(depths[i]<=512,'项的深度超过上限。')
    }
    const ids=new Map(),values=[],scope={names:new Map(),equations:[]}
    let count=null
    function intern(op,a,b,k,name) {
      tick()
      if(count!==null)bound(++count<=500000,'有限表的构造次数超过上限。')
      const key=op==='name'?'N/'+name:[op,a.id,b?.id,k].join('/')
      if(!ids.has(key)) {
        bound(ids.size<200000,'项表过大。')
        ids.set(key,{op,a,b,k,name,id:ids.size,depth:1+Math.max(a?.depth??0,b?.depth??0)})
      }
      return ids.get(key)
    }
    const unary=(op,a)=>intern(op,a,null,0,null)
    const product=(a,k,b)=>intern('M',a,b,k,null)
    scope.pool={budget:{spend:tick},unary,product}
    function read(a,b) {
      tick(1+scope.names.size+scope.equations.length)
      count=0
      try {return fragment(scope,a,b)}finally{count=null}
    }
    function value(i) {
      tick()
      if(values[i])return values[i]
      const [op,k,u,v]=terms[i]
      if(op==='name') {
        at('terms',i,1)
        check(k<scope.names.size,'该名字尚未声明。')
        return values[i]=scope.names.get(names[k])
      }
      if(op!=='compose')return values[i]=unary(op,value(k))
      const y=value(u),x=value(v)
      at('terms',i,0)
      bound(Math.max(x.depth,y.depth)+k<=1500,'临时接合端过深。')
      let left=y,right=x
      for(let j=0;j<k;j++){left=unary('s',left);right=unary('t',right)}
      check(left===right||joined(read(left,right),tick),'此前的呈示不能推出复合所需的接合等式。')
      return values[i]=k===0?x:product(y,k,x)
    }
    for(const [i,r] of declarations.entries()) {
      at('declarations',i)
      check(Array.isArray(r)&&r.length===(r[0]==='eq'?3:2),'声明行的长度有误。')
      const [kind,j,m]=r
      if(kind==='name') {
        at('declarations',i,1)
        check(ref(j,names.length)&&j===scope.names.size,'须依声明顺序逐个引入名字。')
        scope.names.set(names[j],intern('name',null,null,0,names[j]))
      } else {
        check(kind==='eq'||kind==='let','未知的声明。')
        for(let a=1;a<r.length;a++){
          at('declarations',i,a)
          check(ref(r[a],terms.length),'声明的项号越界。')
        }
        const a=value(j)
        if(kind==='eq')scope.equations.push({a,b:value(m),line:i+1})
      }
    }
    at('names',scope.names.size)
    check(names.length===scope.names.size,'名字尚未全部声明。')
    for(let i=0;i<terms.length;i++) {
      at('terms',i)
      check(values[i],'项行没有被声明引用。')
    }
    location=null
    if(!names.length)return {size:0,N:[],B:[],J:[],M:[],G:[],H:[]}
    const first=scope.names.get(names[0])
    const {D,N,B,J,M,G,H}=read(first,first)
    return {size:D.length,N:N.map(([,i])=>i),B,J,M,G,H}
  } catch(e) {
    if(location&&e instanceof Fault)e.location=location
    throw e
  }
}
