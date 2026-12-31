// Untrusted producer. Derivation ids refer to the literal occurrence list,
// including duplicate input rows. Membership indices keep the first occurrence.
import {FORMAT,MAX_COMPONENTS,capacity,meter,readQuestion,safely} from './spectrum-table-data.mjs'
import {verifySpectrumTable} from './spectrum-table-verify.mjs'

const key=([s,g,j,a])=>s+'/'+g+'/'+j+'/'+a.join(',')
function terminalData(k,rows,m) {
  const active=new Map(),union=new Map()
  for (let id=0;id<rows.length;++id) {
    const [side,g,j,a]=rows[id]
    m.cost()
    if (j!==k-1) continue
    const slot=side+'/'+g
    if (!active.has(slot)) active.set(slot,{side,g,id,axes:new Map()})
    const set=active.get(slot).axes
    if (!set.has(a[0])) set.set(a[0],id)
    if (!union.has(a[0])) union.set(a[0],id)
  }
  return {active:[...active.values()],slots:active,union}
}
function buildModel(q,rows,active,m) {
  let extra=[]
  const heads=rows.map(([side,g,j,a],rho)=>{
    m.cost(8*a.length+1)
    const r=q.k-j
    const cells=a.map((n,t)=>{
      const depth=(t+1)>>1, rank=r-depth
      const role=['gamma','alpha','beta'][t===0?0:2-t%2]
      const tail=n<rank?['pi',rho,rank-n]:n===rank?['o','b']:n===rank+1?['b']:[]
      if (n===rank+1&&!extra.length) extra=[1,'oob',rho,t]
      return [q.k-rank,role,n,rank-1,tail,(1n+BigInt(n)).toString()]
    })
    return [rho,side,g,j,r,cells]
  })
  return {kind:'finite-words/1',alphabetSize:String(4n*(1n+BigInt(heads.length))+3n*BigInt(q.G)),
    main:['X',q.k,'b'],candidates:['Y',q.G,q.k,'b'],terminals:active.map(({side,g})=>[side,g]),heads,extra}
}
// Keep exactly the ancestors of the collision. This preserves the input
// occurrence ids and renumbers only the retained new rows, in proof order.
function localConflict(base,additions,at,ban,m) {
  const needed=new Set([at]),ids=new Map(),steps=[]
  m.cost(2*additions.length)
  for (let i=additions.length-1;i>=0;--i) if (needed.has(base+i)) {
    const [,reason]=additions[i]
    for (const dependency of reason.slice(1)) needed.add(dependency)
  }
  const remap=id=>id<base?id:ids.get(id)
  for (let i=0;i<additions.length;++i) if (needed.has(base+i)) {
    const [row,[op,...refs]]=additions[i]
    ids.set(base+i,base+steps.length)
    steps.push([row,[op,...refs.map(remap)]])
  }
  return {kind:'forbidden',additions:steps,at:remap(at),ban}
}
// Direct P5 negative search. Never enumerate an interval of layer numbers
// or materialise intermediate rows. A normalized key is the axis diminished
// by the number of remaining faces down to the terminal layer.
function findProjection(q,m) {
  if (!q.forbidden.length) return
  const active=new Map(),terminal=new Map(),bans=new Map()
  let entries=0
  for (let ban=0;ban<q.forbidden.length;++ban) {
    const [s,g,j,w]=q.forbidden[ban],slot=s+g
    m.cost()
    if (j===q.k-1) {
      active.set(slot,-1)
      terminal.set(w[0],null)
      if (w[0]===1) terminal.set(2,null)
    } else {
      if (!bans.has(slot)) bans.set(slot,[])
      bans.get(slot).push(ban)
      ++entries
    }
    capacity(entries+terminal.size+active.size<=MAX_COMPONENTS,'禁行投影索引过大')
  }
  for (let from=0;from<q.rows.length;++from) {
    const [s,g,a,v]=q.rows[from],slot=s+g
    const last=q.k-1-a
    m.cost()
    if (active.get(slot)===-1) active.set(slot,from)
    if (terminal.size) {
      m.cost(v.length)
      for (let t=0;t<v.length;++t) {
        const n=v[t]-(last-((t+1)>>1))
        if (terminal.get(n)===null) terminal.set(n,[from,t])
      }
    }
    if (!bans.has(slot)) continue
    for (const ban of bans.get(slot)) {
      m.cost()
      const [,,j,w]=q.forbidden[ban]
      if (j<=a) continue
      const offset=v.length-w.length
      let matched=true
      for (let i=w.length-1;i>0;--i) {
        m.cost()
        if (v[offset+i]!==w[i]) { matched=false; break }
      }
      if (!matched) continue
      for (let t=0;t<=offset;++t) {
        m.cost()
        if (v[t]-(j-a-((t+1)>>1))===w[0])
          return {kind:'projection',from,position:t,ban,one:0,active:[]}
      }
    }
  }
  for (let ban=0;ban<q.forbidden.length;++ban) {
    m.cost()
    const [s,g,j,w]=q.forbidden[ban]
    if (j!==q.k-1||active.get(s+g)===-1) continue
    const one=Number(w[0]===1&&!terminal.get(1))
    const found=terminal.get(one?2:w[0])
    if (!found) continue
    const [from,position]=found,[side,h]=q.rows[from]
    return {kind:'projection',from,position,ban,one,
      active:side===s&&h===g?[]:[active.get(s+g)]}
  }
}

function generate(q,m) {
  const rows=q.rows.slice(),seen=new Map(),bans=new Map(),additions=[]
  let positions=0
  for (let i=0;i<q.forbidden.length;++i) {
    m.cost(q.forbidden[i][3].length+1)
    bans.set(key(q.forbidden[i]),i)
  }
  for (let id=0;id<rows.length;++id) {
    const row=rows[id],code=key(row)
    m.cost(row[3].length+1)
    if (!seen.has(code)) seen.set(code,id)
    if (bans.has(code)) return {kind:'forbidden',additions,at:id,ban:bans.get(code)}
    positions+=row[3].length
  }
  const exact=q.mode==='exact'
  // m^2 counts positions along just one descent per row. This estimate
  // only selects an algorithm. It never decides the judgment or a limit.
  let pathSize=2,scanned=false
  function compressed() {
    if (scanned||!bans.size) return
    scanned=true
    return findProjection(q,m)
  }
  if (bans.size) {
    for (const row of rows) {
      m.cost()
      const width=(row[3].length+1)/2
      pathSize+=width*width
      if (pathSize>MAX_COMPONENTS) {
        const proof=compressed()
        if (proof) return proof
        break
      }
    }
  }
  function add(row,reason) {
    const code=key(row)
    if (seen.has(code)) return
    if (exact) return {kind:'gap',reason}
    positions+=row[3].length
    if (positions>MAX_COMPONENTS) {
      const proof=compressed()
      if (proof) return proof
      capacity(false,'补全推导中的位置过多')
    }
    const at=rows.length
    seen.set(code,at)
    rows.push(row)
    additions.push([row,reason])
    if (bans.has(code)) return localConflict(q.rows.length,additions,at,bans.get(code),m)
  }

  // Each append is in a strictly later layer. This queue never needs an
  // array of k layers and visits no missing candidate numbers.
  for (let id=0;id<rows.length;++id) {
    const [s,g,j,a]=rows[id]
    if (a.length===1) continue
    m.cost(3*a.length+1)
    const child=(n,op)=>add([s,g,j+1,[n,...a.slice(3)]],[op,id])
    const no=child(a[1],'source')||child(a[2],'target')||(a[0]>1&&child(a[0]-1,'decrement'))
    if (no) return no
  }
  const {active,slots,union}=terminalData(q.k,rows,m)
  if (union.has(2)&&!union.has(1)) {
    const from=union.get(2),[s,g,j]=rows[from]
    const no=add([s,g,j,[1]],['one',from])
    if (no) return no
    union.set(1,rows.length-1)
  }
  // Detect a forbidden terminal member before enumerating a potentially
  // very large common table. Both witnesses precede the shared occurrence.
  for (const row of q.forbidden) {
    m.cost()
    const [s,g,j,a]=row
    if (j!==q.k-1) continue
    const slot=slots.get(s+'/'+g)
    if (slot&&union.has(a[0])) {
      const no=add(row,['share',union.get(a[0]),slot.id])
      if (no) return no
    }
  }
  for (const {side,g,id,axes} of active) {
    if (axes.size===union.size) continue
    for (const [axis,from] of union) {
      m.cost()
      if (axes.has(axis)) continue
      const no=add([side,g,q.k-1,[axis]],['share',from,id])
      if (no) return no
    }
  }
  capacity(positions<=MAX_COMPONENTS,'模型的协调胞位置过多')
  return {kind:'model',additions,model:buildModel(q,rows,active,m)}
}

export function solveSpectrumTable(question,options) {
  return safely(()=>{
    const m=meter(options)
    const q=readQuestion(question,m)
    const certificate={format:FORMAT,question:q,proof:generate(q,m)}
    // All returned judgments are recomputed by the standalone checker.
    const checked=verifySpectrumTable(q,certificate,options)
    if (!checked.ok) return checked.status==='invalid'?
      {ok:false,status:'error',issue:'生成的证书未通过独立核验'}:checked
    return {...checked,status:checked.answer}
  })
}

