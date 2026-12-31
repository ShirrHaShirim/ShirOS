// Producer for SM114a.8. Only solveOrbitInput depends on the orbit solver.
// The public verifier independently reads the original data and the trace.
import {attempt,budget,check,Fault,keys,nat,snapshot,ORBIT_DEFAULT_WORK,ORBIT_MAX_WORK} from "./orbit-data.mjs"
import {solveOrbit} from "./orbit.mjs"
import {verifyOrbitInput} from "./orbit-input-verify.mjs"
export {ORBIT_DEFAULT_WORK as ORBIT_INPUT_DEFAULT_WORK,ORBIT_MAX_WORK as ORBIT_INPUT_MAX_WORK} from "./orbit-data.mjs"

const FORMAT="shirlean.orbit-input/1"
const GRAPH_LIMIT=200000
function limit(message) { throw new Fault("exhausted",message) }

// sI = tI = id on a finite set. Enumerate each permutation cycle starting
// at its smallest input index. Phase labels in the trace are element IDs.
function inspectTable(table,tick,at) {
  keys(table,["names","s","t","I","compositions","terms"])
  const {names,s,t,I,compositions,terms}=table
  at("names",0)
  check(Array.isArray(names)&&names.length>0,"有限表至少需要一个名字")
  const n=names.length,used=new Set()
  const element=x=>nat(x)&&x<n
  for(let i=0;i<n;i++) {
    at("names",i);tick()
    const name=names[i]
    check(typeof name==="string"&&name.length>0&&!used.has(name),"表中名字须为互异的非空字符串")
    if(name.length>96) limit("名字超过 96 个码元")
    used.add(name)
  }
  for(const field of ["s","t","I"]) {
    const list=table[field]
    at(field,Array.isArray(list)?Math.min(n,list.length):0)
    check(Array.isArray(list)&&list.length===n,"每个元素都需要给出源、靶和提升")
    for(let i=0;i<n;i++) {
      at(field,i);tick()
      check(element(list[i]),"表中运算的值超出元素范围")
    }
  }
  const inverse=Array(n)
  for(let i=0;i<n;i++) {
    at("I",i);tick()
    check(inverse[I[i]]===undefined,"有限表上的提升必须是置换")
    inverse[I[i]]=i
  }
  for(let i=0;i<n;i++) {
    at("s",i);tick()
    check(s[i]===inverse[i],"源必须是提升的逆")
    at("t",i)
    check(t[i]===inverse[i],"靶必须是提升的逆")
  }
  const cycles=Array(n),position=Array(n)
  for(let i=0;i<n;i++) if(!cycles[i]) {
    const cycle=[]
    for(let a=i;!cycles[a];a=I[a]) {
      tick()
      position[a]=cycle.length;cycles[a]=cycle;cycle.push(a)
    }
  }
  function back(a,k) {
    const c=cycles[a],p=c.length
    return c[(position[a]+p-k%p)%p]
  }

  at("compositions",0)
  check(Array.isArray(compositions),"需要正轴复合记录列表")
  const squares=Array.from({length:n},()=>new Set()),diagonal=Array(n).fill(0)
  for(const [j,row] of compositions.entries()) {
    at("compositions",j);tick()
    check(Array.isArray(row)&&row.length===4,"复合记录须依次给出轴号、后行项、先行项和结果")
    const [k,y,x,u]=row
    at("compositions",j,0)
    check(nat(k)&&k>0,"表中复合轴号必须是正整数")
    for(let h=1;h<4;h++) {
      at("compositions",j,h)
      check(element(row[h]),"复合记录引用的元素不在表中")
    }
    at("compositions",j,2)
    check(x===y,"表中复合的两个输入必须相同")
    at("compositions",j,3)
    check(u===x,"表中平方的结果必须是原元素")
    at("compositions",j,0)
    check(!squares[x].has(k),"同一元素的同一轴平方不能重复")
    squares[x].add(k)
    const start=back(x,k-1)
    diagonal[start]=Math.max(diagonal[start],k)
  }
  for(const [j,[k,y]] of compositions.entries()) {
    at("compositions",j,0);tick()
    check(k===1||squares[s[y]].has(k-1),"缺少前一相位的低一轴平方")
  }
  at("terms",0)
  check(Array.isArray(terms)&&terms.length>0,"至少需要一个根项")
  return {n,I,cycles,position,back,squares,diagonal,element}
}

// A new lift and an unrecorded legal product have distinct ordered normal
// forms. Equal phases and ranks alone never establish equality off the table.
function extension(W,tick) {
  const {n,I,back,diagonal}=W
  const values=Array.from({length:n},(_,phase)=>({phase,rank:0}))
  const fresh=new Map(),faces=new Map()
  function intern(op,y,x,phase,rank) {
    const key=op+"/"+y+"/"+x
    if(fresh.has(key)) return fresh.get(key)
    tick()
    if(fresh.size>=GRAPH_LIMIT) limit("自由扩张中的新值过多")
    const id=values.length
    values.push({op,y,x,phase,rank});fresh.set(key,id)
    return id
  }
  function lift(u) {
    if(u<n) return I[u]
    const {phase,rank}=values[u]
    if(rank===Number.MAX_SAFE_INTEGER) limit("提升后的首次返回次数超出安全整数范围")
    return intern("I",u,null,I[phase],rank+1)
  }

  // Only for formed positive-axis products. Along the diagonal beginning
  // at i-k+1 the recorded lengths are exactly 1,...,D by face closure.
  function product(k,y,x) {
    const {phase,rank}=values[y],D=diagonal[back(phase,k-1)]
    const r=Math.max(rank,values[x].rank,k-D)
    return r===0?phase:intern(k,y,x,phase,r)
  }
  function known(u,h) {
    if(h===0) return u
    const {rank,phase}=values[u]
    return h>=rank ? back(phase,h) : faces.get(u+"/"+h)
  }
  // Compute d^h in one descent. A large axis is never expanded into a
  // chain of h intermediate faces. Stack entries depend on earlier values.
  function face(u,h) {
    const hit=known(u,h)
    if(hit!==undefined) return hit
    const stack=[[u,h]]
    while(stack.length) {
      tick()
      const [id,d]=stack[stack.length-1]
      const {op,y,x}=values[id]
      const next=op==="I"?d-1:d
      const left=known(y,next)
      if(left===undefined) {stack.push([y,next]);continue}
      let result=left
      if(op!=="I"&&d<op) {
        const right=known(x,d)
        if(right===undefined) {stack.push([x,d]);continue}
        result=product(op-d,left,right)
      }
      if(faces.size>=GRAPH_LIMIT) limit("自由扩张中的取面记录过多")
      faces.set(id+"/"+d,result)
      stack.pop()
    }
    return faces.get(u+"/"+h)
  }
  function compose(k,y,x) {
    if(k===0) {
      check(y===x,"零轴复合的两个输入不同余")
      return x
    }
    if(y!==x) check(face(y,k)===face(x,k),"复合的同重源和靶不同余")
    return product(k,y,x)
  }
  return {values,face,lift,compose}
}


function extract(table,label,tick) {
  let location
  function at(field,index,subindex) {
    location=subindex===undefined?{table:label,field,index}:{table:label,field,index,subindex}
  }
  try {
    const W=inspectTable(table,tick,at), E=extension(W,tick)
    const ids=[],trace=[]
    for(const [i,row] of table.terms.entries()) {
      at("terms",i);tick()
      check(Array.isArray(row),"需要项表中的一行")
      const op=row[0]
      function earlier(h) {
        at("terms",i,h)
        check(nat(row[h])&&row[h]<i,"项只能引用严格在前的行")
        return ids[row[h]]
      }
      let id
      if(op==="name") {
        check(row.length===2,"名字项需要一个表值下标")
        at("terms",i,1)
        check(W.element(row[1]),"名字项引用的元素不在表中")
        id=row[1]
      } else if(op==="I"||op==="s"||op==="t") {
        check(row.length===2,"一元项需要一个输入")
        const u=earlier(1)
        at("terms",i,0)
        id=op==="I"?E.lift(u):E.face(u,1)
      } else {
        check(op==="compose"&&row.length===4,"复合项须给出轴号、后行项和先行项")
        at("terms",i,1)
        check(nat(row[1]),"复合轴号须为非负安全整数")
        const y=earlier(2),x=earlier(3)
        at("terms",i,0)
        id=E.compose(row[1],y,x)
      }
      const {phase,rank}=E.values[id]
      ids.push(id)
      trace.push([phase,rank])
    }
    const [root,rank]=trace[trace.length-1],cycle=W.cycles[root]
    const rows=cycle.map(a=>{
      tick(W.squares[a].size+1)
      return [...W.squares[a]].sort((x,y)=>{tick();return x-y})
    })
    return {extraction:{cycle,trace},reduced:{rows,phase:W.position[root],rank}}
  } catch(e) {
    if(e instanceof Fault&&location) e.location=location
    throw e
  }
}

export function solveOrbitInput(input,options) {
  return attempt(()=>{
    const opts=snapshot(options===undefined?{}:options,budget(32),16)
    check(opts&&typeof opts==="object"&&!Array.isArray(opts),"选项格式不符")
    const hasWork=Object.hasOwn(opts,"work")
    keys(opts,hasWork?["work"]:[])
    const work=hasWork?opts.work:ORBIT_DEFAULT_WORK
    check(nat(work)&&work<=ORBIT_MAX_WORK,"工作预算超出范围")
    const tick=budget(work),question=snapshot(input,tick,200000)
    check(question&&typeof question.mode==="string","缺少查询类别")
    const {mode}=question,compare=mode==="full"||mode==="ordinary"
    if(!compare&&mode!=="member"&&mode!=="minimum")
      throw new Fault("unsupported","有限表不支持此类逆谱查询")
    keys(question,compare?["mode","A","B"]:mode==="member"?["mode","A","prefix","block","step"]:["mode","A"])
    const extraction={},reduced={...question}
    for(const label of compare?["A","B"]:["A"]) {
      const part=extract(question[label],label,tick)
      extraction[label]=part.extraction
      reduced[label]=part.reduced
    }
    const orbit=solveOrbit(reduced,{work})
    if(!orbit.ok) return orbit
    const certificate={format:FORMAT,question,work,extraction,orbit:orbit.certificate}
    const checked=verifyOrbitInput(input,certificate,options)
    if(!checked.ok) return checked.status==="exhausted"?checked:
      {ok:false,status:"error",reason:"生成的有限表证书未通过独立核验"}
    const {answer,summary}=checked
    return {ok:true,status:answer,answer,summary,certificate,extraction:checked.extraction,reduced:checked.reduced}
  })
}

