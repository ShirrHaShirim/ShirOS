// Z83–90, H0–H11. Internal nonnegative square weights. null is forbidden.
// Compute an assignment and check its optimality without its update history.
import {bound,bug,budget,natural} from './proof-lines-data.mjs'

export function maximizeSquare(w,tick=budget()){
  const m=w.length,lim=Math.floor(Number.MAX_SAFE_INTEGER/2)
  const l=[]
  let sum=0
  for(let i=0;i<m;i++){
    tick(1+m)
    const row=w[i]
    bug(row.length===m&&natural(row[i]),'每行需要一个对角格。')
    let high=row[i]
    for(const weight of row)if(weight!==null){
      bug(natural(weight),'格权须为自然数。')
      if(weight>high)high=weight
    }
    bound(high<=lim-sum,'自然数标号超出算术容量。')
    sum+=high;l.push(high)
  }
  const r=Array(m).fill(0),c=Array(m).fill(0)
  const picked=Array(m).fill(-1),owner=Array(m).fill(-1)
  let D=0,rounds=0,rewrites=0
  for(let a=0;a<m;a++){
    const S=[a],J=[-1],parent=[-1]
    const used=Array(m).fill(false),best=Array(m).fill(null),from=Array(m).fill(-1)
    for(let k=0;;k++){
      bug(k<=a&&S.length===k+1,'到达的已选行过多。')
      tick(3+m+m+S.length)
      const i=S[k]
      let col=-1,delta=null
      for(let j=0;j<m;j++)if(!used[j]){
        const weight=w[i][j]
        if(weight!==null){
          const slack=(l[i]+c[j])-(r[i]+weight)
          bug(natural(slack),'不可行的行列标号。')
          if(best[j]===null||slack<best[j]){best[j]=slack;from[j]=k}
        }
        if(best[j]!==null&&(delta===null||best[j]<delta)){col=j;delta=best[j]}
      }
      bug(col>=0,'没有新列号。')
      for(const x of S)r[x]+=delta
      for(let j=0;j<m;j++){
        if(used[j])c[j]+=delta
        else if(best[j]!==null)best[j]-=delta
      }
      D+=delta;rounds++
      bug(D<=sum,'累计降量越界。')
      const b=from[col]
      if(owner[col]!==-1){
        used[col]=true;J.push(col);parent.push(b);S.push(owner[col])
        continue
      }
      let t=col,h=b
      for(;;){
        tick()
        const x=S[h]
        bug(owner[t]===-1&&r[x]+w[x][t]===l[x]+c[t]&&w[x][t]!==null,
          '新选取未落在空的等号格。')
        if(h>0){
          bug(parent[h]<h&&parent[h]>=0&&picked[x]===J[h],'改写所用的旧列不符。')
          owner[J[h]]=-1
        }
        owner[t]=x;picked[x]=t;rewrites++
        if(h===0)break
        t=J[h];h=parent[h]
      }
      break
    }
  }
  const weight=picked.reduce((s,j,i)=>s+w[i][j],0)
  bug(weight+D===sum,'总权与标号的和不符。')
  return {record:{u:picked.map(j=>j+1),r,c},weight,stats:{D,rounds,rewrites}}
}

// Read no update history, parent positions, or claimed result from the solver.
// This checker accepts only an in-memory, already formed grid and plain
// arrays of natural numbers. BigInt makes its comparisons exact independently
// of the solver's intermediate arithmetic limits.
export function checkMaximum(w,record){
  const invalid=()=>({ok:false})
  const {u,r,c}=record??{},m=w.length
  for(const row of [u,r,c]){
    if(!Array.isArray(row)||row.length!==m)return invalid()
    for(let i=0;i<m;i++)if(!natural(row[i]))return invalid()
  }
  const used=new Set()
  let total=0n
  for(let i=0;i<m;i++){
    const row=w[i],col=u[i]-1
    if(row.length!==m||!natural(row[i])||col<0||col>=m||used.has(col)||!natural(row[col]))return invalid()
    used.add(col)
    let l=0n
    for(let j=0;j<m;j++)if(row[j]!==null){
      if(!natural(row[j]))return invalid()
      const k=BigInt(row[j])
      if(k>l)l=k
    }
    for(let j=0;j<m;j++)if(row[j]!==null){
      const left=BigInt(r[i])+BigInt(row[j]),right=l+BigInt(c[j])
      if(left>right||(j===col&&left!==right))return invalid()
    }
    total+=BigInt(row[col])
  }
  return {ok:true,total}
}

export function increaseDiagonal(w,record,at,tick=budget()){
  const m=w.length,limit=Math.floor(Number.MAX_SAFE_INTEGER/2)-2
  bug(natural(at)&&at>=1&&at<=m,'行号越界。')
  bound(m<=512,'选格权表超过计算容量。')
  tick(1+m*m)
  const old=checkMaximum(w,record)
  bug(old.ok,'原选格及标号没有通过核验。')
  const i=at-1,u=record.u.map(x=>x-1),r=record.r.slice(),c=record.c.slice()
  const l=w.map(row=>row.reduce((hi,x)=>x!==null&&x>hi?x:hi,0))
  bound(l.every(x=>x<=limit)&&r.every(x=>x<=limit)&&c.every(x=>x<=limit),
    '标号可能超出算术容量。')
  const next=w.slice()
  next[i]=w[i].slice()
  next[i][i]++
  const gap=l[i]+c[i]-(r[i]+w[i][i]),raise=next[i][i]>l[i]
  if(raise)l[i]++
  let scanned=0,rewrites=0
  function done(kind,delta){
    tick(1+m*m)
    const changed={u:u.map(x=>x+1),r,c}
    const check=checkMaximum(next,changed)
    bug(check.ok&&check.total===old.total+BigInt(delta),'更新后的逐格比较失败。')
    return {w:next,record:changed,kind,delta,scanned,rewrites}
  }
  if(gap>0){
    if(raise)r[i]++
    return done(raise?'slackRaise':'slackSame',0)
  }
  if(!raise){bug(r[i]>0,'行标号不能再减。');r[i]--}
  if(u[i]===i)return done(raise?'chosenRaise':'chosenSame',1)

  const owner=Array(m).fill(-1),S=[i],J=[-1],parent=[-1]
  const from=Array(m).fill(-1),reached=Array(m).fill(false),free=u[i]
  for(let h=0;h<m;h++)if(h!==i)owner[u[h]]=h
  u[i]=-1
  for(let k=0;;k++){
    tick(1+m)
    bug(k<m&&S.length===k+1,'等号格查找超过行数。')
    scanned++
    const a=S[k]
    let col=-1
    for(let j=0;j<m;j++)if(!reached[j]){
      const weight=next[a][j]
      if(from[j]<0&&weight!==null&&r[a]+weight===l[a]+c[j])from[j]=k
      if(col===-1&&from[j]>=0)col=j
    }
    if(col<0){
      bug(!reached[free]&&l[i]+c[free]===r[i]+next[i][free]+1,'未用列的差不为一。')
      for(const x of S)r[x]++
      for(let h=1;h<J.length;h++)c[J[h]]++
      u[i]=free
      return done(raise?'restoreRaise':'restoreSame',0)
    }
    if(owner[col]!==-1){
      reached[col]=true;S.push(owner[col]);J.push(col);parent.push(from[col])
      continue
    }
    bug(col===free,'遇到错误的未用列。')
    let h=from[col],t=col
    for(;;){
      tick()
      const x=S[h]
      u[x]=t;rewrites++
      if(h===0)break
      bug(parent[h]>=0&&parent[h]<h,'回写所用下标不下降。')
      t=J[h];h=parent[h]
    }
    return done(raise?'augmentRaise':'augmentSame',1)
  }
}
