// P.12–14. Read just one chain of prefix heads from a verified strategy.
// Sibling slots are obligations of the current head. Their own heads are
// never traversed, even when the same key appears at many other addresses.
import {FACE_SPECTRUM_PATH_FORMAT,attempt,capacity,check,prepare,snapshot} from './face-spectrum-data.mjs'
import {buildRecords} from './face-spectrum-records.mjs'
import {tailCodec,targetPowers} from './face-spectrum-tails.mjs'
import {termDag,termWitnesses} from './face-spectrum-terms.mjs'

// Y.8–10. The two signs at a positive depth share the deeper positions.
// B collects the target faces of the product, C the source faces of the lift.
function cylinder(k,u,v,dag,tick) {
  const {unary,power,compose}=dag
  const cells=new Array(2*k-1)
  for (let j=k-2;j>=0;j--) {
    let B=power('t',u,j), C=power('s',v,j)
    for (let i=k-j-1;i>=2;i--) {
      tick()
      const q=2*(j+i)
      B=compose(i,power('I',cells[q],i-1),B)
      C=compose(i,C,power('I',cells[q-1],i-1))
    }
    cells[2*j+1]=B
    cells[2*j+2]=C
  }
  cells[0]=unary('I',compose(1,cells[2],cells[1]))
  return cells
}

function request(ctx,input) {
  const address=snapshot(input,ctx.tick,100_000)
  check(Array.isArray(address),'地址须为一列。')
  for (const part of address) check(Array.isArray(part) && part.length===2 &&
    (part[0]==='left' || part[0]==='right') && Number.isSafeInteger(part[1]) && part[1]>=0,
    '地址每步须给出一侧及该侧实际位置号。')
  return address
}

function expand(ctx,certificate,address) {
  const {A,forms,rows,tails,q,z,tick}=ctx
  const {src,tgt,id,lift}=A
  const records=buildRecords(ctx,true), dag=termDag(ctx)
  const {represent,arrow}=termWitnesses(ctx,records,dag)
  const {power,leaf,unary,compose}=dag
  const jump=targetPowers(ctx), codec=tailCodec(ctx)
  const index=new Map(), heads=[], visited=new Map()
  for (const node of certificate.proof.nodes) {
    tick()
    index.set(JSON.stringify(node.at),node)
  }
  let at=[q.root,codec.project(q.root,records.root).token]
  let main=dag.read(q.term), value=z, axis=0, headValues=0
  for (let depth=0;depth<=address.length;depth++) {
    tick()
    // The same child key object can recur along a cycle. In that case
    // reuse its lookup instead of serialising its full list of names again.
    let node=visited.get(at)
    if (!node) { node=index.get(JSON.stringify(at)); visited.set(at,node) }
    const [row,rec]=node.at
    const tail=Array.isArray(row)?tails[row[1]]:null
    if (tail && !axis) axis=tail.start
    const groups=tail?tail.groups.map(group=>group.map(left=>({left,k:axis}))):rows[row].groups
    const part=address[depth]
    let nextSlot=-1, nextKey=null, nextValue
    let count=0
    for (const group of groups) for (const {left,k} of group) {
      capacity(k<=8192,'当前头部的实际轴号超出展开上限。')
      if (part && left===(part[0]==='left')) {
        check(part[1]<2*k-1,'所给位置超出该侧的范围。')
        nextSlot=count+part[1]
      }
      count+=2*k-1
    }
    check(!part || nextSlot>=0,'地址要求的一侧未在场。')
    headValues+=count+groups.length+5
    capacity(headValues<=500_000,'所求路径的全部头部超出上限。')
    tick(count)
    const picks=[], cells=[]
    for (const [g,group] of groups.entries()) {
      const pick=node.picks[g], smallest=Math.min(...group.map(p=>p.k))
      const candidate=pick[0]==='B'?
        {term:power('I',leaf(id(pick[1])),smallest-1)}:represent(pick)
      picks.push(candidate.term)
      for (const {left,k} of group) {
        const offset=cells.length
        if (k===1) {
          const child=node.children[offset][1]
          if (child[0]==='C') {
            const h=represent(child)
            cells.push(h.term)
            if (nextSlot===offset) nextValue=h.value
          } else {
            const p=id(rec[left?1:2])
            const u=left?forms.join(candidate.value,value):forms.join(value,candidate.value)
            cells.push(arrow(u,lift[p]))
          }
          continue
        }
        const a=tail?id(rec[2]):rec[0]==='T'?jump(id(rec[2]),k-1-rec[1]):jump(id(rec[2]),k-2)
        const p=left?src[a]:tgt[a], c=lift[p]
        const u=left?compose(k,candidate.term,main):compose(k,main,candidate.term)
        const last=offset+2*k-2, child=!tail?node.children[last][1]:null
        if (k===2 && child?.[0]==='C') {
          // Y.33, formula (Y15). Do not replace the selected deepest cell
          // by the lifted leaf merely because the two have the same faces.
          const d=represent(child), g=arrow(d.value,lift[c])
          cells.push(compose(2,g,unary('I',u)),u,d.term)
          if (nextSlot===last) nextValue=d.value
        } else {
          const v=power('I',leaf(p),k)
          for (const h of cylinder(k,u,v,dag,tick)) cells.push(h)
          if (nextSlot===last && child?.[0]==='C') nextValue=lift[c]
        }
        if (tail && nextSlot>=offset && nextSlot<=last) {
          const w=rec[1], j=Math.ceil((nextSlot-offset)/2)
          const start=(offset/(2*k-1))*w
          let representative=j
          if (j>=w) {
            // An orbit can have a transient part and a period unrelated to w.
            const actual=jump(jump(c,tail.step-1),j)
            representative=0
            while (representative<w && id(node.children[start+representative][1][2])!==actual) {
              tick()
              representative++
            }
            if (representative===w) throw new Error('Incomplete tail orbit')
          }
          nextKey=node.children[start+representative]
        }
      }
    }
    heads.push({at:node.at,main,picks,cells})
    if (!part) break
    if (tail) capacity(tail.step<=8192-axis,'下一头部的实际轴号超出展开上限。')
    axis=tail?axis+tail.step:0
    at=tail?nextKey:node.children[nextSlot]
    value=nextValue
    main=cells[nextSlot]
  }
  const expansion=snapshot({format:FACE_SPECTRUM_PATH_FORMAT,address,terms:dag.terms,heads},tick)
  return {ok:true,status:'expanded',expansion}
}

// Internal construction; the public entry point replays the input certificate
// before construction, and the resulting path before returning it.
export function pathFromStrategy(question,certificate,address,options) {
  return attempt(()=>{
    const ctx=prepare(question,options)
    const cert=snapshot(certificate,ctx.tick)
    check(cert.answer==='yes','只有正证书可以展开。')
    return expand(ctx,cert,request(ctx,address))
  })
}

