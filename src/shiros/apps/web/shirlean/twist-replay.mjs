// Replay reads the submitted proof only. It has no search dependency.
import {FORMAT,LIMITS} from './core.mjs'
import {readFaceCertificate,meter,fields,list,capacity,requireThat as check} from './spectrum-table-data.mjs'
import {parseTwist,TWIST_SYNTAX} from './twist-source.mjs'

const judgment='twist'
const keys=fields
const nat=x=>Number.isSafeInteger(x)&&x>=0&&!Object.is(x,-0)
const ref=(x,n)=>nat(x)&&x<n
const row=(a,n)=>Array.isArray(a)&&a.length===n
const same=(a,b)=>row(a,b.length)&&b.every((v,i)=>a[i]===v)

function permutation(p,q,a,b,tick){
  check(a===b&&row(p,a)&&row(q,b),'两侧或位置表的长度不合')
  for(let i=0;i<a;i++){
    tick()
    check(ref(p[i],b)&&q[p[i]]===i&&ref(q[i],a)&&p[q[i]]===i,'位置表不是互逆双射')
  }
}
function positive({mode,A,B,phi},w,tick){
  const two=mode==='common'
  keys(w,two?['kind','p','q','m','n','H','K','direct']:['kind','p','q','m','H','direct'])
  const {p,q,m,n,H,K,direct}=w
  permutation(p,q,A.length,B.length,tick)
  check(row(m,A.length)&&m.every(nat)&&Array.isArray(H),'左次数或 H 不合')
  capacity(H.length<=40000,'H 超过 40000 项')
  if(two){
    check(row(n,A.length)&&n.every(nat)&&Array.isArray(K),'右次数或 K 不合')
    capacity(K.length<=40000,'K 超过 40000 项')
  }
  // Check H in A order, K in B order. n itself is indexed by A.
  function paths(xs,steps,list){
    let off=0
    const ends=[]
    for(let i=0;i<xs.length;i++){
      tick()
      let x=xs[i]
      check(steps[i]<=list.length-off,'次数超过所附路径')
      for(let j=0;j<steps[i];j++){
        tick()
        check(list[off++]===x,'路径记录与迭代不符')
        x=phi[x]
      }
      ends.push(x)
    }
    check(off===list.length,'路径有剩余项')
    return ends
  }
  const X=paths(A,m,H),Y=two?paths(B,q.map(i=>n[i]),K):B
  check(X.every((x,i)=>x===Y[p[i]]),'配对的迭代终点不同')
  const left=A.concat(H.map(x=>phi[x]),two?K:[])
  const right=B.concat(H,two?K.map(x=>phi[x]):[])
  keys(direct,['p','q'])
  permutation(direct.p,direct.q,left.length,right.length,tick)
  check(left.every((x,i)=>x===right[direct.p[i]]),'扭转方程两侧未直接等标')
  return {ok:true,status:'proved',answer:'yes',pairs:A.length,equationLength:left.length}
}
function negative({mode,A,B,phi},w,tick){
  check(w&&typeof w==='object'&&!Array.isArray(w),'需要正证书或反证书')
  if(w.kind==='length'){
    keys(w,['kind'])
    check(A.length!==B.length,'两列等长')
  }else{
    keys(w,['kind','labels','left','right'])
    check(w.kind==='cut'&&Array.isArray(w.labels),'证书种类不合')
    const mark=Array(phi.length).fill(false)
    for(const x of w.labels){
      tick()
      check(ref(x,phi.length)&&!mark[x],'闭合表有重复或越界')
      mark[x]=true
    }
    for(let x=0;x<phi.length;x++){
      tick()
      check(!mark[x]||mark[phi[x]],'标记表不对后继闭合')
      if(mode==='common')check(mark[x]===mark[phi[x]],'共同后继还要求对原像闭合')
    }
    const inside=xs=>xs.flatMap((x,i)=>mark[x]?[i]:[])
    check(same(w.left,inside(A))&&same(w.right,inside(B)),'位置子列与标记表不合')
    check(w.left.length>w.right.length,'没有严格的位置缺额')
  }
  return {ok:true,status:'refuted',answer:'no',reason:w.kind}
}

// A partial matching gives an upper bound. Each left position in a
// forward-closed set must stay there if matched, giving the opposite bound.
function minimum(phi,X,Y,w,tick){
  keys(w,['pairs','labels'])
  const pairs=list(w.pairs),labels=list(w.labels)
  check(pairs.length<=Math.min(X.length,Y.length),'部分配对的行数超过位置数')
  check(labels.length<=phi.length,'封闭子表过长')
  const left=new Set(),right=new Set()
  const rows=[]
  for(const triple of pairs){
    tick()
    const [i,j,h]=list(triple,3)
    check(ref(i,X.length)&&ref(j,Y.length)&&nat(h),'部分配对的下标或次数不合')
    check(!left.has(i)&&!right.has(j),'同一位置被重复使用')
    left.add(i);right.add(j)
    let x=X[i]
    tick(h)
    for(let n=0;n<h;n++)x=phi[x]
    check(x===Y[j],'所列迭代没有到达配对标记')
    rows.push([i,X[i],h,j,Y[j]])
  }
  const C=new Set()
  for(const x of labels){
    tick()
    check(ref(x,phi.length)&&!C.has(x),'封闭子表有重复项或越界项')
    C.add(x)
  }
  for(const x of C){tick();check(C.has(phi[x]),'标记子表没有对后继封闭')}
  function inside(xs){
    const out=[]
    for(let i=0;i<xs.length;i++){tick();if(C.has(xs[i]))out.push(i)}
    return out
  }
  const from=inside(X),to=inside(Y),u=X.length-pairs.length,v=Y.length-pairs.length
  check(from.length===to.length+u,'封闭子表未证明未配位置数最小')
  return {rows,u,v,labels:[...C],from,to}
}
function twoWays(phi,A,B,w,tick){
  keys(w,['kind','value','ab','ba'])
  check(w.kind==='distance'&&nat(w.value),'需要距离证书和非负整数值')
  const ab=minimum(phi,A,B,w.ab,tick)
  const ba=minimum(phi,B,A,w.ba,tick)
  const value=ab.u+ba.u
  check(value===w.value,'距离与两个方向的最少未配数之和不符')
  return {value,ab,ba}
}
function distance(p,w,tick){
  const distance=twoWays(p.phi,p.A,p.B,w,tick)
  return {answer:String(distance.value)===p.expected?'yes':'no',distance}
}

// For each start verify a first return time. Before this time every
// vertex is different. From the repeated vertex all future values follow
// the already checked periodic part of the row.
function orbitRows(f,w,tick){
  list(w,f.length)
  const relation=[],cycles=[]
  for(let i=0;i<f.length;i++){
    const [a,b]=list(w[i],2)
    check(nat(a)&&nat(b)&&b>0&&a+b<=f.length,'首次重复的位置或周期长不合')
    const seen=Array(f.length).fill(false)
    let x=i,entry
    for(let k=0;k<a+b;k++){
      tick()
      check(!seen[x],'轨道在所列时刻以前已经重复')
      seen[x]=true
      if(k===a)entry=x
      x=f[x]
    }
    check(x===entry,'所列周期没有返回指定的标记')
    relation.push(seen)
    cycles.push([i,a,b,entry])
  }
  return {relation,cycles}
}
function verifyMap({phi,psi,beta,property},w,tick){
  const distance=property==='distanceLe'||property==='distanceEq'
  const equality=property==='distanceEq'||property==='nuEq'
  if(w?.kind==='map-counter'){
    keys(w,['kind','left','right','before','after'])
    const L=list(w.left),R=list(w.right,1)
    check(L.length===1||distance&&L.length===2,'反例的正列长度不符')
    check(L.every(x=>ref(x,phi.length))&&ref(R[0],phi.length),'反例的标记越界')
    const M=L.map(x=>beta[x]),N=R.map(x=>beta[x])
    function evaluation(f,X,Y,t){
      if(distance)return twoWays(f,X,Y,t,tick)
      const ab=minimum(f,X,Y,t,tick)
      return {value:ab.u,ab}
    }
    const before=evaluation(phi,L,R,w.before),after=evaluation(psi,M,N,w.after)
    check(equality?after.value!==before.value:after.value>before.value,
      '反例中的两个数值没有否定所给的判断')
    return {answer:'no',map:{property,distance,equality,before,after,L,R,M,N}}
  }
  keys(w,['kind','left','right'])
  check(w.kind==='map-proof','需要轨道证书或两份记录构成的反例')
  const source=orbitRows(phi,w.left,tick),target=orbitRows(psi,w.right,tick)
  const a=source.relation,b=target.relation
  function test(u,v){
    tick()
    check(equality?u===v:!u||v,distance?'三项居间条件不成立':'两项可达条件不成立')
  }
  function between(r,x,y,z){
    return r[x][y]&&r[y][z]||r[z][y]&&r[y][x]
  }
  const n=phi.length
  for(let x=0;x<n;x++){
    for(let y=0;y<n;y++){
      if(!distance){
        test(a[x][y],b[beta[x]][beta[y]])
        continue
      }
      for(let z=0;z<n;z++)
        test(between(a,x,y,z),between(b,beta[x],beta[y],beta[z]))
    }
  }
  const count=distance?n*n*n:n*n
  return {answer:'yes',map:{property,distance,equality,count,source:source.cycles,target:target.cycles}}
}
function mapText(map){
  const {distance,equality,count,before,after}=map
  const measure=distance?'相互到达的距离':'正向最少未配数'
  const title='对任意两份正负记录，逐项映射使'+measure+(equality?'保持不变':'不增加')
  const scope='两个正列和两个负列的每个标记都按 beta 替换，位置和符号保持不变。'
  if(before){
    const summary='给出的两份记录在映射前的'+measure+'为 '+before.value+'，映射后为 '+after.value+'。'
    return {title,scope,summary,steps:distance?4:2,
      rule:'两份记录的负列都为空。对每个方向，部分配对和封闭标记表分别给出相同的上界和下界。'}
  }
  const verb=equality?'保持并反映':'保持'
  const rel=distance?'居间关系':'可达关系'
  const summary='已核对两张后继表的首次重复位置及周期长。映射'+verb+rel+'。'
  const rule=distance?'依次检查源中的 '+count+' 个有序三元组，允许重复。':
    '依次检查源中的 '+count+' 个有序对，允许重复。'
  return {title,scope,summary,rule,steps:count+map.source.length+map.target.length}
}


function report(p,c,w,result){
  const {answer}=result,yes=answer==='yes'
  const status=yes?'proved':'refuted'
  const dist=result.distance
  const map=result.map,info=map&&mapText(map)
  const title=info?info.title:dist?'相互到达的距离等于 '+p.expected:{forward:'正向配对',common:'共同后继配对',records:'正负记录的扭转等价'}[p.kind]
  const scope=info?info.scope:dist?'两个方向分别作正向部分配对。距离是两次最少未配左位置数之和。':{
    forward:'每个左侧位置的标记经有限次迭代后等于配对的右侧标记。',
    common:'每对标记可以各自迭代不同次数，两侧到达同一标记。',
    records:'第一份正列与第二份负列连接为左列，第二份正列与第一份负列连接为右列。两列须有共同后继配对。'
  }[p.kind]
  const claim=(yes?'已证明':'已证伪')+' · '+title
  const count=info?info.steps:dist?p.A.length+p.B.length+dist.ab.rows.length+dist.ba.rows.length:
    yes?result.equationLength:p.A.length+p.B.length
  const rule=info?info.rule:dist?'核对每对位置及迭代次数，再核对封闭子表中的左位置数等于右位置数加未配左位置数。':yes?'已核对两张互逆位置表、各位置的迭代次数与扭转方程两侧的等标配对。':
    w.kind==='length'?'方程两侧增加的位置数相同，原列不等长。':
    p.mode==='forward'?'所列标记对后继封闭，左列中这些位置只能配到右列所列位置。':
    '所列标记对后继与原像都封闭，配对的两项必须同时在表内或同时在表外。'
  const summary=info?info.summary:dist?'距离为 '+dist.ab.u+' + '+dist.ba.u+' = '+dist.value+'。'+
    (yes?'与给定值相等。':'与给定值 '+p.expected+' 不等。'):yes?'原列各有 '+p.A.length+' 个位置。扭转方程两侧各有 '+count+' 个位置。':
    w.kind==='length'?'左列长 '+p.A.length+'，右列长 '+p.B.length+'。':
    '闭合标记表内，左列有 '+w.left.length+' 个位置，右列只有 '+w.right.length+' 个。'
  const notes=map?['','源的后继表。','目标的后继表。','源中各标记在目标中的像。']:
    ['','标记表按下标给出每个标记的后继。',
    p.kind==='records'||dist?'第一份记录的正列和负列。':'左侧输入列。',
    p.kind==='records'||dist?'第二份记录的正列和负列。':'右侧输入列。']
  const rows=p.places.map((v,i)=>i?{...v,givens:[],checks:[],state:'declared',note:notes[i]}:
    {...v,givens:[],checks:[],goal:true,judgment,status,state:status,statement:title,note:claim})
  const stats={goals:1,conditions:0,steps:count,separated:0,nodes:count,heads:0}
  const aliases=p.places.slice(1).map(({line,raw})=>({line,text:raw}))
  const basis=[{kind:judgment,header:title,line:p.root.line,goals:1,steps:count,separations:0,
    conditions:[],aliases,calls:[],refs:[],result:claim+'。'+summary+rule,resultLine:p.root.line}]
  // Only bounded projections of the verified witness are copied to the UI.
  const twist={title,scope,rule,kind:p.kind,...(map?{}:{mode:p.mode,A:p.A,B:p.B})}
  if(map){
    twist.map=map
  }else if(dist){
    twist.distance=dist
  }else if(yes){
    twist.pairs=w.p.map((j,i)=>[i,p.A[i],w.m[i],j,p.B[j],w.n?.[i]??0])
    twist.H=w.H.length
    twist.K=w.K?.length??0
    twist.equationLength=result.equationLength
  }else if(w.kind==='cut'){
    twist.cut={labels:w.labels,left:w.left,right:w.right}
  }
  return {ok:true,mode:'replay',judgment,status,answer,summary,claim,rows,basis,stats,certificate:c,twist}
}

export function twistFailure(source,p,e,mode){
  const error=e?.status??e?.code
  const status=error==='exhausted'||error==='limit'||e instanceof RangeError?'exhausted':
    error==='syntax'||error==='invalid'?'invalid':error==='undecided'?'undecided':'error'
  const code=status==='exhausted'?'limit':status==='error'?'unknown':status==='undecided'?'undetermined':
    error==='syntax'?'syntax':mode==='replay'?'certificate':'options'
  const {line=1,column=1}=e?.line?e:p?.root??{}
  const raw=typeof source==='string'&&source.length<=LIMITS.source?source.split(/\r\n?|\n/u)[line-1]??'':''
  const topic=p?.kind==='map'?'标记映射':p?.kind==='distance'?'距离':'扭转方程'
  const message=status==='error'?topic+'未完成判定。':status==='exhausted'?'超出计算资源限制。'+
    (e instanceof RangeError?'':e.message):status==='undecided'?'尚未给出'+topic+'的证书。':
    (code==='certificate'?topic+'证书未通过。':'')+e.message
  return {ok:false,mode,judgment,status,issue:{code,line,column,message},
    rows:[{state:'failed',kind:'error',raw,line,column,note:message,givens:[],checks:[]}]}
}

export function replayTwist(source,certificate,options){
  let p
  try{
    const m=meter(options)
    p=parseTwist(source,m)
    if(certificate===undefined)return twistFailure(source,p,{status:'undecided'},'replay')
    const c=readFaceCertificate(certificate,m)
    fields(c,['format','source','answers'])
    check(c.format===FORMAT&&c.source===source,'证书版本或所附原稿不符。')
    const [entry]=list(c.answers,1)
    fields(entry,['kind','syntax','proof'])
    check(entry.kind===judgment&&entry.syntax===TWIST_SYNTAX,'判断类别或语法版本不符。')
    const w=entry.proof
    const result=p.kind==='map'?verifyMap(p,w,m.cost):p.kind==='distance'?distance(p,w,m.cost):
      w?.kind==='pairing'?positive(p,w,m.cost):negative(p,w,m.cost)
    return report(p,c,w,result)
  }catch(e){return twistFailure(source,p,e,'replay')}
}
