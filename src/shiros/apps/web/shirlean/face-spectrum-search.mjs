// Y.31–35 for a finite table of spectrum rows. No replay code is used here.
import {attempt,capacity,prepare,snapshot} from './face-spectrum-data.mjs'
import {tailCodec} from './face-spectrum-tails.mjs'
import {buildRecords,transitionBuilder} from './face-spectrum-records.mjs'

export {FACE_SPECTRUM_FORMAT,FACE_SPECTRUM_TAIL_FORMAT,FACE_SPECTRUM_PATH_FORMAT,FACE_SPECTRUM_DEFAULT_WORK,FACE_SPECTRUM_MAX_WORK} from './face-spectrum-data.mjs'

function graph(ctx) {
  const {tick,rows,q}=ctx
  const records=buildRecords(ctx), local=transitionBuilder(ctx,records)
  const nodes=[], index=new Map(), tail=tailCodec(ctx)
  let edges=0
  function node(row,record) {
    tick()
    record=tail.project(row,record)
    const key=(Array.isArray(row)?'t'+row[1]:row)+'/'+record.id
    let value=index.get(key)
    if (!value) {
      capacity(nodes.length<100_000,'可达谱行与记录的组合过多。')
      value={at:[row,record.token],row,record,rank:0}
      index.set(key,value)
      nodes.push(value)
    }
    return value
  }
  const root=node(q.root,records.root)
  for (let i=0;i<nodes.length;i++) {
    const v=nodes[i]
    const groups=Array.isArray(v.row)?tail.moves(v.row,v.record):local(rows[v.row],v.record)
    v.groups=groups.map(moves=>moves.map(({pick,slots})=>{
      tick(slots.length)
      const children=slots.map(({row,choices})=>{
        // P.7: the tail projection is identical for all records of one
        // slot. Ordinary rows retain all of their distinct alternatives.
        if (Array.isArray(row)) {
          capacity(++edges<=1_000_000,'逐位置的可选后继数超出上限。')
          return [node(row,choices[0])]
        }
        edges+=choices.length
        capacity(edges<=1_000_000,'逐位置的可选后继数超出上限。')
        return choices.map(record=>node(row,record))
      })
      return {pick,children}
    }))
  }
  return {root,nodes}
}

// With a fixed pick there is one obligation for every slot. A slot fails
// exactly when ALL its possible records have already been deleted. A group
// fails if each pick has a failing slot. The entire head needs every group.
function evaluate(v,tick) {
  tick()
  if (!v.groups.length) return {blocked:[]}
  const picks=[], children=[]
  for (const moves of v.groups) {
    const blocked=[]
    let chosen=false
    for (const move of moves) {
      tick()
      const next=[]
      let failed=null
      for (const options of move.children) {
        const child=options.find(u=>{ tick(); return !u.rank })
        if (!child) { failed=options; break }
        next.push(child)
      }
      if (failed) { blocked.push(failed); continue }
      picks.push(move.pick)
      for (const child of next) children.push(child)
      chosen=true
      break
    }
    if (!chosen) return {blocked}
  }
  return {picks,children}
}

function positive(root,tick) {
  const queue=new Set([root]), nodes=[]
  for (const v of queue) {
    const {picks,children}=v.result
    tick(1+children.length)
    for (const child of children) queue.add(child)
    nodes.push({at:v.at,picks,children:children.map(u=>u.at)})
  }
  return {answer:'yes',nodes}
}
function negative(root,tick) {
  const needed=new Set([root])
  for (const v of needed) for (const slot of v.result.blocked) {
    tick(1+slot.length)
    for (const child of slot) needed.add(child)
  }
  // Removing irrelevant nodes can leave gaps in the round numbers.
  const ranks=Array.from(new Set(Array.from(needed,v=>v.rank))).sort((a,b)=>a-b)
  const rank=new Map(ranks.map((r,i)=>[r,i+1]))
  return {answer:'no',nodes:Array.from(needed,v=>({at:v.at,rank:rank.get(v.rank)}))}
}

function eliminate(ctx) {
  const {tick}=ctx, {root,nodes}=graph(ctx)
  let live=nodes
  for (let rank=1;;rank++) {
    const rejected=[], next=[]
    for (const v of live) {
      v.result=evaluate(v,tick)
      if (v.result.blocked) rejected.push(v)
      else next.push(v)
    }
    if (!rejected.length) return positive(root,tick)
    // Simultaneous deletion: every recorded blocker has strictly smaller rank.
    for (const v of rejected) v.rank=rank
    if (root.rank) return negative(root,tick)
    live=next
  }
}

export function searchFaceSpectrum(question,options) {
  return attempt(()=>{
    const ctx=prepare(question,options)
    const {answer,nodes}=eliminate(ctx)
    // Count repeated occurrences, not just shared in-memory nodes. Also detach
    // the returned data from the query and from internal DAG sharing.
    const certificate=snapshot({
      format:ctx.format,question:ctx.q,answer,proof:{nodes}
    },ctx.tick)
    return {ok:true,status:answer,answer,certificate}
  })
}
