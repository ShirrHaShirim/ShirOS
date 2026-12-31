// Recover one separating finite test from the immutable stage witnesses.
// Copies are shared only when the entire finite subtest and A input agree.
import {capacity,snapshot,FACE_SPECTRUM_TAIL_FORMAT} from './face-spectrum-data.mjs'
import {transitionBuilder} from './face-spectrum-records.mjs'
import {MAX_AXIS,word} from './face-comparison-data.mjs'

export function positive(ctx,F,G) {
  const {tick,A,B,nf,ng}=ctx
  tick(nf*F.size+ng*G.size)
  capacity(nf*F.size+ng*G.size<=4_000_000,'肯定证书的记录串总长超过上限。')
  return {left:A.F.map(x=>x.token),right:B.F.map(x=>x.token),
    F:[...F.values()].map(x=>word(x.mask,nf)),G:[...G.values()].map(x=>[x.s,word(x.mask,ng)])}
}

function expandPart(spec,shift,ctx) {
  const {k,left}=spec
  if (k===1) {
    if (shift) throw new Error('第一轴不能跟随次数移动。')
    return {k,left,next:[spec.child]}
  }
  const axis=k+shift
  capacity(axis<=MAX_AXIS,'反例中升高后的实际轴号超过上限。')
  ctx.tick(2*axis-1)
  const {chain,top,deepSource,deepTarget}=spec.panel
  const next=new Array(2*axis-1).fill(ctx.wildG)
  // Y.35fj moves the old top to the source face at positive depth shift.
  next[shift===0?0:2*shift-1]=top
  for (let pair=chain;pair.prev;pair=pair.prev) {
    const j=axis-pair.r
    next[2*j-1]=pair.source
    next[2*j]=pair.target
  }
  next[2*axis-3]=deepSource
  next[2*axis-2]=deepTarget
  return {k:axis,left,next}
}
function reject(ctx,item,r) {
  const {B,tick}=ctx
  const out=[]
  if (r===1) {
    tick(B.F.length)
    for (const rec of B.F) if (!(item.mask & B.fbit.get(rec))) out.push(rec.token)
  } else {
    tick(B.G.length)
    for (const a of B.G) if (!(item.mask & B.gbit[a])) out.push(['T',r,B.A.names[a]])
  }
  return out
}
function accepts(A,item,rec) {
  const bit=rec.D || rec.r===1?A.fbit.get(rec):A.gbit[rec.a]
  return Boolean(bit & item.mask)
}
function choose(ctx,transition,item,r,input) {
  const {A,tick}=ctx, {plan}=item
  if (!plan || !accepts(A,item,input)) throw new Error('无效的左表反例见证。')
  const shift=r-item.s
  const parts=[plan.left,plan.right].filter(Boolean).map(x=>expandPart(x,shift,ctx))
  const groups=plan.mode==='same'?[parts]:parts.map(x=>[x])
  const moves=transition({groups},input)
  if (moves.length!==groups.length) throw new Error('未取得左表候选组。')
  const picks=[],children=[]
  for (const group of moves) {
    let found=false
    for (const {pick,slots} of group) {
      const selected=[]
      for (const {row:child,choices} of slots) {
        tick()
        // Only direct links to wildcard leaves are put in the canonical
        // form used by P.7 and the public v2 path materializer.
        const rec=choices.find(candidate=>{
          tick()
          if (!child.plan && candidate.D) {
            if (choices[0].r===1) return false
            if (candidate.leaf!==A.A.lift[candidate.t]) return false
          }
          return accepts(A,child,candidate)
        })
        if (!rec) break
        selected.push({item:child,r:rec.D?1:rec.r,input:rec})
      }
      if (selected.length!==slots.length) continue
      picks.push(pick)
      for (const selectedChild of selected) children.push(selectedChild)
      found=true
      break
    }
    if (!found) throw new Error('未取得相容的左表整项输出。')
  }
  const head={}
  for (const p of parts) head[p.left?'left':'right']=new Array(p.next.length)
  if (parts.length===2) head.mode=plan.mode
  return {head,picks,children}
}

export function negative(ctx,root) {
  const {A,tick}=ctx
  // Y.31 may try original values outside G before reaching the first
  // admissible one. Such values need their actual target sequence too.
  const power=(a,k)=>A.gbit[a]===undefined?A.ctx.forms.power(a,k):A.power(a,k)
  const table={...A.ctx,forms:{...A.ctx.forms,power}}
  const transition=transitionBuilder(table,A.records), nodes=[],heights=[],memo=new Map()
  const stack=[{item:root,input:A.records.root,r:1}]
  let stored=0
  while (stack.length) {
    tick()
    const f=stack[stack.length-1]
    if (!f.key) {
      f.key=f.item.id+'/'+f.r+'/'+f.input.id
      const old=memo.get(f.key)
      if (old!==undefined) { f.index=old;stack.pop();continue }
      if (f.item.plan) {
        const choice=choose(ctx,transition,f.item,f.r,f.input)
        f.head=choice.head; f.picks=choice.picks; f.children=choice.children
      } else f.children=[]
      f.cursor=0
      stored+=f.children.length+1
      capacity(stored<=500_000,'反例的独立位置数超过证书容量。')
    }
    if (f.cursor<f.children.length) {
      stack.push(f.children[f.cursor++])
      continue
    }
    const node={r:f.r,input:f.input.token,reject:reject(ctx,f.item,f.r)}
    stored+=node.reject.length
    capacity(stored<=500_000,'反例的拒绝记录超过证书容量。')
    let height=0
    if (f.head) {
      let i=0
      for (const side of ['left','right']) if (f.head[side]) {
        const refs=f.head[side]
        for (let j=0;j<refs.length;j++) {
          const child=f.children[i++].index
          refs[j]=child
          height=Math.max(height,1+heights[child])
        }
      }
      node.head=f.head;node.picks=f.picks
    }
    f.index=nodes.length
    memo.set(f.key,f.index)
    nodes.push(node);heights.push(height)
    stack.pop()
  }
  return {height:heights[heights.length-1],nodes}
}

export function materializedPair(q,proof,tick) {
  const {nodes,height}=proof, N=q.left.table.names.length+q.right.table.names.length
  const leaves=[...new Set(nodes.filter(x=>!x.head).map(x=>x.r))].sort((a,b)=>a-b)
  const tails=leaves.map(r=>({start:r+N+1,step:1,sides:'left'}))
  const leafIds=new Map(leaves.map((r,i)=>[r,i]))
  const rows=[],refs=[],keys=[],left=[],right=[]
  const num=q.left.table.names.length
  const tailKey=t=>[['tail',t],['A',num,q.left.e]]
  let rank=0
  for (const node of nodes) {
    tick()
    if (!node.head) {
      const i=leafIds.get(node.r)
      refs.push(['tail',i]);keys.push(tailKey(i))
      continue
    }
    const index=rows.length, row={},children=[]
    for (const side of ['left','right']) if (node.head[side]) {
      row[side]=node.head[side].map(j=>{
        tick()
        children.push(keys[j])
        return refs[j]
      })
    }
    if (node.head.mode) row.mode=node.head.mode
    const at=[index,node.input]
    rows.push(row);refs.push(index);keys.push(at)
    left.push({at,picks:node.picks,children})
    if (node.reject.length) {
      rank++
      for (const rec of node.reject) {tick();right.push({at:[index,rec],rank})}
    }
  }
  capacity(tails.length*num<=500_000,'导出的左表尾节点超过证书容量。')
  for (let i=0;i<tails.length;i++) {
    const at=tailKey(i)
    tick(num)
    left.push({at,picks:[['B',q.left.d]],children:new Array(num).fill(at)})
  }
  function bind(spec,answer,nodes) {
    const question=snapshot({...spec.table,term:spec.term,root:rows.length-1,rows,tails},tick,100_000)
    const certificate=snapshot({format:FACE_SPECTRUM_TAIL_FORMAT,question,answer,proof:{nodes}},tick)
    return {question,certificate}
  }
  return {ok:true,status:'materialized',height,left:bind(q.left,'yes',left),right:bind(q.right,'no',right)}
}

