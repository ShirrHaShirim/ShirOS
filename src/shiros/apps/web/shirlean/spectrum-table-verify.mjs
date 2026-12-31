// Trusted replay. No fixed point, producer, syntax layer or node-only import.
import {FORMAT,MAX_COMPONENTS,capacity,fields,list,meter,readCertificate,readQuestion,requireThat as need,safely,tuple} from './spectrum-table-data.mjs'

function sameRow(x,y,m) {
  const [side,g,j,a]=list(y,4)
  need(side===x[0]&&g===x[1]&&j===x[2],'侧别、候选号或层号不符')
  list(a,x[3].length)
  m.cost(a.length+1)
  for (let t=0;t<a.length;++t) need(a[t]===x[3][t],'行中的轴号不符')
}
function bind(q,y,m) {
  fields(y,['mode','k','G','rows','forbidden'])
  need(y.mode===q.mode&&y.k===q.k&&y.G===q.G,'问题的判断方式或参数不符')
  for (const key of ['rows','forbidden']) {
    const other=list(y[key],q[key].length)
    for (let i=0;i<other.length;++i) sameRow(q[key][i],other[i],m)
  }
}
function prior(rows,i) {
  need(Number.isSafeInteger(i)&&i>=0&&i<rows.length,'须引用已有行')
  return rows[i]
}
// Check one dependency only. An inactive terminal slot cannot witness its
// own activation. At a positive depth the common tail starts at position 3.
function consequence(k,rows,reason,m) {
  const [op,id,active]=list(reason)
  list(reason,op==='share'?3:2)
  const [side,g,j,a]=prior(rows,id)
  m.cost(a.length+1)
  if (op==='share') {
    const [to,h,l]=prior(rows,active)
    need(j===k-1&&l===k-1,'共享行的两项依据都须来自非空末层表')
    return [to,h,l,[a[0]]]
  }
  if (op==='one') {
    need(j===k-1&&a[0]===2,'只有末层的 [2] 能在本表要求 [1]')
    return [side,g,j,[1]]
  }
  need(j<k-1,'末层不能再取相邻层')
  const first=op==='source'?a[1]:op==='target'?a[2]:op==='decrement'?a[0]-1:0
  need(first>0,'取面种类或首位减一的条件不符')
  const result=a.slice(2)
  result[0]=first
  return [side,g,j+1,result]
}
function membership(row) { return JSON.stringify(row) }

// Every nonempty terminal set is a subset of their union. Comparing its
// cardinality with the union avoids a product of all slots and all axes.
function closed(q,rows,seen,m) {
  const keys=new Map(), all=new Set()
  for (const [side,g,j,a] of rows) {
    m.cost(3*a.length+1)
    if (j<q.k-1) {
      const next=a.slice(2)
      const test=n=>{
        next[0]=n
        need(seen.has(membership([side,g,j+1,next])),'相邻层缺少必需行')
      }
      test(a[1])
      test(a[2])
      if (a[0]>1) test(a[0]-1)
    } else {
      const key=side+g
      if (!keys.has(key)) keys.set(key,{pair:[side,g],axes:new Set()})
      keys.get(key).axes.add(a[0])
      all.add(a[0])
    }
  }
  const terminals=[]
  for (const {pair,axes} of keys.values()) {
    m.cost()
    need(axes.size===all.size,'各非空末层表须相同')
    terminals.push(pair)
  }
  need(!all.has(2)||all.has(1),'非空末层表有 [2] 时须有 [1]')
  return {terminals,hasTwo:all.has(2)}
}

// Check compressed words, without looping up to k, G or an axis. A cell is
// H = marker_rho pi_rho^p o b. After erasing the marker, n-1 erasures remain.
function modelProof(q,rows,model,terminal,m) {
  fields(model,['kind','alphabetSize','main','candidates','terminals','heads','extra'])
  const alphabet=(4n+3n*BigInt(q.G)+4n*BigInt(rows.length)).toString()
  need(model.kind==='finite-words/1'&&model.alphabetSize===alphabet,'有限字模型或字母数不符')
  tuple(model.main,'X',q.k,'b')
  tuple(model.candidates,'Y',q.G,q.k,'b')
  list(model.terminals,terminal.terminals.length)
  for (let i=0;i<model.terminals.length;++i) tuple(model.terminals[i],...terminal.terminals[i])
  list(model.heads,rows.length)
  let extra=[]
  for (let rho=0;rho<rows.length;++rho) {
    const [side,g,j,a]=rows[rho]
    const [number,s,h,l,width,cells]=list(model.heads[rho],6)
    need(number===rho&&side===s&&g===h&&l===j&&width===q.k-j,'头部的出现编号、侧别、候选或层数不符')
    list(cells,a.length)
    m.cost(7*a.length+1)
    for (let t=0;t<a.length;++t) {
      const [i,marker,n,p,tail,lift]=list(cells[t],6)
      const layer=j+Math.ceil(t/2)
      const letter=t===0?'gamma':t%2?'alpha':'beta'
      need(i===layer&&marker===letter&&n===a[t]&&p===q.k-1-layer,'位置、首字母、轴号或字的长度不符')
      const cut=n-1
      if (cut<p) tuple(tail,'pi',rho,p-cut)
      else if (cut===p) tuple(tail,'o','b')
      else if (cut===p+1) {
        tuple(tail,'b')
        if (!extra.length) extra=[1,'oob',rho,t]
      } else tuple(tail)
      need(lift===String(BigInt(n)+1n),'标准后续的提升次数不符')
    }
  }
  // d^n H=b iff n=k-i+1. Projecting this position to the last
  // layer forces [2]; the extra word I^2 b contributes only [1].
  need(Boolean(extra.length)===terminal.hasTwo,'末层的 [2] 与额外顶胞不相容')
  tuple(model.extra,...extra)
  return {alphabetSize:alphabet,active:terminal.terminals.length,extraOne:extra.length!==0}
}


// A direct P5 certificate crosses the same layers as repeated P1, keeping
// only a position in the first row, not a copy of its tail at every depth.
// The active witness, when needed, is an original row in the TARGET slot.
function projection(q,p,m) {
  fields(p,['kind','from','position','ban','one','active'])
  need(q.mode==='complete','精确表须用局部缺行反证')
  const [s,g,a,v]=prior(q.rows,p.from),required=prior(q.forbidden,p.ban)
  const [side,h,j,w]=required
  need(a<=j,'禁行不能在依据行之前')
  need(p.one===0||p.one===1,'末层有二添一的标志无效')
  const t=p.position
  need(Number.isSafeInteger(t)&&t>=0&&t<v.length,'原行中的位置不存在')
  const depth=Math.ceil(t/2),distance=j-a
  need(depth<=distance,'所指位置尚未到达顶位')
  const drop=distance-depth
  const axis=v[t]-drop
  need(axis>0,'首位递减后须为正')
  need(w.length===v.length-2*distance,'投影行的长度不符')
  m.cost(w.length+1)
  for (let i=1;i<w.length;++i) need(w[i]===v[2*distance+i],'投影行的后段不符')
  if (p.one) need(j===q.k-1&&axis===2&&w[0]===1,'须先在末层强制 [2] 才可改为 [1]')
  else need(axis===w[0],'所取顶位置的轴号与禁行不符')
  const shared=s!==side||g!==h
  list(p.active,shared?1:0)
  let other=0
  if (shared) {
    need(j===q.k-1,'跨表复制限于末层')
    const [u,b,c]=prior(q.rows,p.active[0])
    need(u===side&&b===h,'目标表的非空见证不符')
    // Choose source at every step of P1. Positivity of the source row
    // gives a member at every intermediate layer, including the last.
    other=j-c
  }
  return {kind:'projection',required,ban:p.ban,from:p.from,position:t,one:p.one,
    active:p.active,depth,drop,other,inferences:distance+p.one+Number(shared)+other}
}

function replay(q,c,m) {
  fields(c,['format','question','proof'])
  need(c.format===FORMAT,'证书格式不符')
  bind(q,c.question,m)
  const proof=c.proof
  if (proof?.kind==='projection') return {ok:true,status:'verified',answer:'no',
    witness:projection(q,proof,m),certificate:c}
  const rows=q.rows.slice(),seen=new Set()
  let positions=0
  for (const row of rows) {
    m.cost(1+row[3].length)
    seen.add(membership(row))
    positions+=row[3].length
  }
  const no=witness=>({ok:true,status:'verified',answer:'no',witness,certificate:c})
  if (proof?.kind==='gap') {
    fields(proof,['kind','reason'])
    need(q.mode==='exact','求补全时不能用原表缺行作反证')
    const missing=consequence(q.k,rows,proof.reason,m)
    need(!seen.has(membership(missing)),'指出的必需行已在给定表中')
    return no({kind:'gap',missing,reason:proof.reason})
  }
  const conflict=proof?.kind==='forbidden'
  need(conflict||proof?.kind==='model','证据种类不符')
  fields(proof,conflict?['kind','additions','at','ban']:['kind','additions','model'])
  list(proof.additions)
  need(q.mode==='complete'||(!conflict&&!proof.additions.length),'精确表不能添加成员或使用禁行')
  for (const step of proof.additions) {
    const [row,reason]=list(step,2)
    const forced=consequence(q.k,rows,reason,m)
    sameRow(forced,row,m)
    const key=membership(forced)
    need(!seen.has(key),'已经列出的行不能再次作为新行')
    rows.push(forced)
    seen.add(key)
    positions+=forced[3].length
    capacity(positions<=MAX_COMPONENTS,'补全推导中的位置过多')
  }
  if (conflict) {
    const required=prior(rows,proof.at)
    sameRow(required,prior(q.forbidden,proof.ban),m)
    return no({kind:'forbidden',required,at:proof.at,ban:proof.ban})
  }
  capacity(positions<=MAX_COMPONENTS,'模型的协调胞位置过多')
  for (const row of q.forbidden) {
    m.cost(row[3].length+1)
    need(!seen.has(membership(row)),'所得表含有禁行')
  }
  const terminal=closed(q,rows,seen,m)
  const summary=modelProof(q,rows,proof.model,terminal,m)
  return {ok:true,status:'verified',answer:'yes',completed:rows,certificate:c,
    summary:{...summary,occurrences:rows.length,distinct:seen.size,positions,added:proof.additions.length}}
}

export function verifySpectrumTable(question,certificate,options) {
  return safely(()=>{
    const m=meter(options)
    const q=readQuestion(question,m)
    const c=readCertificate(certificate,m)
    return replay(q,c,m)
  })
}

