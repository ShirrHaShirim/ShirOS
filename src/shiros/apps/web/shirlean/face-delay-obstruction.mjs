// Independent verifier for Y.35jp. Only the JSON and Y.1–5 term reader
// are shared with the spectrum tools. No solver or search table is imported.
import {attempt,capacity,check,prepare,snapshot,
  FACE_SPECTRUM_DEFAULT_WORK,FACE_SPECTRUM_MAX_WORK} from './face-spectrum-data.mjs'

export const FACE_DELAY_OBSTRUCTION_FORMAT='shirlean.face-delay-obstruction/1'
const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k)
const list=Array.isArray
const obj=x=>x!==null && typeof x==='object' && !list(x)
const nat=x=>Number.isSafeInteger(x) && x>=0 && !Object.is(x,-0)
const positive=x=>nat(x) && x>0
function fields(x,keys) {
  check(obj(x) && Object.keys(x).length===keys.length && keys.every(k=>own(x,k)),
    '字段缺失或有额外字段。')
}
function equal(a,b,tick) {
  tick()
  if (a===b) return true
  if (!a || !b || typeof a!=='object' || typeof b!=='object' || list(a)!==list(b))
    return false
  const keys=Object.keys(a)
  return keys.length===Object.keys(b).length && keys.every(k=>own(b,k) && equal(a[k],b[k],tick))
}
const bit=i=>1n<<BigInt(i)
const has=(mask,i)=>(mask&bit(i))!==0n
const MAX_AXIS=8192
const badRoot='两表的根项或指定原值不满足 Y.35fa。'

// Reachability on original values, with synchronous transitive and M updates.
function reachability(A,tick) {
  const {n,src,tgt,entries}=A
  let R=Array.from({length:n},(_,a)=>bit(a))
  for (let i=0;i<n;i++) R[src[i]]|=bit(tgt[i])
  for (;;) {
    const row=R.slice()
    tick(n*n+entries.length*entries.length)
    for (let i=0;i<n;i++) for (let j=0;j<n;j++)
      if (has(R[i],j)) row[i]|=R[j]
    for (const [b,a,v] of entries) for (const [d,c,u] of entries)
      if (has(R[b],d) && has(R[a],c)) row[v]|=bit(u)
    if (R.every((x,i)=>x===row[i])) return R
    R=row
  }
}

function table(spec,reserve,tick) {
  const {A,forms,z}=prepare({...spec.table,term:spec.term,rows:[{left:[0]}],root:0},
    {work:reserve})
  const {n,src,tgt,lift,entries,lookup,id}=A
  const e=id(spec.e),d=id(spec.d)
  check(src[e]===e && tgt[e]===e && lift[e]===e && src[d]===e && tgt[d]===e &&
    lookup(d,e)===e,badRoot)
  const jumps=[tgt.slice(0,n)]
  for (let k=1;k<=MAX_AXIS;k*=2) {
    const a=jumps[jumps.length-1]
    jumps.push(a.map(x=>a[x]))
  }
  function power(a,k) {
    for (let i=0;k>0;i++,k=Math.floor(k/2)) {
      tick()
      if (k%2) a=jumps[i][a]
    }
    return a
  }
  const G=Array.from({length:n},(_,a)=>power(a,n)===e)
  const target=forms.face(z,true)
  check(target<n && G[target],badRoot)

  const R=reachability(A,tick)
  const C=[], known=new Map(), pairs=new Map()
  const tag=(s,t,D)=>s+'/'+t+'/'+D
  function add(s,t,leaf,D) {
    capacity(C.length<4096,'单表的 C 记录数超过 4096。')
    const rec={s,t,leaf,D,r:1,id:n+C.length}
    C.push(rec)
    if (leaf===null) known.set(tag(s,t,D),rec)
    const p=s*n+t
    if (!pairs.has(p)) pairs.set(p,[])
    pairs.get(p).push(rec)
    return rec
  }
  function phi(b,a) {
    let result=0n
    tick(entries.length)
    for (const [v,u,w] of entries)
      if (has(b.D,v) && has(a.D,u)) result|=R[w]
    return result
  }
  function compose(b,a) {
    tick()
    if (!b || !a || b.s!==a.t) return null
    if (b.leaf!==null && a.leaf!==null) {
      const v=lookup(b.leaf,a.leaf)
      if (v!==undefined) return C[v]
    }
    const D=phi(b,a)
    if (D===0n) return null
    return known.get(tag(a.s,b.t,D)) || add(a.s,b.t,null,D)
  }
  // Check each ordered pair exactly once, when its later index is reached.
  for (let a=0;a<n;a++) add(src[a],tgt[a],a,R[a])
  for (let i=0;i<C.length;i++) for (let j=0;j<=i;j++) {
    compose(C[i],C[j])
    if (j<i) compose(C[j],C[i])
  }
  const seen=new Map()
  function profile(v) {
    if (v<n) return C[v]
    if (seen.has(v)) return seen.get(v)
    tick()
    const {k,b,a}=forms.cell(v)
    const rec=k===1?compose(profile(b),profile(a)):null
    seen.set(v,rec)
    return rec
  }
  function T(r,a) { return {r,t:a,id:a} }
  const root=profile(z) || T(1,target)
  const g=G.filter(Boolean).length, f=g+C.filter(x=>G[x.t]).length
  function readC(token) {
    check(list(token) && token[0]==='C','此处要求 C 记录。')
    if (token.length===2) return C[id(token[1])]
    check(token.length===5 && list(token[4]),'C 记录格式有误。')
    const s=id(token[1]), t=id(token[2])
    let D=0n, last=-1
    for (const name of token[4]) {
      tick()
      const a=id(name)
      check(a>last,'C 记录的可达原值须按编号严格递增。')
      last=a
      D|=bit(a)
    }
    const p=token[3]===null?known.get(tag(s,t,D)):C[id(token[3])]
    check(p && p.s===s && p.t===t && p.D===D,'C 记录不在 Y.27 的记录列中。')
    return p
  }
  function input(token) {
    let rec
    if (list(token) && token[0]==='T') {
      check(token.length===3 && positive(token[1]),'T 记录次数或格式有误。')
      capacity(token[1]<=MAX_AXIS,'实际次数超过 8192。')
      rec=T(token[1],id(token[2]))
    } else rec=readC(token)
    check(G[rec.t],'记录取靶后不能到达指定的 e。')
    return rec
  }
  return {n,src,tgt,lift,lookup,id,power,phi,C,T,input,readC,root,f,g,
    oriented:(s,t)=>pairs.get(s*n+t)||[]}
}


// For a particular pick every slot may be checked independently. A right
// output avoids a column iff each group admits one pick passing all its slots.
function candidate(A,main,group,pick,pass,tick) {
  const low=group.some(p=>p.k===1)
  const l=Math.min(...group.map(p=>p.k))
  if (low && (main.D===undefined || pick.s!==main.t || pick.t!==main.s)) return false
  for (const {left,k,slots} of group) {
    tick()
    if (k===1) {
      const b=left?pick:main, a=left?main:pick
      const v=A.lift[left?main.s:main.t]
      if (v===null || !has(A.phi(b,a),v)) return false
      if (pass(slots[0],v)) continue // T(1,v)
      if (a.leaf===null || b.leaf===null) return false
      const u=A.lookup(b.leaf,a.leaf)
      if (u===undefined || !A.oriented(u,v).some(x=>{tick();return pass(slots[0],x.id)}))
        return false
      continue
    }
    if (k<=main.r) return false
    const a=A.power(main.t,k-1-main.r)
    const b=low?A.power(pick.t,k-2):A.power(pick,k-l)
    const c=A.lift[left?A.src[a]:A.tgt[a]]
    if (c===null || A.src[b]!==A.tgt[a] || A.tgt[b]!==A.src[a] ||
        (left?A.lookup(b,a):A.lookup(a,b))!==c) return false
    for (let i=0;i<slots.length;i++) {
      tick()
      const slot=slots[i], v=A.lift[c]
      if (i<slots.length-1 || v===null) {
        if (!pass(slot,c)) return false // T(k-j,c); the parser has checked k-j
      } else if (k>2) {
        if (!pass(slot,A.C[v].id)) return false
      } else if (!A.oriented(c,c).some(x=>{
        tick()
        return has(x.D,v) && pass(slot,x.id)
      })) return false
    }
  }
  return true
}
function avoids(B,main,groups,i,tick) {
  function pass(slot,id) {return !slot.bad[i].has(id)}
  for (const group of groups) {
    if (group.some(p=>p.k===1)) {
      if (main.D===undefined || !B.oriented(main.t,main.s).some(pick=>{
        tick()
        return candidate(B,main,group,pick,pass,tick)
      })) return false
    } else {
      let found=false
      for (let pick=0;pick<B.n;pick++) {
        tick()
        if (candidate(B,main,group,pick,pass,tick)) {found=true;break}
      }
      if (!found) return false
    }
  }
  return true
}
function headGroups(head,picks,slot,tick) {
  check(obj(head) && list(picks),'头部或候选列格式有误。')
  const sides=['left','right'].filter(k=>own(head,k))
  check(sides.length>0,'头部至少有一侧。')
  fields(head,sides.length===1?sides:[...sides,'mode'])
  if (sides.length>1)
    check(head.mode==='same' || head.mode==='sep','双侧须指定共用或分选。')
  const parts=sides.map(key=>{
    const values=head[key]
    check(list(values) && values.length%2===1,'每侧应有 2k−1 个位置。')
    const k=(values.length+1)/2
    capacity(k<=MAX_AXIS,'证书中的轴号超过 8192。')
    const slots=values.map((entry,i)=>{
      tick()
      const child=slot(entry)
      check(child.input.r===k-Math.ceil(i/2),'子记录次数与实际位置不合。')
      return child
    })
    return {left:key==='left',k,slots}
  })
  const groups=parts.length===2 && head.mode==='same'?[parts]:parts.map(p=>[p])
  check(picks.length===groups.length,'须给每个候选组恰好一项。')
  return groups
}
function local(A,B,input,bad,head,picks,slot,tick) {
  const groups=headGroups(head,picks,slot,tick)
  for (let i=0;i<groups.length;i++) {
    const token=picks[i], group=groups[i]
    let pick
    if (group.some(p=>p.k===1)) pick=A.readC(token)
    else {
      check(list(token) && token.length===2 && token[0]==='B','纯高轴组须用 B 候选。')
      pick=A.id(token[1])
    }
    check(candidate(A,input,group,pick,(slot,id)=>slot.input.id===id,tick),
      '给出的左表整项输出或子记录不合格。')
  }
  for (let i=0;i<bad.length;i++) for (const rec of bad[i].values()) {
    tick()
    check(!avoids(B,rec,groups,i,tick),'右表存在避开该列全部禁止值的整项输出。')
  }
}


const sameRecord=(a,b)=>a.id===b.id && a.r===b.r
function verifyRows(A,B,c,tick) {
  const {width,rows,root}=c
  const n=B.f+B.g,L=2+n*n
  check(positive(width) && width<=n,'列宽须在 1 到右表所需列数之间。')
  check(list(rows) && nat(root) && root<rows.length,'所指的根行不存在。')
  capacity(rows.length<=16384,'证书行数超过 16384。')
  const empty=new Map(), emptyCols=Array(width).fill(empty)
  function columns(tokens,r) {
    check(list(tokens) && tokens.length===width,'禁止值的列宽不合。')
    return tokens.map(xs=>{
      check(list(xs),'每列的禁止值应为记录列。')
      const bad=new Map()
      for (const x of xs) {
        tick()
        const rec=B.input(x)
        check(rec.r===r && !bad.has(rec.id),'禁止值次数不合或在同一列中重复。')
        bad.set(rec.id,rec)
      }
      return bad
    })
  }
  const data=rows.map(row=>{
    fields(row,['rank','input','deny','stop','step'])
    const input=A.input(row.input)
    check(positive(row.rank) && input.r<=L,'每行须有正秩，次数须不超过截取界。')
    const bad=columns(row.deny,input.r), union=new Map()
    for (const col of bad) for (const [key,rec] of col) union.set(key,rec)
    return {rank:row.rank,input,bad,union}
  })
  check(sameRecord(data[root].input,A.root) && data[root].union.has(B.root.id),
    '根行的输入或禁止值与两根项的指定记录不合。')
  let g=0,nodes=0
  for (let u=0;u<rows.length;u++) {
    const {rank,input,bad}=data[u], {stop,step}=rows[u]
    function reference(j,actual,terminal) {
      check(nat(j) && j<data.length,'引用了不存在的行。')
      const target=data[j]
      check(terminal?target.rank<rank:target.rank===rank,
        terminal?'终止处必须引用严格较小的秩。':'延长一层时必须保持秩。')
      check(target.input.r===Math.min(actual.r,L) && target.input.id===actual.id,
        '引用行的左表记录与收到的记录不合。')
      return target
    }
    check(list(stop) && stop.length>0,'终止资料须有一个根节点。')
    nodes+=stop.length
    capacity(nodes<=65536,'终止资料的节点总数超过 65536。')
    const built=[]
    for (let j=0;j<stop.length;j++) {
      tick()
      const node=stop[j], top=j===stop.length-1
      check(obj(node),'终止资料的节点格式不合。')
      const given=A.input(node.input)
      if (top) check(sameRecord(input,given),'终止检验的根输入不合。')
      let h=0, denied
      if (own(node,'refs')) {
        fields(node,['input','refs'])
        check(list(node.refs) && node.refs.length===width,'叶引用的列宽不合。')
        denied=node.refs.map(k=>k===null?empty:reference(k,given,true).union)
        if (top) for (let i=0;i<width;i++) for (const id of bad[i].keys()) {
          tick()
          check(denied[i].has(id),'未展开根的引用没有排除该列中的全部输入。')
        }
      } else {
        fields(node,top?['input','head','picks']:['input','deny','head','picks'])
        denied=top?bad:columns(node.deny,given.r)
        local(A,B,given,denied,node.head,node.picks,k=>{
          check(nat(k) && k<j,'终止检验的子编号须小于当前编号。')
          const child=built[k]
          child.used=true
          h=Math.max(h,1+child.h)
          return child
        },tick)
      }
      built.push({input:given,bad:denied,h,used:top})
    }
    check(built.every(x=>x.used),'终止检验有根部不能到达的节点。')
    g=Math.max(g,built.at(-1).h)

    // One row per position is shared by all columns, including in a cycle.
    fields(step,['head','picks'])
    local(A,B,input,bad,step.head,step.picks,slot=>{
      check(list(slot) && slot.length===2,'延长位置须给出实际记录与一个引用。')
      const given=A.input(slot[0])
      if (slot[1]===null) {
        return {input:given,bad:emptyCols}
      }
      return {input:given,bad:reference(slot[1],given,false).bad}
    },tick)
  }
  return {ok:true,status:'verified',answer:'unbounded',rank:data[root].rank,
    g,width,rows:rows.length}
}
export function verifyFaceDelayObstruction(question,certificate,options) {
  return attempt(()=>{
    const o=snapshot(options===undefined?{}:options,()=>{},16)
    check(obj(o),'工作选项须为普通对象。')
    const set=own(o,'work')
    fields(o,set?['work']:[])
    const work=set?o.work:FACE_SPECTRUM_DEFAULT_WORK
    check(nat(work) && work<=FACE_SPECTRUM_MAX_WORK,'工作预算超出允许范围。')
    const reserve=Math.floor(work/8)
    let remaining=Math.floor(3*work/4)
    function tick(cost=1) {
      remaining-=cost
      capacity(remaining>=0,'层数证书的核验预算已耗尽。')
    }
    const q=snapshot(question,tick,100000), c=snapshot(certificate,tick)
    fields(q,['format','left','right'])
    check(q.format==='shirlean.face-comparison/1','两表题面的版本不符。')
    for (const spec of [q.left,q.right]) {
      fields(spec,['table','term','e','d'])
      fields(spec.table,['names','s','t','J','M'])
      check(list(spec.table.names) && spec.table.names.length>0,'原值名须为非空列。')
    }
    capacity(q.left.table.names.length+q.right.table.names.length<=128,
      '两张表的原值总数超过 128。')
    fields(c,['format','question','width','root','rows'])
    check(c.format===FACE_DELAY_OBSTRUCTION_FORMAT && equal(q,c.question,tick),
      '无统一层数界证书的版本或绑定题面不合。')
    const A=table(q.left,reserve,tick), B=table(q.right,reserve,tick)
    return verifyRows(A,B,c,tick)
  })
}

