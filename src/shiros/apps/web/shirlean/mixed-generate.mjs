// Search only. The address verifier is the unchanged reduction/1 module.
import {replay} from './reduction-replay.mjs'

const ceilings=Object.freeze({
  work:1000000,nodes:10000,depth:512,steps:10000,digits:2000000,
  rows:4096,edges:32768,forest:2048,stored:500000
})
const invalid=Symbol(),limit=Symbol()
function valid(x){if(!x)throw invalid}
function room(x){if(!x)throw limit}
const nat=x=>Number.isSafeInteger(x)&&x>=0&&!Object.is(x,-0)
function prop(o,k){
  const d=Object.getOwnPropertyDescriptor(o,k)
  valid(d&&d.enumerable&&Object.hasOwn(d,'value'))
  return d.value
}
function record(o,keys,optional=false){
  valid(o!==null&&typeof o==='object'&&!Array.isArray(o))
  const p=Object.getPrototypeOf(o)
  valid(p===null||p===Object.prototype)
  const ks=Reflect.ownKeys(o),r=Object.create(null)
  valid(optional||ks.length===keys.length)
  for(const k of ks){valid(keys.includes(k));r[k]=prop(o,k)}
  return r
}
function length(a){
  valid(Array.isArray(a)&&Object.getPrototypeOf(a)===Array.prototype)
  return Object.getOwnPropertyDescriptor(a,'length').value
}
const leaf=Object.freeze({k:0,size:1,height:1,count:0,raw:'a'})

function search(request,limits){
  const cap={...ceilings},given=record(limits,Object.keys(ceilings),true)
  for(const k of Object.keys(given)){
    valid(nat(given[k]));cap[k]=Math.min(given[k],cap[k])
  }
  const src=record(request,['term','templates','d','steps'])
  const {d,steps}=src,n=length(src.templates)
  valid(nat(d)&&d>0&&nat(steps))
  room(steps<=cap.steps&&n<cap.nodes)
  valid(Reflect.ownKeys(src.templates).length===n+1)
  let left=cap.work,nodes=cap.nodes
  const charge=(amount=1)=>room((left-=amount)>=0)
  const templates=[]
  function binary(v,u){
    const size=1+v.size+u.size,height=1+Math.max(v.height,u.height)
    room(size<=cap.nodes&&height<=cap.depth)
    return {k:2,v,u,size,height,count:v.count+u.count,raw:[v.raw,u.raw]}
  }
  function source(j,z){
    room(z.size<cap.nodes&&z.height<cap.depth)
    return {k:1,j,z,size:z.size+1,height:z.height+1,count:1+z.count,
      raw:{source:j,input:z.raw}}
  }
  // Immutable local syntax, retaining two distinct occurrences of a shared input.
  function read(root,template){
    const pending=[{x:root,depth:1}],path=new Set(),done=[]
    while(pending.length){
      charge()
      const {x,depth,op,j}=pending.pop()
      if(op){
        path.delete(x)
        if(op===1)done.push(source(j,done.pop()))
        else {const u=done.pop();done.push(binary(done.pop(),u))}
        continue
      }
      valid(!path.has(x))
      room(--nodes>=0&&depth<=cap.depth)
      if(x==='a'){done.push(leaf);continue}
      path.add(x)
      if(Array.isArray(x)){
        valid(length(x)===2&&Reflect.ownKeys(x).length===3)
        pending.push({x,op:2},{x:prop(x,'1'),depth:depth+1},{x:prop(x,'0'),depth:depth+1})
      }else{
        valid(!template)
        const r=record(x,['source','input'])
        valid(nat(r.source)&&r.source<n)
        pending.push({x,op:1,j:r.source},{x:r.input,depth:depth+1})
      }
    }
    return done[0]
  }
  for(let j=0;j<n;j++)templates.push(read(prop(src.templates,String(j)),true))
  const original=read(src.term,false)
  // In a full binary tree the number of leaves is (size+1)/2.
  const mult=templates.map(U=>(U.size+1)/2)

  // A positive path stores, at each depth, the zero-based rank among ALL
  // current A occurrences. Convert it back to actual expanded addresses.
  function substitute(U,z){
    const todo=[U],out=[]
    while(todo.length){
      charge()
      const x=todo.pop()
      if(x===null){const u=out.pop();out.push(binary(out.pop(),u))}
      else if(x.k===0)out.push(z)
      else todo.push(null,x.u,x.v)
    }
    return out[0]
  }
  function positive(id){
    const ranks=[],addresses=[]
    for(let k=id;k!==0;k=states[k].from){charge();ranks.push(states[k].rank)}
    let term=original,digits=cap.digits
    while(ranks.length){
      let rank=ranks.pop(),x=term
      const address=[],path=[]
      for(;;){
        charge()
        if(x.k===1){
          if(rank===0)break
          rank--
          path.push([x,0]);address.push(1,1);x=x.z
        }else if(x.k===2){
          const first=rank<x.v.count
          if(!first)rank-=x.v.count
          const side=first?1:2
          path.push([x,side]);address.push(side);x=first?x.v:x.u
        }else throw Error('source ordinal')
      }
      room((digits-=address.length)>=0)
      addresses.push(address)
      let y=substitute(templates[x.j],x.z)
      while(path.length){
        charge()
        const [parent,k]=path.pop()
        y=k===0?source(parent.j,y):k===1?binary(y,parent.u):binary(parent.v,y)
      }
      term=y
    }
    const q={term:original.raw,templates:templates.map(U=>U.raw),d,steps}
    const {work,nodes,depth,digits:allowed}=cap
    const result=replay(q,addresses,{work,nodes,depth,steps:cap.steps,digits:allowed})
    if(result.status==='limit')throw limit
    if(result.status!=='ok')throw Error('generated address did not replay')
    return {status:'ok',addresses}
  }

  // Ordered balanced words: a positive integer opens a labeled node, 0
  // closes it. B is concatenation. A leaf retains its positive label.
  room(original.count<=cap.forest)
  const raw=[],todo=[original]
  while(todo.length){
    charge()
    const x=todo.pop()
    if(x===null)raw.push(0)
    else if(x.k===2)todo.push(x.u,x.v)
    else if(x.k===1){raw.push(mult[x.j]);todo.push(null,x.z)}
  }
  const states=[],ids=new Map(),rows=[]
  let links=cap.edges,stored=cap.stored
  function enter(word,depth,from,rank){
    charge(word.length+1)
    const key=depth+'|'+word.join(',')
    const old=ids.get(key)
    if(old!==undefined)return old
    room(states.length<cap.rows&&(stored-=word.length/2)>=0)
    const index=states.length
    ids.set(key,index)
    states.push({word,depth,from,rank})
    return index
  }
  enter(raw,0,-1,-1)
  for(let id=0;id<states.length;id++){
    charge()
    const {word,depth}=states[id]
    const row=[]
    rows.push(row)
    if(depth===steps){
      if(word.length===0)return positive(id)
      continue
    }
    if(word.length===0)continue
    const close=[],stack=[]
    charge(word.length)
    for(let p=0;p<word.length;p++){
      if(word[p])stack.push(p)
      else close[stack.pop()]=p
    }
    let rank=0
    for(let p=0;p<word.length;p++){
      const m=word[p]
      if(!m)continue
      room(--links>=0)
      const end=close[p],len=end-p-1
      const size=word.length-2+(m-1)*len
      room(size<=cap.forest*2)
      charge(size+1)
      const w=word.slice(0,p)
      // Do not iterate m times for a childless occurrence.
      if(len)for(let r=0;r<m;r++)for(let j=p+1;j<end;j++)w.push(word[j])
      for(let j=end+1;j<word.length;j++)w.push(word[j])
      const child=enter(w,depth+1,id,rank++)
      row.push(child) // repeated edges are distinct choices
      if(!size&&depth+1===steps)return positive(child)
    }
  }
  return {status:'impossible',rows}
}

export function mixedGenerate(request,limits={}){
  try{return search(request,limits)}
  catch(error){
    if(error===invalid)return {status:'invalid'}
    if(error===limit||error instanceof RangeError)return {status:'limit'}
    if(error instanceof TypeError)return {status:'invalid'}
    throw error
  }
}
