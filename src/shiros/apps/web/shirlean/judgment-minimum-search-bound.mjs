// Z53–90. Compile the covering families once per verified input.
// A missing formation at a particular prefix may not be paid by its expression
// at a later prefix. A syntax ID alone is never a proof of formation.
import {bound,bug,natural} from './proof-lines-data.mjs'
import {maximizeSquare,checkMaximum,increaseDiagonal} from './judgment-minimum-assignment.mjs'

const key=g=>g.join(',')
const bare=g=>g.slice(1).join(',')
const form=(p,x)=>[p,'term',x]
const keep=(m,h)=>{if(!m.has(key(h)))m.set(key(h),h)}
const min=(m,k,p)=>{if(!m.has(k)||p<m.get(k))m.set(k,p)}
const inc=(m,x)=>m.set(x,(m.get(x)??0)+1)
const MAX_COMPILED=240000
const MAX_INITIAL_CELLS=300000
const MAX_MEMO_UNITS=350000

// Internal strategies solve and records are for differential tests. The public
// protocol always specifies the same T (or the same direct L), never a solver.
export function prepareMinimumBounds(plan,tick,stats={},strategy='update'){
  bug(['update','solve','records'].includes(strategy),'未知的求界方法。')
  const {calculus,T,tables,rows}=plan,direct=calculus==='direct'
  const last=rows.at(-1),q=last.path.length,path=[0,...last.path]
  const A=new Map(),declared=new Map()
  let compiled=0,initialCells=0,memo=0
  Object.assign(stats,{solved:0,updates:0,cacheHits:0,
    positionPasses:0,grids:0,maximumSide:0,families:0,branches:0})
  for(let p=0;p<=q;p++){tick();keep(A,[p,'ok'])}
  for(let p=1;p<=q;p++){
    tick()
    const [parent,op,x,y]=tables[path[p]]
    bug(parent===path[p-1],'末表的前缀不连贯。')
    if(op==='name')declared.set(x,p)
    else{keep(A,form(p-1,x));keep(A,form(p-1,y))}
  }
  keep(A,[q,...last.goal.slice(1)])
  const children=x=>{
    const [op,j,y,z]=T.rows[x]
    return op==='name'?[]:op==='M'?[y,z]:[j]
  }
  function seam(x,onFace){
    let [,k,y,z]=T.rows[x]
    for(let j=0;j<k;j++){
      tick()
      y=T.map.get(JSON.stringify(['s',y]))
      z=T.map.get(JSON.stringify(['t',z]))
      // Z30. The original proof is checked before any of these lookups.
      bug(y!==undefined&&z!==undefined,'已核验的复合式缺少接合所用的取面式。')
      if(onFace){onFace(y);onFace(z)}
    }
    return [y,z]
  }
  function premises(p,x){
    const [op,a,y,z]=T.rows[x]
    // The two formation premises are in rule order, not expression order.
    return op==='name'?[]:op==='M'?[form(p,z),form(p,y),[p,'eq',...seam(x)]]:[form(p,a)]
  }
  function close(M){
    tick(1+M.size)
    const work=[...M.values()]
    for(const [p,op,x] of work){
      tick()
      if(op!=='term')continue
      if(direct){
        for(const h of premises(p,x))if(!M.has(key(h))){keep(M,h);work.push(h)}
      }else if(T.rows[x][0]==='name'){
        for(let j=declared.get(x)??q+1;j<p;j++){tick();keep(M,form(j,x))}
      }
    }
    return M
  }

  // Z83. Only full expression labels count, one position per distinct label.
  // A root repeated at several prefixes has the largest of their row weights.
  function compileGrid(roots,n){
    const Z=[],index=new Map(),tops=new Map()
    for(const [p,root] of roots){
      tick()
      if(!tops.has(root)||p>tops.get(root))tops.set(root,p)
      const stack=[root]
      while(stack.length){
        tick()
        const x=stack.pop()
        if(index.has(x))continue
        index.set(x,Z.length);Z.push(x)
        for(const child of children(x).reverse())stack.push(child)
      }
    }
    const m=Z.length,base=[],input=[],choices=[]
    let B=0
    for(let i=0;i<m;i++){
      tick()
      const x=Z[i],I=children(x).map(y=>index.get(y))
      bug(n.get(x)>=1&&I.every(natural),'逐次输入缺少形成次数或位置。')
      const cost=n.get(x)-1+(I.length?0:(declared.get(x)??q+1))
      input.push(I);base.push(cost);B+=cost
      if(I.length===2&&I[0]!==I[1])choices.push(i)
    }
    compiled+=m+tops.size
    bound(compiled<=MAX_COMPILED,'精确判断及输入资料超过内存限额。')
    stats.maximumSide=Math.max(stats.maximumSide,m)
    if(!m)return {index,bonus:()=>0}

    // For long unary spines an explicit square is unnecessary. Z77 has only
    // one record if there are no genuine choices. A small number of choices
    // is also cheap when a dense square would hit the memory ceiling.
    const compact=strategy==='records'||(strategy==='update'&&m>96&&!choices.length)
      ||m>512||initialCells+m*m>MAX_INITIAL_CELLS
    if(compact){
      bound(choices.length<=(strategy==='records'?16:5),'求界所需的选格表超过内存限额。')
      const order=Z.map((_,i)=>i).sort((a,b)=>{tick();return Z[a]-Z[b]})
      const totals=2**choices.length
      function bonus(bumps){
        tick(1+m+bumps.length)
        const cost=base.slice(),which=Array(m).fill(0)
        for(const i of bumps)cost[i]++
        let best=0
        for(let j=0;j<totals;j++){
          tick(1+choices.length+m+roots.length)
          stats.positionPasses++
          const g=[],name=[],group=new Map()
          for(let h=0;h<choices.length;h++)which[choices[h]]=(j>>h)&1
          for(const i of order){
            if(!input[i].length){g[i]=cost[i];name[i]=i;continue}
            const a=input[i][which[i]]
            bug(g[a]!==undefined,'直接输入必须先于运算式。')
            g[i]=g[a]+cost[i];name[i]=name[a]
          }
          let sum=0
          for(const [p,x] of roots){
            const i=index.get(x),a=name[i],old=group.get(a)??0
            const gain=Math.max(0,p-g[i])
            if(old<gain){group.set(a,gain);sum+=gain-old}
          }
          if(best<sum)best=sum
        }
        return best
      }
      return {index,bonus}
    }

    initialCells+=m*m;stats.grids++
    const w=[]
    for(let i=0;i<m;i++){
      tick(1+m)
      const row=Array(m).fill(null)
      row[i]=base[i]
      if(input[i].length)for(const j of input[i])row[j]=0
      else for(const [x,p] of tops){
        const j=index.get(x)
        if(row[j]===null||row[j]<p)row[j]=p
      }
      // Z60 adds X_d(a), ..., X_p(a) whenever a name at p is a root.
      // Thus d+n(a)-1 >= p (and q+1 > p for an absent name). No edge
      // from a name to itself can conceal an increase of its diagonal.
      bug(row[i]===base[i],'已补齐名字形成的对角格权不合。')
      w.push(row)
    }
    function solve(weights){
      const result=maximizeSquare(weights,tick)
      tick(1+m*m)
      const check=checkMaximum(weights,result.record)
      bug(check.ok&&check.total===BigInt(result.weight),'最优选格的标号未通过逐格比较。')
      stats.solved++
      return result
    }
    if(strategy==='solve'){
      return {index,bonus(bumps){
        tick(1+m*m+bumps.length)
        const weights=w.map(row=>row.slice()),b=base.slice()
        for(const i of bumps){b[i]++;if(weights[i][i]<b[i])weights[i][i]=b[i]}
        const result=solve(weights).weight-B-bumps.length
        bug(result>=0,'对角选法超过所求最大权。')
        return result
      }}
    }

    const answer=solve(w)
    const start={w,bonus:answer.weight-B,record:answer.record}
    bug(start.bonus>=0,'初始对角和超过所求最大权。')
    // Persistent prefixes contain only the sequence of unpaid relevant
    // formation occurrences. They are optimization data, never certificate data.
    function bonus(bumps){
      let state=start
      for(const i of bumps){
        tick()
        const hit=state.next?.get(i)
        if(hit){stats.cacheHits++;state=hit;continue}
        const update=increaseDiagonal(state.w,state.record,i+1,tick)
        stats.updates++
        const next={w:update.w,record:update.record,bonus:state.bonus-1+update.delta}
        bug(next.bonus>=0,'更新后的对角和超过最大权。')
        const cost=32+8*m
        if(memo+cost<=MAX_MEMO_UNITS){
          if(!state.next)state.next=new Map()
          state.next.set(i,next);memo+=cost
        }
        state=next
      }
      return state.bonus
    }
    return {index,bonus}
  }

  function compile(M){
    tick(M.size)
    const req=new Map(),depth=new Map(),exactMin=new Map(),roots=[],stack=[],counts=new Map()
    for(const H of M.values()){
      tick()
      const [p,op,x,y]=H
      if(op==='ok')continue
      min(exactMin,bare(H),p)
      stack.push([p,x])
      if(op==='eq')stack.push([p,y])
      else{roots.push([p,x]);inc(counts,x)}
    }
    // Z53 requires ALL originating prefix lengths before any projection
    // may be removed. A newly encountered earlier source must propagate.
    while(stack.length){
      tick()
      const [p,x]=stack.pop()
      if(depth.has(x)&&depth.get(x)<=p)continue
      depth.set(x,p);min(req,'term,'+x,p)
      for(const y of children(x))stack.push([p,y])
      if(T.rows[x][0]==='M'){
        const [y,z]=seam(x,v=>min(req,'term,'+v,p))
        min(req,'eq,'+y+','+z,p)
      }
    }
    for(const [g,p] of req){
      tick()
      if(exactMin.has(g)&&exactMin.get(g)<=p)req.delete(g)
      else if(g.startsWith('term,'))inc(counts,Number(g.slice(5)))
    }
    compiled+=M.size+req.size+roots.length+counts.size
    bound(compiled<=MAX_COMPILED,'精确判断及输入资料超过内存限额。')
    const grid=direct?null:compileGrid(roots,counts),initial=M.size+req.size

    function value(V){
      tick(1+V.length)
      const paid=new Set(),bumps=[]
      for(const row of V){
        const {p,op,x,h,g}=row
        const tag=M.has(h)?h:p>=0&&req.has(g)&&p<=req.get(g)?g:null
        if(tag!==null&&!paid.has(tag)){paid.add(tag);continue}
        if(grid&&op==='term'&&grid.index.has(x))bumps.push(grid.index.get(x))
      }
      const L=initial-paid.size
      return L+(grid?grid.bonus(bumps):0)
    }
    return {value,exact:[...M.values()]}
  }
  const closed=close(new Map(A)),fixed=compile(closed),families=[[fixed]]
  if(!direct)for(const [p,op,x] of closed.values()){
    tick()
    if(op!=='term'||T.rows[x][0]==='name')continue
    const alternatives=[premises(p,x)]
    if(p>0)alternatives.push([form(p-1,x)])
    const family=[]
    for(const add of alternatives){
      tick(closed.size)
      const M=new Map(closed)
      for(const H of add)keep(M,H)
      close(M)
      family.push(M.size===closed.size?fixed:compile(M))
    }
    families.push(family)
  }
  stats.families=families.length
  stats.branches=families.reduce((n,f)=>n+f.length,0)
  function stateRows(rows){
    tick(1+rows.length)
    return rows.map(H=>({p:H[0],op:H[1],x:H[2],h:key(H),g:bare(H)}))
  }
  function missing(rows){
    const positions=stateRows(rows)
    let max=0
    for(const family of families){
      let least=Infinity
      for(const branch of family)least=Math.min(least,branch.value(positions))
      max=Math.max(max,least)
    }
    return max
  }
  return {missing,initial:missing([]),families,stateRows}
}
