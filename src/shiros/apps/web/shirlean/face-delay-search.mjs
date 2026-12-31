// Bounded search for Y.35jp certificates. The only mathematical answer
// returned is backed by a certificate checked independently before release.
import {attempt,capacity,check,snapshot} from './face-spectrum-data.mjs'
import {comparisonData,comparisonWork,MAX_AXIS,bit} from './face-comparison-data.mjs'
import {transitionBuilder} from './face-spectrum-records.mjs'
import {FACE_DELAY_OBSTRUCTION_FORMAT,verifyFaceDelayObstruction} from './face-delay-obstruction.mjs'

const positive=x=>Number.isSafeInteger(x) && x>0
const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k)
const idVector=v=>v.map(x=>x.toString(36)).join('.')
const compact=t=>t[0]==='C'&&t[3]!==null?['C',t[3]]:t
const token=r=>compact(r.token)
const arity=r=>r.D?1:r.r
function settings(options) {
  const o=snapshot(options===undefined?{}:options,()=>{},16)
  check(o && typeof o==='object' && !Array.isArray(o) &&
    Object.keys(o).every(k=>k==='work'||k==='maxAxis'||k==='width'),'无界证书搜索选项有误。')
  const work=comparisonWork(own(o,'work')?{work:o.work}:{})
  const K=own(o,'maxAxis')?o.maxAxis:2, h=own(o,'width')?o.width:2
  check(positive(K)&&positive(h),'轴号上界和列宽须为正安全整数。')
  capacity(K<=MAX_AXIS,'搜索轴号上界超过 8192。')
  return {K,h,work}
}

// Empty product has one choice. Each slot, even one that names the same
// successor as another, has its own independent index.
function product(factors,tick,visit) {
  const n=factors.length, index=Array(n).fill(0)
  if (factors.some(x=>!x.length))return
  for (;;) {
    tick(n+1)
    visit(factors.map((xs,i)=>xs[index[i]]))
    let i=n-1
    while (i>=0 && ++index[i]===factors[i].length) index[i--]=0
    if (i<0) return
  }
}
function algebra(ctx,K,h) {
  const {A,B,tick}=ctx
  const n=B.F.length+B.G.length, L=2+n*n
  check(h<=n,'列宽大于右表的可用列数。')
  capacity(A.records.C.length<=4096 && B.records.C.length<=4096,
    '单表的 C 记录数超过独立核验上限。')
  const states=[], ids=new Map()
  const originalF=new Map(B.F.map((r,i)=>[r,bit(i)]))
  const originalG=new Map(B.G.map((a,i)=>[a,bit(i)]))
  const code=r=>r.D||r.r===1?originalF.get(r):originalG.get(r.a)
  const rootBit=code(B.records.root)
  const transfer=side=>transitionBuilder({...side.ctx,forms:{...side.ctx.forms,
    power:(a,j)=>side.gbit[a]===undefined?side.ctx.forms.power(a,j):side.power(a,j)
  }},side.records)
  const left=transfer(A),right=transfer(B)
  function state(rec) {
    if (ids.has(rec))return ids.get(rec)
    capacity(states.length<32768,'搜索中左表输入过多。')
    const s={id:states.length,rec,r:arity(rec),edges:[]}
    ids.set(rec,s)
    states.push(s)
    s.cap=s.r>L?state(A.records.T(L,rec.a)):s
    return s
  }
  const heads=new Map()
  let allocations=0, rules=0, stored=0
  function shape(l,r,mode) {
    const key=l+'/'+r+'/'+mode
    const seen=heads.get(key)
    if (seen) return seen
    const parts=[]
    let count=0
    for (const [k,left] of [[l,true],[r,false]]) if (k) {
      tick(2*k)
      allocations+=2*k-1
      capacity(allocations<=500000,'检验头部位置数超过搜索上限。')
      parts.push({left,k,next:Array.from({length:2*k-1},()=>count++)})
    }
    const row={mode,parts,groups:mode==='same'?[parts]:parts.map(p=>[p]),cache:new Map()}
    heads.set(key,row)
    return row
  }
  // One test per possible right input. A test succeeds (rejects it) if
  // some required group has every pick blocked in at least one slot.
  function predecessor(row,r) {
    if (row.cache.has(r))return row.cache.get(r)
    const inputs=r===1?B.F:B.G.map(a=>B.records.T(r,a))
    let dead=0n
    const live=[]
    for (const main of inputs) {
      const groups=right(row,main)
      if (!groups.length) {dead|=code(main);continue}
      const tests=groups.map(moves=>moves.map(move=>move.slots.map(slot=>{
        let allowed=0n
        tick(1+slot.choices.length)
        for (const child of slot.choices) allowed|=code(child)
        capacity(++stored<=1000000,'右表候选位置数超过搜索上限。')
        return {pos:slot.row,allowed}
      })))
      live.push({mask:code(main),tests})
    }
    const memo=new Map()
    function pre(children,col) {
      const masks=children.map(child=>child.v[col])
      tick(masks.length+1)
      const k=idVector(masks)
      const value=memo.get(k)
      if (value!==undefined) return value
      let answer=dead
      for (const {mask,tests} of live) {
        if (tests.some(moves=>moves.every(slots=>slots.some(({pos,allowed})=>{
          tick()
          return (allowed&masks[pos])===allowed
        }))))answer|=mask
      }
      if (memo.size<4096 && k.length<=2048 && allocations+k.length<500000) {
        memo.set(k,answer)
        allocations+=k.length
      }
      return answer
    }
    row.cache.set(r,pre)
    return pre
  }
  function append(s,l,r,mode) {
    const row=shape(l,r,mode), groups=left(row,s.rec)
    if (!groups.length)return
    const pre=predecessor(row,s.r)
    const found=new Set()
    product(groups,tick,picks=>{
      const choices=picks.flatMap(choice=>choice.slots.map(slot=>slot.choices))
      product(choices,tick,records=>{
        const kids=records.map(state)
        const key=kids.map(k=>k.id).join('.')
        if (found.has(key)) return
        found.add(key)
        rules+=1+kids.length
        capacity(rules<=500000,'左表输出和位置数超过搜索上限。')
        s.edges.push({row,pre,kids,picks:picks.map(x=>compact(x.pick))})
      })
    })
  }
  const root=state(A.records.root)
  for (let i=0;i<states.length;i++) {
    const s=states[i]
    const first=s.r===1?1:s.r+1
    for (let l=first;l<=K;l++) {
      tick()
      append(s,l,0,null)
      append(s,0,l,null)
      for (let r=first;r<=K;r++) {
        tick()
        append(s,l,r,'same')
        append(s,l,r,'sep')
      }
    }
  }
  return {states,root,rootBit,h,B,tick}
}


// Each antichain represents every vector below one of its maximal entries.
// A new entry keeps the exact witness that first produced this vector.
function closure(machine) {
  const {states,root,rootBit,h,tick}=machine
  const zero=Array(h).fill(0n)
  const empty=v=>v.every(x=>!x)
  let held=0
  function insert(list,v,build) {
    const leq=(a,b)=>a.every((x,j)=>(x&b[j])===x)
    tick(1+h*(1+list.length))
    if (list.some(y=>leq(v,y.v)))return false
    let n=0
    for (const y of list) if (!leq(y.v,v))list[n++]=y
    list.length=n
    const item=build()
    held+=1+h+(item.kids?.length??0)
    capacity(held<=1300000,'搜索中保留的检验证据超过上限。')
    list.push({...item,v,key:idVector(v)})
    return true
  }
  function equal(a,b) {
    if(a.length!==b.length)return false
    return a.every((list,i)=>{
      if(list.length!==b[i].length)return false
      tick(1+list.length)
      const keys=new Set(list.map(x=>x.key))
      return b[i].every(x=>keys.has(x.key))
    })
  }
  function steps(s,old,step,visit) {
    for (const edge of s.edges) {
      const factors=edge.kids.map(k=>old[(step?k.cap:k).id])
      product(factors,tick,kids=>{
        tick(h)
        const v=Array.from({length:h},(_,i)=>edge.pre(kids,i))
        visit(v,edge,kids)
      })
    }
  }
  // Finite stop trees at this rank, allowing independent lower-rank
  // references in each column at a leaf. Actual (uncapped) times are used.
  function stops(S) {
    let W=states.map(s=>{
      const list=[]
      product(Array(h).fill(S[s.cap.id]),tick,refs=>{
        insert(list,refs.map(x=>x.v[0]),()=>({s,refs:refs.map(x=>x.ref)}))
      })
      return list
    })
    for (;;) {
      let changed=false
      const next=W.map(list=>list.slice())
      for (const s of states) steps(s,W,false,(v,edge,kids)=>{
        if (insert(next[s.id],v,()=>({s,edge,kids})))changed=true
      })
      if (!changed) return W
      W=next
    }
  }
  function stable(W,rank) {
    // Intersect with W each time: a stop and a one-step continuation
    // must exist at the same row. Their first heads can differ.
    let X=W
    for (;;) {
      const next=states.map(()=>[])
      for (const s of states) if (s===s.cap) {
        const list=next[s.id]
        insert(list,zero,()=>({s}))
        steps(s,X,true,(v,edge,kids)=>{
          if(empty(v))return
          for (const term of W[s.id]) {
            const common=v.map((x,i)=>x&term.v[i])
            insert(list,common,()=>({rank,s,term,edge,kids:kids.map(k=>k.key)}))
          }
        })
      }
      if (equal(X,next)) {
        const lookup=next.map(list=>new Map(list.map(item=>[item.key,item])))
        for (const list of next) for (const item of list) if (item.edge) {
          item.kids=item.kids.map((key,i)=>{
            const child=lookup[item.edge.kids[i].cap.id].get(key)
            return empty(child.v)?null:child
          })
        }
        return next
      }
      X=next
    }
  }
  let S=states.map(s=>s===s.cap?[{v:[0n],key:'0',ref:null}]:[])
  for (let rank=1;;rank++) {
    tick(states.length)
    const X=stable(stops(S),rank)
    const next=X.map(list=>{
      const result=[]
      for (const item of list) {
        const union=item.v.reduce((x,y)=>x|y,0n)
        insert(result,[union],()=>({ref:union?item:null}))
      }
      return result
    })
    const witness=next[root.id].find(row=>row.v[0]&rootBit)
    if (witness)return witness.ref
    if (equal(S,next))return null
    S=next
  }
}

// Reconstitute only reachable rows. Stops use reverse topological order;
// same-rank references identify a whole child vector, not its union.
function encode(ctx,machine,witness) {
  const {B,h,tick}=machine
  const numbers=new Map(),pending=[],rows=[]
  let nodes=0
  function index(row) {
    if (!row)return null
    if (!numbers.has(row)) {
      capacity(pending.length<16384,'需要的证书行数超过核验上限。')
      numbers.set(row,pending.length)
      pending.push(row)
    }
    return numbers.get(row)
  }
  function deny(item) {
    const r=item.s.r
    const inputs=r===1?B.F:B.G.map(a=>B.records.T(r,a))
    return item.v.map(mask=>{
      tick(inputs.length)
      const out=[]
      for (let i=0;i<inputs.length;i++) if(mask&bit(i))out.push(token(inputs[i]))
      return out
    })
  }
  function writeHead(edge,slots) {
    const head={}
    for (const p of edge.row.parts) head[p.left?'left':'right']=p.next.map(i=>slots[i])
    if (edge.row.mode) head.mode=edge.row.mode
    return {head,picks:edge.picks}
  }
  function stop(root) {
    const stack=[root], done=new Map(), list=[]
    while (stack.length) {
      tick()
      const x=stack[stack.length-1]
      if (done.has(x)) {stack.pop();continue}
      if (x.kids) {
        tick(x.kids.length)
        const child=x.kids.find(y=>!done.has(y))
        if (child) {stack.push(child);continue}
      }
      capacity(++nodes<=65536,'需要的终止检验节点超过核验上限。')
      const node={input:token(x.s.rec)}
      if (x.refs)node.refs=x.refs.map(index)
      else {
        if(x!==root)node.deny=deny(x)
        Object.assign(node,writeHead(x.edge,x.kids.map(y=>done.get(y))))
      }
      done.set(x,list.length)
      list.push(node)
      stack.pop()
    }
    return list
  }
  index(witness)
  for (let i=0;i<pending.length;i++) {
    const row=pending[i]
    const tree=stop(row.term)
    const step=writeHead(row.edge,row.edge.kids.map((s,i)=>[token(s.rec),index(row.kids[i])]))
    rows.push({rank:row.rank,input:token(row.s.rec),deny:deny(row),stop:tree,step})
  }
  return snapshot({format:FACE_DELAY_OBSTRUCTION_FORMAT,question:ctx.q,width:h,root:0,rows},tick)
}

export function searchFaceDelayObstruction(question,options) {
  return attempt(()=>{
    const {K,h,work}=settings(options)
    const ctx=comparisonData(question,{work})
    const machine=algebra(ctx,K,h), witness=closure(machine)
    if (!witness)return {ok:false,status:'undetermined',
      reason:'在给定的轴号和列宽范围内没有找到排除统一层数界的证书。'}
    const certificate=encode(ctx,machine,witness)
    const replay=verifyFaceDelayObstruction(question,certificate,{work})
    if (!replay.ok && replay.status==='exhausted')return replay
    if (!replay.ok || replay.answer!=='unbounded')
      return {ok:false,status:'error',reason:'无统一层数界证书未通过独立核验。'}
    return {ok:true,status:'unbounded',answer:'unbounded',certificate}
  })
}

